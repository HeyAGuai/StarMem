import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { LocalStore } from "../src/local/store.ts";
import { createLocalApp } from "../src/local/app.ts";
import { recallLocal } from "../src/local/recall.ts";
import { observeSession } from "../src/local/observer.ts";
import { SyncEngine, TeamClient } from "../src/local/sync.ts";
import { readConfig } from "../src/local/config.ts";

const repo = "github.com/fixture/lifecycle";
const content = { title: "Authorization decision", type: "decision" as const, summary: "Enforce project membership.", facts: [], decisions: [], fixes: [], constraints: [], files: ["src/auth.ts"] };
const fixtures: { dir: string; store: LocalStore }[] = [];
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "starmem-lifecycle-"));
  const store = new LocalStore(join(dir, "data"));
  fixtures.push({ dir, store });
  const git = (...args: string[]) => {
    const result = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
    if (result.status !== 0) throw new Error("fixture_git_failed");
    return result.stdout.trim();
  };
  git("init", "-q", "-b", "main");
  git("remote", "add", "origin", `https://${repo}.git`);
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "src/auth.ts"), "export const membership = true;\n");
  git("add", "src/auth.ts");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "commit", "-qm", "Fixture baseline");
  const add = (overrides = {}, meta = {}) => store.add({ ...content, ...overrides }, {
    repo, cwd: dir, branch: "main", commit: git("rev-parse", "HEAD"), agent: "codex", session_id: "session", ...meta,
  });
  return { dir, store, add, git, ...createLocalApp(store, join(dir, "data"), dir) };
}
afterEach(() => {
  for (const { dir, store } of fixtures.splice(0)) { store.close(); rmSync(dir, { recursive: true }); }
});
const get = (app: any, path: string) => app.request(`http://127.0.0.1:37720${path}`);
const post = (app: any, path: string) => app.request(`http://127.0.0.1:37720${path}`, {
  method: "POST", headers: { Origin: "http://127.0.0.1:37720" },
});

test("SessionStart uses ranked recall, filters stale records and preserves the brief budget", () => {
  const { dir, store, add } = fixture();
  add({ title: "Relevant older decision", summary: "Keep membership on the server." }, { created_at: 10 });
  for (let i = 0; i < 10; i++) add({ title: `Unrelated ${i}`, summary: "Unrelated behavior", files: [] }, { created_at: 20 + i });
  const stale = add({ title: "Do not inject stale decision" });
  store.review(stale.id, { validity: "needs_review" });
  writeFileSync(join(dir, "src/auth.ts"), "export const membership = false;\n");
  const result = spawnSync("bun", [join(import.meta.dir, "../src/cli.ts"), "hook", "codex"], {
    cwd: dir, env: { ...process.env, STARMEM_DATA_DIR: join(dir, "data") },
    input: JSON.stringify({ session_id: "start", cwd: dir, hook_event_name: "SessionStart" }), encoding: "utf8",
  });
  expect(result.status).toBe(0);
  const brief = JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
  expect(brief).toContain("Relevant older decision");
  expect(brief).not.toContain("Do not inject stale decision");
  expect(Array.from(brief).length).toBeLessThanOrEqual(2500);
});

test.each([false, true])("team authority prevents local uploaded copies returning, offline=%s", async offline => {
  const { store, add } = fixture();
  const uploaded = add({ title: "Outdated team conclusion" });
  store.update(uploaded.id, { state: "uploaded", remote_id: crypto.randomUUID() });
  add({ title: "Private current conclusion" });
  const team = new TeamClient("http://fixture.invalid", "fixture");
  team.call = async () => { if (offline) throw new Error("unavailable"); return { memories: [] }; };
  const result = await recallLocal(store, repo, { q: "", files: [], branch: "main" }, "brief", team);
  expect(result.brief).not.toContain("Outdated team conclusion");
  expect(result.brief).toContain("Private current conclusion");
  if (offline) expect(result.team_error).toBe("team_unavailable");
});

test("privacy activity only considers the current batch without retaining event text", async () => {
  const { dir, store, app } = fixture();
  store.capture({ id: "private", session_id: "one", cwd: dir, agent: "codex", event: "PostToolUse", content: "<private>fictional-private-marker</private>" });
  await observeSession(store, "one", async () => '<skip_summary reason="noise"/>');
  store.capture({ id: "public", session_id: "one", cwd: dir, agent: "codex", event: "Stop", content: "Verified behavior" });
  const [memory] = await observeSession(store, "one", async () => "<observation><type>decision</type><title>Public decision</title><narrative>Keep membership.</narrative></observation>");
  const response = await get(app, `/api/local/memories/${memory.id}/activity`);
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result.activity.find((event: any) => event.kind === "privacy").status).toBe("passed");
  expect(result.activity.find((event: any) => event.kind === "privacy").privacy_scope).toBeUndefined();
  expect(JSON.stringify(result)).not.toContain("fictional-private-marker");
  expect(memory.state).toBe("pending_classification");
});

test("processing activity persists classification, failed upload and successful retry", async () => {
  const { dir, store, add, app } = fixture();
  const memory = add();
  const team = new TeamClient("http://fixture.invalid", "fixture");
  team.resolve = async () => ({ id: crypto.randomUUID(), name: "Fixture", joined_at: 1, policy_version: 1, policy_prompt: "", repos: [repo] });
  let attempts = 0;
  team.call = async () => {
    if (++attempts === 1) throw new Error("fictional-provider-body-must-not-persist");
    return { results: [{ id: crypto.randomUUID(), status: "uploaded" }] };
  };
  const engine = new SyncEngine(store, () => ({ ...readConfig(join(dir, "data")), connected_at: 1 }), team,
    async () => JSON.stringify({ decision: "share", reason: "project_decision", memory: content }));
  await engine.process(memory);
  expect(store.get(memory.id)?.state).toBe("failed_retrying");
  await engine.process(store.get(memory.id)!);
  const result = await (await get(app, `/api/local/memories/${memory.id}/activity`)).json();
  expect(result.activity.some((event: any) => event.kind === "classification" && event.status === "approved")).toBe(true);
  expect(result.activity.some((event: any) => event.kind === "upload" && event.status === "failed_retrying" && event.next_retry > 0)).toBe(true);
  expect(result.activity.some((event: any) => event.kind === "upload" && event.status === "uploaded")).toBe(true);
  expect(JSON.stringify(result)).not.toContain("fictional-provider-body-must-not-persist");
});

test("local review history and replacement links survive subsequent reviews", async () => {
  const { store, add, app, dir } = fixture();
  const old = add({ title: "Previous decision" }), replacement = add({ title: "Current decision" });
  store.review(old.id, { validity: "needs_review", note: "Check the evidence." });
  store.review(old.id, { validity: "superseded", superseded_by: replacement.id, evidence: "verified", note: "New requirement." });
  const oldActivity = await (await get(app, `/api/local/memories/${old.id}/activity`)).json();
  expect(oldActivity.activity.filter((event: any) => event.kind === "review").map((event: any) => event.review.validity)).toEqual(["needs_review", "superseded"]);
  expect(oldActivity.evolution.replacement.id).toBe(replacement.id);
  const currentActivity = await (await get(app, `/api/local/memories/${replacement.id}/activity`)).json();
  expect(currentActivity.evolution.predecessors.map((m: any) => m.id)).toEqual([old.id]);
  expect((await recallLocal(store, repo, { q: "", files: [], branch: "" }, "brief")).brief).not.toContain("Previous decision");
  const reopened = new LocalStore(join(dir, "data"));
  try { expect(reopened.activity(old.id).activity.filter(event => event.kind === "review")).toHaveLength(2); }
  finally { reopened.close(); }
});

test.each(["event", "output"] as const)("private %s labels preserve sanitized project knowledge", async scope => {
  const { dir, store } = fixture();
  store.capture({ id: "one", session_id: "one", cwd: dir, agent: "codex", event: "Stop",
    content: scope === "event" ? "<private>fictional-input-marker</private>" : "Verified decision" });
  const [memory] = await observeSession(store, "one", async () =>
    `<observation><type>decision</type><title>Project decision</title><narrative>${scope === "output" ? "<private>fictional-output-marker</private>" : "Verified behavior"}</narrative></observation>`);
  expect(memory.state).toBe("pending_classification");
  const activity = store.activity(memory.id).activity;
  expect(activity.find(event => event.kind === "privacy")?.status).toBe("passed");
  expect(memory.summary).not.toContain("<private>");
  expect(JSON.stringify(activity).includes("fictional-")).toBe(false);
});

test("private model output does not block an independent public observation in the same response", async () => {
  const { dir, store } = fixture();
  store.capture({ id: "one", session_id: "one", cwd: dir, agent: "codex", event: "Stop", content: "Verified project changes" });
  const memories = await observeSession(store, "one", async () =>
    "<observation><type>decision</type><title>Private decision</title><narrative><private>fictional-private-fact</private></narrative></observation>" +
    "<observation><type>decision</type><title>Public decision</title><narrative>Use repository membership.</narrative></observation>");
  expect(memories.find(memory => memory.title === "Private decision")?.state).toBe("pending_classification");
  expect(memories.find(memory => memory.title === "Public decision")?.state).toBe("pending_classification");
});

test("upgrading an existing store preserves memories without inventing processing history", () => {
  const { dir, store, add } = fixture();
  const memory = add();
  store.db.exec("DROP TABLE memory_activity");
  const upgraded = new LocalStore(join(dir, "data"));
  try {
    expect(upgraded.get(memory.id)?.title).toBe(memory.title);
    expect(upgraded.activity(memory.id).activity).toEqual([]);
    upgraded.review(memory.id, { validity: "needs_review" });
    expect(upgraded.activity(memory.id).activity).toHaveLength(1);
  } finally { upgraded.close(); }
});

test("file freshness includes working changes without changing validity or recording file contents", async () => {
  const { store, add, app, dir } = fixture();
  const memory = add();
  let response = await post(app, `/api/local/memories/${memory.id}/check-files`);
  expect(response.status).toBe(200);
  expect((await response.json()).status).toBe("unchanged");
  writeFileSync(join(dir, "src/auth.ts"), "export const revised = true;\n");
  response = await post(app, `/api/local/memories/${memory.id}/check-files`);
  const freshness = await response.json();
  expect(freshness.status).toBe("changed");
  expect(freshness.files).toEqual(["src/auth.ts"]);
  expect(store.get(memory.id)?.review.validity).toBe("active");
  const activity = await (await get(app, `/api/local/memories/${memory.id}/activity`)).json();
  expect(JSON.stringify(activity)).not.toContain("export const revised");
  const unknown = add({}, { commit: "" });
  expect((await (await post(app, `/api/local/memories/${unknown.id}/check-files`)).json()).status).toBe("unknown");
});
