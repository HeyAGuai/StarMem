import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalApp } from "../src/local/app.ts";
import { readConfig, writeConfig, writeSecrets } from "../src/local/config.ts";
import { classify, modelCaller, type ModelCall } from "../src/local/model.ts";
import { observeSession } from "../src/local/observer.ts";
import { LocalStore } from "../src/local/store.ts";
import { SyncEngine, TeamClient } from "../src/local/sync.ts";
import type { LocalConfig, ProjectPolicy } from "../src/shared/types.ts";

const fixtures: { dir: string; store: LocalStore }[] = [];
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "starmem-language-"));
  const store = new LocalStore(dir);
  fixtures.push({ dir, store });
  return { dir, store, capture(id: string, content = "Compilation failed in launcher/launcher.rc") {
    store.capture({ id, session_id: "one", agent: "codex", cwd: dir, event: "Stop", content });
  } };
}
afterEach(() => {
  for (const { dir, store } of fixtures.splice(0)) { store.close(); rmSync(dir, { recursive: true }); }
});
const skip = '<skip_summary reason="no_durable_knowledge"/>';
const content = { title: "编译失败", type: "discovery" as const, summary: "launcher/launcher.rc 编译失败。", facts: [], decisions: [], fixes: [], constraints: [], files: ["launcher/launcher.rc"] };
const observation = `<observation><type>discovery</type><title>${content.title}</title><narrative>${content.summary}</narrative><files_read><file>launcher/launcher.rc</file></files_read></observation>`;
const policy: ProjectPolicy = { id: crypto.randomUUID(), name: "Fixture", joined_at: 1, policy_version: 1, policy_prompt: "", repos: ["github.com/fixture/app"] };
const locales = [["zh-CN", "Simplified Chinese"], ["en-US", "English"]] as const;

test.each(locales)("observer uses configured %s even for English-only events", async (locale, language) => {
  const { store, capture } = fixture();
  capture("first");
  await observeSession(store, "one", async (system, input) => {
    expect(system).toContain(`Output language: ${language}`);
    expect(system).toContain("even when observed events or earlier observations use another language");
    expect(system).toContain("Preserve code identifiers, file paths, API names, XML/JSON keys and enum values");
    expect(JSON.parse(input).events[0].content).toBe("Compilation failed in launcher/launcher.rc");
    return observation;
  }, "fixture-model", locale);
  expect(store.list()[0].files).toEqual(["launcher/launcher.rc"]);
});

test("default observation language is Chinese and switching language resets history", async () => {
  const { store, capture } = fixture();
  capture("private", "<private>fictional private fixture</private>");
  let chineseSystem = "";
  await observeSession(store, "one", async system => {
    chineseSystem = system;
    expect(system).toContain("Output language: Simplified Chinese");
    return skip;
  });
  const started = (store.db.query("SELECT created_at FROM observer_context").get() as any).created_at;
  capture("same-language");
  await observeSession(store, "one", async (system, _input, options) => {
    expect(system).toBe(chineseSystem);
    expect(options?.history).toHaveLength(2);
    return skip;
  });
  capture("english");
  await observeSession(store, "one", async (system, _input, options) => {
    expect(system).toContain("Output language: English");
    expect(options?.history).toHaveLength(0);
    return observation;
  }, "", "en-US");
  expect(store.list()[0].reason).not.toBe("private_content");
  expect((store.db.query("SELECT created_at FROM observer_context").get() as any).created_at).toBe(started);
});

test.each(locales)("missing model titles use %s fallback labels", async (locale) => {
  const { store, capture } = fixture();
  capture("observation");
  const [saved] = await observeSession(store, "one", async () =>
    "<observation><type>discovery</type><facts><fact>launcher/launcher.rc</fact></facts></observation>", "", locale);
  expect(saved.title).toBe(locale === "zh-CN" ? "观察记录" : "Observation");
  capture("summary");
  const [summary] = await observeSession(store, "one", async () =>
    "<summary><learned>launcher/launcher.rc</learned></summary>", "", locale);
  expect(summary.title).toBe(locale === "zh-CN" ? "会话摘要" : "Session summary");
});

test("language changes isolate cache keys while the same language retains its stable prefix", async () => {
  const { dir, store, capture } = fixture();
  const config = readConfig(dir);
  config.model = { ...config.model, source: "api", model: "fixture-model" };
  const keys: string[] = [];
  const call = modelCaller(config, "fixture-only", (async (_url, init) => {
    keys.push(JSON.parse(init!.body as string).prompt_cache_key);
    return Response.json({ choices: [{ message: { content: skip } }] });
  }) as typeof fetch);
  for (const [i, locale] of (["zh-CN", "zh-CN", "en-US"] as const).entries()) {
    capture(String(i));
    await observeSession(store, "one", call, "", locale);
  }
  expect(keys[0]).toBe(keys[1]);
  expect(keys[2]).not.toBe(keys[0]);
});

test.each(locales)("classification preserves %s in shared natural-language content", async (locale, language) => {
  const result = await classify(content, policy, async system => {
    expect(system).toContain(`Output language: ${language}`);
    expect(system).toContain("title, summary, facts, decisions, fixes and constraints");
    return JSON.stringify({ decision: "share", reason: "project_knowledge", memory: content });
  }, policy.repos[0], locale);
  expect(result.decision).toBe("share");
});

test.each(locales)("local processing passes %s to observation requests", async (locale, language) => {
  const { dir, store, capture } = fixture();
  const config = readConfig(dir);
  writeConfig({ ...config, locale, model: { ...config.model, source: "api", model: "fixture-model" } }, dir);
  writeSecrets({ model_key: "fixture-only" }, dir);
  const mock = spyOn(globalThis, "fetch").mockImplementation((async (_url, init) => {
    const body = JSON.parse(init!.body as string);
    expect(body.messages[0].content).toContain(`Output language: ${language}`);
    return Response.json({ choices: [{ message: { content: observation } }] });
  }) as typeof fetch);
  try {
    capture("first");
    await createLocalApp(store, dir, dir).processQueue();
    expect(mock).toHaveBeenCalledTimes(1);
    expect(store.list()[0].title).toBe(content.title);
  } finally { mock.mockRestore(); }
});

test.each(locales)("sync passes %s to the shared-memory rewrite", async (locale, language) => {
  const { dir, store } = fixture();
  const config: LocalConfig = { ...readConfig(dir), locale, connected_at: 1 };
  const team = new TeamClient("http://localhost", "fixture-only");
  team.resolve = async () => policy;
  team.call = async () => ({ results: [{ id: "remote", status: "uploaded" }] });
  const call: ModelCall = async system => {
    expect(system).toContain(`Output language: ${language}`);
    return JSON.stringify({ decision: "share", reason: "project_knowledge", memory: content });
  };
  const memory = store.add(content, { repo: policy.repos[0], cwd: dir, branch: "main", commit: "", agent: "codex", session_id: "one" });
  await new SyncEngine(store, () => config, team, call).process(memory);
  expect(store.get(memory.id)?.state).toBe("uploaded");
});
