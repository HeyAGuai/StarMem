import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalApp } from "../src/local/app.ts";
import { LocalStore } from "../src/local/store.ts";
import { embeddedDatabase, migrate } from "../src/server/db.ts";
import { createTeamApp } from "../src/server/app.ts";

const content = { title: "Local note", type: "discovery" as const, summary: "Test knowledge", facts: [], decisions: [], fixes: [], constraints: [], files: [] };
const cleanup: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const action of cleanup.splice(0).reverse()) await action(); });
function local() {
  const dir = mkdtempSync(join(tmpdir(), "starmem-interactions-")), store = new LocalStore(dir);
  cleanup.push(() => { store.close(); rmSync(dir, { recursive: true }); });
  return { dir, store, ...createLocalApp(store, dir, dir) };
}

test("local filters apply before pagination, honor private scope, and sort across pages", async () => {
  const { store, app } = local();
  const ids = [1, 2, 3, 4].map(n => store.add({ ...content, title: `Record ${n}`, type: n % 2 ? "decision" : "discovery" },
    { cwd: "", repo: "", branch: "", commit: "", agent: "manual", session_id: "", created_at: n }));
  store.review(ids[2].id, { validity: "needs_review", evidence: "proposal", stage: "unknown", note: "" });
  store.update(ids[3].id, { state: "uploaded" });
  const read = async (query: string) => (await (await app.request(`http://127.0.0.1/api/local/memories?${query}`)).json());
  const first = await read("private=1&type=decision&sort=oldest&limit=1");
  expect(first.total).toBe(2); expect(first.memories[0].title).toBe("Record 1"); expect(first.more).toBe(true);
  const second = await read("private=1&type=decision&sort=oldest&limit=1&offset=1");
  expect(second.memories[0].title).toBe("Record 3"); expect(second.more).toBe(false);
  expect((await read("private=1")).total).toBe(3);
  expect((await read("private=1&tab=review")).memories[0].id).toBe(ids[2].id);
  expect((await read("private=1&type=discovery&validity=needs_review")).total).toBe(0);
  expect((await app.request("http://127.0.0.1/api/local/memories?limit=1000")).status).toBe(400);
  expect(first.memories.every((memory: any) => !("cwd" in memory) && !("approved" in memory))).toBe(true);
});

test("local projects work offline, isolate repositories and directories, and scope counts before pagination", async () => {
  const { store, app } = local();
  const add = (repo: string, cwd: string, n: number) => store.add({ ...content, title: `Scoped ${n}`, type: "decision" },
    { repo, cwd, branch: "main", commit: "", agent: "manual", session_id: "", created_at: n });
  const a = [add("github.com/test/alpha", "/workspace/alpha", 1), add("github.com/test/alpha", "/other/clone", 2),
    add("github.com/test/alpha", "/workspace/alpha", 3)];
  store.update(a[2].id, { state: "uploaded" });
  const b = add("github.com/test/beta", "/workspace/beta", 4);
  store.update(b.id, { state: "pending_classification" });
  add("", "/workspace/notes", 5); add("", "/other/notes", 6); add("", "", 7);
  const read = async (query = "") => (await (await app.request(`http://127.0.0.1/api/local/memories?private=1&${query}`)).json());
  const all = await read();
  expect(all.projects).toHaveLength(5); expect(all.total).toBe(6);
  expect(JSON.stringify(all).includes("/workspace") || JSON.stringify(all).includes("/other")).toBe(false);
  const alpha = all.projects.find((p: any) => p.repo === "github.com/test/alpha");
  const beta = all.projects.find((p: any) => p.repo === "github.com/test/beta");
  const first = await read(`local_project=${alpha.id}&limit=1&sort=oldest`);
  expect(first.total).toBe(2); expect(first.more).toBe(true); expect(first.memories[0].id).toBe(a[0].id);
  expect(first.stats.local_only).toBe(2); expect(first.stats.uploaded).toBe(1); expect(first.stats.pending_classification).toBe(0);
  const second = await read(`local_project=${alpha.id}&limit=1&offset=1&sort=oldest`);
  expect(second.memories[0].id).toBe(a[1].id); expect(second.more).toBe(false);
  expect((await read(`local_project=${alpha.id}&type=bugfix`)).total).toBe(0);
  expect((await read(`local_project=${alpha.id}&queue=1`)).total).toBe(0);
  expect((await read(`local_project=${beta.id}&queue=1`)).total).toBe(1);
  const directories = all.projects.filter((p: any) => p.kind === "directory");
  expect(directories[0].id).not.toBe(directories[1].id);
  expect((await read(`local_project=${directories[0].id}`)).total).toBe(1);
  expect((await read(`local_project=${directories[1].id}`)).total).toBe(1);
  const unassigned = all.projects.find((p: any) => p.kind === "unassigned");
  expect((await read(`local_project=${unassigned.id}`)).memories[0].title).toBe("Scoped 7");
  expect((await read()).projects).toEqual(all.projects);
  expect((await app.request("http://127.0.0.1/api/local/memories?local_project=invalid")).status).toBe(400);
  expect((await app.request(`http://127.0.0.1/api/local/memories?local_project=${"a".repeat(64)}`)).status).toBe(404);
});

test("notes and handoffs use the selected local project without changing team authorization", async () => {
  const { store, app } = local();
  const a = store.add({ ...content, title: "Alpha reference" }, { repo: "github.com/test/alpha", cwd: "/workspace/alpha",
    branch: "feature", commit: "", agent: "manual", session_id: "" });
  store.add({ ...content, title: "Beta reference" }, { repo: "github.com/test/beta", cwd: "/workspace/beta",
    branch: "main", commit: "", agent: "manual", session_id: "" });
  const scope = store.projects().find(p => p.repo === a.repo)!;
  const origin = "http://127.0.0.1";
  const added = await app.request(`${origin}/api/local/memories?local_project=${scope.id}`, { method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ ...content, title: "Scoped new note" }) });
  expect(added.status).toBe(201);
  const memory = store.get((await added.json()).id)!;
  expect(memory.repo).toBe(a.repo); expect(memory.cwd === a.cwd).toBe(true); expect(memory.branch).toBe("feature");
  expect(memory.agent).toBe("manual"); expect(memory.state).toBe("local_only");
  const handoff = await (await app.request(`${origin}/api/local/handoff?local_project=${scope.id}`)).json();
  expect(handoff.brief).toContain("Alpha reference"); expect(handoff.brief).not.toContain("Beta reference");
  expect((await app.request(`${origin}/api/local/team/projects`)).status).toBe(401);
});

test("usage filters use stored requests and distinguish missing cache from zero", async () => {
  const { store, app } = local();
  store.recordUsage({ purpose: "observation", input_tokens: 100, cached_tokens: 0, uncached_tokens: 100, output_tokens: 10, recorded_at: Date.now() });
  store.recordUsage({ purpose: "classification", input_tokens: 200, cached_tokens: null, uncached_tokens: null, output_tokens: 20, recorded_at: Date.now() });
  store.recordUsage({ purpose: "observation", input_tokens: 500, cached_tokens: 400, uncached_tokens: 100, output_tokens: 30, recorded_at: Date.now() - 10 * 86400000 });
  const read = async (query: string) => (await (await app.request(`http://127.0.0.1/api/local/usage?${query}`)).json());
  const today = await read("days=1&limit=1");
  expect(today.total).toBe(2); expect(today.more).toBe(true);
  expect(today.summary.input_tokens).toBe(300); expect(today.summary.cached_reported).toBe(1);
  const missing = await read("days=1&purpose=classification");
  expect(missing.summary.cached_tokens).toBeNull(); expect(missing.requests[0].cached_tokens).toBeNull();
  const zero = await read("days=1&purpose=observation");
  expect(zero.summary.cached_tokens).toBe(0); expect(zero.total).toBe(1);
  expect((await read("days=30&purpose=observation")).summary.input_tokens).toBe(600);
});

test("local account bridge keeps upstream credentials server-side, enforces membership and clears only account data", async () => {
  const db = embeddedDatabase(); await migrate(db); cleanup.push(() => db.close());
  const team = createTeamApp(db);
  const teamServer = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: team.fetch }); cleanup.push(() => teamServer.stop(true));
  const teamUrl = teamServer.url.origin;
  const password = `A1!${crypto.randomUUID()}`;
  const setup = await fetch(`${teamUrl}/api/auth/setup`, { method: "POST", headers: { Origin: teamUrl, "Content-Type": "application/json" },
    body: JSON.stringify({ email: "bridge@example.test", name: "Bridge", password, team: "Bridge team" }) });
  expect(setup.status).toBe(201);
  const upstreamCookie = setup.headers.getSetCookie()[0].split(";")[0];
  const project = await (await fetch(`${teamUrl}/api/projects`, { method: "POST",
    headers: { Origin: teamUrl, Cookie: upstreamCookie, "Content-Type": "application/json" }, body: JSON.stringify({ name: "Bridge project" }) })).json() as any;
  const { app, store } = local();
  store.add(content, { repo: "", cwd: "", branch: "", commit: "", agent: "manual", session_id: "" });
  const origin = "http://127.0.0.1:37720";
  const request = (path: string, body?: unknown, cookie = "", method = body ? "POST" : "GET") => app.request(`${origin}${path}`,
    { method, headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  expect((await request("/api/local/team/projects")).status).toBe(401);
  const login = await request("/api/local/team/auth/login", { team_url: teamUrl, email: "bridge@example.test", password });
  expect(login.status).toBe(200);
  const loginText = await login.text();
  expect(loginText.includes(password) || loginText.includes("sm_session")).toBe(false);
  const cookie = login.headers.getSetCookie()[0].split(";")[0];
  expect(cookie.includes(upstreamCookie.split("=")[1])).toBe(false);
  expect(login.headers.getSetCookie()[0].includes("HttpOnly")).toBe(true);
  expect((await (await request("/api/local/team/projects", undefined, cookie)).json()).projects[0].id).toBe(project.id);
  expect((await request(`/api/local/team/projects/${crypto.randomUUID()}/memories`, undefined, cookie)).status).toBe(403);
  expect((await request("/api/local/team/users", undefined, cookie)).status).toBe(404);
  expect((await request("/api/local/team/projects", { name: "No" }, cookie)).status).toBe(404);
  expect((await request("/api/local/team/auth/logout", {}, cookie)).status).toBe(200);
  expect((await request("/api/local/team/projects", undefined, cookie)).status).toBe(401);
  expect((await (await request("/api/local/memories?private=1")).json()).total).toBe(1);
});
