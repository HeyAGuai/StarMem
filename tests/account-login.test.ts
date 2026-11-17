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

async function fixture(prefix = "") {
  const db = embeddedDatabase(); await migrate(db); cleanup.push(() => db.close());
  const team = createTeamApp(db);
  let failEnrollment = false;
  let loseShareReply = false;
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: async request => {
    if (prefix) {
      const url = new URL(request.url);
      if (!url.pathname.startsWith(`${prefix}/`)) return new Response(null, { status: 404 });
      url.pathname = url.pathname.slice(prefix.length);
      request = new Request(url, request);
    }
    if (failEnrollment && new URL(request.url).pathname === "/api/devices" && request.method === "POST") return Response.json({ error: { code: "internal_error" } }, { status: 503 });
    const response = await team.fetch(request);
    return loseShareReply && new URL(request.url).pathname === "/api/memories/manual"
      ? Response.json({ error: { code: "team_unavailable" } }, { status: 503 }) : response;
  } });
  cleanup.push(() => server.stop(true));
  const url = `${server.url.origin}${prefix}`, password = `A1!${crypto.randomUUID()}`;
  const remote = (path: string, body?: unknown, cookie = "", method = body ? "POST" : "GET") => fetch(`${url}${path}`, {
    method, headers: { Origin: new URL(url).origin, Cookie: cookie, "Content-Type": "application/json" },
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
    failEnrollment: (value: boolean) => { failEnrollment = value; }, loseShareReply: (value: boolean) => { loseShareReply = value; } };
}

test("account and device clients retain a team service subpath", async () => {
  const f = await fixture("/starmem"), cookie = await f.login();
  const response = await f.request("/api/local/team/projects", undefined, cookie);
  expect(response.status).toBe(200);
  expect((await response.json()).projects.map((project: any) => project.id)).toEqual([f.projects[0]]);
  const client = new TeamClient(f.url, readSecrets(f.dir).device_key!);
  expect((await client.resolve("github.com/account/alice"))?.id).toBe(f.projects[0]);
  expect((await client.call("/v1/team/status")).user.id).toBe(f.ids[0]);
  expect((await f.request("/api/local/team/auth/logout", {}, cookie)).status).toBe(200);
  await expect(client.call("/v1/team/status")).rejects.toThrow("unauthorized");
});

test("manual sharing previews redaction, preserves old manual sources and enforces account/project authorization", async () => {
  const f = await fixture(), cookie = await f.login();
  const note = f.store.add(content, { repo: "", cwd: "", branch: "", commit: "", agent: "manual", session_id: "", created_at: 1 });
  const secret = `sk-${crypto.randomUUID().replaceAll("-", "")}`;
  const input = { project_id: f.projects[0], repo: "github.com/account/alice", content: { ...content, summary: `Keep rollback. api_key=${secret}` } };
  const previewPath = `/api/local/team/memories/${note.id}/share-preview`, sharePath = `/api/local/team/memories/${note.id}/share`;
  expect((await f.request(previewPath, input)).status).toBe(401);
  const options = await (await f.request("/api/local/team/share-options", undefined, cookie)).json();
  expect(options.projects.map((p: any) => p.id)).toEqual([f.projects[0]]);
  expect(options.projects[0].repos).toEqual(["github.com/account/alice"]);
  const response = await f.request(previewPath, input, cookie), preview = await response.json();
  expect(response.status).toBe(200); expect(JSON.stringify(preview).includes(secret)).toBe(false);
  expect(preview.redacted).toBe(true);
  expect(preview.content.summary).toContain("Keep rollback");
  const body = { ...input, content: preview.content, policy_version: preview.policy_version, confirmed: true };
  expect((await f.request(sharePath, { ...body, confirmed: false }, cookie)).status).toBe(400);
  expect((await f.request(sharePath, { ...body, content: input.content }, cookie)).status).toBe(400);
  expect((await f.request(sharePath, { ...body, project_id: f.projects[1] }, cookie)).status).toBe(403);
  const shared = await f.request(sharePath, body, cookie);
  expect(shared.status).toBe(200);
  const [remote] = await f.db.query("SELECT agent,created_at,content FROM memories WHERE client_memory_id=$1", [note.id]);
  expect(remote.agent).toBe("manual"); expect(Number(remote.created_at)).toBe(1);
  expect(JSON.stringify(remote).includes(secret)).toBe(false);
  expect(f.store.get(note.id)?.reason).toBe("manual_share");
  expect(f.store.get(note.id)?.summary).toBe(content.summary);
  expect((await f.db.query("SELECT id FROM audit WHERE action='memory_manually_shared'")).length).toBe(1);
  expect((await f.request(sharePath, body, cookie)).status).toBe(400);
  const next = f.store.add(content, { repo: "", cwd: "", branch: "", commit: "", agent: "manual", session_id: "" });
  expect((await f.request(`/api/local/team/memories/${next.id}/share-preview`, input, cookie)).status).toBe(200);
  await f.remote(`/api/projects/${f.projects[0]}/members/${f.ids[0]}`, undefined, f.admin, "DELETE");
  expect((await f.request(`/api/local/team/memories/${next.id}/share`, body, cookie)).status).toBe(403);
  expect(f.store.get(next.id)?.state).toBe("local_only");
});

test("lost manual-sharing replies can be retried after restart without duplicates, draft changes or resurrecting withdrawals", async () => {
  const f = await fixture();
  let cookie = await f.login();
  const note = f.store.add(content, { repo: "", cwd: "", branch: "", commit: "", agent: "manual", session_id: "", created_at: 1 });
  const input = { project_id: f.projects[0], repo: "github.com/account/alice", content };
  const previewPath = `/api/local/team/memories/${note.id}/share-preview`, sharePath = `/api/local/team/memories/${note.id}/share`;
  const preview = await (await f.request(previewPath, input, cookie)).json();
  const body = { ...input, policy_version: preview.policy_version, confirmed: true };
  f.loseShareReply(true);
  expect((await f.request(sharePath, body, cookie)).status).toBe(503);
  expect(f.store.get(note.id)?.state).toBe("local_only");
  expect(f.store.get(note.id)?.manual_share_pending).toBe(true);
  f.restart(); f.loseShareReply(false);
  const restored = await (await f.request(previewPath, { ...input, content: { ...content, summary: "Changed" } }, cookie)).json();
  expect(restored.pending).toBe(true); expect(restored.content).toEqual(content);
  expect((await f.request(sharePath, { ...body, content: { ...content, summary: "Changed" } }, cookie)).status).toBe(409);
  const bob = await f.login("bob");
  expect((await f.request(previewPath, { ...input, project_id: f.projects[1], repo: "github.com/account/bob" }, bob)).status).toBe(409);
  expect((await f.request(sharePath, { ...body, project_id: f.projects[1], repo: "github.com/account/bob" }, bob)).status).toBe(409);
  expect(!!f.store.meta(`manual_share:${note.id}`)).toBe(true);
  cookie = await f.login();
  await f.request("/api/local/team/auth/logout", {}, cookie);
  cookie = await f.login();
  await f.db.query("UPDATE projects SET policy_version=2 WHERE id=$1", [f.projects[0]]);
  expect((await f.request(sharePath, body, cookie)).status).toBe(200);
  expect(f.store.get(note.id)?.manual_share_pending).toBe(false);
  expect((await f.db.query("SELECT id FROM memories WHERE client_memory_id=$1", [note.id])).length).toBe(1);
  expect((await f.db.query("SELECT id FROM audit WHERE action='memory_manually_shared'")).length).toBe(1);

  const withdrawn = f.store.add(content, { repo: "", cwd: "", branch: "", commit: "", agent: "manual", session_id: "" });
  f.loseShareReply(true);
  const path = `/api/local/team/memories/${withdrawn.id}/share`;
  const newBody = { ...body, policy_version: 2 };
  expect((await f.request(path, newBody, cookie)).status).toBe(503);
  const [remote] = await f.db.query("SELECT id FROM memories WHERE client_memory_id=$1", [withdrawn.id]);
  await f.remote(`/api/memories/${remote.id}/retract`, {}, f.admin);
  f.loseShareReply(false);
  expect((await f.request(path, newBody, cookie)).status).toBe(200);
  expect(f.store.get(withdrawn.id)?.state).toBe("retracted");
  expect((await f.db.query("SELECT id FROM memories WHERE client_memory_id=$1", [withdrawn.id])).length).toBe(0);
});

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
  const upstreamCookie = readSecrets(f.dir).account!.cookie;
  await f.remote(`/api/users/${f.ids[0]}`, { disabled: true }, f.admin, "PATCH");
  expect((await f.request("/api/local/team/projects", undefined, second)).status).toBe(401);
  expect(teamKey(f.dir)).toBe("");
  await f.remote(`/api/users/${f.ids[0]}`, { disabled: false }, f.admin, "PATCH");
  expect((await f.remote("/api/me", undefined, upstreamCookie)).status).toBe(401);
  await expect(new TeamClient(f.url, key).call("/v1/team/status")).rejects.toThrow("unauthorized");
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

function accessReader(response: Response) {
  const reader = response.body!.getReader(), decoder = new TextDecoder();
  let buffer = "";
  return { close: () => reader.cancel(), next: async () => {
    while (true) {
      const boundary = buffer.indexOf("\n\n");
      if (boundary >= 0) {
        const event = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2);
        const data = event.split("\n").find(line => line.startsWith("data: "));
        if (data) return JSON.parse(data.slice(6));
      } else {
        const { value, done } = await reader.read();
        if (done) throw new Error("access_stream_closed");
        buffer += decoder.decode(value, { stream: true });
      }
    }
  } };
}

test("team and local clients receive project removal, grants and account deletion immediately", async () => {
  const f = await fixture(), cookie = await f.login();
  const remote = accessReader(await f.remote("/api/events", undefined, readSecrets(f.dir).account!.cookie));
  const local = accessReader(await f.request("/api/local/team/events", undefined, cookie));
  try {
    expect((await remote.next()).project_ids).toEqual([f.projects[0]]);
    expect((await local.next()).project_ids).toEqual([f.projects[0]]);
    await f.remote(`/api/projects/${f.projects[0]}/members/${f.ids[0]}`, undefined, f.admin, "DELETE");
    expect((await remote.next()).project_ids).toEqual([]);
    expect((await local.next()).project_ids).toEqual([]);
    await f.remote(`/api/projects/${f.projects[1]}/members`, { user_id: f.ids[0] }, f.admin);
    expect((await remote.next()).project_ids).toEqual([f.projects[1]]);
    expect((await local.next()).project_ids).toEqual([f.projects[1]]);
    expect((await f.remote(`/api/users/${f.ids[0]}`, undefined, f.admin, "DELETE")).status).toBe(200);
    expect((await remote.next()).user).toBeNull();
    expect((await local.next()).user).toBeNull();
    expect((await f.request("/api/local/team/me", undefined, cookie)).status).toBe(401);
    expect(teamKey(f.dir)).toBe("");
  } finally { await remote.close(); await local.close(); }
}, 10000);

test("account CRUD enforces administrators, validates edits, invalidates reset credentials and retains shared memories on deletion", async () => {
  const f = await fixture();
  await f.login();
  const old = readSecrets(f.dir), memberCookie = old.account!.cookie, id = f.ids[0];
  for (const [method, path, body] of [
    ["GET", "/api/users", undefined], ["GET", `/api/users/${id}`, undefined],
    ["PATCH", `/api/users/${id}`, { name: "forbidden" }], ["DELETE", `/api/users/${id}`, undefined],
  ] as const) expect((await f.remote(path, body, memberCookie, method)).status).toBe(403);
  const adminId = (await (await f.remote("/api/me", undefined, f.admin)).json() as any).user.id;
  expect((await f.remote(`/api/users/${adminId}`, undefined, f.admin, "DELETE")).status).toBe(403);
  expect((await f.remote(`/api/users/${adminId}`, { role: "member" }, f.admin, "PATCH")).status).toBe(403);
  for (const body of [{}, { name: "" }, { email: "invalid" }, { password: "short" }, { role: "invalid" }])
    expect((await f.remote(`/api/users/${id}`, body, f.admin, "PATCH")).status).toBe(400);
  expect((await f.remote(`/api/users/${id}`, { email: "bob@example.test" }, f.admin, "PATCH")).status).toBe(409);
  expect((await f.remote(`/api/users/${id}`, { name: "Updated", email: "updated@example.test", role: "admin" }, f.admin, "PATCH")).status).toBe(200);
  const profile = await (await f.remote(`/api/users/${id}`, undefined, f.admin)).json() as any;
  expect(profile.user.name).toBe("Updated"); expect(profile.user.role).toBe("admin");
  expect(Object.keys(profile.user).sort()).toEqual(["created_at", "disabled", "email", "id", "name", "role"]);
  const upload = await f.remote("/v1/team/memories/batch", { memories: [{
    ...content, client_memory_id: crypto.randomUUID(), repo: "github.com/account/alice", branch: "main", commit: "",
    agent: "codex", created_at: Date.now(), policy_version: 1,
  }] }, "", "POST");
  // A browser session or a missing key cannot substitute for device authorization.
  expect(upload.status).toBe(401);
  const team = new TeamClient(f.url, old.device_key!);
  await team.call("/v1/team/memories/batch", { memories: [{ ...content, client_memory_id: crypto.randomUUID(),
    repo: "github.com/account/alice", branch: "main", commit: "", agent: "codex", created_at: Date.now(), policy_version: 1 }] });
  const replacement = `B2!${crypto.randomUUID()}`;
  expect((await f.remote(`/api/users/${id}`, { password: replacement }, f.admin, "PATCH")).status).toBe(200);
  expect((await f.remote("/api/me", undefined, memberCookie)).status).toBe(401);
  await expect(team.call("/v1/team/status")).rejects.toThrow("unauthorized");
  expect((await f.remote("/api/auth/login", { email: "updated@example.test", password: f.password })).status).toBe(401);
  expect((await f.remote("/api/auth/login", { email: "updated@example.test", password: replacement })).status).toBe(200);
  expect((await f.remote(`/api/users/${id}`, undefined, f.admin, "DELETE")).status).toBe(200);
  expect((await f.remote(`/api/users/${id}`, undefined, f.admin)).status).toBe(404);
  expect((await f.remote(`/api/users/${id}`, { disabled: false }, f.admin, "PATCH")).status).toBe(404);
  expect((await f.remote("/api/auth/login", { email: "updated@example.test", password: replacement })).status).toBe(401);
  expect((await f.db.query("SELECT count(*)::int AS total FROM memories WHERE user_id=$1", [id]))[0].total).toBe(1);
  expect((await f.db.query("SELECT count(*)::int AS total FROM project_members WHERE user_id=$1", [id]))[0].total).toBe(0);
  expect((await f.remote("/api/users", { name: "Replacement", email: "updated@example.test", password: replacement }, f.admin)).status).toBe(201);
});
