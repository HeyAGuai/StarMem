import { Hono } from "hono";
import { z, ZodError } from "zod";
import { authenticate, createSession, hash, hashPassword, logout, opaqueToken, requireAdmin, requireProject, verifyPassword, type Identity } from "./auth.ts";
import type { Sql } from "./db.ts";
import { AppError, errorMessage } from "../shared/errors.ts";
import { normalizeRepo } from "../shared/repo.ts";
import { privacyReason, safeFile } from "../shared/privacy.ts";
import { defaultReview, memoryContentSchema, memoryReviewSchema, recallContextSchema, sharedMemorySchema, type ProjectPolicy, type RecallContext } from "../shared/types.ts";
import { buildBrief, rankReferences } from "../shared/recall.ts";
import { mountMcp } from "./mcp.ts";
import { mountUi, securityHeaders } from "../web.ts";
import { publicOrigin } from "./origin.ts";

const accountSchema = z.object({ email: z.email().max(200).transform(v => v.toLowerCase()), name: z.string().min(1).max(80), password: z.string().min(12).max(128) });
const idSchema = z.uuid();
const nameSchema = z.string().trim().min(1).max(100);
const json = async <T>(c: any, schema: z.ZodType<T>): Promise<T> => {
  try { return schema.parse(await c.req.json()); } catch { throw new AppError("invalid_input"); }
};
const inputId = (v: string) => idSchema.parse(v);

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
    const [user] = await db.query("SELECT id,password_hash FROM users WHERE lower(email)=$1 AND NOT disabled", [body.email.toLowerCase()]);
    if (!verifyPassword(body.password, user?.password_hash || "" ) || !user) throw new AppError("invalid_credentials", 401);
    await createSession(c, db, user.id);
    return c.json({ ok: true });
  });
  app.post("/api/auth/logout", async c => {
    await authenticate(c, db, true);
    await logout(c, db);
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
    return c.json({ users: await db.query("SELECT id,email,name,role,disabled,created_at FROM users WHERE team_id=$1 ORDER BY created_at", [user.team_id]) });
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
    const body = await json(c, z.object({ disabled: z.boolean() }));
    if (id === user.id) throw new AppError("forbidden", 403);
    const changed = await db.query("UPDATE users SET disabled=$1 WHERE id=$2 AND team_id=$3 RETURNING id", [body.disabled, id, user.team_id]);
    if (!changed.length) throw new AppError("not_found", 404);
    await audit(db, user, null, id, body.disabled ? "user_disabled" : "user_enabled");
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
    const [member] = await db.query("SELECT id FROM users WHERE id=$1 AND team_id=$2 AND NOT disabled", [body.user_id, user.team_id]);
    if (!member) throw new AppError("not_found", 404);
    await db.query("INSERT INTO project_members VALUES ($1,$2,$3,$4) ON CONFLICT(project_id,user_id) DO UPDATE SET role=EXCLUDED.role", [id, body.user_id, body.role, Date.now()]);
    await audit(db, user, id, body.user_id, "member_added");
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
    return c.json({ ok: true });
  });
  app.get("/api/projects/:id/repos", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    await requireProject(db, user, id);
    return c.json({ repos: await db.query("SELECT repo FROM repositories WHERE project_id=$1 ORDER BY repo", [id]) });
  });
  app.post("/api/projects/:id/repos", async c => {
    const user = await authenticate(c, db, true);
    const id = inputId(c.req.param("id"));
    await requireProject(db, user, id, true);
    const body = await json(c, z.object({ repo: z.string().max(500) }));
    const repo = normalizeRepo(body.repo);
    if (!repo) throw new AppError("invalid_input");
    await db.query("INSERT INTO repositories VALUES ($1,$2)", [repo, id]);
    await audit(db, user, id, repo, "repo_added");
    return c.json({ repo }, 201);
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
    const q = (c.req.query("q") || "").slice(0, 200);
    const repo = c.req.query("repo") || "";
    const offset = z.coerce.number().int().min(0).max(100000).parse(c.req.query("offset") || "0");
    return c.json(await searchProject(db, id, q, repo, offset));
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
      await audit(tx, user, memory.project_id, id, "memory_reviewed");
    });
    return c.json({ ok: true });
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
  app.post("/v1/team/memories/batch", async c => {
    const user = await authenticate(c, db);
    if (!user.device_id) throw new AppError("forbidden", 403);
    const body = await json(c, z.object({ memories: z.array(sharedMemorySchema).min(1).max(30) }).strict());
    const results = await db.transaction(async tx => {
      const results: { client_memory_id: string; id: string; status: string }[] = [];
      for (const memory of body.memories) {
        const repo = normalizeRepo(memory.repo);
        const project = repo ? await resolveProject(tx, user, repo) : null;
        if (!project) throw new AppError("forbidden", 403);
        if (memory.created_at < Math.max(Number(project.joined_at), Number(user.device_created_at)) || memory.created_at > Date.now() + 60000) throw new AppError("historical_memory");
        if (memory.policy_version !== project.policy_version) throw new AppError("invalid_policy", 409);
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
        const [existing] = inserted.length ? inserted : await tx.query("SELECT id FROM memories WHERE device_id=$1 AND client_memory_id=$2", [user.device_id, memory.client_memory_id]);
        if (inserted.length) await audit(tx, user, project.id, id, "memory_shared");
        results.push({ client_memory_id: memory.client_memory_id, id: existing.id, status: inserted.length ? "uploaded" : "duplicate" });
      }
      return results;
    });
    return c.json({ results });
  });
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
  const [project] = await db.query<ProjectPolicy>(`SELECT p.id,p.name,p.policy_version,p.policy_prompt,pm.joined_at
    FROM repositories r JOIN projects p ON p.id=r.project_id JOIN project_members pm ON pm.project_id=p.id
    WHERE r.repo=$1 AND pm.user_id=$2 AND p.team_id=$3`, [repo, user.id, user.team_id]);
  if (!project) return null;
  const repos = await db.query("SELECT repo FROM repositories WHERE project_id=$1", [project.id]);
  return { ...project, joined_at: Number(project.joined_at), repos: repos.map(r => r.repo) };
}

export async function searchProject(db: Sql, id: string, q = "", repo = "", offset = 0, limit = 50) {
  const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const condition = "m.project_id=$1 AND ($2='' OR m.content::text ILIKE $3 ESCAPE '\\') AND ($4='' OR m.repo=$4)";
  const [count] = await db.query(`SELECT count(*)::int AS total FROM memories m WHERE ${condition}`, [id, q, pattern, repo]);
  const rows = await db.query(`SELECT m.id,m.content,m.repo,m.branch,m.commit_sha,m.agent,m.user_id,m.created_at,r.content AS review,
    m.uploaded_at,u.name AS author,d.name AS device FROM memories m JOIN users u ON u.id=m.user_id
    JOIN devices d ON d.id=m.device_id LEFT JOIN memory_reviews r ON r.memory_id=m.id
    WHERE ${condition} ORDER BY m.created_at DESC,m.id LIMIT $5 OFFSET $6`, [id, q, pattern, repo, limit, offset]);
  return { total: count.total, memories: rows.map(r => ({ ...r.content, ...Object.fromEntries(Object.entries(r).filter(([key]) => key !== "content")), review: r.review || defaultReview, created_at: Number(r.created_at), uploaded_at: Number(r.uploaded_at) })) };
}

async function rankedProject(db: Sql, id: string, context: RecallContext) {
  const rows = await db.query(`SELECT m.id,m.content,m.repo,m.branch,m.commit_sha,m.agent,m.created_at,r.content AS review,u.name AS author
    FROM memories m JOIN users u ON u.id=m.user_id LEFT JOIN memory_reviews r ON r.memory_id=m.id
    WHERE m.project_id=$1 AND COALESCE(r.content->>'validity','active')='active'`, [id]);
  return rankReferences(rows.map(r => ({ ...r.content, id: r.id, repo: r.repo, branch: r.branch, commit_sha: r.commit_sha,
    agent: r.agent, created_at: Number(r.created_at), review: r.review || defaultReview, author: r.author, source: "team" as const })), context);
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
