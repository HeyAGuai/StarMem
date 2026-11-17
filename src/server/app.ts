import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
import { authenticate, createSession, hash, hashPassword, logout, opaqueToken, requireAdmin, requireProject, verifyPassword, type Identity } from "./auth.ts";
import type { Sql } from "./db.ts";
import { AppError, errorMessage } from "../shared/errors.ts";
import { normalizeRepo } from "../shared/repo.ts";
import { privacyReason, safeFile } from "../shared/privacy.ts";
import { defaultReview, manualSharedMemorySchema, memoryContentSchema, memoryReviewSchema, recallContextSchema, sharedMemorySchema, type ProjectPolicy, type RecallContext } from "../shared/types.ts";
import { buildBrief, rankReferences } from "../shared/recall.ts";
import { mountMcp } from "./mcp.ts";
import { mountUi, securityHeaders } from "../web.ts";
import { publicOrigin } from "./origin.ts";
import { gitCommitUrl, gitFileUrl } from "../shared/git.ts";
import { fetchCommit, gitIntegration } from "./git.ts";
import { decryptProxyCredentials, encryptProxyCredentials } from "./proxy.ts";
import { memoryQuerySchema, type MemoryQuery } from "../shared/memory-query.ts";
import { mountAccessEvents } from "./access.ts";

const accountSchema = z.object({ email: z.email().max(200).transform(v => v.toLowerCase()), name: z.string().min(1).max(80), password: z.string().min(12).max(128) });
const idSchema = z.uuid();
const nameSchema = z.string().trim().min(1).max(100);
const proxyUrlSchema = z.string().max(500).refine(v => {
  if (!v) return true;
  const url = new URL(v);
  return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password && !!url.hostname;
}, "invalid_proxy");
const repositorySchema = z.object({
  repo: z.string().max(500),
  proxy_url: proxyUrlSchema.default(""),
  proxy_username: z.string().max(300).default(""),
  proxy_password: z.string().max(1000).default(""),
}).strict();
const json = async <T>(c: any, schema: z.ZodType<T>): Promise<T> => {
  try { return schema.parse(await c.req.json()); } catch { throw new AppError("invalid_input"); }
};
const inputId = (v: string) => idSchema.parse(v);

const conflictTypes = new Set(["decision", "constraint"]);
function conflictReason(left: any, right: any) {
  if (!conflictTypes.has(left.type) || !conflictTypes.has(right.type)) return "";
  const files = left.files.filter((file: string) => right.files.includes(file));
  const terms = (value: any) => new Set(String(value).toLowerCase().split(/[^a-z0-9\u4e00-\u9fff]+/u).filter((term: string) => term.length > 2));
  const leftTerms = terms([left.title, ...left.decisions, ...left.constraints].join(" "));
  const rightTerms = terms([right.title, ...right.decisions, ...right.constraints].join(" "));
  const overlap = [...leftTerms].filter(term => rightTerms.has(term)).length;
  if (!files.length && overlap < 2) return "";
  return files.length ? `共享文件 ${files.slice(0, 3).join(", ")} 上存在相互关联的决策或约束` : "决策或约束的关键内容高度相似，需要人工确认";
}

async function addMemorySources(db: Sql, memoryId: string, repo: string, commit: string, files: string[]) {
  const values: [string, string, string, string][] = [];
  const repositoryUrl = gitIntegration(repo).url;
  if (repositoryUrl) values.push(["repository", repo, repo, repositoryUrl]);
  const commitUrl = gitCommitUrl(repo, commit);
  if (commitUrl) values.push(["commit", commit, commit.slice(0, 12), commitUrl]);
  for (const file of files) {
    const url = gitFileUrl(repo, commit, file);
    if (url) values.push(["file", file, file, url]);
  }
  for (const [kind, locator, title, url] of values) {
    await db.query(`INSERT INTO memory_sources(id,memory_id,kind,locator,title,url,created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(memory_id,kind,locator) DO NOTHING`,
      [crypto.randomUUID(), memoryId, kind, locator, title, url, Date.now()]);
  }
}

async function detectConflicts(db: Sql, projectId: string, memoryId: string, content: any, repo: string, actor: Identity) {
  if (!conflictTypes.has(content.type)) return;
  const rows = await db.query(`SELECT id,content FROM memories WHERE project_id=$1 AND repo=$2 AND id<>$3`, [projectId, repo, memoryId]);
  for (const row of rows) {
    const reason = conflictReason(content, row.content);
    if (!reason) continue;
    const [memoryA, memoryB] = [memoryId, row.id].sort();
    await db.query(`INSERT INTO memory_conflicts(id,project_id,memory_a,memory_b,reason,created_by,created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(memory_a,memory_b) DO NOTHING`,
      [crypto.randomUUID(), projectId, memoryA, memoryB, reason, actor.id, Date.now()]);
  }
}

async function loadSources(db: Sql, ids: string[]) {
  const map = new Map<string, any[]>();
  await Promise.all(ids.map(async id => map.set(id, await db.query(
    "SELECT id,kind,locator,title,url,created_at FROM memory_sources WHERE memory_id=$1 ORDER BY created_at", [id]))));
  return map;
}

export function createTeamApp(db: Sql) {
  const app = new Hono();
  app.use("*", securityHeaders);
  app.use("*", async (c, next) => {
    const origin = c.req.header("Origin");
    if (origin && origin !== publicOrigin(c.req.url)) throw new AppError("invalid_origin", 403);
    await next();
  });
  app.onError((error, c) => {
    const code = error instanceof AppError ? error.code : error instanceof ZodError || error instanceof SyntaxError ? "invalid_input"
      : (error as any).code === "23505" ? "conflict" : "internal_error";
    const status = error instanceof AppError ? error.status : code === "conflict" ? 409 : code === "invalid_input" ? 400 : 500;
    return c.json({ error: { code, message: errorMessage(code, c.req.header("Accept-Language") || "zh-CN") } }, status as any);
  });
  const notifyAccess = mountAccessEvents(app, db);
  const buckets = new Map<string, { count: number; reset: number }>();
  app.use("/api/auth/*", async (c, next) => {
    if (c.req.method !== "POST") return next();
    const ip = (c.env as any)?.ip || "local";
    const now = Date.now();
    if (buckets.size > 10000) for (const [k, b] of buckets) if (b.reset < now) buckets.delete(k);
    const bucket = buckets.get(ip);
    if (bucket && bucket.reset > now && bucket.count >= 20) throw new AppError("rate_limited", 429);
    buckets.set(ip, bucket && bucket.reset > now ? { ...bucket, count: bucket.count + 1 } : { count: 1, reset: now + 60000 });
    await next();
  });
  app.get("/api/info", async c => {
    const [row] = await db.query("SELECT count(*)::int AS count FROM users");
    return c.json({ product: "StarMem", mode: "team", setup_required: row.count === 0, setup_token_required: !!process.env.STARMEM_SETUP_TOKEN });
  });
  app.get("/health", c => c.json({ status: "ok", product: "StarMem" }));
  app.post("/api/auth/setup", async c => {
    if (process.env.STARMEM_SETUP_TOKEN) {
      if (hash(c.req.header("X-Setup-Token") || "") !== hash(process.env.STARMEM_SETUP_TOKEN)) throw new AppError("invalid_setup_token", 401);
    } else if (process.env.NODE_ENV === "production") throw new AppError("setup_required", 403);
    const body = await json(c, accountSchema.extend({ team: nameSchema }));
    const userId = crypto.randomUUID();
    await db.transaction(async tx => {
      if ((await tx.query("SELECT id FROM teams LIMIT 1")).length) throw new AppError("already_initialized", 409);
      await tx.query("INSERT INTO teams VALUES ('default',$1,$2)", [body.team, Date.now()]);
      await tx.query("INSERT INTO users(id,team_id,email,name,password_hash,role,created_at) VALUES ($1,'default',$2,$3,$4,'admin',$5)",
        [userId, body.email, body.name, hashPassword(body.password), Date.now()]);
    });
    await createSession(c, db, userId);
    return c.json({ ok: true }, 201);
  });
  app.post("/api/auth/login", async c => {
    const body = await json(c, z.object({ email: z.string().max(200), password: z.string().max(128) }));
    const [user] = await db.query("SELECT id,password_hash FROM users WHERE lower(email)=$1 AND NOT disabled AND deleted_at IS NULL", [body.email.toLowerCase()]);
    if (!verifyPassword(body.password, user?.password_hash || "" ) || !user) throw new AppError("invalid_credentials", 401);
    await createSession(c, db, user.id);
    return c.json({ ok: true });
  });
  app.post("/api/auth/logout", async c => {
    const user = await authenticate(c, db, true);
    await logout(c, db);
    notifyAccess(user.id);
    return c.json({ ok: true });
  });
  app.get("/api/me", async c => c.json({ user: await authenticate(c, db, true) }));
  app.patch("/api/me", async c => {
    const user = await authenticate(c, db, true);
    const body = await json(c, z.object({ locale: z.enum(["zh-CN", "en-US"]) }));
    await db.query("UPDATE users SET locale=$1 WHERE id=$2", [body.locale, user.id]);
    return c.json({ ok: true });
  });
  app.get("/api/projects", async c => {
    const user = await authenticate(c, db, true);
    const projects = await db.query(`SELECT p.*,pm.role AS member_role,pm.joined_at,
      GREATEST(p.created_at, COALESCE((SELECT max(a.created_at) FROM audit a WHERE a.project_id=p.id), p.created_at)) AS updated_at,
      (SELECT count(*)::int FROM memories m WHERE m.project_id=p.id) AS memory_count,
      (SELECT count(*)::int FROM project_members m WHERE m.project_id=p.id) AS member_count,
      (SELECT count(*)::int FROM repositories r WHERE r.project_id=p.id) AS repo_count
      FROM projects p JOIN project_members pm ON pm.project_id=p.id WHERE pm.user_id=$1 AND p.team_id=$2 ORDER BY p.created_at`, [user.id, user.team_id]);
    return c.json({ projects });
  });
  app.post("/api/projects", async c => {
    const user = await authenticate(c, db, true);
    requireAdmin(user);
    const body = await json(c, z.object({ name: nameSchema, description: z.string().max(1000).default("") }));
    const id = crypto.randomUUID();
    await db.transaction(async tx => {
      await tx.query("INSERT INTO projects(id,team_id,name,description,created_at) VALUES ($1,$2,$3,$4,$5)", [id, user.team_id, body.name, body.description, Date.now()]);
      await tx.query("INSERT INTO project_members VALUES ($1,$2,'admin',$3)", [id, user.id, Date.now()]);
      await audit(tx, user, id, id, "project_created");
    });
    notifyAccess(user.id);
    return c.json({ id }, 201);
  });
  app.patch("/api/projects/:id", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    await requireProject(db, user, id, true);
    const body = await json(c, z.object({ name: nameSchema, description: z.string().max(1000), policy_prompt: z.string().max(4000) }));
    if (privacyReason(body.policy_prompt)) throw new AppError("sensitive_content");
    await db.query(`UPDATE projects SET name=$1,description=$2,policy_version=policy_version+
      CASE WHEN policy_prompt<>$3 THEN 1 ELSE 0 END,policy_prompt=$3 WHERE id=$4`, [body.name, body.description, body.policy_prompt, id]);
    await audit(db, user, id, id, "project_updated");
    return c.json({ ok: true });
  });
  app.get("/api/users", async c => {
    const user = await authenticate(c, db, true);
    requireAdmin(user);
    return c.json({ users: await db.query("SELECT id,email,name,role,disabled,created_at FROM users WHERE team_id=$1 AND deleted_at IS NULL ORDER BY created_at", [user.team_id]) });
  });
  app.get("/api/users/:id", async c => {
    const user = await authenticate(c, db, true);
    requireAdmin(user);
    const [account] = await db.query("SELECT id,email,name,role,disabled,created_at FROM users WHERE id=$1 AND team_id=$2 AND deleted_at IS NULL",
      [inputId(c.req.param("id")), user.team_id]);
    if (!account) throw new AppError("not_found", 404);
    return c.json({ user: account });
  });
  app.post("/api/users", async c => {
    const user = await authenticate(c, db, true);
    requireAdmin(user);
    const body = await json(c, accountSchema.extend({ role: z.enum(["admin", "member"]).default("member") }));
    const id = crypto.randomUUID();
    await db.query("INSERT INTO users(id,team_id,email,name,password_hash,role,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [id, user.team_id, body.email, body.name, hashPassword(body.password), body.role, Date.now()]);
    await audit(db, user, null, id, "user_created");
    return c.json({ id }, 201);
  });
  app.patch("/api/users/:id", async c => {
    const user = await authenticate(c, db, true);
    requireAdmin(user);
    const id = inputId(c.req.param("id"));
    const body = await json(c, accountSchema.extend({ role: z.enum(["admin", "member"]), disabled: z.boolean() }).partial().strict()
      .refine(value => Object.keys(value).length > 0));
    if (id === user.id && (body.disabled === true || body.role === "member")) throw new AppError("forbidden", 403);
    await db.transaction(async tx => {
      const changed = await tx.query(`UPDATE users SET name=COALESCE($1,name),email=COALESCE($2,email),
        role=COALESCE($3,role),disabled=COALESCE($4,disabled),password_hash=COALESCE($5,password_hash)
        WHERE id=$6 AND team_id=$7 AND deleted_at IS NULL RETURNING id`,
        [body.name ?? null, body.email ?? null, body.role ?? null, body.disabled ?? null,
          body.password ? hashPassword(body.password) : null, id, user.team_id]);
      if (!changed.length) throw new AppError("not_found", 404);
      if (body.password || body.disabled === true) {
        await tx.query("DELETE FROM sessions WHERE user_id=$1", [id]);
        await tx.query("UPDATE devices SET revoked_at=$1 WHERE user_id=$2 AND revoked_at IS NULL", [Date.now(), id]);
      }
      await audit(tx, user, null, id, body.password ? "user_password_reset" : body.disabled !== undefined ? body.disabled ? "user_disabled" : "user_enabled" : "user_updated");
    });
    notifyAccess(id);
    return c.json({ ok: true });
  });
  app.delete("/api/users/:id", async c => {
    const user = await authenticate(c, db, true);
    requireAdmin(user);
    const id = inputId(c.req.param("id"));
    if (id === user.id) throw new AppError("forbidden", 403);
    await db.transaction(async tx => {
      const changed = await tx.query(`UPDATE users SET deleted_at=$1,disabled=TRUE,password_hash='',email=$2
        WHERE id=$3 AND team_id=$4 AND deleted_at IS NULL RETURNING id`,
        [Date.now(), `deleted-${id}@starmem.invalid`, id, user.team_id]);
      if (!changed.length) throw new AppError("not_found", 404);
      await tx.query("DELETE FROM sessions WHERE user_id=$1", [id]);
      await tx.query("DELETE FROM project_members WHERE user_id=$1", [id]);
      await tx.query("UPDATE devices SET revoked_at=$1 WHERE user_id=$2 AND revoked_at IS NULL", [Date.now(), id]);
      await audit(tx, user, null, id, "user_deleted");
    });
    notifyAccess(id);
    return c.json({ ok: true });
  });
  app.get("/api/projects/:id/members", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    await requireProject(db, user, id);
    return c.json({ members: await db.query(`SELECT u.id,u.name,u.email,u.disabled,pm.role,pm.joined_at FROM project_members pm
      JOIN users u ON u.id=pm.user_id WHERE pm.project_id=$1 ORDER BY pm.joined_at`, [id]) });
  });
  app.post("/api/projects/:id/members", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    await requireProject(db, user, id, true);
    const body = await json(c, z.object({ user_id: z.uuid(), role: z.enum(["admin", "member"]).default("member") }));
    if (body.user_id === user.id && body.role !== "admin") throw new AppError("forbidden", 403);
    const [member] = await db.query("SELECT id FROM users WHERE id=$1 AND team_id=$2 AND NOT disabled AND deleted_at IS NULL", [body.user_id, user.team_id]);
    if (!member) throw new AppError("not_found", 404);
    await db.query("INSERT INTO project_members VALUES ($1,$2,$3,$4) ON CONFLICT(project_id,user_id) DO UPDATE SET role=EXCLUDED.role", [id, body.user_id, body.role, Date.now()]);
    await audit(db, user, id, body.user_id, "member_added");
    notifyAccess(body.user_id);
    return c.json({ ok: true });
  });
  app.delete("/api/projects/:id/members/:userId", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    await requireProject(db, user, id, true);
    const memberId = inputId(c.req.param("userId"));
    if (memberId === user.id) throw new AppError("forbidden", 403);
    await db.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [id, memberId]);
    await audit(db, user, id, memberId, "member_removed");
    notifyAccess(memberId);
    return c.json({ ok: true });
  });
  app.get("/api/projects/:id/repos", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    await requireProject(db, user, id);
    const repos = await db.query<{ repo: string; proxy_url: string }>("SELECT repo,proxy_url FROM repositories WHERE project_id=$1 ORDER BY repo", [id]);
    return c.json({ repos: repos.map(repo => ({ ...repo, proxy_configured: !!repo.proxy_url })) });
  });
  app.post("/api/projects/:id/repos", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    await requireProject(db, user, id, true);
    const body = await json(c, repositorySchema);
    const repo = normalizeRepo(body.repo);
    if (!repo) throw new AppError("invalid_input");
    if ((body.proxy_username || body.proxy_password) && !body.proxy_url) throw new AppError("invalid_input");
    await db.query("INSERT INTO repositories(repo,project_id,proxy_url,proxy_credentials) VALUES ($1,$2,$3,$4)",
      [repo, id, body.proxy_url, encryptProxyCredentials({ username: body.proxy_username, password: body.proxy_password })]);
    await audit(db, user, id, repo, "repo_added");
    return c.json({ repo }, 201);
  });
  app.put("/api/projects/:id/repos/proxy", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    await requireProject(db, user, id, true);
    const body = await json(c, repositorySchema.extend({ clear_proxy_credentials: z.boolean().default(false) }));
    const repo = normalizeRepo(body.repo);
    if (!repo || ((body.proxy_username || body.proxy_password) && !body.proxy_url) ||
      (body.clear_proxy_credentials && (body.proxy_username || body.proxy_password))) throw new AppError("invalid_input");
    const [current] = await db.query<{ repo: string; proxy_url: string; proxy_credentials: string }>(
      "SELECT repo,proxy_url,proxy_credentials FROM repositories WHERE project_id=$1 AND repo=$2", [id, repo]);
    if (!current) throw new AppError("not_found", 404);
    const previous = body.clear_proxy_credentials || !body.proxy_url
      ? { username: "", password: "" }
      : decryptProxyCredentials(current.proxy_credentials);
    const credentials = body.proxy_username || body.proxy_password
      ? { username: body.proxy_username || previous.username, password: body.proxy_password || previous.password }
      : previous;
    await db.query("UPDATE repositories SET proxy_url=$1,proxy_credentials=$2 WHERE project_id=$3 AND repo=$4",
      [body.proxy_url, encryptProxyCredentials(credentials), id, repo]);
    await audit(db, user, id, repo, "repo_proxy_updated");
    return c.json({ repo, proxy_url: body.proxy_url, proxy_configured: !!body.proxy_url });
  });
  app.delete("/api/projects/:id/repos", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    await requireProject(db, user, id, true);
    const body = await json(c, z.object({ repo: z.string().max(500) }));
    await db.query("DELETE FROM repositories WHERE project_id=$1 AND repo=$2", [id, body.repo]);
    await audit(db, user, id, body.repo, "repo_removed");
    return c.json({ ok: true });
  });
  app.get("/api/devices", async c => {
    const user = await authenticate(c, db, true);
    return c.json({ devices: await db.query(`SELECT d.id,d.name,d.key_suffix,d.created_at,d.revoked_at,u.name AS user_name
      FROM devices d JOIN users u ON u.id=d.user_id WHERE u.team_id=$1 AND ($2='admin' OR d.user_id=$3) ORDER BY d.created_at DESC`, [user.team_id, user.role, user.id]) });
  });
  app.post("/api/devices", async c => {
    const user = await authenticate(c, db, true);
    const body = await json(c, z.object({ name: nameSchema }));
    const key = `starmem_${opaqueToken()}`;
    const id = crypto.randomUUID();
    await db.query("INSERT INTO devices(id,user_id,name,key_hash,key_suffix,created_at) VALUES ($1,$2,$3,$4,$5,$6)", [id, user.id, body.name, hash(key), key.slice(-4), Date.now()]);
    await audit(db, user, null, id, "device_created");
    return c.json({ id, key }, 201);
  });
  app.post("/api/devices/:id/revoke", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    const [device] = await db.query(`SELECT d.id FROM devices d JOIN users u ON u.id=d.user_id
      WHERE d.id=$1 AND u.team_id=$2 AND ($3='admin' OR d.user_id=$4)`, [id, user.team_id, user.role, user.id]);
    if (!device) throw new AppError("forbidden", 403);
    await db.query("UPDATE devices SET revoked_at=$1 WHERE id=$2", [Date.now(), id]);
    await audit(db, user, null, id, "device_revoked");
    return c.json({ ok: true });
  });
  app.get("/api/projects/:id/memories", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    await requireProject(db, user, id);
    const repo = c.req.query("repo") || "";
    const query = memoryQuerySchema.parse(c.req.query());
    return c.json(await searchProject(db, id, query.q, repo, query.offset, query.limit, query, user.id));
  });
  app.get("/api/memories/:id/sources", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    const [memory] = await db.query("SELECT project_id FROM memories WHERE id=$1", [id]);
    if (!memory) throw new AppError("not_found", 404);
    await requireProject(db, user, memory.project_id);
    return c.json({ sources: await db.query(
      "SELECT id,kind,locator,title,url,created_at FROM memory_sources WHERE memory_id=$1 ORDER BY created_at", [id]) });
  });
  app.get("/api/projects/:id/conflicts", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    await requireProject(db, user, id);
    const conflicts = await db.query(`SELECT c.*,a.content AS memory_a_content,b.content AS memory_b_content,
      a.repo,a.branch,a.commit_sha,b.branch AS memory_b_branch,b.commit_sha AS memory_b_commit
      FROM memory_conflicts c JOIN memories a ON a.id=c.memory_a JOIN memories b ON b.id=c.memory_b
      WHERE c.project_id=$1 ORDER BY c.created_at DESC LIMIT 100`, [id]);
    return c.json({ conflicts: conflicts.map(row => ({
      ...row, memory_a: { id: row.memory_a, ...row.memory_a_content, branch: row.branch, commit: row.commit_sha },
      memory_b: { id: row.memory_b, ...row.memory_b_content, branch: row.memory_b_branch, commit: row.memory_b_commit },
    })) });
  });
  app.patch("/api/conflicts/:id", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    const body = await json(c, z.object({ status: z.enum(["open", "confirmed", "resolved", "ignored"]) }).strict());
    const [conflict] = await db.query("SELECT project_id FROM memory_conflicts WHERE id=$1", [id]);
    if (!conflict) throw new AppError("not_found", 404);
    await requireProject(db, user, conflict.project_id, true);
    await db.query("UPDATE memory_conflicts SET status=$1,resolved_at=$2 WHERE id=$3",
      [body.status, ["resolved", "ignored"].includes(body.status) ? Date.now() : null, id]);
    await audit(db, user, conflict.project_id, id, "conflict_updated", body.status);
    return c.json({ ok: true });
  });
  app.get("/api/projects/:id/work-items", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    await requireProject(db, user, id);
    return c.json({ work_items: await db.query(
      "SELECT * FROM work_items WHERE project_id=$1 ORDER BY CASE priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,updated_at DESC", [id]) });
  });
  app.post("/api/projects/:id/work-items", async c => {
    const user = await authenticate(c, db, true);
    const projectId = inputId(c.req.param("id"));
    await requireProject(db, user, projectId);
    const body = await json(c, z.object({
      kind: z.enum(["task", "risk"]), title: nameSchema, description: z.string().max(4000).default(""),
      status: z.enum(["open", "in_progress", "done", "wont_do"]).default("open"),
      priority: z.enum(["low", "medium", "high", "critical"]).default("medium"),
      owner: z.string().max(120).default(""), due_date: z.string().max(40).default(""),
      repo: z.string().max(500).default(""), memory_id: z.uuid().nullable().default(null),
      source_url: z.url().max(1000).or(z.literal("")).default(""),
    }).strict());
    if (body.repo && !(await db.query("SELECT repo FROM repositories WHERE project_id=$1 AND repo=$2", [projectId, body.repo])).length) {
      throw new AppError("invalid_input");
    }
    if (body.memory_id && !(await db.query("SELECT id FROM memories WHERE id=$1 AND project_id=$2", [body.memory_id, projectId])).length) {
      throw new AppError("invalid_input");
    }
    const id = crypto.randomUUID(), now = Date.now();
    await db.query(`INSERT INTO work_items(id,project_id,kind,title,description,status,priority,owner,due_date,repo,memory_id,source_url,created_by,created_at,updated_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14)`,
      [id, projectId, body.kind, body.title, body.description, body.status, body.priority, body.owner, body.due_date, body.repo, body.memory_id, body.source_url, user.id, now]);
    await audit(db, user, projectId, id, "work_item_created", body.kind);
    return c.json({ id }, 201);
  });
  app.patch("/api/work-items/:id", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    const body = await json(c, z.object({
      title: nameSchema, description: z.string().max(4000), status: z.enum(["open", "in_progress", "done", "wont_do"]),
      priority: z.enum(["low", "medium", "high", "critical"]), owner: z.string().max(120),
      due_date: z.string().max(40), source_url: z.url().max(1000).or(z.literal("")),
    }).strict());
    const [item] = await db.query("SELECT project_id FROM work_items WHERE id=$1", [id]);
    if (!item) throw new AppError("not_found", 404);
    await requireProject(db, user, item.project_id);
    await db.query(`UPDATE work_items SET title=$1,description=$2,status=$3,priority=$4,owner=$5,due_date=$6,source_url=$7,updated_at=$8 WHERE id=$9`,
      [body.title, body.description, body.status, body.priority, body.owner, body.due_date, body.source_url, Date.now(), id]);
    await audit(db, user, item.project_id, id, "work_item_updated", body.status);
    return c.json({ ok: true });
  });
  app.delete("/api/work-items/:id", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    const [item] = await db.query("SELECT project_id FROM work_items WHERE id=$1", [id]);
    if (!item) throw new AppError("not_found", 404);
    await requireProject(db, user, item.project_id, true);
    await db.query("DELETE FROM work_items WHERE id=$1", [id]);
    await audit(db, user, item.project_id, id, "work_item_deleted");
    return c.json({ ok: true });
  });
  app.get("/api/projects/:id/integrations", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    await requireProject(db, user, id);
    const repos = await db.query<{ repo: string; proxy_url: string }>("SELECT repo,proxy_url FROM repositories WHERE project_id=$1 ORDER BY repo", [id]);
    return c.json({ integrations: repos.map(repo => gitIntegration(repo.repo, repo)) });
  });
  app.post("/api/projects/:id/integrations/commit", async c => {
    const user = await authenticate(c, db, true);
    const projectId = inputId(c.req.param("id"));
    await requireProject(db, user, projectId);
    const body = await json(c, z.object({ repo: z.string().max(500), commit: z.string().max(128), memory_id: z.uuid().optional() }).strict());
    const [repository] = await db.query<{ repo: string; proxy_url: string; proxy_credentials: string }>(
      "SELECT repo,proxy_url,proxy_credentials FROM repositories WHERE project_id=$1 AND repo=$2", [projectId, body.repo]);
    if (!repository) throw new AppError("forbidden", 403);
    const result = await fetchCommit(body.repo, body.commit, repository);
    if (body.memory_id) {
      const [memory] = await db.query("SELECT id FROM memories WHERE id=$1 AND project_id=$2", [body.memory_id, projectId]);
      if (!memory) throw new AppError("invalid_input");
      await addMemorySources(db, body.memory_id, body.repo, body.commit, []);
    }
    return c.json(result);
  });
  app.post("/api/memories/:id/retract", async c => {
    const user = await authenticate(c, db, true);
    await retractMemory(db, user, inputId(c.req.param("id")));
    return c.json({ ok: true });
  });
  app.put("/api/memories/:id/review", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    const body = await json(c, memoryReviewSchema);
    if (privacyReason(body)) throw new AppError("sensitive_content");
    await db.transaction(async tx => {
      const [memory] = await tx.query("SELECT * FROM memories WHERE id=$1 FOR UPDATE", [id]);
      if (!memory) throw new AppError("not_found", 404);
      const project = await requireProject(tx, user, memory.project_id);
      if (memory.user_id !== user.id && project.member_role !== "admin") throw new AppError("forbidden", 403);
      if (body.superseded_by) {
        const [replacement] = await tx.query(`SELECT m.id FROM memories m LEFT JOIN memory_reviews r ON r.memory_id=m.id
          WHERE m.id=$1 AND m.project_id=$2 AND m.id<>$3 AND COALESCE(r.content->>'validity','active')='active'`,
          [body.superseded_by, memory.project_id, id]);
        if (!replacement) throw new AppError("invalid_input");
      }
      const now = Date.now();
      const review = { ...body, reviewed_at: now, verified_at: body.evidence === "verified" ? now : null };
      await tx.query(`INSERT INTO memory_reviews VALUES ($1,$2,$3)
        ON CONFLICT(memory_id) DO UPDATE SET content=EXCLUDED.content,reviewer_id=EXCLUDED.reviewer_id`, [id, JSON.stringify(review), user.id]);
      await tx.query("INSERT INTO memory_review_history(id,memory_id,content,reviewer_id,created_at) VALUES ($1,$2,$3,$4,$5)",
        [crypto.randomUUID(), id, JSON.stringify(review), user.id, now]);
      await audit(tx, user, memory.project_id, id, "memory_reviewed");
    });
    return c.json({ ok: true });
  });
  app.get("/api/memories/:id/activity", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    const [memory] = await db.query(`SELECT m.*,r.content AS review FROM memories m
      LEFT JOIN memory_reviews r ON r.memory_id=m.id WHERE m.id=$1`, [id]);
    if (!memory) throw new AppError("not_found", 404);
    await requireProject(db, user, memory.project_id);
    const history = await db.query("SELECT id,content,created_at FROM memory_review_history WHERE memory_id=$1 ORDER BY sequence", [id]);
    const related = await db.query(`SELECT m.id,m.content->>'title' AS title,r.content AS review
      FROM memories m LEFT JOIN memory_reviews r ON r.memory_id=m.id
      WHERE m.project_id=$1 AND (r.content->>'superseded_by'=$2 OR m.id=(
        SELECT content->>'superseded_by' FROM memory_reviews WHERE memory_id=$2))
      ORDER BY m.created_at,m.id`, [memory.project_id, id]);
    const sources = await loadSources(db, [id]);
    return c.json({ memory: { ...memory.content, id, repo: memory.repo, branch: memory.branch, commit: memory.commit_sha,
      agent: memory.agent, user_id: memory.user_id, created_at: Number(memory.created_at), review: memory.review || defaultReview, sources: sources.get(id) || [] },
      activity: history.map(row => ({
        id: row.id, kind: "review", status: "completed", reason: "", created_at: Number(row.created_at), review: row.content,
      })), evolution: {
      replacement: related.find(row => row.id === memory.review?.superseded_by) || null,
      predecessors: related.filter(row => row.review?.superseded_by === id).map(row => ({ ...row, review: row.review || defaultReview })),
    } });
  });
  app.get("/api/projects/:id/handoff", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    await requireProject(db, user, id);
    return c.json({ brief: buildBrief(await rankedProject(db, id, recallContextSchema.parse({})), true), trust: "reference_only" });
  });
  app.get("/api/projects/:id/audit", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    await requireProject(db, user, id, true);
    return c.json({ audit: await db.query(`SELECT a.*,u.name AS actor_name FROM audit a JOIN users u ON u.id=a.actor_id
      WHERE a.project_id=$1 ORDER BY a.created_at DESC LIMIT 100`, [id]) });
  });
  app.get("/v1/team/projects/resolve", async c => {
    const user = await authenticate(c, db);
    if (!user.device_id) throw new AppError("forbidden", 403);
    const repo = normalizeRepo(c.req.query("repo") || "");
    const project = repo ? await resolveProject(db, user, repo) : null;
    return c.json({ project });
  });
  app.get("/v1/team/status", async c => {
    const user = await authenticate(c, db);
    if (!user.device_id) throw new AppError("forbidden", 403);
    return c.json({ user: { id: user.id, name: user.name, locale: user.locale }, device_id: user.device_id });
  });
  app.patch("/v1/team/preferences", async c => {
    const user = await authenticate(c, db);
    if (!user.device_id) throw new AppError("forbidden", 403);
    const body = await json(c, z.object({ locale: z.enum(["zh-CN", "en-US"]) }).strict());
    await db.query("UPDATE users SET locale=$1 WHERE id=$2", [body.locale, user.id]);
    return c.json({ ok: true });
  });
  const receiveMemories = async (c: Context, manual = false) => {
    let user = await authenticate(c, db, manual);
    const body = manual
      ? await json(c, z.object({ project_id: z.uuid(), device_id: z.uuid(), memories: z.array(manualSharedMemorySchema).length(1) }).strict())
      : await json(c, z.object({ memories: z.array(sharedMemorySchema).min(1).max(30) }).strict());
    if ("device_id" in body) {
      const [device] = await db.query("SELECT id,created_at,revoked_at FROM devices WHERE id=$1 AND user_id=$2", [body.device_id, user.id]);
      if (!device) throw new AppError("unauthorized", 401);
      // A fresh browser login can reconcile an earlier uncertain submission from its revoked device.
      if (device.revoked_at && !(await db.query(`SELECT id FROM memories WHERE device_id=$1 AND client_memory_id=$2
        UNION ALL SELECT memory_id AS id FROM retractions WHERE device_id=$1 AND client_memory_id=$2`,
        [device.id, body.memories[0].client_memory_id])).length) throw new AppError("unauthorized", 401);
      user = { ...user, device_id: device.id, device_created_at: Number(device.created_at) };
    }
    if (!user.device_id) throw new AppError("forbidden", 403);
    const results = await db.transaction(async tx => {
      const results: { client_memory_id: string; id: string; status: string }[] = [];
      for (const memory of body.memories) {
        const repo = normalizeRepo(memory.repo);
        const project = repo ? await resolveProject(tx, user, repo) : null;
        if (!repo || !project) throw new AppError("forbidden", 403);
        if ("project_id" in body && body.project_id !== project.id) throw new AppError("forbidden", 403);
        if ((!manual && memory.created_at < Math.max(Number(project.joined_at), Number(user.device_created_at)))
          || memory.created_at > Date.now() + 60000) throw new AppError("historical_memory");
        if (memory.policy_version !== project.policy_version && (!manual || !(await tx.query(
          `SELECT id FROM memories WHERE device_id=$1 AND client_memory_id=$2
           UNION ALL SELECT memory_id AS id FROM retractions WHERE device_id=$1 AND client_memory_id=$2`,
          [user.device_id, memory.client_memory_id])).length)) throw new AppError("invalid_policy", 409);
        if (privacyReason(memory) || memory.files.some(f => !safeFile(f))) throw new AppError("sensitive_content");
        const [tombstone] = await tx.query("SELECT memory_id FROM retractions WHERE device_id=$1 AND client_memory_id=$2", [user.device_id, memory.client_memory_id]);
        if (tombstone) {
          results.push({ client_memory_id: memory.client_memory_id, id: tombstone.memory_id, status: "retracted" });
          continue;
        }
        const content = memoryContentSchema.parse(Object.fromEntries(Object.keys(memoryContentSchema.shape).map(key => [key, (memory as any)[key]])));
        const id = crypto.randomUUID();
        const inserted = await tx.query(`INSERT INTO memories
          (id,project_id,user_id,device_id,client_memory_id,repo,branch,commit_sha,agent,content,policy_version,created_at,uploaded_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT(device_id,client_memory_id) DO NOTHING RETURNING id`,
          [id, project.id, user.id, user.device_id, memory.client_memory_id, repo, memory.branch, memory.commit, memory.agent, JSON.stringify(content), memory.policy_version, memory.created_at, Date.now()]);
        const [existing] = inserted.length ? inserted : await tx.query("SELECT id,project_id,repo,content FROM memories WHERE device_id=$1 AND client_memory_id=$2", [user.device_id, memory.client_memory_id]);
        if (manual && !inserted.length && (existing.project_id !== project.id || existing.repo !== repo
          || JSON.stringify(memoryContentSchema.parse(existing.content)) !== JSON.stringify(content))) throw new AppError("conflict", 409);
        if (inserted.length) {
          await addMemorySources(tx, id, repo, memory.commit, memory.files);
          await detectConflicts(tx, project.id, id, content, repo, user);
          await audit(tx, user, project.id, id, manual ? "memory_manually_shared" : "memory_shared");
        }
        results.push({ client_memory_id: memory.client_memory_id, id: existing.id, status: inserted.length ? "uploaded" : "duplicate" });
      }
      return results;
    });
    return c.json({ results });
  };
  app.post("/v1/team/memories/batch", c => receiveMemories(c));
  app.post("/api/memories/manual", c => receiveMemories(c, true));
  app.post("/v1/team/memories/:id/retract", async c => {
    const user = await authenticate(c, db);
    if (!user.device_id) throw new AppError("forbidden", 403);
    await retractMemory(db, user, inputId(c.req.param("id")));
    return c.json({ ok: true });
  });
  app.get("/v1/team/retractions", async c => {
    const user = await authenticate(c, db);
    if (!user.device_id) throw new AppError("forbidden", 403);
    return c.json({ retractions: await db.query("SELECT memory_id,client_memory_id,created_at FROM retractions WHERE device_id=$1", [user.device_id]) });
  });
  for (const action of ["search", "brief", "handoff"] as const) {
    app.post(`/v1/team/${action}`, async c => {
      const user = await authenticate(c, db);
      if (!user.device_id) throw new AppError("forbidden", 403);
      const body = await json(c, recallContextSchema.extend({ repo: z.string().max(500) }).strict());
      if (body.files.some(f => !safeFile(f))) throw new AppError("invalid_input");
      return c.json(await recall(db, user, body.repo, body.q, action, body));
    });
  }
  mountMcp(app, db);
  mountUi(app);
  return app;
}

async function audit(db: Sql, user: Identity, projectId: string | null, target: string, action: string, reason = action) {
  await db.query("INSERT INTO audit VALUES ($1,$2,$3,$4,$5,$6,$7)", [crypto.randomUUID(), projectId, user.id, target, action, reason, Date.now()]);
}

export async function resolveProject(db: Sql, user: Identity, repo: string): Promise<ProjectPolicy | null> {
  const [project] = await db.query<ProjectPolicy>(`SELECT p.id,p.name,p.description,p.policy_version,p.policy_prompt,pm.joined_at
    FROM repositories r JOIN projects p ON p.id=r.project_id JOIN project_members pm ON pm.project_id=p.id
    WHERE r.repo=$1 AND pm.user_id=$2 AND p.team_id=$3`, [repo, user.id, user.team_id]);
  if (!project) return null;
  const repos = await db.query("SELECT repo FROM repositories WHERE project_id=$1", [project.id]);
  return { ...project, joined_at: Number(project.joined_at), repos: repos.map(r => r.repo) };
}

export async function searchProject(db: Sql, id: string, q = "", repo = "", offset = 0, limit = 50,
  options: Partial<MemoryQuery> = {}, userId = "") {
  const query = memoryQuerySchema.parse(options);
  const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const condition = `m.project_id=$1 AND ($2='' OR m.content::text ILIKE $3 ESCAPE '\\') AND ($4='' OR m.repo=$4)
    AND ($5='' OR m.content->>'type'=$5)
    AND ($6='' OR COALESCE(r.content->>'validity','active')=$6)
    AND ($7<>'review' OR COALESCE(r.content->>'validity','active')='needs_review')
    AND ($7<>'mine' OR m.user_id=$8)
    AND ($7<>'recent' OR m.created_at>=$9)`;
  const params = [id, q, pattern, repo, query.type, query.validity, query.tab, userId, Date.now() - 7 * 86400000];
  const [count] = await db.query(`SELECT count(*)::int AS total FROM memories m
    LEFT JOIN memory_reviews r ON r.memory_id=m.id WHERE ${condition}`, params);
  const order = query.sort === "updated" ? "COALESCE((r.content->>'reviewed_at')::bigint,m.created_at) DESC"
    : `m.created_at ${query.sort === "oldest" ? "ASC" : "DESC"}`;
  const rows = await db.query(`SELECT m.id,m.content,m.repo,m.branch,m.commit_sha,m.agent,m.user_id,m.created_at,r.content AS review,
    m.uploaded_at,u.name AS author,d.name AS device FROM memories m JOIN users u ON u.id=m.user_id
    JOIN devices d ON d.id=m.device_id LEFT JOIN memory_reviews r ON r.memory_id=m.id
    WHERE ${condition} ORDER BY ${order},m.id LIMIT $10 OFFSET $11`, [...params, limit, offset]);
  const sources = await loadSources(db, rows.map(row => row.id));
  return { total: count.total, memories: rows.map(r => ({ ...r.content, ...Object.fromEntries(Object.entries(r).filter(([key]) => key !== "content")), review: r.review || defaultReview, sources: sources.get(r.id) || [], created_at: Number(r.created_at), uploaded_at: Number(r.uploaded_at) })) };
}

async function rankedProject(db: Sql, id: string, context: RecallContext) {
  const rows = await db.query(`SELECT m.id,m.content,m.repo,m.branch,m.commit_sha,m.agent,m.created_at,r.content AS review,u.name AS author
    FROM memories m JOIN users u ON u.id=m.user_id LEFT JOIN memory_reviews r ON r.memory_id=m.id
    WHERE m.project_id=$1 AND COALESCE(r.content->>'validity','active')='active'`, [id]);
  const sources = await loadSources(db, rows.map(row => row.id));
  return rankReferences(rows.map(r => ({ ...r.content, id: r.id, repo: r.repo, branch: r.branch, commit_sha: r.commit_sha,
    agent: r.agent, created_at: Number(r.created_at), review: r.review || defaultReview, sources: sources.get(r.id) || [], author: r.author, source: "team" as const })), context);
}

export async function recall(db: Sql, user: Identity, rawRepo: string, q: string, action: "search" | "brief" | "handoff", input = {}) {
  const repo = normalizeRepo(rawRepo);
  const project = repo ? await resolveProject(db, user, repo) : null;
  if (!project) throw new AppError("forbidden", 403);
  const context = recallContextSchema.parse({ ...input, q });
  const memories = await rankedProject(db, project.id, context);
  if (action === "search") return { total: memories.length, memories: memories.slice(0, 30), project: project.name, trust: "reference_only" };
  return { project: project.name, brief: buildBrief(memories, action === "handoff"), trust: "reference_only" };
}

export async function retractMemory(db: Sql, user: Identity, id: string) {
  await db.transaction(async tx => {
    const [memory] = await tx.query("SELECT * FROM memories WHERE id=$1 FOR UPDATE", [id]);
    if (!memory) {
      const [old] = await tx.query("SELECT project_id FROM retractions WHERE memory_id=$1", [id]);
      if (old) { await requireProject(tx, user, old.project_id); return; }
      throw new AppError("not_found", 404);
    }
    const project = await requireProject(tx, user, memory.project_id);
    if (memory.user_id !== user.id && project.member_role !== "admin") throw new AppError("forbidden", 403);
    const reason = memory.user_id === user.id ? "author_retracted" : "admin_deleted";
    await tx.query("INSERT INTO retractions VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING",
      [id, memory.project_id, memory.device_id, memory.client_memory_id, user.id, reason, Date.now()]);
    await tx.query("DELETE FROM memories WHERE id=$1", [id]);
    await audit(tx, user, memory.project_id, id, "memory_retracted", reason);
  });
}
