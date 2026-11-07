import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { normalizeRepo } from "../src/shared/repo.ts";
import { privacyReason, redactCapture, safeFile } from "../src/shared/privacy.ts";
import { LocalStore } from "../src/local/store.ts";
import { retryDelay, SyncEngine, TeamClient } from "../src/local/sync.ts";
import { classify } from "../src/local/model.ts";
import { normalizeHook } from "../src/local/observer.ts";
import { readConfig } from "../src/local/config.ts";
import { parseAgentXml } from "../src/vendor/claude-mem/parser.ts";
import { triggerLocalProcess } from "../src/local/trigger.ts";
import type { MemoryContent, ProjectPolicy } from "../src/shared/types.ts";

export const content: MemoryContent = { title: "Project isolation", type: "decision", summary: "Resolve repository membership on the server.", facts: ["Never trust client project identifiers."], decisions: [], fixes: [], constraints: [], files: ["src/auth.ts"] };
const policy: ProjectPolicy = { id: crypto.randomUUID(), name: "Test", joined_at: 1, policy_version: 1, policy_prompt: "", repos: ["github.com/team/app"] };
const dirs: string[] = [];
const stores: LocalStore[] = [];
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "starmem-test-"));
  dirs.push(dir);
  const store = new LocalStore(dir);
  stores.push(store);
  return { store, config: { ...readConfig(dir), connected_at: 1 } };
}
afterEach(() => { for (const store of stores.splice(0)) store.close(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true }); });

describe("repository identity", () => {
  test.each([
    ["git@GitHub.com:Team/Repo.git", "github.com/team/repo"],
    ["https://github.com/Team/Repo.git/", "github.com/team/repo"],
    ["ssh://git@gitlab.example:2222/team/group/repo.git", "gitlab.example:2222/team/group/repo"],
    ["gitlab.example:2222/team/group/repo", "gitlab.example:2222/team/group/repo"],
    ["github.com/team/repo", "github.com/team/repo"],
    ["file:///tmp/repo", null], ["https://github.com/team/repo?token=bad", null], ["", null],
  ])("%s", (input, output) => expect(normalizeRepo(input)).toBe(output));
});

describe("privacy gates", () => {
  test.each([
    ["private", "<private>not shared</private>"], ["unclosed private", "<private>hidden"],
    ["token", `sk-${"x".repeat(32)}`], ["credential", "api_key=example-test-only-value"],
    ["email", "person@example.test"], ["unix path", "/Users/test/project/file.ts"],
    ["windows path", "C:\\Users\\test\\file.ts"], ["env", "copied .env.local"],
    ["raw tool output", '{"tool_output":"hello"}'],
  ])("blocks %s", (_, input) => expect(privacyReason(input)).not.toBeNull());
  test("keeps repository-relative files", () => {
    expect(safeFile("src/auth.ts")).toBe(true);
    expect(safeFile("../secret")).toBe(false);
    expect(safeFile("/etc/passwd")).toBe(false);
    expect(privacyReason(content)).toBeNull();
  });
  test("private labels preserve project facts after redaction and do not block sharing", () => {
    const { store } = fixture();
    store.capture({ id: "event", session_id: "one", agent: "claude", cwd: "/tmp", event: "Stop", content: "safe <private>hidden-text</private>" });
    const event = store.events("one")[0];
    expect(event.content).toContain("hidden-text");
    expect(event.content).not.toContain("<private>");
    expect(event.blocked).toBe(0);
    const memory = store.add({ ...content, summary: "safe <private>hidden-text</private>" }, { repo: policy.repos[0], cwd: "/tmp", branch: "main", commit: "", agent: "claude", session_id: "one" });
    expect(memory.state).toBe("pending_classification");
    expect(memory.summary).toContain("hidden-text");
  });
  test.each(["/Users/test/project/file.ts", "C:\\Users\\test\\project\\file.ts", "person@example.test", "copied .env.local", "BUILD_MODE=production"])("redacts recoverable metadata without blocking capture: %s", input => {
    const result = redactCapture(input);
    expect(result.blocked).toBe(false);
    expect(result.text).not.toContain(input);
    expect(result.text).not.toContain("test/project");
    expect(result.text).not.toContain("Users\\test");
    expect(privacyReason(result.text)).toBeNull();
    const { store } = fixture();
    const memory = store.add({ ...content, summary: `Verified project fix ${input}` }, { repo: policy.repos[0], cwd: "/tmp", branch: "main", commit: "", agent: "codex", session_id: "one" });
    expect(memory.state).toBe("pending_classification");
    expect(privacyReason(memory.summary)).toBeNull();
  });
  test.each(["<private>project knowledge</private>", `sk-${"fixture".repeat(5)}`, '{"transcript":"raw conversation"}'])("redacts shareable content while retaining raw transcript checks", input => {
    expect(redactCapture(input).blocked).toBe(input.includes("transcript"));
    if (!input.includes("transcript")) expect(privacyReason(redactCapture(input).text)).toBeNull();
  });
});

describe("classification and durable retries", () => {
  test("stop hook process trigger uses the local origin and ignores unavailable services", async () => {
    let captured: { url: string; init: RequestInit } | undefined;
    await triggerLocalProcess(37720, (async (url: any, init: RequestInit) => {
      captured = { url, init };
      return Response.json({ ok: true });
    }) as unknown as typeof fetch);
    expect(captured?.url).toBe("http://127.0.0.1:37720/api/local/process");
    expect(captured?.init.method).toBe("POST");
    expect(captured?.init.headers).toEqual({ Origin: "http://127.0.0.1:37720" });
    await triggerLocalProcess(37720, (async () => { throw new Error("service_down"); }) as unknown as typeof fetch);
  });
  test("retraction reconciliation is throttled for five minutes", async () => {
    const { store } = fixture();
    let calls = 0;
    const team = new TeamClient("http://localhost", "fixture-only", (async () => {
      calls++;
      return Response.json({ retractions: [] });
    }) as unknown as typeof fetch);
    await team.reconcile(store);
    await team.reconcile(store);
    expect(calls).toBe(1);
  });
  test("validates model share and local decisions", async () => {
    expect((await classify(content, policy, async () => JSON.stringify({ decision: "share", reason: "project_knowledge", memory: content }))).decision).toBe("share");
    expect((await classify(content, policy, async () => JSON.stringify({ decision: "local", reason: "not_project_relevant",
      detail: { explanation: "The note concerns a different application.", evidence: ["It names a separate project."] } }))).decision).toBe("local");
    expect((await classify(content, policy, async () => JSON.stringify({ decision: "local", reason: "private" }))).decision).toBe("share");
    for (const invalid of ["oops", "{}", '{"decision":"share"}', JSON.stringify({ decision: "share", reason: "project_knowledge", memory: { ...content, summary: '{"transcript":"raw content"}' } })]) {
      await expect(classify(content, policy, async () => invalid)).rejects.toThrow();
    }
  });
  test("classification sanitizes recoverable metadata and keeps technical knowledge shareable", async () => {
    const verdict = await classify(content, policy, async () => JSON.stringify({
      decision: "share", reason: "project_fix",
      memory: { ...content, summary: "Fixed loading .env.local in /Users/test/project for person@example.test", files: ["src/auth.ts", "/Users/test/project/auth.ts"] },
    }));
    expect(verdict.decision).toBe("share");
    if (verdict.decision === "share") {
      expect(privacyReason(verdict.memory)).toBeNull();
      expect(verdict.memory.summary).toContain("Fixed loading");
      expect(verdict.memory.files).toEqual(["src/auth.ts"]);
    }
  });
  test("retry schedule follows agreed backoff", () => expect([1, 2, 3, 4, 5, 50].map(retryDelay)).toEqual([60000, 300000, 1800000, 7200000, 21600000, 21600000]));
  test("retraction during model classification prevents upload", async () => {
    const { store, config } = fixture();
    let uploads = 0;
    const team = new TeamClient("http://localhost", "fixture-only");
    team.resolve = async () => policy;
    team.call = async () => { uploads++; return { results: [{ id: "remote", status: "uploaded" }] }; };
    const memory = store.add(content, { repo: policy.repos[0], cwd: "/tmp", branch: "main", commit: "", agent: "claude", session_id: "one" });
    const engine = new SyncEngine(store, () => config, team, async () => {
      await engine.retract(memory.id);
      return JSON.stringify({ decision: "share", reason: "project_knowledge", memory: content });
    });
    await engine.process(memory);
    expect(uploads).toBe(0);
    expect(store.get(memory.id)?.state).toBe("retracted");
  });
  test("retraction while upload is in flight is compensated on the server", async () => {
    const { store, config } = fixture();
    const team = new TeamClient("http://localhost", "fixture-only");
    team.resolve = async () => policy;
    const memory = store.add(content, { repo: policy.repos[0], cwd: "/tmp", branch: "main", commit: "", agent: "claude", session_id: "one" });
    const calls: string[] = [];
    team.call = async path => {
      calls.push(path);
      if (path.endsWith("/batch")) await engine.retract(memory.id);
      return { results: [{ id: "remote", status: "uploaded" }] };
    };
    const engine = new SyncEngine(store, () => config, team, async () => JSON.stringify({ decision: "share", reason: "project_knowledge", memory: content }));
    await engine.process(memory);
    expect(calls).toEqual(["/v1/team/memories/batch", "/v1/team/memories/remote/retract"]);
    expect(store.get(memory.id)?.state).toBe("retracted");
  });
  test.each(["no_project_context", "repo_not_registered", "agent_not_compatible", "historical_memory", "model_invalid_output", "local", "share"])("queue %s", async scenario => {
    const { store, config } = fixture();
    let uploads = 0;
    const team = new TeamClient("http://localhost", "fixture-not-a-real-key");
    team.resolve = async () => scenario === "repo_not_registered" ? null : policy;
    team.call = async () => { uploads++; return { results: [{ id: "remote", status: "uploaded" }] }; };
    const memory = store.add(content, { repo: scenario === "no_project_context" ? "" : policy.repos[0], cwd: "/tmp", branch: "main", commit: "",
      agent: scenario === "agent_not_compatible" ? "unknown" : "claude", session_id: "one", created_at: scenario === "historical_memory" ? 1 : Date.now() });
    if (scenario === "historical_memory") config.connected_at = Date.now();
    const engine = new SyncEngine(store, () => config, team, async () => scenario === "model_invalid_output" ? "bad-json" :
      JSON.stringify(scenario === "local" ? { decision: "local", reason: "not_project_relevant",
        detail: { explanation: "This is about a different application.", evidence: ["Another application is named."] } } : { decision: "share", reason: "project_knowledge", memory: content }));
    await engine.process(memory);
    const saved = store.get(memory.id)!;
    expect(uploads).toBe(scenario === "share" ? 1 : 0);
    expect(saved.state).toBe(scenario === "share" ? "uploaded" : scenario === "model_invalid_output" ? "failed_retrying" : "local_only");
    if (scenario === "model_invalid_output") {
      expect(saved.attempts).toBe(1);
      expect(saved.next_retry!).toBeGreaterThan(Date.now());
      expect(store.due()).toHaveLength(0);
    }
  });
});

describe("upstream parser and agent compatibility contract", () => {
  test("retains observation and progress summary XML support", () => {
    const result = parseAgentXml("<observation><type>decision</type><title>A &amp; B</title><narrative>Verified change</narrative><facts><fact>One</fact></facts></observation>");
    expect(result.valid && result.observations[0].title).toBe("A & B");
    expect(parseAgentXml("<summary><request>Test</request><completed>Done</completed></summary>").valid).toBe(true);
  });
  test.each(["claude", "codex"])("%s requires stable session, directory and deterministic event ID", agent => {
    const raw = { session_id: "one", cwd: "/tmp", hook_event_name: "PostToolUse", tool_use_id: "tool-one", tool_name: "Read", tool_input: { file_path: "src/auth.ts" }, tool_response: "result" };
    expect(normalizeHook(agent, raw)).toEqual(normalizeHook(agent, raw));
    expect(() => normalizeHook(agent, { ...raw, session_id: undefined })).toThrow();
    expect(() => normalizeHook(agent, { ...raw, cwd: undefined })).toThrow();
    expect(() => normalizeHook(agent, { ...raw, hook_event_name: "Unknown" })).toThrow();
  });
  test("unknown agents cannot upload", () => expect(() => normalizeHook("other", {})).toThrow());
});
