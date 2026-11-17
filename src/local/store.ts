import { Database } from "bun:sqlite";
import { chmodSync } from "node:fs";
import { basename, join } from "node:path";
import { createHash } from "node:crypto";
import { dataDir, ensureDataDir } from "./config.ts";
import { decisionDetailSchema, defaultReview, memoryContentSchema, memoryReviewSchema, type LocalMemory, type MemoryActivity, type MemoryContent, type QueueState, type RecallContext } from "../shared/types.ts";
import { rankReferences } from "../shared/recall.ts";
import { AppError } from "../shared/errors.ts";
import { privacyReason, redactCapture, redactValue, safeFile } from "../shared/privacy.ts";
import type { ModelMessage, ModelUsage } from "./model.ts";
import type { MemoryQuery } from "../shared/memory-query.ts";
import { localMemoryQuerySchema } from "./memory-query.ts";

const projectScopeSql = "CASE WHEN repo<>'' THEN 'repo:'||repo WHEN cwd<>'' THEN 'cwd:'||cwd ELSE '' END";
const projectId = (scope: string) => createHash("sha256").update(scope).digest("hex");

const activityReasons = new Set([
  "private_content", "secret_detected", "env_content", "personal_information", "absolute_path", "raw_content", "redacted_content",
  "no_project_context", "agent_not_compatible", "historical_memory", "repo_not_registered", "team_not_configured",
  "project_knowledge", "project_decision", "project_fix", "project_constraint", "private", "sensitive", "not_project_relevant", "insufficient_context",
  "model_not_configured", "model_unavailable", "host_model_unavailable", "model_invalid_output", "model_unsafe_output",
  "unauthorized", "forbidden", "not_found", "invalid_input", "invalid_policy", "conflict", "rate_limited", "invalid_origin",
  "internal_error", "team_unavailable", "processing_failed", "retracted", "author_retracted", "admin_deleted", "retraction_pending",
  "manual_share", "reclassification_requested",
]);

export class LocalStore {
  db: Database;
  private active = new Set<string>();
  claim(id: string) { if (this.active.has(id)) return false; this.active.add(id); return true; }
  release(id: string) { this.active.delete(id); }
  constructor(dir = dataDir()) {
    ensureDataDir(dir);
    const file = join(dir, "starmem.db");
    this.db = new Database(file, { create: true });
    chmodSync(file, 0o600);
    this.db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY, content TEXT NOT NULL, repo TEXT NOT NULL, cwd TEXT NOT NULL,
        branch TEXT NOT NULL, commit_sha TEXT NOT NULL, agent TEXT NOT NULL, session_id TEXT NOT NULL,
        created_at INTEGER NOT NULL, state TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
        attempts INTEGER NOT NULL DEFAULT 0, next_retry INTEGER, remote_id TEXT, approved TEXT
      );
      CREATE INDEX IF NOT EXISTS queue_due ON memories(state,next_retry);
      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY, session_id TEXT NOT NULL, agent TEXT NOT NULL, cwd TEXT NOT NULL,
        event TEXT NOT NULL, content TEXT NOT NULL, blocked INTEGER NOT NULL, created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS memory_reviews (memory_id TEXT PRIMARY KEY REFERENCES memories(id), content TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS memory_activity (
        sequence INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
        memory_id TEXT NOT NULL REFERENCES memories(id), content TEXT NOT NULL, created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS activity_memory ON memory_activity(memory_id,sequence);
      CREATE TABLE IF NOT EXISTS model_usage (
        recorded_at INTEGER NOT NULL, repo TEXT NOT NULL, model TEXT NOT NULL, purpose TEXT NOT NULL,
        input_tokens INTEGER, cached_tokens INTEGER, uncached_tokens INTEGER, output_tokens INTEGER
      );
      CREATE INDEX IF NOT EXISTS usage_date ON model_usage(recorded_at);
      CREATE TABLE IF NOT EXISTS observer_context (
        session_id TEXT PRIMARY KEY, scope TEXT NOT NULL, messages TEXT NOT NULL,
        blocked INTEGER NOT NULL, created_at INTEGER NOT NULL
      );
      DELETE FROM observer_context WHERE created_at < (unixepoch()*1000 - 86400000);`);
    if (!this.meta("redacted_sharing_v1")) {
      this.db.transaction(() => {
        const rows = this.db.query(`SELECT * FROM memories WHERE state='local_only' AND remote_id IS NULL
          AND repo<>'' AND agent IN ('claude','codex')
          AND reason IN ('private_content','secret_detected','env_content','personal_information','absolute_path','private','sensitive')`)
          .all() as Record<string, any>[];
        for (const row of rows) {
          const content = memoryContentSchema.parse(redactValue(JSON.parse(row.content)));
          content.files = content.files.filter(safeFile);
          if (privacyReason(content)) continue;
          this.db.query("UPDATE memories SET content=? WHERE id=?").run(JSON.stringify(content), row.id);
          this.recordActivity(row.id, { kind: "privacy", status: "passed", reason: "redacted_content" });
          this.update(row.id, { state: "pending_classification", reason: "", approved: null, attempts: 0, next_retry: null });
        }
        this.setMeta("redacted_sharing_v1", "1");
      })();
    }
  }
  add(content: MemoryContent, meta: { repo: string; cwd: string; branch: string; commit: string; agent: string; session_id: string; created_at?: number; id?: string; blocked?: boolean; privacy_scope?: MemoryActivity["privacy_scope"]; captured_at?: number }) {
    const id = meta.id || crypto.randomUUID();
    const parsed = memoryContentSchema.parse(content);
    const safe = memoryContentSchema.parse(redactValue({ ...parsed, files: parsed.files.filter(safeFile) }));
    const privacy = privacyReason(safe);
    const reason = privacy
      || (!meta.repo ? "no_project_context" : !["claude", "codex"].includes(meta.agent) ? "agent_not_compatible" : null);
    this.db.transaction(() => {
      const inserted = this.db.query(`INSERT OR IGNORE INTO memories
        (id,content,repo,cwd,branch,commit_sha,agent,session_id,created_at,state,reason)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(id, JSON.stringify(safe), meta.repo, meta.cwd, meta.branch, meta.commit, meta.agent, meta.session_id,
        meta.created_at ?? Date.now(), reason ? "local_only" : "pending_classification", reason ?? "");
      if (!inserted.changes) return;
      if (meta.captured_at !== undefined) {
        this.recordActivity(id, { kind: "capture", status: "completed", reason: "", created_at: meta.captured_at });
        this.recordActivity(id, { kind: "summary", status: "completed", reason: "" });
      }
      this.recordActivity(id, { kind: "privacy", status: privacy ? "blocked" : "passed",
        reason: privacy || (JSON.stringify(parsed) !== JSON.stringify(safe) ? "redacted_content" : ""),
        ...(privacy ? { privacy_scope: meta.privacy_scope || "content" } : {}) });
      this.recordActivity(id, { kind: "eligibility", status: reason ? "local_only" : "pending_classification", reason: reason || "" });
    })();
    return this.get(id)!;
  }
  get(id: string): LocalMemory | null {
    const row = this.db.query("SELECT * FROM memories WHERE id=?").get(id) as Record<string, any> | null;
    return row ? this.decode(row) : null;
  }
  list({ q = "", state = "", repo = "", queue = false, limit = 100, offset = 0 } = {}): LocalMemory[] {
    const rows = this.db.query(`SELECT * FROM memories WHERE (?='' OR content LIKE ? ESCAPE '\\')
      AND (?='' OR state=?) AND (?='' OR repo=?) AND (?=0 OR state IN ('pending_classification','approved','failed_retrying'))
      ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .all(q, `%${q.replace(/[\\%_]/g, "\\$&")}%`, state, state, repo, repo, queue ? 1 : 0, Math.min(limit, 200), offset) as Record<string, any>[];
    return rows.map(r => this.decode(r));
  }
  private projectGroups() {
    return this.db.query(`SELECT ${projectScopeSql} AS scope,repo,
      CASE WHEN repo='' THEN cwd ELSE '' END AS directory,count(*) AS total
      FROM memories GROUP BY scope ORDER BY repo,directory`).all() as { scope: string; repo: string; directory: string; total: number }[];
  }
  projects() {
    return this.projectGroups().map(row => ({ id: projectId(row.scope), repo: row.repo,
      name: row.repo.split("/").at(-1) || basename(row.directory), kind: row.repo ? "repository" : row.directory ? "directory" : "unassigned",
      total: row.total }));
  }
  private projectScope(id: string) {
    const group = this.projectGroups().find(row => projectId(row.scope) === id);
    if (!group) throw new AppError("not_found", 404);
    return group.scope;
  }
  projectContext(id: string) {
    return this.db.query(`SELECT repo,cwd,branch FROM memories WHERE ${projectScopeSql}=? ORDER BY created_at DESC,id LIMIT 1`)
      .get(this.projectScope(id)) as { repo: string; cwd: string; branch: string };
  }
  search(input: Partial<MemoryQuery> & { queue?: boolean; privateOnly?: boolean; local_project?: string }) {
    const query = localMemoryQuerySchema.parse(input);
    const condition = `(?='' OR m.content LIKE ? ESCAPE '\\') AND (?='' OR m.state=?)
      AND (?='' OR json_extract(m.content,'$.type')=?)
      AND (?='' OR COALESCE(json_extract(r.content,'$.validity'),'active')=?)
      AND (?=0 OR m.state IN ('pending_classification','approved','failed_retrying'))
      AND (?=0 OR m.state NOT IN ('uploaded','retracted'))
      AND (?=0 OR m.created_at>=?)
      AND (?=0 OR COALESCE(json_extract(r.content,'$.validity'),'active')='needs_review')
      AND (?='' OR ${projectScopeSql}=?)`;
    const params = [query.q, `%${query.q.replace(/[\\%_]/g, "\\$&")}%`, query.state, query.state, query.type, query.type,
      query.validity, query.validity, input.queue ? 1 : 0, input.privateOnly ? 1 : 0,
      query.tab === "recent" ? 1 : 0, Date.now() - 7 * 86400000, query.tab === "review" ? 1 : 0,
      query.local_project, query.local_project ? this.projectScope(query.local_project) : ""];
    const from = "FROM memories m LEFT JOIN memory_reviews r ON r.memory_id=m.id";
    const count = this.db.query(`SELECT count(*) AS total ${from} WHERE ${condition}`).get(...params) as { total: number };
    const order = query.sort === "updated" ? "COALESCE(json_extract(r.content,'$.reviewed_at'),m.created_at) DESC"
      : `m.created_at ${query.sort === "oldest" ? "ASC" : "DESC"}`;
    const rows = this.db.query(`SELECT m.* ${from} WHERE ${condition} ORDER BY ${order},m.id LIMIT ? OFFSET ?`)
      .all(...params, query.limit, query.offset) as Record<string, any>[];
    return { memories: rows.map(row => this.decode(row)), total: count.total, more: query.offset + rows.length < count.total };
  }
  due(now = Date.now()): LocalMemory[] {
    return (this.db.query(`SELECT * FROM memories WHERE state IN ('pending_classification','approved','failed_retrying')
      AND (next_retry IS NULL OR next_retry<=?) ORDER BY created_at LIMIT 30`).all(now) as Record<string, any>[]).map(r => this.decode(r));
  }
  queueStatus(now = Date.now()) {
    const row = this.db.query(`SELECT count(*) AS waiting,
      sum(CASE WHEN next_retry IS NULL OR next_retry<=? THEN 1 ELSE 0 END) AS due,
      min(CASE WHEN next_retry>? THEN next_retry END) AS next_retry
      FROM memories WHERE state IN ('pending_classification','approved','failed_retrying')`).get(now, now) as { waiting: number; due: number | null; next_retry: number | null };
    return { waiting: Number(row.waiting || 0), due: Number(row.due || 0), next_retry: row.next_retry ? Number(row.next_retry) : null };
  }
  recall(repo: string, context: RecallContext) {
    const rows = this.db.query(`SELECT * FROM memories WHERE repo=? AND state!='retracted'`).all(repo) as Record<string, any>[];
    return rankReferences(rows.map(row => ({ ...this.decode(row), source: "local" as const })), context);
  }
  review(id: string, input: unknown) {
    const memory = this.get(id);
    if (!memory || memory.state === "retracted") throw new AppError("not_found", 404);
    if (memory.remote_id) throw new AppError("forbidden", 403);
    const value = memoryReviewSchema.parse(input);
    if (privacyReason(value)) throw new AppError("sensitive_content");
    if (value.superseded_by) {
      const replacement = this.get(value.superseded_by);
      if (!replacement || replacement.id === id || replacement.repo !== memory.repo || replacement.state === "retracted"
        || replacement.review.validity !== "active") throw new AppError("invalid_input");
    }
    const now = Date.now();
    const review = { ...value, reviewed_at: now, verified_at: value.evidence === "verified" ? now : null };
    this.db.transaction(() => {
      this.db.query("INSERT OR REPLACE INTO memory_reviews VALUES (?,?)").run(id, JSON.stringify(review));
      this.recordActivity(id, { kind: "review", status: "completed", reason: "", review });
    })();
    return this.get(id)!.review;
  }
  recordActivity(id: string, event: Omit<MemoryActivity, "id" | "created_at"> & { created_at?: number }) {
    const activity: MemoryActivity = { ...event, id: crypto.randomUUID(), created_at: event.created_at ?? Date.now(),
      reason: activityReasons.has(event.reason) ? event.reason : event.reason ? "processing_failed" : "" };
    if (activity.decision_detail) {
      activity.decision_detail = decisionDetailSchema.parse(redactValue(activity.decision_detail));
      if (privacyReason(activity.decision_detail)) throw new AppError("sensitive_content");
    }
    if (activity.project_name) activity.project_name = redactValue(activity.project_name).slice(0, 100);
    this.db.query("INSERT INTO memory_activity(id,memory_id,content,created_at) VALUES (?,?,?,?)")
      .run(activity.id, id, JSON.stringify(activity), activity.created_at);
  }
  activity(id: string) {
    const memory = this.get(id);
    if (!memory || memory.state === "retracted") throw new AppError("not_found", 404);
    const rows = this.db.query("SELECT content FROM memory_activity WHERE memory_id=? ORDER BY sequence").all(id) as { content: string }[];
    const link = (m: LocalMemory) => ({ id: m.id, title: m.title, review: m.review });
    const replacement = memory.review.superseded_by ? this.get(memory.review.superseded_by) : null;
    const predecessors = (this.db.query(`SELECT m.* FROM memories m JOIN memory_reviews r ON r.memory_id=m.id
      WHERE m.repo=? AND m.state!='retracted' AND json_extract(r.content,'$.superseded_by')=? ORDER BY m.created_at,m.id`)
      .all(memory.repo, id) as Record<string, any>[]).map(row => link(this.decode(row)));
    const { cwd, approved, ...publicMemory } = memory;
    return { memory: publicMemory, activity: rows.map(row => JSON.parse(row.content) as MemoryActivity), evolution: {
      replacement: replacement && replacement.state !== "retracted" ? link(replacement) : null, predecessors,
    } };
  }
  recordUsage(usage: ModelUsage) {
    this.db.query("INSERT INTO model_usage VALUES (?,?,?,?,?,?,?,?)").run(usage.recorded_at, usage.repo || "",
      privacyReason(usage.model || "") ? "[REDACTED]" : usage.model || "", usage.purpose,
      usage.input_tokens, usage.cached_tokens, usage.uncached_tokens, usage.output_tokens);
    this.setMeta(`model_usage_${usage.purpose}`, JSON.stringify(usage));
  }
  usage() {
    return this.db.query(`SELECT date(recorded_at/1000,'unixepoch') AS day,repo,model,purpose,count(*) AS requests,
      sum(input_tokens) AS input_tokens,sum(cached_tokens) AS cached_tokens,
      sum(uncached_tokens) AS uncached_tokens,sum(output_tokens) AS output_tokens,
      count(input_tokens) AS input_reported,count(cached_tokens) AS cached_reported,
      count(uncached_tokens) AS uncached_reported,count(output_tokens) AS output_reported
      FROM model_usage GROUP BY day,repo,model,purpose ORDER BY day DESC,repo,model,purpose`).all();
  }
  usageDetails({ days, purpose, offset, limit }: { days: number; purpose: string; offset: number; limit: number }) {
    const since = new Date(); since.setUTCHours(0, 0, 0, 0); since.setUTCDate(since.getUTCDate() - days + 1);
    const params = [since.getTime(), purpose, purpose];
    const where = "WHERE recorded_at>=? AND (?='' OR purpose=?)";
    const summary = this.db.query(`SELECT count(*) AS requests,sum(input_tokens) AS input_tokens,
      sum(cached_tokens) AS cached_tokens,sum(uncached_tokens) AS uncached_tokens,sum(output_tokens) AS output_tokens,
      count(input_tokens) AS input_reported,count(cached_tokens) AS cached_reported,
      count(uncached_tokens) AS uncached_reported,count(output_tokens) AS output_reported FROM model_usage ${where}`).get(...params) as { requests: number };
    const requests = this.db.query(`SELECT rowid AS id,* FROM model_usage ${where} ORDER BY recorded_at DESC,rowid DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);
    const daily = this.db.query(`SELECT date(recorded_at/1000,'unixepoch') AS day,purpose,count(*) AS requests,
      sum(input_tokens) AS input_tokens,sum(cached_tokens) AS cached_tokens,sum(output_tokens) AS output_tokens,
      count(input_tokens) AS input_reported,count(cached_tokens) AS cached_reported,count(output_tokens) AS output_reported
      FROM model_usage ${where} GROUP BY day,purpose ORDER BY day DESC,purpose`).all(...params);
    return { summary, requests, daily, total: summary.requests, more: offset + requests.length < summary.requests };
  }
  update(id: string, values: Partial<Pick<LocalMemory, "state" | "reason" | "attempts" | "next_retry" | "remote_id" | "approved">>, kind: MemoryActivity["kind"] = "retry",
    context: Pick<MemoryActivity, "decision_detail" | "project_name" | "policy_version"> = {}) {
    const allowed = ["state", "reason", "attempts", "next_retry", "remote_id", "approved"] as const;
    const keys = allowed.filter(k => k in values);
    if (!keys.length) return;
    this.db.transaction(() => {
      const memory = this.get(id);
      if (!memory) return;
      this.db.query(`UPDATE memories SET ${keys.map(k => `${k}=?`).join(",")} WHERE id=?`)
        .run(...keys.map(k => k === "approved" && values[k] !== null ? JSON.stringify(values[k]) : values[k] as string | number | null), id);
      if (keys.some(key => JSON.stringify(memory[key]) !== JSON.stringify(values[key]))) {
        this.recordActivity(id, { ...context, kind, status: values.state || memory.state, reason: values.reason ?? memory.reason,
          attempts: values.attempts ?? memory.attempts, next_retry: "next_retry" in values ? values.next_retry : memory.next_retry });
      }
    })();
  }
  stats(localProject = ""): Record<string, number> {
    const out: Record<string, number> = Object.fromEntries(["pending_classification", "approved", "uploaded", "local_only", "retracted", "failed_retrying"].map(s => [s, 0]));
    for (const row of this.db.query(`SELECT state,count(*) AS n FROM memories WHERE (?='' OR ${projectScopeSql}=?) GROUP BY state`)
      .all(localProject, localProject ? this.projectScope(localProject) : "") as { state: QueueState; n: number }[]) out[row.state] = row.n;
    return out;
  }
  capture(event: { id: string; session_id: string; agent: string; cwd: string; event: string; content: string }) {
    const safe = redactCapture(event.content);
    this.db.query("INSERT OR IGNORE INTO events VALUES (?,?,?,?,?,?,?,?)")
      .run(event.id, event.session_id, event.agent, event.cwd, event.event, safe.text, safe.blocked ? 1 : 0, Date.now());
    this.db.exec("DELETE FROM events WHERE created_at < (unixepoch()*1000 - 86400000)");
  }
  events(session: string) {
    return this.db.query("SELECT * FROM events WHERE session_id=? ORDER BY created_at,id LIMIT 60").all(session) as {
      id: string; session_id: string; agent: string; cwd: string; event: string; content: string; blocked: number; created_at: number;
    }[];
  }
  observerSessions(now = Date.now()) {
    return this.db.query(`SELECT e.session_id,min(e.created_at) AS oldest FROM events e
      LEFT JOIN metadata m ON m.key='observer_requested:' || e.session_id
      GROUP BY e.session_id HAVING (min(e.created_at) <= ? OR max(CASE WHEN event='Stop' THEN 1 ELSE 0 END)=1)
      AND COALESCE(CAST(m.value AS INTEGER),0) <= ? ORDER BY oldest LIMIT 5`)
      .all(now - 300000, now - 120000) as { session_id: string; oldest: number }[];
  }
  clearEvents(session: string, ids?: string[]) {
    if (ids) {
      const remove = this.db.query("DELETE FROM events WHERE session_id=? AND id=?");
      this.db.transaction(() => { for (const id of ids) remove.run(session, id); })();
    } else this.db.query("DELETE FROM events WHERE session_id=?").run(session);
  }
  observerContext(session: string, scope: string): { messages: ModelMessage[]; created_at: number } {
    const row = this.db.query("SELECT scope,messages,created_at FROM observer_context WHERE session_id=? AND created_at>?")
      .get(session, Date.now() - 86400000) as { scope: string; messages: string; created_at: number } | null;
    return row ? { messages: row.scope === scope ? JSON.parse(row.messages) : [], created_at: row.created_at } : { messages: [], created_at: Date.now() };
  }
  saveObserverContext(session: string, scope: string, messages: ModelMessage[], createdAt: number) {
    this.db.query("INSERT OR REPLACE INTO observer_context VALUES (?,?,?,?,?)")
      .run(session, scope, JSON.stringify(messages), 0, createdAt);
    this.db.exec("DELETE FROM observer_context WHERE created_at < (unixepoch()*1000 - 86400000)");
  }
  meta(key: string): string | null {
    return (this.db.query("SELECT value FROM metadata WHERE key=?").get(key) as { value: string } | null)?.value ?? null;
  }
  setMeta(key: string, value: string) {
    this.db.query("INSERT OR REPLACE INTO metadata VALUES (?,?)").run(key, value);
  }
  private decode(row: Record<string, any>): LocalMemory {
    const review = this.db.query("SELECT content FROM memory_reviews WHERE memory_id=?").get(row.id) as { content: string } | null;
    return { ...JSON.parse(row.content), id: row.id, repo: row.repo, cwd: row.cwd, branch: row.branch, commit: row.commit_sha,
      agent: row.agent, session_id: row.session_id, created_at: row.created_at, state: row.state, reason: row.reason,
      attempts: row.attempts, next_retry: row.next_retry, remote_id: row.remote_id, approved: row.approved ? JSON.parse(row.approved) : null,
      manual_share_pending: !!this.meta(`manual_share:${row.id}`),
      review: review ? JSON.parse(review.content) : { ...defaultReview } };
  }
  close() { this.db.close(); }
}
