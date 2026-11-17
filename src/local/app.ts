import { Hono } from "hono";
import { z } from "zod";
import { configSchema, readConfig, readSecrets, teamKey, writeConfig, writeSecrets } from "./config.ts";
import { LocalStore } from "./store.ts";
import { modelCaller, modelConfigured } from "./model.ts";
import { SyncEngine, TeamClient } from "./sync.ts";
import { observeSession } from "./observer.ts";
import { AppError, errorMessage } from "../shared/errors.ts";
import { gitContext } from "../shared/repo.ts";
import { memoryContentSchema, memoryReviewSchema } from "../shared/types.ts";
import { mountUi, securityHeaders } from "../web.ts";
import { createHash } from "node:crypto";
import { recallLocal } from "./recall.ts";
import { recallContextSchema } from "../shared/types.ts";
import { checkMemoryFiles } from "./freshness.ts";
import { mountAccount } from "./account.ts";
import { localMemoryQuerySchema, localProjectQuerySchema } from "./memory-query.ts";

export function createLocalApp(store: LocalStore, dir: string, cwd: string) {
  const app = new Hono();
  let processing = false;
  let runtime: { signature: string; modelScope: string; config: ReturnType<typeof readConfig>; team: TeamClient; model: ReturnType<typeof modelCaller>; engine: SyncEngine } | null = null;
  function services() {
    const config = readConfig(dir);
    const secrets = readSecrets(dir);
    const signature = createHash("sha256").update(JSON.stringify([config, secrets, process.env.STARMEM_MODEL_KEY || ""])).digest("hex");
    if (runtime?.signature === signature) return runtime;
    const team = new TeamClient(config.team_url, () => teamKey(dir, config.team_url));
    const model = modelCaller(config, secrets.model_key || process.env.STARMEM_MODEL_KEY || "", fetch,
      usage => store.recordUsage(usage));
    const modelScope = createHash("sha256").update(JSON.stringify([config.model, secrets.model_key || process.env.STARMEM_MODEL_KEY || ""])).digest("hex");
    runtime = { signature, modelScope, config, team, model, engine: new SyncEngine(store, () => readConfig(dir), team, model) };
    return runtime;
  }
  async function processQueue() {
    if (processing) return { already_running: true, ...store.queueStatus() };
    processing = true;
    try {
      const { modelScope, config, team, model, engine } = services();
      const pendingLocale = store.meta("locale_sync_pending");
      if (config.connected_at && teamKey(dir) && pendingLocale) {
        try {
          await team.call("/v1/team/preferences", { locale: pendingLocale }, "PATCH");
          if (store.meta("locale_sync_pending") === pendingLocale) store.setMeta("locale_sync_pending", "");
        } catch { /* Keep the local preference and synchronize once the team is reachable. */ }
      }
      const sessions = store.observerSessions();
      const retryAt = Number(store.meta("observer_retry_at") || "0");
      if (retryAt <= Date.now()) {
        for (const session of sessions) {
          try {
            await observeSession(store, session.session_id, model, modelScope, config.locale);
            store.setMeta("observer_error", "");
          } catch (e) {
            store.setMeta("observer_error", e instanceof AppError ? e.code : "processing_failed");
            store.setMeta("observer_retry_at", String(Date.now() + 60000));
            break;
          }
        }
      }
      if (config.connected_at && teamKey(dir)) await engine.tick();
      store.setMeta("last_processed_at", String(Date.now()));
      return { already_running: false, ...store.queueStatus() };
    } finally { processing = false; }
  }
  app.use("*", securityHeaders);
  app.use("*", async (c, next) => {
    const url = new URL(c.req.url);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new AppError("invalid_origin", 403);
    const origin = c.req.header("Origin");
    if ((origin && origin !== url.origin) || (c.req.header("Sec-Fetch-Site") === "cross-site")) throw new AppError("invalid_origin", 403);
    if (!["GET", "HEAD"].includes(c.req.method) && origin !== url.origin) throw new AppError("invalid_origin", 403);
    await next();
  });
  app.onError((error, c) => {
    const code = error instanceof AppError ? error.code : "invalid_input";
    return c.json({ error: { code, message: errorMessage(code, c.req.header("Accept-Language") || "zh-CN") } }, (error instanceof AppError ? error.status : 400) as any);
  });
  app.get("/api/info", c => c.json({ product: "StarMem", mode: "local" }));
  app.get("/health", c => c.json({ status: "ok", product: "StarMem" }));
  app.get("/api/local/state", async c => {
    const { config, team } = services();
    const context = gitContext(cwd);
    let project = null;
    let connection_error = "";
    if (config.connected_at && teamKey(dir) && context.repo) {
      try { project = await team.resolve(context.repo, true); }
      catch (e) { connection_error = e instanceof AppError ? e.code : "team_unavailable"; }
    }
    const secrets = readSecrets(dir);
    const account = secrets.account && teamKey(dir) ? secrets.account.user : null;
    return c.json({ config, project, account, sync_connected: !!teamKey(dir) && !!config.connected_at,
      context: { repo: context.repo, branch: context.branch, commit: context.commit },
      stats: store.stats(), device_configured: !!secrets.device_key, model_configured: modelConfigured(config, secrets.model_key || process.env.STARMEM_MODEL_KEY || ""),
      model_usage: { observation: JSON.parse(store.meta("model_usage_observation") || "null"), classification: JSON.parse(store.meta("model_usage_classification") || "null") },
      model_usage_daily: store.usage(), model_source: config.model.source,
      observer_error: store.meta("observer_error") || "", connection_error, last_processed_at: Number(store.meta("last_processed_at") || 0), processing });
  });
  app.get("/api/local/memories", c => {
    const query = localMemoryQuerySchema.parse(c.req.query());
    const result = store.search({ ...query, queue: c.req.query("queue") === "1", privateOnly: c.req.query("private") === "1" });
    return c.json({ ...result, projects: store.projects(), stats: store.stats(query.local_project),
      memories: result.memories.map(({ approved, cwd, ...memory }) => memory) });
  });
  app.get("/api/local/usage", c => {
    const query = z.object({ days: z.coerce.number().int().min(1).max(90).default(30),
      purpose: z.enum(["", "observation", "classification"]).default(""),
      offset: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(100).default(20) }).parse(c.req.query());
    return c.json(store.usageDetails(query));
  });
  app.get("/api/local/memories/:id/activity", c => c.json(store.activity(z.uuid().parse(c.req.param("id")))));
  app.post("/api/local/memories/:id/check-files", c => {
    const memory = store.get(z.uuid().parse(c.req.param("id")));
    if (!memory || memory.state === "retracted") throw new AppError("not_found", 404);
    const result = checkMemoryFiles(memory);
    store.recordActivity(memory.id, { kind: "freshness", status: result.status, reason: "", files: result.files, created_at: result.checked_at });
    return c.json(result);
  });
  app.get("/api/local/handoff", async c => {
    const { local_project } = localProjectQuerySchema.parse(c.req.query());
    const context = local_project ? store.projectContext(local_project) : gitContext(cwd);
    if (!context.repo) throw new AppError("no_project_context");
    const { config } = services();
    const team = config.connected_at && teamKey(dir) ? services().team : undefined;
    return c.json(await recallLocal(store, context.repo, recallContextSchema.parse({
      q: (c.req.query("q") || "").slice(0, 200), branch: context.branch,
    }), "handoff", team));
  });
  app.post("/api/local/memories", async c => {
    const { local_project } = localProjectQuerySchema.parse(c.req.query());
    const content = memoryContentSchema.parse(await c.req.json());
    const context = local_project ? { ...store.projectContext(local_project), commit: "" } : { ...gitContext(cwd), cwd };
    const memory = store.add(content, { ...context, agent: "manual", session_id: crypto.randomUUID() });
    return c.json({ id: memory.id, state: memory.state }, 201);
  });
  app.post("/api/local/model/test", async c => {
    const body = z.object({ model: configSchema.shape.model, model_key: z.string().max(1000).optional() }).strict().parse(await c.req.json());
    const config = { ...readConfig(dir), model: body.model };
    const key = body.model_key || readSecrets(dir).model_key || process.env.STARMEM_MODEL_KEY || "";
    const started = Date.now();
    let providerStatus = 0;
    try {
      await modelCaller(config, key, async (url, init) => {
        const response = await fetch(url, init);
        providerStatus = response.status;
        return response;
      })("Reply with OK only.", "Connection test.");
    } catch (error) {
      if (providerStatus === 404) throw new AppError("model_endpoint_not_found");
      throw error;
    }
    return c.json({ ok: true, latency_ms: Date.now() - started });
  });
  app.put("/api/local/config", async c => {
    const body = z.object({ config: configSchema.omit({ connected_at: true }), device_key: z.string().max(300).optional(),
      model_key: z.string().max(1000).optional() }).strict().parse(await c.req.json());
    const previous = readConfig(dir);
    const config = { ...body.config, connected_at: previous.connected_at };
    if (body.device_key) {
      if (readSecrets(dir).account) throw new AppError("invalid_input");
      const team = new TeamClient(config.team_url, body.device_key);
      await team.call("/v1/team/status");
      config.connected_at = Date.now();
    } else if (config.team_url !== previous.team_url) {
      config.connected_at = null;
      if (readSecrets(dir).account) throw new AppError("invalid_input");
      writeSecrets({ device_key: "", account: null }, dir);
    }
    writeConfig(config, dir);
    writeSecrets({
      ...(body.device_key ? { device_key: body.device_key } : {}),
      ...(body.model_key !== undefined ? { model_key: body.model_key } : {}),
    }, dir);
    return c.json({ ok: true });
  });
  app.patch("/api/local/locale", async c => {
    const body = z.object({ locale: z.enum(["zh-CN", "en-US"]) }).strict().parse(await c.req.json());
    writeConfig({ ...readConfig(dir), locale: body.locale }, dir);
    store.setMeta("locale_sync_pending", body.locale);
    void processQueue();
    return c.json({ ok: true });
  });
  app.post("/api/local/process", async c => c.json({ ok: true, ...(await processQueue()) }));
  app.post("/api/local/memories/:id/retry", c => {
    const memory = store.get(z.uuid().parse(c.req.param("id")));
    if (!memory) throw new AppError("not_found", 404);
    if (memory.state !== "failed_retrying") throw new AppError("invalid_input");
    store.update(memory.id, { next_retry: 0 });
    void processQueue();
    return c.json({ ok: true });
  });
  app.post("/api/local/memories/:id/reclassify", c => {
    const memory = store.get(z.uuid().parse(c.req.param("id")));
    if (!memory) throw new AppError("not_found", 404);
    if (memory.state !== "local_only" || memory.remote_id || store.meta(`manual_share:${memory.id}`)
      || !["not_project_relevant", "insufficient_context", "private", "sensitive"].includes(memory.reason)) throw new AppError("invalid_input");
    if (!store.claim(memory.id)) throw new AppError("conflict", 409);
    try { store.update(memory.id, { state: "pending_classification", reason: "reclassification_requested", approved: null, attempts: 0, next_retry: null }); }
    finally { store.release(memory.id); }
    void processQueue();
    return c.json({ ok: true });
  });
  app.post("/api/local/memories/:id/retract", async c => {
    const id = z.uuid().parse(c.req.param("id"));
    if (store.meta(`manual_share:${id}`)) throw new AppError("share_pending", 409);
    await services().engine.retract(id);
    return c.json({ ok: true });
  });
  app.put("/api/local/memories/:id/review", async c => {
    const body = memoryReviewSchema.parse(await c.req.json());
    const review = store.review(z.uuid().parse(c.req.param("id")), body);
    return c.json({ review });
  });
  mountAccount(app, dir, fetch, store);
  mountUi(app);
  return { app, processQueue };
}
