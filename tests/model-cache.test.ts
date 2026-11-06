import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readConfig } from "../src/local/config.ts";
import { LocalStore } from "../src/local/store.ts";
import { observeSession } from "../src/local/observer.ts";
import { modelCaller, type ModelUsage } from "../src/local/model.ts";

const fixtures: { dir: string; store: LocalStore }[] = [];
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "starmem-cache-"));
  const entry = { dir, store: new LocalStore(dir) };
  fixtures.push(entry);
  const config = readConfig(dir);
  config.model.source = "api";
  config.model.model = "fixture-model";
  return { entry, config, capture(id: string, event = "PostToolUse", content = `Verified fixture ${id}`, session = "one") {
    entry.store.capture({ id, event, content, session_id: session, agent: "claude", cwd: dir });
  } };
}
afterEach(() => {
  for (const { dir, store } of fixtures.splice(0)) { store.close(); rmSync(dir, { recursive: true }); }
});
const skip = '<skip_summary reason="noise"/>';

for (const api of ["chat", "responses"] as const) {
  test(`${api}: successful observation and checkpoint preserve the previous request prefix after restart`, async () => {
    const { entry, config, capture } = fixture();
    config.model.api = api;
    const bodies: any[] = [];
    const call = modelCaller(config, "fixture-only", (async (_url, init) => {
      bodies.push(JSON.parse(init!.body as string));
      return Response.json(api === "chat" ? { choices: [{ message: { content: skip } }] } :
        { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: skip }] }] });
    }) as typeof fetch);
    capture("first");
    await observeSession(entry.store, "one", call, "provider-one");
    expect(entry.store.events("one")).toHaveLength(0);
    entry.store.close();
    entry.store = new LocalStore(entry.dir);
    capture("last", "Stop", "Finished the verified fixture");
    await observeSession(entry.store, "one", call, "provider-one");
    const first = api === "chat" ? bodies[0].messages.slice(1) : bodies[0].input;
    const second = api === "chat" ? bodies[1].messages.slice(1) : bodies[1].input;
    expect(first).toHaveLength(1);
    expect(second.slice(0, first.length)).toEqual(first);
    expect(second[1]).toEqual({ role: "assistant", content: skip });
    expect(JSON.parse(second[2].content).checkpoint).toBe(true);
    expect(Object.keys(JSON.parse(second[2].content))).toEqual(["events", "checkpoint"]);
    expect(second[2].content).not.toContain("Verified fixture first");
  });

  test(`${api}: usage distinguishes a missing cache field from a reported zero`, async () => {
    const { config } = fixture();
    config.model.api = api;
    const records: ModelUsage[] = [];
    for (const cached of [undefined, 0, 640]) {
      const details = cached === undefined ? {} : { cached_tokens: cached };
      const usage = api === "chat" ? { prompt_tokens: 1000, completion_tokens: 20, prompt_tokens_details: details } :
        { input_tokens: 1000, output_tokens: 20, input_tokens_details: details };
      const call = modelCaller(config, "fixture-only", (async () => Response.json(api === "chat" ?
        { choices: [{ message: { content: "OK" } }], usage } :
        { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "OK" }] }], usage })) as unknown as typeof fetch,
      usage => records.push(usage));
      await call("fixture system", "fixture input", { purpose: "classification" });
    }
    expect(records.map(r => r.cached_tokens)).toEqual([null, 0, 640]);
    expect(records.map(r => r.uncached_tokens)).toEqual([null, 1000, 360]);
    expect(records.every(r => r.input_tokens === 1000 && r.output_tokens === 20 && r.purpose === "classification")).toBe(true);
    expect(JSON.stringify(records).includes("fixture input")).toBe(false);
    expect(JSON.stringify(records).includes("fixture-only")).toBe(false);
  });
}

test("failed observation leaves history and pending events unchanged for retry", async () => {
  const { entry, capture } = fixture();
  const calls: any[] = [];
  capture("first");
  await observeSession(entry.store, "one", async () => skip);
  capture("second", "Stop");
  await expect(observeSession(entry.store, "one", async (_system, input, options) => {
    calls.push({ input, history: options?.history });
    return "invalid XML";
  })).rejects.toThrow("model_invalid_output");
  expect(entry.store.events("one").map(e => e.id)).toEqual(["second"]);
  await observeSession(entry.store, "one", async (_system, input, options) => {
    calls.push({ input, history: options?.history });
    return skip;
  });
  expect(calls[1]).toEqual(calls[0]);
  expect(calls[1].history).toHaveLength(2);
});

test("history is isolated by session, provider, size and expiry", async () => {
  const { entry, capture } = fixture();
  const lengths: number[] = [];
  const call: any = async (_system: string, _input: string, options: any) => {
    lengths.push(options.history.length); return skip;
  };
  capture("first");
  await observeSession(entry.store, "one", call, "provider-one");
  capture("different-session", "PostToolUse", "Different session", "two");
  await observeSession(entry.store, "two", call, "provider-one");
  capture("different-provider");
  await observeSession(entry.store, "one", call, "provider-two");
  entry.store.db.query("UPDATE observer_context SET created_at=0").run();
  capture("expired");
  await observeSession(entry.store, "one", call, "provider-two");
  capture("large", "PostToolUse", "a".repeat(23000));
  await observeSession(entry.store, "one", call, "provider-two");
  capture("reset", "PostToolUse", "b".repeat(23000));
  await observeSession(entry.store, "one", call, "provider-two");
  expect(lengths).toEqual([0, 0, 0, 0, 2, 0]);
});

test("sensitive historical events keep subsequent memories private and stay redacted", async () => {
  const { entry, capture } = fixture();
  capture("private", "PostToolUse", "<private>fictional sensitive note</private>");
  await observeSession(entry.store, "one", async () => skip);
  capture("public", "Stop", "A verified public fix");
  await observeSession(entry.store, "one", async (_system, _input, options) => {
    expect(JSON.stringify(options?.history).includes("fictional sensitive note")).toBe(false);
    return "<observation><type>bugfix</type><title>Verified fix</title><narrative>Verified project behavior</narrative></observation>";
  });
  expect(entry.store.list()[0].state).toBe("local_only");
  expect(entry.store.list()[0].reason).toBe("private_content");
});

test("history starts a new generation after eight calls without extending its retention deadline", async () => {
  const { entry, capture } = fixture();
  const lengths: number[] = [];
  const started = Date.now() - 3600000;
  for (let i = 0; i < 9; i++) {
    capture(`turn-${i}`);
    await observeSession(entry.store, "one", async (_system, _input, options) => {
      lengths.push(options!.history!.length); return skip;
    });
    if (i === 0) entry.store.db.query("UPDATE observer_context SET created_at=?").run(started);
    if (i === 7) expect((entry.store.db.query("SELECT created_at FROM observer_context").get() as any).created_at).toBe(started);
  }
  expect(lengths).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 0]);
});

test("memory, pending events and history advance atomically", async () => {
  const { entry, capture } = fixture();
  capture("first");
  entry.store.db.exec("CREATE TRIGGER fail_context BEFORE INSERT ON observer_context BEGIN SELECT RAISE(ABORT,'fixture storage failure'); END");
  const call = async () => "<observation><type>decision</type><title>Fixture decision</title><narrative>Verified fixture behavior</narrative></observation>";
  await expect(observeSession(entry.store, "one", call)).rejects.toThrow("fixture storage failure");
  expect(entry.store.list()).toHaveLength(0);
  expect(entry.store.events("one")).toHaveLength(1);
  entry.store.db.exec("DROP TRIGGER fail_context");
  await observeSession(entry.store, "one", call);
  expect(entry.store.list()).toHaveLength(1);
  expect(entry.store.events("one")).toHaveLength(0);
});

test("large escaped event batches retain valid JSON and the trailing summary checkpoint", async () => {
  const { entry, capture } = fixture();
  for (let i = 0; i < 59; i++) capture(`event-${i}`, "PostToolUse", '"quoted\\fixture\n'.repeat(1600));
  capture("last", "Stop", "The session completed");
  entry.store.db.query("UPDATE events SET created_at=0 WHERE event!='Stop'").run();
  await observeSession(entry.store, "one", async (_system, input) => {
    expect(input.length).toBeLessThan(24000);
    const parsed = JSON.parse(input);
    expect(parsed.events).toHaveLength(60);
    expect(parsed.events.at(-1).event).toBe("Stop");
    expect(parsed.checkpoint).toBe(true);
    return skip;
  });
});
