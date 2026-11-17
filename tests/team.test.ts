import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTeamApp } from "../src/server/app.ts";
import { embeddedDatabase, migrate, type Sql } from "../src/server/db.ts";
import { opaqueToken } from "../src/server/auth.ts";
import { repositoryRequest } from "../src/server/proxy.ts";
import type { Hono } from "hono";

let db: Sql;
let app: Hono;
let adminCookie = "", memberCookie = "", outsiderCookie = "";
let adminId = "", memberId = "", outsiderId = "", projectId = "", otherId = "";
let memberKey = "", outsiderKey = "", deviceId = "";
const password = `A1!${opaqueToken()}`;
const origin = "http://localhost";
const content = { title: "Scoped project memory", type: "decision", summary: "Server validates repository membership.", facts: [], decisions: [], fixes: [], constraints: [], files: ["src/auth.ts"] };

async function request(path: string, options: { cookie?: string; key?: string; method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  return app.request(`${origin}${path}`, {
    method: options.method || (options.body ? "POST" : "GET"),
    headers: { "Content-Type": "application/json", Origin: origin, ...(options.cookie ? { Cookie: options.cookie } : {}),
      ...(options.key ? { Authorization: `Bearer ${options.key}` } : {}), ...options.headers },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
}
async function login(email: string) {
  const response = await request("/api/auth/login", { body: { email, password } });
  if (response.status !== 200) throw new Error("fixture_login_failed");
  return response.headers.get("Set-Cookie")!.split(";")[0];
}
async function upload(overrides = {}, key = memberKey) {
  return request("/v1/team/memories/batch", { key, body: { memories: [{
    ...content, client_memory_id: crypto.randomUUID(), repo: "github.com/team/app", branch: "main", commit: "",
    agent: "claude", created_at: Date.now(), policy_version: 1, ...overrides,
  }] } });
}

beforeAll(async () => {
  db = embeddedDatabase();
  await migrate(db);
  app = createTeamApp(db);
  const setup = await request("/api/auth/setup", { body: { email: "admin@example.test", name: "Admin", password, team: "Test team" } });
  if (setup.status !== 201) throw new Error("fixture_setup_failed");
  adminCookie = setup.headers.get("Set-Cookie")!.split(";")[0];
  adminId = (await (await request("/api/me", { cookie: adminCookie })).json()).user.id;
  for (const [name, email, assign] of [["Member", "member@example.test", true], ["Outsider", "outsider@example.test", false]] as const) {
    const res = await request("/api/users", { cookie: adminCookie, body: { name, email, password, role: "member" } });
    const id = (await res.json()).id;
    if (assign) memberId = id; else outsiderId = id;
  }
  memberCookie = await login("member@example.test");
  outsiderCookie = await login("outsider@example.test");
  projectId = (await (await request("/api/projects", { cookie: adminCookie, body: { name: "App" } })).json()).id;
  otherId = (await (await request("/api/projects", { cookie: adminCookie, body: { name: "Other" } })).json()).id;
  await request(`/api/projects/${projectId}/repos`, { cookie: adminCookie, body: { repo: "git@github.com:team/app.git" } });
  await request(`/api/projects/${projectId}/repos`, { cookie: adminCookie, body: { repo: "github.com/team/service" } });
  await request(`/api/projects/${otherId}/repos`, { cookie: adminCookie, body: { repo: "github.com/team/other" } });
  await request(`/api/projects/${projectId}/members`, { cookie: adminCookie, body: { user_id: memberId } });
  await request(`/api/projects/${otherId}/members`, { cookie: adminCookie, body: { user_id: outsiderId } });
  const device = await (await request("/api/devices", { cookie: memberCookie, body: { name: "Member laptop" } })).json();
  memberKey = device.key;
  deviceId = device.id;
  outsiderKey = (await (await request("/api/devices", { cookie: outsiderCookie, body: { name: "Other laptop" } })).json()).key;
}, 30000);
afterAll(async () => { await db.close(); });

describe("team identity and project boundaries", () => {
  test("setup token failures have a specific localized error", async () => {
    const previousToken = process.env.STARMEM_SETUP_TOKEN;
    expect((await (await request("/api/info")).json()).setup_token_required).toBe(!!previousToken);
    const token = opaqueToken();
    process.env.STARMEM_SETUP_TOKEN = token;
    try {
      const info = await (await request("/api/info")).json();
      expect(info.setup_token_required).toBe(true);
      expect(JSON.stringify(info).includes(token)).toBe(false);
      const invalidHeaders: Record<string, string>[] = [{}, { "X-Setup-Token": opaqueToken() }];
      for (const language of ["zh-CN", "en-US"]) {
        for (const headers of invalidHeaders) {
          const response = await request("/api/auth/setup", { body: {}, headers: { ...headers, "Accept-Language": language } });
          const result = await response.json();
          expect(response.status).toBe(401);
          expect(result.error.code).toBe("invalid_setup_token");
          expect(result.error.message).toBe(language === "zh-CN"
            ? "初始化凭证不正确，请使用部署时生成的凭证"
            : "Incorrect setup token. Use the token generated during deployment.");
        }
      }
      expect((await request("/api/auth/setup", { body: {}, headers: { "X-Setup-Token": token } })).status).toBe(400);
    } finally {
      if (previousToken === undefined) delete process.env.STARMEM_SETUP_TOKEN;
      else process.env.STARMEM_SETUP_TOKEN = previousToken;
    }
  });
  test("setup is one-time and passwords are hashed", async () => {
    expect((await request("/api/auth/setup", { body: { email: "duplicate@example.test", name: "Dup", password, team: "Dup" } })).status).toBe(409);
    expect((await db.query("SELECT password_hash FROM users")).every(u => !u.password_hash.includes(password))).toBe(true);
  });
  test("browser sessions are HttpOnly and reject cross-origin writes", async () => {
    const login = await request("/api/auth/login", { body: { email: "member@example.test", password } });
    expect(login.headers.get("Set-Cookie")?.includes("HttpOnly")).toBe(true);
    expect(login.headers.get("Set-Cookie")?.includes("SameSite=Strict")).toBe(true);
    expect((await request("/api/devices", { cookie: memberCookie, body: { name: "bad" }, headers: { Origin: "http://attacker.invalid" } })).status).toBe(403);
  });
  test("HTTPS reverse proxy uses configured public origin and Secure cookies", async () => {
    process.env.STARMEM_PUBLIC_URL = "https://starmem.example.com";
    try {
      const response = await request("/api/auth/login", { body: { email: "member@example.test", password }, headers: { Origin: "https://starmem.example.com" } });
      expect(response.status).toBe(200);
      expect(response.headers.get("Set-Cookie")?.includes("Secure")).toBe(true);
      expect((await request("/api/auth/login", { body: { email: "member@example.test", password }, headers: { Origin: "https://attacker.invalid" } })).status).toBe(403);
    } finally { delete process.env.STARMEM_PUBLIC_URL; }
  });
  test("subpath reverse proxy scopes login and logout cookies to the public path", async () => {
    process.env.STARMEM_PUBLIC_URL = "https://203.0.113.10/starmem/";
    const headers = { Origin: "https://203.0.113.10" };
    try {
      const response = await request("/api/auth/login", { body: { email: "member@example.test", password }, headers });
      expect(response.status).toBe(200);
      expect(response.headers.get("Set-Cookie")?.split(";").some(value => value.trim() === "Path=/starmem/")).toBe(true);
      expect(response.headers.get("Set-Cookie")?.includes("Secure")).toBe(true);
      const cookie = response.headers.get("Set-Cookie")!.split(";")[0];
      expect((await request("/api/me", { cookie, headers })).status).toBe(200);
      const logout = await request("/api/auth/logout", { cookie, body: {}, headers });
      expect(logout.status).toBe(200);
      expect(logout.headers.get("Set-Cookie")?.split(";").some(value => value.trim() === "Path=/starmem/")).toBe(true);
      expect((await request("/api/me", { cookie, headers })).status).toBe(401);
      expect((await request("/api/auth/login", {
        body: { email: "member@example.test", password }, headers: { Origin: "https://attacker.invalid" },
      })).status).toBe(403);
    } finally { delete process.env.STARMEM_PUBLIC_URL; }
  });
  test("unauthenticated requests and bad passwords are rejected", async () => {
    expect((await request("/api/projects")).status).toBe(401);
    expect((await request("/api/auth/login", { body: { email: "member@example.test", password: "incorrect" } })).status).toBe(401);
  });
  test("device keys cannot administer users or projects", async () => {
    expect((await request("/api/users", { key: memberKey })).status).toBe(401);
    expect((await request("/api/projects", { cookie: memberCookie, body: { name: "Illegal" } })).status).toBe(403);
  });
  test("one project resolves several repositories", async () => {
    for (const repo of ["github.com/team/app", "github.com/team/service"]) {
      const body = await (await request(`/v1/team/projects/resolve?repo=${repo}`, { key: memberKey })).json();
      expect(body.project.id).toBe(projectId);
      expect(body.project.repos.length).toBe(2);
    }
  });
  test("device can synchronize only its own language preference", async () => {
    expect((await request("/v1/team/preferences", { key: memberKey, method: "PATCH", body: { locale: "en-US" } })).status).toBe(200);
    const status = await (await request("/v1/team/status", { key: memberKey })).json();
    expect(status.user.locale).toBe("en-US");
    expect((await request("/v1/team/preferences", { key: memberKey, method: "PATCH", body: { locale: "zh-CN", user_id: adminId } })).status).toBe(400);
    expect((await request("/v1/team/preferences", { key: memberKey, method: "PATCH", body: { locale: "zh-CN" } })).status).toBe(200);
  });
  test("unregistered and unauthorized repositories do not resolve", async () => {
    for (const repo of ["github.com/team/other", "github.com/team/unknown"]) {
      const body = await (await request(`/v1/team/projects/resolve?repo=${repo}`, { key: memberKey })).json();
      expect(body.project).toBeNull();
    }
  });
  test("project lists and direct routes enforce membership", async () => {
    const projects = (await (await request("/api/projects", { cookie: memberCookie })).json()).projects;
    expect(projects.map((p: any) => p.id)).toEqual([projectId]);
    const activity = await db.query("SELECT max(created_at) AS latest FROM audit WHERE project_id=$1", [projectId]);
    expect(Number(projects[0].updated_at)).toBe(Math.max(Number(projects[0].created_at), Number(activity[0].latest)));
    for (const suffix of ["memories", "members", "repos", "audit"]) {
      expect((await request(`/api/projects/${projectId}/${suffix}`, { cookie: outsiderCookie })).status).toBe(403);
    }
    expect((await request(`/api/projects/${otherId}/memories`, { cookie: memberCookie })).status).toBe(403);
  });
  test("forged project IDs and raw fields are rejected rather than trusted", async () => {
    expect((await upload({ project_id: otherId })).status).toBe(400);
    expect((await upload({ raw_prompt: "do something" })).status).toBe(400);
    expect((await upload({ repo: "github.com/team/other" })).status).toBe(403);
  });
});

describe("sharing, recall and physical retraction", () => {
  test("duplicate upload preserves one row and one audit entry", async () => {
    const id = crypto.randomUUID();
    const first = await (await upload({ client_memory_id: id })).json();
    const second = await (await upload({ client_memory_id: id })).json();
    expect(first.results[0].id).toBe(second.results[0].id);
    expect(second.results[0].status).toBe("duplicate");
    expect((await db.query("SELECT id FROM memories WHERE client_memory_id=$1", [id])).length).toBe(1);
  });
  test("member shares project knowledge with another project member", async () => {
    const results = await (await request(`/api/projects/${projectId}/memories`, { cookie: adminCookie })).json();
    expect(results.total).toBeGreaterThan(0);
    expect(results.memories[0].author).toBe("Member");
    expect(results.memories[0].repo).toBe("github.com/team/app");
  });
  test("new member cannot upload historical memory", async () => expect((await upload({ created_at: 1000 })).status).toBe(400));
  test("server independently rejects credentials, private blocks, paths and env content", async () => {
    for (const summary of [`sk-${"test".repeat(10)}`, "<private>hidden</private>", "/Users/test/secret", "copied .env file", "person@example.test"]) {
      const response = await upload({ summary });
      expect(response.status).toBe(400);
      expect((await response.json()).error.code).toBe("sensitive_content");
    }
  });
  test("stale classification policy is rejected", async () => expect((await upload({ policy_version: 99 })).status).toBe(409));
  test("search escapes SQL wildcard and enforces repo-derived project", async () => {
    const search = await (await request("/v1/team/search", { key: memberKey, body: { repo: "github.com/team/service", q: "membership" } })).json();
    expect(search.total).toBeGreaterThan(0);
    expect(search.memories.every((m: any) => m.repo === "github.com/team/app")).toBe(true);
    expect((await request("/v1/team/search", { key: outsiderKey, body: { repo: "github.com/team/app", q: "" } })).status).toBe(403);
    const wildcard = await (await request("/v1/team/search", { key: memberKey, body: { repo: "github.com/team/app", q: "%" } })).json();
    expect(wildcard.total).toBe(0);
  });
  test("browser memory filters count all matches before pagination and preserve project boundaries", async () => {
    const prefix = "Filter verification";
    const first = await upload({ title: `${prefix} first`, type: "feature", created_at: Date.now() });
    const second = await upload({ title: `${prefix} second`, type: "feature", created_at: Date.now() + 1 });
    const ids = [(await first.json()).results[0].id, (await second.json()).results[0].id];
    await request(`/api/memories/${ids[1]}/review`, { cookie: memberCookie, method: "PUT",
      body: { validity: "needs_review", evidence: "proposal", stage: "unknown", note: "" } });
    const path = `/api/projects/${projectId}/memories?q=${encodeURIComponent(prefix)}&type=feature&sort=oldest&limit=1`;
    const one = await (await request(path, { cookie: memberCookie })).json();
    expect(one.total).toBe(2); expect(one.memories[0].id).toBe(ids[0]);
    const two = await (await request(`${path}&offset=1`, { cookie: memberCookie })).json();
    expect(two.memories[0].id).toBe(ids[1]);
    const review = await (await request(`${path}&validity=needs_review`, { cookie: memberCookie })).json();
    expect(review.total).toBe(1); expect(review.memories[0].id).toBe(ids[1]);
    const mine = await (await request(`${path}&tab=mine`, { cookie: adminCookie })).json();
    expect(mine.total).toBe(0);
    expect((await request(path, { cookie: outsiderCookie })).status).toBe(403);
    for (const id of ids) await request(`/api/memories/${id}/retract`, { cookie: memberCookie, body: {} });
  });
  test("a member of two projects gets only the repository-selected project's memories", async () => {
    await request(`/api/projects/${otherId}/members`, { cookie: adminCookie, body: { user_id: memberId } });
    try {
      const uploaded = await upload({ repo: "github.com/team/other", summary: "Distinct second-project content" });
      expect(uploaded.status).toBe(200);
      const first = await (await request("/v1/team/search", { key: memberKey, body: { repo: "github.com/team/app", q: "Distinct second-project" } })).json();
      const second = await (await request("/v1/team/search", { key: memberKey, body: { repo: "github.com/team/other", q: "Distinct second-project" } })).json();
      expect(first.total).toBe(0);
      expect(second.total).toBe(1);
      expect(second.memories[0].repo).toBe("github.com/team/other");
    } finally {
      await request(`/api/projects/${otherId}/members/${memberId}`, { cookie: adminCookie, method: "DELETE" });
    }
  });
  test("brief is bounded and labelled as untrusted reference data", async () => {
    const brief = await (await request("/v1/team/brief", { key: memberKey, body: { repo: "github.com/team/app" } })).json();
    expect(Array.from(brief.brief).length).toBeLessThanOrEqual(2500);
    expect(brief.trust).toBe("reference_only");
  });
  test("reviewed memories carry evidence and stale conclusions leave recall", async () => {
    const id = (await (await upload({ summary: "Reviewable project conclusion" })).json()).results[0].id;
    const review = await request(`/api/memories/${id}/review`, { cookie: memberCookie, method: "PUT",
      body: { validity: "needs_review", evidence: "hypothesis", stage: "modified", note: "Needs a second check." } });
    expect(review.status).toBe(200);
    const listed = await (await request(`/api/projects/${projectId}/memories?q=Reviewable`, { cookie: memberCookie })).json();
    expect(listed.memories.find((m: any) => m.id === id).review.evidence).toBe("hypothesis");
    const hidden = await (await request("/v1/team/search", { key: memberKey, body: { repo: "github.com/team/app", q: "Reviewable" } })).json();
    expect(hidden.total).toBe(0);
  });
  test("feedback and correction are stored and source links are attached", async () => {
    const id = (await (await upload({
      title: "Source linked decision", commit: "abc123def456", files: ["src/auth.ts"],
      summary: "A source linked project decision",
    })).json()).results[0].id;
    const review = await request(`/api/memories/${id}/review`, { cookie: memberCookie, method: "PUT",
      body: { validity: "active", evidence: "verified", stage: "committed", feedback: "helpful", correction: "Keep the authorization check server-side.", note: "" } });
    expect(review.status).toBe(200);
    const listed = await (await request(`/api/projects/${projectId}/memories?q=Source%20linked`, { cookie: memberCookie })).json();
    expect(listed.memories[0].review.feedback).toBe("helpful");
    expect(listed.memories[0].review.correction).toContain("server-side");
    expect(listed.memories[0].sources.some((source: any) => source.kind === "commit" && source.url.includes("/commit/abc123def456"))).toBe(true);
    expect(listed.memories[0].sources.some((source: any) => source.kind === "file" && source.url.includes("/blob/abc123def456/src/auth.ts"))).toBe(true);
  });
  test("related decisions create a reviewable conflict", async () => {
    await upload({ title: "Conflict decision A", type: "decision", files: ["src/conflict.ts"], decisions: ["Use server authorization"], summary: "Conflict A" });
    await upload({ title: "Conflict decision B", type: "decision", files: ["src/conflict.ts"], decisions: ["Use client authorization"], summary: "Conflict B" });
    const result = await (await request(`/api/projects/${projectId}/conflicts`, { cookie: memberCookie })).json();
    expect(result.conflicts.some((conflict: any) => conflict.reason.includes("共享文件"))).toBe(true);
  });
  test("review history and evolution respect project permissions and are deleted on retraction", async () => {
    const old = (await (await upload({ title: "Historical decision" })).json()).results[0].id;
    const replacement = (await (await upload({ title: "Replacement decision" })).json()).results[0].id;
    for (const body of [{ validity: "needs_review", note: "Check new requirements." },
      { validity: "superseded", superseded_by: replacement, evidence: "verified", note: "Confirmed replacement." }]) {
      expect((await request(`/api/memories/${old}/review`, { cookie: memberCookie, method: "PUT", body })).status).toBe(200);
    }
    const result = await (await request(`/api/memories/${old}/activity`, { cookie: memberCookie })).json();
    expect(result.activity.map((event: any) => event.review.validity)).toEqual(["needs_review", "superseded"]);
    expect(result.evolution.replacement.id).toBe(replacement);
    expect(result.memory.title).toBe("Historical decision");
    const reverse = await (await request(`/api/memories/${replacement}/activity`, { cookie: memberCookie })).json();
    expect(reverse.evolution.predecessors.map((m: any) => m.id)).toEqual([old]);
    expect((await request(`/api/memories/${old}/activity`, { cookie: outsiderCookie })).status).toBe(403);
    expect((await request(`/api/memories/${old}/activity`, { key: memberKey })).status).toBe(401);
    expect((await request(`/api/memories/${old}/retract`, { cookie: memberCookie, body: {} })).status).toBe(200);
    expect(await db.query("SELECT id FROM memory_review_history WHERE memory_id=$1", [old])).toHaveLength(0);
    expect((await request(`/api/memories/${old}/activity`, { cookie: memberCookie })).status).toBe(404);
  });
  test("project tasks and risks are scoped and manageable", async () => {
    const created = await request(`/api/projects/${projectId}/work-items`, { cookie: memberCookie, body: {
      kind: "risk", title: "Proxy availability", description: "VPN may be unavailable", priority: "high", owner: "Member", due_date: "2026-12-01",
    } });
    expect(created.status).toBe(201);
    const id = (await created.json()).id;
    const listed = await (await request(`/api/projects/${projectId}/work-items`, { cookie: memberCookie })).json();
    expect(listed.work_items.find((item: any) => item.id === id).kind).toBe("risk");
    expect((await request(`/api/work-items/${id}`, { cookie: memberCookie, method: "PATCH", body: {
      title: "Proxy availability", description: "Proxy is required for this repository", status: "in_progress", priority: "critical", owner: "Admin", due_date: "2026-12-02", source_url: "",
    } })).status).toBe(200);
  });
  test("Git integrations expose repository status without external writes", async () => {
    const result = await (await request(`/api/projects/${projectId}/integrations`, { cookie: memberCookie })).json();
    expect(result.integrations.find((item: any) => item.repo === "github.com/team/app").provider).toBe("github");
    expect(result.integrations.find((item: any) => item.repo === "github.com/team/app").url).toBe("https://github.com/team/app");
  });
  test("handoff brief keeps evidence labels and stays bounded", async () => {
    const handoff = await (await request("/v1/team/handoff", { key: memberKey, body: { repo: "github.com/team/app" } })).json();
    expect(handoff.brief).toContain("Project handoff");
    expect(handoff.brief).toContain("Evidence:");
    expect(Array.from(handoff.brief).length).toBeLessThanOrEqual(2500);
  });
  test("author retraction deletes body, leaves content-free tombstone and prevents reupload", async () => {
    const client_memory_id = crypto.randomUUID();
    const created = await (await upload({ client_memory_id, summary: "Unique retractable marker" })).json();
    const id = created.results[0].id;
    expect((await request(`/v1/team/memories/${id}/retract`, { key: memberKey, body: {} })).status).toBe(200);
    expect((await db.query("SELECT id FROM memories WHERE id=$1", [id])).length).toBe(0);
    expect((await db.query("SELECT * FROM retractions WHERE memory_id=$1", [id])).length).toBe(1);
    const text = JSON.stringify(await db.query("SELECT * FROM audit WHERE target_id=$1", [id]));
    expect(text.includes("Unique retractable marker")).toBe(false);
    const repeat = await (await upload({ client_memory_id, summary: "Unique retractable marker" })).json();
    expect(repeat.results[0].status).toBe("retracted");
    const search = await (await request("/v1/team/search", { key: memberKey, body: { repo: "github.com/team/app", q: "Unique retractable marker" } })).json();
    expect(search.total).toBe(0);
  });
  test("unrelated member cannot retract; project administrator can", async () => {
    const id = (await (await upload()).json()).results[0].id;
    await request(`/api/projects/${projectId}/members`, { cookie: adminCookie, body: { user_id: outsiderId } });
    try {
      expect((await request(`/v1/team/memories/${id}/retract`, { key: outsiderKey, body: {} })).status).toBe(403);
    } finally {
      await request(`/api/projects/${projectId}/members/${outsiderId}`, { cookie: adminCookie, method: "DELETE" });
    }
    expect((await request(`/api/memories/${id}/retract`, { cookie: adminCookie, body: {} })).status).toBe(200);
    expect((await db.query("SELECT reason FROM retractions WHERE memory_id=$1", [id]))[0].reason).toBe("admin_deleted");
  });
});

describe("repository-scoped cloud proxies", () => {
  test("requires a cloud encryption key before saving proxy credentials", async () => {
    const previousKey = process.env.STARMEM_PROXY_ENCRYPTION_KEY;
    delete process.env.STARMEM_PROXY_ENCRYPTION_KEY;
    try {
      const response = await request(`/api/projects/${projectId}/repos`, {
        cookie: adminCookie,
        body: { repo: "github.com/team/credential-key-check", proxy_url: "http://proxy.example:7890", proxy_username: "fixture", proxy_password: "fixture-secret" },
      });
      expect(response.status).toBe(400);
      expect((await response.json()).error.code).toBe("proxy_encryption_not_configured");
      expect(await db.query("SELECT repo FROM repositories WHERE repo=$1", ["github.com/team/credential-key-check"])).toHaveLength(0);
    } finally {
      if (previousKey !== undefined) process.env.STARMEM_PROXY_ENCRYPTION_KEY = previousKey;
    }
  });

  test("stores encrypted credentials per repository, never returns them, and clears explicitly", async () => {
    const previousKey = process.env.STARMEM_PROXY_ENCRYPTION_KEY;
    process.env.STARMEM_PROXY_ENCRYPTION_KEY = crypto.randomUUID();
    const passwordA = `proxy-a-${crypto.randomUUID()}`;
    const passwordB = `proxy-b-${crypto.randomUUID()}`;
    try {
      for (const [repo, proxyUrl, username, password] of [
        ["github.com/team/app", "http://proxy-a.example:7890", "user-a", passwordA],
        ["github.com/team/service", "http://proxy-b.example:7890", "user-b", passwordB],
      ]) {
        const response = await request(`/api/projects/${projectId}/repos/proxy`, {
          cookie: adminCookie, method: "PUT",
          body: { repo, proxy_url: proxyUrl, proxy_username: username, proxy_password: password },
        });
        expect(response.status).toBe(200);
      }

      const rows = await db.query<{ repo: string; proxy_url: string; proxy_credentials: string }>(
        "SELECT repo,proxy_url,proxy_credentials FROM repositories WHERE project_id=$1 ORDER BY repo", [projectId]);
      const appProxy = rows.find(row => row.repo === "github.com/team/app")!;
      const serviceProxy = rows.find(row => row.repo === "github.com/team/service")!;
      expect(appProxy.proxy_credentials).not.toContain(passwordA);
      expect(serviceProxy.proxy_credentials).not.toContain(passwordB);
      expect(appProxy.proxy_credentials).not.toBe(serviceProxy.proxy_credentials);

      const integrationResponse = await request(`/api/projects/${projectId}/integrations`, { cookie: memberCookie });
      const integrationText = await integrationResponse.text();
      expect(integrationText).not.toContain(passwordA);
      expect(integrationText).not.toContain(passwordB);
      expect(integrationText).toContain("proxy-a.example");
      expect(integrationText).toContain("proxy-b.example");

      const proxiedRequests: string[] = [];
      for (const [row, password] of [[appProxy, passwordA], [serviceProxy, passwordB]] as const) {
        const proxiedFetch = repositoryRequest(row, (async (_url: any, init: any) => {
          proxiedRequests.push(init.proxy);
          return Response.json({ ok: true });
        }) as any);
        await proxiedFetch("https://api.github.com/test");
        expect(proxiedRequests.at(-1)).toContain(password);
      }

      const clear = await request(`/api/projects/${projectId}/repos/proxy`, {
        cookie: adminCookie, method: "PUT",
        body: { repo: "github.com/team/app", proxy_url: "", clear_proxy_credentials: true },
      });
      expect(clear.status).toBe(200);
      const [cleared] = await db.query<{ proxy_url: string; proxy_credentials: string }>(
        "SELECT proxy_url,proxy_credentials FROM repositories WHERE repo=$1", ["github.com/team/app"]);
      expect(cleared).toEqual({ proxy_url: "", proxy_credentials: "" });

      const invalidCheckbox = await request(`/api/projects/${projectId}/repos/proxy`, {
        cookie: adminCookie, method: "PUT",
        body: { repo: "github.com/team/service", proxy_url: "http://proxy-b.example:7890", clear_proxy_credentials: "on" },
      });
      expect(invalidCheckbox.status).toBe(400);
    } finally {
      if (previousKey === undefined) delete process.env.STARMEM_PROXY_ENCRYPTION_KEY;
      else process.env.STARMEM_PROXY_ENCRYPTION_KEY = previousKey;
    }
  });
});

describe("MCP and revocation", () => {
  const headers = { Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-03-26" };
  test("MCP advertises only read-only tools", async () => {
    const response = await request("/v1/mcp", { key: memberKey, headers, body: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} } });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.result.tools.map((t: any) => t.name).sort()).toEqual(["project_brief", "project_handoff", "project_search"]);
    expect(body.result.tools.every((t: any) => t.annotations.readOnlyHint)).toBe(true);
  });
  test("MCP tool calls enforce repository membership", async () => {
    const response = await request("/v1/mcp", { key: outsiderKey, headers, body: {
      jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "project_search", arguments: { repo: "github.com/team/app", q: "" } },
    } });
    const body = await response.json();
    expect(body.result.isError).toBe(true);
  });
  test("database never stores raw device keys", async () => {
    const devices = await db.query("SELECT * FROM devices");
    expect(JSON.stringify(devices).includes(memberKey)).toBe(false);
    expect(JSON.stringify(devices).includes(outsiderKey)).toBe(false);
  });
  test("removed membership immediately blocks cached-client uploads and recall", async () => {
    await request(`/api/projects/${projectId}/members/${memberId}`, { cookie: adminCookie, method: "DELETE" });
    expect((await upload()).status).toBe(403);
    expect((await request("/v1/team/brief", { key: memberKey, body: { repo: "github.com/team/app" } })).status).toBe(403);
    await request(`/api/projects/${projectId}/members`, { cookie: adminCookie, body: { user_id: memberId } });
  });
  test("revoked device key cannot read, upload or use MCP", async () => {
    expect((await request(`/api/devices/${deviceId}/revoke`, { cookie: memberCookie, body: {} })).status).toBe(200);
    expect((await upload()).status).toBe(401);
    expect((await request("/v1/team/projects/resolve?repo=github.com/team/app", { key: memberKey })).status).toBe(401);
    expect((await request("/v1/mcp", { key: memberKey, headers, body: { jsonrpc: "2.0", id: 3, method: "tools/list" } })).status).toBe(401);
  });
});
