import { Hono } from "hono";
import { z } from "zod";
import { configSchema, readConfig, readSecrets, writeConfig, writeSecrets } from "./config.ts";
import { LocalStore } from "./store.ts";
import { modelCaller } from "./model.ts";
import { SyncEngine, TeamClient } from "./sync.ts";
import { observeSession } from "./observer.ts";
import { AppError, errorMessage } from "../shared/errors.ts";
import { gitContext } from "../shared/repo.ts";
import { memoryContentSchema, memoryReviewSchema } from "../shared/types.ts";
import { mountUi, securityHeaders } from "../web.ts";
import { createHash } from "node:crypto";
import { recallLocal } from "./recall.ts";
import { recallContextSchema } from "../shared/types.ts";
import { createProxyFetch } from "../shared/http.ts";

export function createLocalApp(store: LocalStore, dir: string, cwd: string) {
  const app = new Hono();
  let processing = false;
  let runtime: { signature: string; modelScope: string; config: ReturnType<typeof readConfig>; team: TeamClient; model: ReturnType<typeof modelCaller>; engine: SyncEngine } | null = null;
  function services() {
    const config = readConfig(dir);
    const secrets = readSecrets(dir);
    const signature = createHash("sha256").update(JSON.stringify([config, secrets, process.env.STARMEM_MODEL_KEY || ""])).digest("hex");
    if (runtime?.signature === signature) return runtime;
    const request = createProxyFetch(config.proxy_url, { username: secrets.proxy_username, password: secrets.proxy_password });
    const team = new TeamClient(config.team_url, secrets.device_key || "", request);
    const model = modelCaller(config, secrets.model_key || process.env.STARMEM_MODEL_KEY || "", request,
      usage => store.recordUsage(usage));
    const modelScope = createHash("sha256").update(JSON.stringify([config.model, secrets.model_key || process.env.STARMEM_MODEL_KEY || ""])).digest("hex");
    runtime = { signature, modelScope, config, team, model, engine: new SyncEngine(store, () => readConfig(dir), team, model) };
    return runtime;
  }
  async function processQueue() {
    if (processing) return;
    processing = true;
    try {
      const { modelScope, config, team, model, engine } = services();
      const pendingLocale = store.meta("locale_sync_pending");
      if (config.connected_at && pendingLocale) {
        try {
          await team.call("/v1/team/preferences", { locale: pendingLocale }, "PATCH");
          if (store.meta("locale_sync_pending") === pendingLocale) store.setMeta("locale_sync_pending", "");
        } catch { /* Keep the local preference and synchronize once the team is reachable. */ }
      }
      const sessions = store.db.query(`SELECT session_id,min(created_at) AS oldest FROM events GROUP BY session_id
        HAVING min(created_at) < ? OR max(CASE WHEN event='Stop' THEN 1 ELSE 0 END)=1 LIMIT 5`).all(Date.now() - 15000) as { session_id: string; oldest: number }[];
      const retryAt = Number(store.meta("observer_retry_at") || "0");
      if (retryAt <= Date.now()) {
        for (const session of sessions) {
          try {
            await observeSession(store, session.session_id, model, modelScope);
            store.setMeta("observer_error", "");
          } catch (e) {
            store.setMeta("observer_error", e instanceof AppError ? e.code : "processing_failed");
            store.setMeta("observer_retry_at", String(Date.now() + 60000));
            break;
          }
        }
      }
      if (config.connected_at) await engine.tick();
      store.setMeta("last_processed_at", String(Date.now()));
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
    if (config.connected_at && context.repo) {
      try { project = await team.resolve(context.repo); }
      catch (e) { connection_error = e instanceof AppError ? e.code : "team_unavailable"; }
    }
    const secrets = readSecrets(dir);
    return c.json({ config, project, context: { repo: context.repo, branch: context.branch, commit: context.commit },
      stats: store.stats(), device_configured: !!secrets.device_key, model_configured: !!(secrets.model_key || process.env.STARMEM_MODEL_KEY) && !!config.model.model,
      model_usage: { observation: JSON.parse(store.meta("model_usage_observation") || "null"), classification: JSON.parse(store.meta("model_usage_classification") || "null") },
      model_usage_daily: store.usage(), proxy_configured: !!config.proxy_url,
      observer_error: store.meta("observer_error") || "", connection_error, last_processed_at: Number(store.meta("last_processed_at") || 0), processing });
  });
  app.get("/api/local/memories", c => {
    const q = (c.req.query("q") || "").slice(0, 200);
    const state = c.req.query("state") || "";
    const offset = z.coerce.number().int().min(0).max(100000).parse(c.req.query("offset") || "0");
    const memories = store.list({ q, state, offset, queue: c.req.query("queue") === "1", limit: 50 }).map(({ approved, cwd, ...memory }) => memory);
    return c.json({ memories, more: memories.length === 50 });
  });
  app.get("/api/local/handoff", async c => {
    const context = gitContext(cwd);
    if (!context.repo) throw new AppError("no_project_context");
    const { config } = services();
    const secrets = readSecrets(dir);
    const team = config.connected_at && secrets.device_key ? services().team : undefined;
    return c.json(await recallLocal(store, context.repo, recallContextSchema.parse({
      q: (c.req.query("q") || "").slice(0, 200), branch: context.branch,
    }), "handoff", team));
  });
  app.post("/api/local/memories", async c => {
    const content = memoryContentSchema.parse(await c.req.json());
    const context = gitContext(cwd);
    const memory = store.add(content, { ...context, cwd, agent: "manual", session_id: crypto.randomUUID() });
    return c.json({ id: memory.id, state: memory.state }, 201);
  });
  app.put("/api/local/config", async c => {
    const body = z.object({ config: configSchema.omit({ connected_at: true }), device_key: z.string().max(300).optional(),
      model_key: z.string().max(1000).optional(), proxy_username: z.string().max(300).optional(),
      proxy_password: z.string().max(1000).optional() }).strict().parse(await c.req.json());
    const previous = readConfig(dir);
    const config = { ...body.config, connected_at: previous.connected_at };
    if (body.device_key) {
      const request = createProxyFetch(config.proxy_url, { username: body.proxy_username, password: body.proxy_password });
      const team = new TeamClient(config.team_url, body.device_key, request);
      await team.call("/v1/team/status");
      config.connected_at = Date.now();
    } else if (config.team_url !== previous.team_url) {
      config.connected_at = null;
      writeSecrets({ device_key: "" }, dir);
    }
    writeConfig(config, dir);
    writeSecrets({
      ...(body.device_key ? { device_key: body.device_key } : {}),
      ...(body.model_key !== undefined ? { model_key: body.model_key } : {}),
      ...(config.proxy_url
        ? {
          ...(body.proxy_username !== undefined ? { proxy_username: body.proxy_username } : {}),
          ...(body.proxy_password !== undefined ? { proxy_password: body.proxy_password } : {}),
        }
        : { proxy_username: "", proxy_password: "" }),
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
  app.post("/api/local/process", async c => {
    void processQueue();
    return c.json({ ok: true });
  });
  app.post("/api/local/memories/:id/retry", c => {
    const memory = store.get(z.uuid().parse(c.req.param("id")));
    if (!memory) throw new AppError("not_found", 404);
    if (memory.state !== "failed_retrying") throw new AppError("invalid_input");
    store.update(memory.id, { next_retry: 0 });
    void processQueue();
    return c.json({ ok: true });
  });
  app.post("/api/local/memories/:id/retract", async c => {
    await services().engine.retract(z.uuid().parse(c.req.param("id")));
    return c.json({ ok: true });
  });
  app.put("/api/local/memories/:id/review", async c => {
    const body = memoryReviewSchema.parse(await c.req.json());
    const review = store.review(z.uuid().parse(c.req.param("id")), body);
    return c.json({ review });
  });
  mountUi(app);
  return { app, processQueue };
}
