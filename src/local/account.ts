import type { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { hostname } from "node:os";
import { AppError } from "../shared/errors.ts";
import { configSchema, readConfig, readSecrets, writeConfig, writeSecrets, type LocalAccount } from "./config.ts";
import { manualSharedMemorySchema, memoryContentSchema } from "../shared/types.ts";
import { privacyReason, redactValue, safeFile } from "../shared/privacy.ts";
import type { LocalStore } from "./store.ts";

// Upstream cookies stay in the local service. The browser only receives an opaque local session.
export function mountAccount(app: Hono, dir: string, request: typeof fetch = fetch, store?: LocalStore) {
  const cookieName = "sm_local_account";
  const options = { httpOnly: true, sameSite: "Strict" as const, path: "/api/local/team", maxAge: 7 * 86400 };
  const upstream = async (url: string, path: string, cookie = "", body?: unknown, method = "GET") => {
    let response: Response;
    try {
      response = await request(`${url}${path}`, {
        method, redirect: "error", signal: AbortSignal.timeout(15000),
        headers: { Origin: new URL(url).origin, "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch { throw new AppError("team_unavailable", 503); }
    let value: any;
    try { value = await response.json(); } catch { throw new AppError("team_unavailable", 503); }
    if (!response.ok) throw new AppError(value.error?.code || "team_unavailable", response.status);
    return { value, response };
  };
  const session = (c: any) => {
    const token = getCookie(c, cookieName) || "";
    const value = readSecrets(dir).account;
    if (!token || !value || token !== value.token || value.expires <= Date.now() || value.url !== readConfig(dir).team_url.replace(/\/$/, "")) {
      deleteCookie(c, cookieName, { path: options.path });
      throw new AppError("unauthorized", 401);
    }
    return value;
  };
  const disconnect = (account?: LocalAccount) => {
    if (account && readSecrets(dir).account?.token !== account.token) return;
    writeSecrets({ account: null, device_key: "" }, dir);
    writeConfig({ ...readConfig(dir), connected_at: null }, dir);
  };
  const revoke = async (account: LocalAccount) => {
    await upstream(account.url, `/api/devices/${account.device_id}/revoke`, account.cookie, {}, "POST").catch(() => {});
    await upstream(account.url, "/api/auth/logout", account.cookie, {}, "POST").catch(() => {});
  };
  app.post("/api/local/team/auth/login", async c => {
    const body = z.object({
      team_url: configSchema.shape.team_url, email: z.email().max(200), password: z.string().min(1).max(128),
    }).strict().parse(await c.req.json());
    const url = body.team_url.replace(/\/$/, "");
    const { response } = await upstream(url, "/api/auth/login", "", { email: body.email, password: body.password }, "POST");
    const cookie = response.headers.getSetCookie().find(value => value.startsWith("sm_session="))?.split(";")[0];
    if (!cookie) throw new AppError("team_unavailable", 503);
    const config = readConfig(dir);
    const previous = readSecrets(dir);
    try {
      const { value } = await upstream(url, "/api/me", cookie);
      let device: { id: string; key: string } | undefined;
      if (previous.device_key && config.team_url.replace(/\/$/, "") === url) {
        try {
          const response = await request(`${url}/v1/team/status`, {
            headers: { Authorization: `Bearer ${previous.device_key}` }, signal: AbortSignal.timeout(15000),
          });
          if (response.ok) {
            const status = await response.json() as any;
            if (status.user.id === value.user.id) device = { id: status.device_id, key: previous.device_key };
          }
        } catch { /* A fresh account login can replace an expired device authorization. */ }
      }
      const reused = !!device;
      device ||= (await upstream(url, "/api/devices", cookie, { name: `StarMem · ${hostname()}`.slice(0, 100) }, "POST")).value;
      const token = crypto.randomUUID();
      writeSecrets({ device_key: device!.key, account: {
        token, url, cookie, expires: Date.now() + 7 * 86400000, device_id: device!.id, user: value.user,
      } }, dir);
      writeConfig({ ...config, team_url: url, connected_at: reused && config.connected_at ? config.connected_at : Date.now() }, dir);
      if (previous.account) {
        if (!reused) await revoke(previous.account);
        else await upstream(previous.account.url, "/api/auth/logout", previous.account.cookie, {}, "POST").catch(() => {});
      }
      setCookie(c, cookieName, token, options);
      return c.json({ user: value.user, team_url: url });
    } catch (error) {
      await upstream(url, "/api/auth/logout", cookie, {}, "POST").catch(() => {});
      throw error;
    }
  });
  app.get("/api/local/team/me", async c => {
    const account = session(c);
    try {
      const { value } = await upstream(account.url, "/api/me", account.cookie);
      return c.json({ ...value, team_url: account.url });
    } catch (error) {
      if (error instanceof AppError && error.status === 401) disconnect(account);
      throw error;
    }
  });
  app.post("/api/local/team/auth/logout", async c => {
    const token = getCookie(c, cookieName) || "";
    const account = readSecrets(dir).account;
    if (account && account.token !== token) throw new AppError("unauthorized", 401);
    disconnect();
    deleteCookie(c, cookieName, { path: options.path });
    if (account) await revoke(account);
    return c.json({ ok: true });
  });
  app.get("/api/local/team/events", async c => {
    const account = session(c);
    let response: Response;
    try {
      response = await request(`${account.url}/api/events`, {
        headers: { Cookie: account.cookie, Origin: new URL(account.url).origin },
        redirect: "error", signal: c.req.raw.signal,
      });
    } catch { throw new AppError("team_unavailable", 503); }
    if (!response.ok) {
      if (response.status === 401) disconnect(account);
      throw new AppError(response.status === 401 ? "unauthorized" : "team_unavailable", response.status);
    }
    return new Response(response.body, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
  });
  const shareInput = z.object({ project_id: z.uuid(), repo: z.string().min(3).max(500), content: memoryContentSchema }).strict();
  const safeContent = (content: z.infer<typeof memoryContentSchema>) => {
    const safe = memoryContentSchema.parse(redactValue({ ...content, files: content.files.filter(safeFile) }));
    if (privacyReason(safe)) throw new AppError("sensitive_content");
    return safe;
  };
  const shareTarget = async (account: LocalAccount, projectId: string, repo: string) => {
    const { value } = await upstream(account.url, "/api/projects", account.cookie);
    const project = value.projects.find((p: any) => p.id === projectId);
    if (!project) throw new AppError("forbidden", 403);
    const { value: repositories } = await upstream(account.url, `/api/projects/${projectId}/repos`, account.cookie);
    if (!repositories.repos.some((r: any) => r.repo === repo)) throw new AppError("forbidden", 403);
    return project;
  };
  app.get("/api/local/team/share-options", async c => {
    const account = session(c);
    const { value } = await upstream(account.url, "/api/projects", account.cookie);
    const projects = await Promise.all(value.projects.map(async (p: any) => {
      const { value } = await upstream(account.url, `/api/projects/${p.id}/repos`, account.cookie);
      return { id: p.id, name: p.name, repos: value.repos.map((r: any) => r.repo) };
    }));
    return c.json({ projects });
  });
  app.post("/api/local/team/memories/:id/share-preview", async c => {
    const account = session(c), id = z.uuid().parse(c.req.param("id"));
    const memory = store?.get(id);
    if (!memory || memory.state === "retracted") throw new AppError("not_found", 404);
    if (memory.state !== "local_only" || memory.remote_id) throw new AppError("invalid_input");
    const input = shareInput.parse(await c.req.json());
    const pending = JSON.parse(store!.meta(`manual_share:${id}`) || "null");
    if (pending && (pending.user_id !== account.user.id || pending.url !== account.url)) throw new AppError("share_pending", 409);
    const target = pending ? { project_id: pending.body.project_id, repo: pending.body.memories[0].repo } : input;
    const project = await shareTarget(account, target.project_id, target.repo);
    const content = pending ? memoryContentSchema.parse(Object.fromEntries(Object.keys(memoryContentSchema.shape)
      .map(key => [key, pending.body.memories[0][key]]))) : safeContent(input.content);
    return c.json({ content, project: { id: project.id, name: project.name }, repo: target.repo,
      policy_version: pending ? pending.body.memories[0].policy_version : project.policy_version,
      redacted: JSON.stringify(content) !== JSON.stringify(input.content), pending: !!pending,
      created_at: memory.created_at, agent: memory.agent });
  });
  app.post("/api/local/team/memories/:id/share", async c => {
    const account = session(c), id = z.uuid().parse(c.req.param("id"));
    const input = shareInput.extend({ policy_version: z.number().int().positive(), confirmed: z.literal(true) }).parse(await c.req.json());
    const memory = store?.get(id);
    if (!memory || memory.state === "retracted") throw new AppError("not_found", 404);
    if (memory.state !== "local_only" || memory.remote_id) throw new AppError("invalid_input");
    const journalKey = `manual_share:${id}`;
    const pending = JSON.parse(store!.meta(journalKey) || "null");
    if (pending && (pending.user_id !== account.user.id || pending.url !== account.url)) throw new AppError("share_pending", 409);
    if (!store!.claim(id)) throw new AppError("conflict", 409);
    try {
      const content = safeContent(input.content);
      if (JSON.stringify(content) !== JSON.stringify(input.content)) throw new AppError("preview_required");
      await shareTarget(account, input.project_id, input.repo);
      if (readSecrets(dir).account?.token !== account.token) throw new AppError("unauthorized", 401);
      const sameRepo = memory.repo === input.repo;
      const payload = manualSharedMemorySchema.parse({ ...content, client_memory_id: id, repo: input.repo,
        branch: sameRepo ? memory.branch : "", commit: sameRepo ? memory.commit : "", agent: memory.agent,
        created_at: memory.created_at, policy_version: input.policy_version });
      const body = { project_id: input.project_id, device_id: pending?.device_id || account.device_id, memories: [payload] };
      if (pending && (pending.user_id !== account.user.id || pending.url !== account.url || JSON.stringify(pending.body) !== JSON.stringify(body))) {
        throw new AppError("share_pending", 409);
      }
      store!.setMeta(journalKey, JSON.stringify({ url: account.url, user_id: account.user.id, device_id: body.device_id, body }));
      const { value } = await upstream(account.url, "/api/memories/manual", account.cookie, body, "POST");
      const result = value.results[0];
      // Preserve explicit withdrawal if it happened while the request was in flight.
      if (store!.get(id)?.state === "retracted") {
        await upstream(account.url, `/api/memories/${result.id}/retract`, account.cookie, {}, "POST");
        store!.update(id, { remote_id: result.id, approved: null, reason: "author_retracted" }, "retraction");
      } else {
        store!.update(id, { state: result.status === "retracted" ? "retracted" : "uploaded", remote_id: result.id,
          reason: result.status === "retracted" ? "retracted" : "manual_share", approved: null, next_retry: null }, "upload");
      }
      store!.setMeta(journalKey, "");
      return c.json({ id: result.id, state: store!.get(id)!.state });
    } catch (error) {
      if (error instanceof AppError && ((!pending && [400, 401, 403].includes(error.status)) || error.code === "invalid_policy")) store!.setMeta(journalKey, "");
      throw error;
    } finally { store!.release(id); }
  });
  app.all("/api/local/team/*", async c => {
    const path = new URL(c.req.url).pathname.slice("/api/local/team".length);
    const uuid = "[0-9a-f-]{36}";
    const allowed = c.req.method === "GET"
      ? new RegExp(`^/(projects|projects/${uuid}/(memories|handoff)|memories/${uuid}/(activity|sources))$`).test(path)
      : c.req.method === "PUT" ? new RegExp(`^/memories/${uuid}/review$`).test(path)
      : c.req.method === "POST" && new RegExp(`^/memories/${uuid}/retract$`).test(path);
    if (!allowed) throw new AppError("not_found", 404);
    const account = session(c);
    try {
      const { value } = await upstream(account.url, `/api${path}${new URL(c.req.url).search}`, account.cookie,
        c.req.method === "GET" ? undefined : await c.req.json(), c.req.method);
      return c.json(value);
    } catch (error) {
      if (error instanceof AppError && error.status === 401) disconnect(account);
      throw error;
    }
  });
}
