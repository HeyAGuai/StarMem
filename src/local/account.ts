import type { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { AppError } from "../shared/errors.ts";
import { configSchema, readConfig, writeConfig, writeSecrets } from "./config.ts";

// Upstream cookies stay in the local service. The browser only receives an opaque local session.
export function mountAccount(app: Hono, dir: string, request: typeof fetch = fetch) {
  const sessions = new Map<string, { url: string; cookie: string; expires: number }>();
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
    const value = sessions.get(token);
    if (!value || value.expires <= Date.now() || value.url !== readConfig(dir).team_url.replace(/\/$/, "")) {
      sessions.delete(token);
      deleteCookie(c, cookieName, { path: options.path });
      throw new AppError("unauthorized", 401);
    }
    return value;
  };
  app.post("/api/local/team/auth/login", async c => {
    const body = z.object({
      team_url: configSchema.shape.team_url, email: z.email().max(200), password: z.string().min(1).max(128),
    }).strict().parse(await c.req.json());
    const url = body.team_url.replace(/\/$/, "");
    const { response } = await upstream(url, "/api/auth/login", "", { email: body.email, password: body.password }, "POST");
    const cookie = response.headers.getSetCookie().find(value => value.startsWith("sm_session="))?.split(";")[0];
    if (!cookie) throw new AppError("team_unavailable", 503);
    const { value } = await upstream(url, "/api/me", cookie);
    const config = readConfig(dir);
    if (config.team_url.replace(/\/$/, "") !== url) {
      writeSecrets({ device_key: "" }, dir);
      writeConfig({ ...config, team_url: url, connected_at: null }, dir);
    }
    for (const [key, item] of sessions) if (item.expires <= Date.now()) sessions.delete(key);
    const old = getCookie(c, cookieName);
    if (old) sessions.delete(old);
    const token = crypto.randomUUID();
    sessions.set(token, { url, cookie, expires: Date.now() + 7 * 86400000 });
    setCookie(c, cookieName, token, options);
    return c.json({ user: value.user, team_url: url });
  });
  app.get("/api/local/team/me", async c => {
    const account = session(c);
    const { value } = await upstream(account.url, "/api/me", account.cookie);
    return c.json({ ...value, team_url: account.url });
  });
  app.post("/api/local/team/auth/logout", async c => {
    const token = getCookie(c, cookieName) || "";
    const account = sessions.get(token);
    sessions.delete(token);
    deleteCookie(c, cookieName, { path: options.path });
    if (account) await upstream(account.url, "/api/auth/logout", account.cookie, {}, "POST").catch(() => {});
    return c.json({ ok: true });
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
    const { value } = await upstream(account.url, `/api${path}${new URL(c.req.url).search}`, account.cookie,
      c.req.method === "GET" ? undefined : await c.req.json(), c.req.method);
    return c.json(value);
  });
}
