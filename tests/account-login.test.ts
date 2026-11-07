import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createLocalApp } from "../src/local/app.ts";
import { readConfig, readSecrets, teamKey, writeConfig, writeSecrets } from "../src/local/config.ts";
import { LocalStore } from "../src/local/store.ts";
import { SyncEngine, TeamClient } from "../src/local/sync.ts";
import { createTeamApp } from "../src/server/app.ts";
import { embeddedDatabase, migrate } from "../src/server/db.ts";

const cleanup: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const action of cleanup.splice(0).reverse()) await action(); });
const content = { title: "Account-owned project knowledge", type: "decision" as const,
  summary: "Membership determines access.", facts: [], decisions: [], fixes: [], constraints: [], files: [] };

async function fixture() {
  const db = embeddedDatabase(); await migrate(db); cleanup.push(() => db.close());
  const team = createTeamApp(db);
  let failEnrollment = false;
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: request =>
    failEnrollment && new URL(request.url).pathname === "/api/devices" && request.method === "POST"
      ? Response.json({ error: { code: "internal_error" } }, { status: 503 }) : team.fetch(request) });
  cleanup.push(() => server.stop(true));
  const url = server.url.origin, password = `A1!${crypto.randomUUID()}`;
  const remote = (path: string, body?: unknown, cookie = "", method = body ? "POST" : "GET") => fetch(`${url}${path}`, {
    method, headers: { Origin: url, Cookie: cookie, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const setup = await remote("/api/auth/setup", { name: "Admin", email: "admin@example.test", password, team: "Account team" });
  const admin = setup.headers.getSetCookie()[0].split(";")[0];
  const ids: string[] = [], projects: string[] = [];
  for (const name of ["alice", "bob"]) {
    const user = await (await remote("/api/users", { name, email: `${name}@example.test`, password, role: "member" }, admin)).json() as any;
    const project = await (await remote("/api/projects", { name: `${name} project` }, admin)).json() as any;
    await remote(`/api/projects/${project.id}/members`, { user_id: user.id }, admin);
    await remote(`/api/projects/${project.id}/repos`, { repo: `github.com/account/${name}` }, admin);
    ids.push(user.id); projects.push(project.id);
  }
  const dir = mkdtempSync(join(tmpdir(), "starmem-account-")), store = new LocalStore(dir);
  cleanup.push(() => { store.close(); rmSync(dir, { recursive: true }); });
  let local = createLocalApp(store, dir, dir);
  const origin = "http://127.0.0.1:37720";
  const request = (path: string, body?: unknown, cookie = "", method = body ? "POST" : "GET") =>
    local.app.request(`${origin}${path}`, { method, headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}) });
  const login = async (name = "alice") => {
    const response = await request("/api/local/team/auth/login", { team_url: url, email: `${name}@example.test`, password });
    expect(response.status).toBe(200);
    const text = await response.text(), secrets = readSecrets(dir);
    expect([password, secrets.device_key!, secrets.account!.cookie, secrets.account!.token].some(value => text.includes(value))).toBe(false);
    return response.headers.getSetCookie()[0].split(";")[0];
  };
  return { db, dir, store, url, password, remote, ids, projects, admin, request, login,
    restart: () => { local = createLocalApp(store, dir, dir); }, process: () => local.processQueue(),
    failEnrollment: (value: boolean) => { failEnrollment = value; } };
}

test("account login connects assigned projects, sync and recall without a manual key and survives restart", async () => {
  const f = await fixture();
  const cookie = await f.login();
  const secrets = readSecrets(f.dir);
  expect(!!secrets.device_key && !!secrets.account?.device_id).toBe(true);
  expect(statSync(join(f.dir, "credentials.json")).mode & 0o777).toBe(0o600);
  const state = await (await f.request("/api/local/state")).json();
  expect(state.sync_connected).toBe(true); expect(state.account.id).toBe(f.ids[0]);
  expect(JSON.stringify(state).includes(secrets.device_key!)).toBe(false);
  const projects = await (await f.request("/api/local/team/projects", undefined, cookie)).json();
  expect(projects.projects.map((p: any) => p.id)).toEqual([f.projects[0]]);
  expect((await f.request(`/api/local/team/projects/${f.projects[1]}/memories`, undefined, cookie)).status).toBe(403);

  const model = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => Response.json({
    choices: [{ message: { content: JSON.stringify({ decision: "share", reason: "project_knowledge", memory: content }) } }],
  }) });
  cleanup.push(() => model.stop(true));
  writeConfig({ ...readConfig(f.dir), model: { source: "api", base_url: model.url.origin, model: "test", api: "chat", reasoning: "none" } }, f.dir);
  writeSecrets({ model_key: crypto.randomUUID() }, f.dir);
  const memory = f.store.add(content, { repo: "github.com/account/alice", cwd: f.dir, branch: "main", commit: "", agent: "claude", session_id: "account-test" });
  await f.process();
  expect(f.store.get(memory.id)?.state).toBe("uploaded");
  const client = new TeamClient(f.url, () => teamKey(f.dir));
  const recalled = await client.call("/v1/team/search", { repo: "github.com/account/alice", q: "" });
  expect(recalled.memories[0].id).toBe(f.store.get(memory.id)?.remote_id);
  f.restart();
  expect((await f.request("/api/local/team/me", undefined, cookie)).status).toBe(200);
  expect((await f.request("/api/local/team/projects", undefined, cookie)).status).toBe(200);

  await f.remote(`/api/projects/${f.projects[0]}/members/${f.ids[0]}`, undefined, f.admin, "DELETE");
  expect((await f.request(`/api/local/team/projects/${f.projects[0]}/memories`, undefined, cookie)).status).toBe(403);
  expect((await client.resolve("github.com/account/alice", true))).toBeNull();
});

test("switching accounts replaces access, logout revokes synchronization and preserves private memories", async () => {
  const f = await fixture();
  f.store.add(content, { repo: "", cwd: "", branch: "", commit: "", agent: "manual", session_id: "" });
  const aliceCookie = await f.login(), oldKey = readSecrets(f.dir).device_key!;
  const bobCookie = await f.login("bob");
  expect((await f.request("/api/local/team/me", undefined, aliceCookie)).status).toBe(401);
  expect((await f.request("/api/local/team/auth/logout", {}, aliceCookie)).status).toBe(401);
  expect((await f.request("/api/local/team/me", undefined, bobCookie)).status).toBe(200);
  await expect(new TeamClient(f.url, oldKey).call("/v1/team/status")).rejects.toThrow("unauthorized");
  const projects = await (await f.request("/api/local/team/projects", undefined, bobCookie)).json();
  expect(projects.projects.map((p: any) => p.id)).toEqual([f.projects[1]]);
  expect((await f.request(`/api/local/team/projects/${f.projects[0]}/memories`, undefined, bobCookie)).status).toBe(403);
  const key = readSecrets(f.dir).device_key!;
  expect((await f.request("/api/local/team/auth/logout", {}, bobCookie)).status).toBe(200);
  expect(teamKey(f.dir)).toBe(""); expect(readSecrets(f.dir).account).toBeNull();
  expect(readConfig(f.dir).connected_at).toBeNull();
  await expect(new TeamClient(f.url, key).call("/v1/team/status")).rejects.toThrow("unauthorized");
  expect((await f.request("/api/local/team/projects", undefined, bobCookie)).status).toBe(401);
  expect((await (await f.request("/api/local/memories?private=1")).json()).total).toBe(1);
});

test("failed enrollment leaves configuration intact; repeated login reuses the account device and disabled accounts disconnect", async () => {
  const f = await fixture();
  f.failEnrollment(true);
  const failed = await f.request("/api/local/team/auth/login", { team_url: f.url, email: "alice@example.test", password: "incorrect" });
  expect(failed.status).toBe(401);
  const enrollment = await f.request("/api/local/team/auth/login", { team_url: f.url, email: "alice@example.test", password: f.password });
  expect(enrollment.status).toBe(503);
  expect(readSecrets(f.dir).account).toBeUndefined(); expect(teamKey(f.dir)).toBe("");
  expect(readConfig(f.dir).team_url === f.url).toBe(false);
  expect((await f.db.query("SELECT count(*)::int AS total FROM devices"))[0].total).toBe(0);
  f.failEnrollment(false);
  const first = await f.login(), key = readSecrets(f.dir).device_key!;
  f.failEnrollment(true);
  const second = await f.login();
  expect(teamKey(f.dir) === key).toBe(true);
  expect((await f.db.query("SELECT count(*)::int AS total FROM devices"))[0].total).toBe(1);
  expect((await f.request("/api/local/team/me", undefined, first)).status).toBe(401);
  expect((await f.request("/api/local/team/me", undefined, second)).status).toBe(200);
  const { connected_at, ...config } = readConfig(f.dir);
  expect((await f.request("/api/local/config", { config: { ...config, team_url: "http://127.0.0.1:1" } }, "", "PUT")).status).toBe(400);
  expect(readConfig(f.dir).team_url === f.url).toBe(true);
  const cli = Bun.spawn([process.execPath, join(import.meta.dirname, "../src/cli.ts"), "connect"], {
    env: { ...process.env, STARMEM_DATA_DIR: f.dir },
    stdin: new Blob([JSON.stringify({ team_url: f.url, device_key: key })]), stdout: "pipe", stderr: "pipe",
  });
  expect(await cli.exited).toBe(1);
  expect(await new Response(cli.stderr).text()).toBe("StarMem: invalid_input\n");
  await f.remote(`/api/users/${f.ids[0]}`, { disabled: true }, f.admin, "PATCH");
  expect((await f.request("/api/local/team/projects", undefined, second)).status).toBe(401);
  expect(teamKey(f.dir)).toBe("");
});

test("an account change while classification is pending cannot upload the previous account's memory", async () => {
  const f = await fixture();
  const config = { ...readConfig(f.dir), connected_at: 1 };
  const memory = f.store.add(content, { repo: "github.com/account/alice", cwd: "", branch: "", commit: "", agent: "claude", session_id: "" });
  const client = new TeamClient(f.url, "");
  client.resolve = async () => ({ id: f.projects[0], name: "alice", policy_prompt: "", policy_version: 1, joined_at: 1, repos: [memory.repo] });
  let uploads = 0;
  client.call = async () => { uploads++; return {}; };
  const engine = new SyncEngine(f.store, () => ({ ...config }), client, async () => {
    config.connected_at = 2;
    return JSON.stringify({ decision: "share", reason: "project_knowledge", memory: content });
  });
  await engine.process(memory);
  expect(uploads).toBe(0); expect(f.store.get(memory.id)?.reason).toBe("team_not_configured");
});
