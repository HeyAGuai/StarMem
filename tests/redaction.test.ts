import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { privacyReason, redactCapture, redactValue } from "../src/shared/privacy.ts";
import { classify } from "../src/local/model.ts";
import { LocalStore } from "../src/local/store.ts";
import { readConfig } from "../src/local/config.ts";
import { SyncEngine, TeamClient } from "../src/local/sync.ts";

const fixtures: { dir: string; stores: LocalStore[] }[] = [];
afterEach(() => { for (const f of fixtures.splice(0)) { for (const store of f.stores) store.close(); rmSync(f.dir, { recursive: true }); } });
const content = { title: "Private deployment decision", type: "decision" as const,
  summary: "Keep account project authorization.", facts: [], decisions: [], fixes: [], constraints: [], files: ["src/auth.ts"] };
const policy = { id: crypto.randomUUID(), name: "Project", joined_at: 1, policy_version: 1, policy_prompt: "", repos: ["github.com/fixture/redaction"] };
const meta = { repo: policy.repos[0], cwd: "", branch: "main", commit: "", agent: "codex", session_id: "redaction" };

test("private project facts survive while credentials, nested JSON and personal identifiers are redacted idempotently", () => {
  const secret = `sk-${crypto.randomUUID().replaceAll("-", "")}`, password = crypto.randomUUID();
  const identity = `11010119900101${String(Math.floor(Math.random() * 10000)).padStart(4, "0")}`;
  const input = { summary: `<private>Retry the deployment; 密码：${password}；身份证号：${identity}。Keep rollback.</private>`,
    facts: [`api_key=${secret}`, "Use membership checks"], nested: [{ dbPassword: password, apiKey: secret, input_tokens: 1200 }] };
  const safe = redactValue(input);
  expect([secret, password, identity].some(value => JSON.stringify(safe).includes(value))).toBe(false);
  expect(safe.summary).toContain("Retry the deployment");
  expect(safe.summary).toContain("Keep rollback");
  expect(safe.nested[0].input_tokens).toBe(1200);
  expect(privacyReason(safe)).toBeNull();
  expect(redactValue(safe)).toEqual(safe);
  const captured = redactCapture(JSON.stringify(input));
  expect(captured.blocked).toBe(false);
  expect([secret, password, identity].some(value => captured.text.includes(value))).toBe(false);
  expect(JSON.parse(captured.text)).toEqual(safe);
});

test("classification redacts before model calls and after model output, including obsolete private decisions", async () => {
  const secret = `sk-${crypto.randomUUID().replaceAll("-", "")}`;
  const source = { ...content, summary: `<private>Keep rollback; api_key=${secret}</private>` };
  for (const decision of ["private", "sensitive", "share"]) {
    const result = await classify(source, policy, async (_system, input) => {
      expect(input.includes(secret)).toBe(false);
      expect(input).toContain("Keep rollback");
      return JSON.stringify(decision === "share"
        ? { decision: "share", reason: "project_decision", memory: source }
        : { decision: "local", reason: decision });
    });
    expect(result.decision).toBe("share");
    if (result.decision === "share") {
      expect(JSON.stringify(result.memory).includes(secret)).toBe(false);
      expect(result.memory.summary).toContain("Keep rollback");
      expect(privacyReason(result.memory)).toBeNull();
    }
  }
  expect((await classify(content, policy, async () => JSON.stringify({ decision: "local", reason: "insufficient_context",
    detail: { explanation: "The rollback target is not identified.", missing_context: ["Name the deployment and the version to restore."] } }))).decision).toBe("local");
});

test("new local verdicts cannot omit their justification or the specific missing information", async () => {
  for (const result of [
    { decision: "local", reason: "insufficient_context" },
    { decision: "local", reason: "insufficient_context", detail: { explanation: "The target is missing." } },
    { decision: "local", reason: "not_project_relevant", detail: { explanation: "Another project." } },
  ]) await expect(classify(content, policy, async () => JSON.stringify(result))).rejects.toThrow("model_invalid_output");
});
test("classification receives project context and persists specific, sanitized decision details", async () => {
  const dir = mkdtempSync(join(tmpdir(), "starmem-decision-")), store = new LocalStore(dir);
  fixtures.push({ dir, stores: [store] });
  const secret = `sk-${crypto.randomUUID().replaceAll("-", "")}`;
  const memory = store.add(content, meta);
  const team = new TeamClient("http://fixture.invalid", "");
  team.resolve = async () => ({ ...policy, description: "Deployment tooling" });
  const engine = new SyncEngine(store, () => ({ ...readConfig(dir), connected_at: 1 }), team, async (system, input) => {
    const data = JSON.parse(input);
    expect(data.project.repo).toBe(meta.repo);
    expect(data.project.description).toBe("Deployment tooling");
    expect(data.memory.title).toBe(content.title);
    expect(system).not.toContain("When uncertain return local");
    return JSON.stringify({ decision: "local", reason: "insufficient_context", detail: {
      explanation: `The rollback target is missing. api_key=${secret}`,
      evidence: ["The source asks to keep rollback."], missing_context: ["Name the deployment and the previous working version."],
    } });
  });
  await engine.process(memory);
  const event = store.activity(memory.id).activity.find(e => e.decision_detail)!;
  expect(event.decision_detail?.missing_context).toHaveLength(1);
  expect(event.policy_version).toBe(1);
  expect(event.project_name).toBe(policy.name);
  expect(JSON.stringify(store.activity(memory.id)).includes(secret)).toBe(false);
  expect(store.get(memory.id)?.reason).toBe("insufficient_context");
});

test("upgrade requeues old private summaries once without reviving manual, withdrawn or historically ineligible records", async () => {
  const dir = mkdtempSync(join(tmpdir(), "starmem-redaction-")), store = new LocalStore(dir);
  const f = { dir, stores: [store] }; fixtures.push(f);
  const retry = store.add(content, meta), historical = store.add(content, { ...meta, created_at: 1 });
  const manual = store.add(content, { ...meta, agent: "manual" }), withdrawn = store.add(content, meta);
  store.update(retry.id, { state: "local_only", reason: "private" });
  store.update(historical.id, { state: "local_only", reason: "sensitive" });
  store.update(manual.id, { state: "local_only", reason: "private_content" });
  store.update(withdrawn.id, { state: "retracted", reason: "author_retracted" });
  store.db.query("DELETE FROM metadata WHERE key='redacted_sharing_v1'").run();
  const upgraded = new LocalStore(dir); f.stores.push(upgraded);
  expect(upgraded.get(retry.id)?.state).toBe("pending_classification");
  expect(upgraded.get(manual.id)?.state).toBe("local_only");
  expect(upgraded.get(withdrawn.id)?.state).toBe("retracted");
  expect(upgraded.activity(retry.id).activity.some(event => event.reason === "redacted_content")).toBe(true);
  const team = new TeamClient("http://fixture.invalid", "");
  let uploaded = 0;
  team.resolve = async () => policy;
  team.call = async () => { uploaded++; return { results: [{ id: crypto.randomUUID(), status: "uploaded" }] }; };
  const engine = new SyncEngine(upgraded, () => ({ ...readConfig(dir), connected_at: 2 }), team,
    async () => JSON.stringify({ decision: "local", reason: "private" }));
  await engine.process(upgraded.get(retry.id)!);
  await engine.process(upgraded.get(historical.id)!);
  expect(uploaded).toBe(1);
  expect(upgraded.get(historical.id)?.reason).toBe("historical_memory");
  upgraded.update(retry.id, { state: "local_only", reason: "sensitive" });
  const reopened = new LocalStore(dir); f.stores.push(reopened);
  expect(reopened.get(retry.id)?.state).toBe("local_only");
});
