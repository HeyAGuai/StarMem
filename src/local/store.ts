import { Database } from "bun:sqlite";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { dataDir, ensureDataDir } from "./config.ts";
import { defaultReview, memoryContentSchema, memoryReviewSchema, type LocalMemory, type MemoryContent, type QueueState, type RecallContext } from "../shared/types.ts";
import { rankReferences } from "../shared/recall.ts";
import { AppError } from "../shared/errors.ts";
import { privacyReason, redactCapture, redactValue } from "../shared/privacy.ts";
import type { ModelMessage, ModelUsage } from "./model.ts";

export class LocalStore {
  db: Database;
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
  }
  add(content: MemoryContent, meta: { repo: string; cwd: string; branch: string; commit: string; agent: string; session_id: string; created_at?: number; id?: string; blocked?: boolean }) {
    const id = meta.id || crypto.randomUUID();
    const parsed = memoryContentSchema.parse(content);
    const reason = meta.blocked ? "private_content" : privacyReason(parsed)
      || (!meta.repo ? "no_project_context" : !["claude", "codex"].includes(meta.agent) ? "agent_not_compatible" : null);
    const safe = memoryContentSchema.parse(redactValue(parsed));
    this.db.query(`INSERT OR IGNORE INTO memories
      (id,content,repo,cwd,branch,commit_sha,agent,session_id,created_at,state,reason)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(id, JSON.stringify(safe), meta.repo, meta.cwd, meta.branch, meta.commit, meta.agent, meta.session_id,
      meta.created_at ?? Date.now(), reason ? "local_only" : "pending_classification", reason ?? "");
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
  due(now = Date.now()): LocalMemory[] {
    return (this.db.query(`SELECT * FROM memories WHERE state IN ('pending_classification','approved','failed_retrying')
      AND (next_retry IS NULL OR next_retry<=?) ORDER BY created_at LIMIT 30`).all(now) as Record<string, any>[]).map(r => this.decode(r));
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
    this.db.query("INSERT OR REPLACE INTO memory_reviews VALUES (?,?)")
      .run(id, JSON.stringify({ ...value, reviewed_at: now, verified_at: value.evidence === "verified" ? now : null }));
    return this.get(id)!.review;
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
  update(id: string, values: Partial<Pick<LocalMemory, "state" | "reason" | "attempts" | "next_retry" | "remote_id" | "approved">>) {
    const allowed = ["state", "reason", "attempts", "next_retry", "remote_id", "approved"] as const;
    const keys = allowed.filter(k => k in values);
    if (!keys.length) return;
    this.db.query(`UPDATE memories SET ${keys.map(k => `${k}=?`).join(",")} WHERE id=?`)
      .run(...keys.map(k => k === "approved" && values[k] !== null ? JSON.stringify(values[k]) : values[k] as string | number | null), id);
  }
  stats(): Record<string, number> {
    const out: Record<string, number> = Object.fromEntries(["pending_classification", "approved", "uploaded", "local_only", "retracted", "failed_retrying"].map(s => [s, 0]));
    for (const row of this.db.query("SELECT state,count(*) AS n FROM memories GROUP BY state").all() as { state: QueueState; n: number }[]) out[row.state] = row.n;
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
  clearEvents(session: string, ids?: string[]) {
    if (ids) {
      const remove = this.db.query("DELETE FROM events WHERE session_id=? AND id=?");
      this.db.transaction(() => { for (const id of ids) remove.run(session, id); })();
    } else this.db.query("DELETE FROM events WHERE session_id=?").run(session);
  }
  observerContext(session: string, scope: string): { messages: ModelMessage[]; blocked: boolean; created_at: number } {
    const row = this.db.query("SELECT messages,blocked,created_at FROM observer_context WHERE session_id=? AND scope=? AND created_at>?")
      .get(session, scope, Date.now() - 86400000) as { messages: string; blocked: number; created_at: number } | null;
    return row ? { messages: JSON.parse(row.messages), blocked: !!row.blocked, created_at: row.created_at } : { messages: [], blocked: false, created_at: Date.now() };
  }
  saveObserverContext(session: string, scope: string, messages: ModelMessage[], blocked: boolean, createdAt: number) {
    this.db.query("INSERT OR REPLACE INTO observer_context VALUES (?,?,?,?,?)")
      .run(session, scope, JSON.stringify(messages), messages.length && blocked ? 1 : 0, createdAt);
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
      review: review ? JSON.parse(review.content) : { ...defaultReview } };
  }
  close() { this.db.close(); }
}
