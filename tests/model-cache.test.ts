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
  test(`${api}: cache routing is stable across callers and isolated by session and model`, async () => {
    const { config } = fixture();
    config.model.api = api;
    const requests: any[] = [];
    const request = (async (_url: any, init: any) => {
      requests.push({ body: JSON.parse(init.body), headers: init.headers });
      return Response.json(api === "chat" ? { choices: [{ message: { content: skip } }] } :
        { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: skip }] }] });
    }) as typeof fetch;
    await modelCaller(config, "fixture-only", request)("system", "first", { cacheKey: "private-session-one" });
    await modelCaller(config, "fixture-only", request)("system", "second", { cacheKey: "private-session-one" });
    await modelCaller(config, "fixture-only", request)("system", "second", { cacheKey: "private-session-two" });
    config.model.model = "other-model";
    await modelCaller(config, "fixture-only", request)("system", "second", { cacheKey: "private-session-one" });
    const keys = requests.map(r => r.body.prompt_cache_key);
    expect(typeof keys[0]).toBe("string");
    expect(keys[0]).toBe(keys[1]);
    expect(keys[0]).not.toBe(keys[2]);
    expect(keys[0]).not.toBe(keys[3]);
    expect(keys[0]).not.toContain("private-session-one");
    expect(requests.every(r => r.headers.session_id === r.body.prompt_cache_key)).toBe(true);
  });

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

  test.each([undefined, 0, 512, 1600])(`${api}: request prefixes survive cache reports, cached=%s`, async cached => {
    const { entry, config, capture } = fixture();
    config.model.api = api;
    const bodies: any[] = [];
    const output = "<observation><type>discovery</type><title>Recorded finding</title><narrative>Verified fixture</narrative></observation>";
    const call = modelCaller(config, "fixture-only", (async (_url, init) => {
      bodies.push(JSON.parse(init!.body as string));
      const usage = api === "chat" ? { prompt_tokens: 2000, prompt_tokens_details: { cached_tokens: cached } }
        : { input_tokens: 2000, input_tokens_details: { cached_tokens: cached } };
      return Response.json(api === "chat" ? { choices: [{ message: { content: output } }], usage } :
        { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: output }] }], usage });
    }) as typeof fetch);
    for (let i = 0; i < 3; i++) {
      capture(`batch-${i}`, "Stop", `source-event-${i}`);
      await observeSession(entry.store, "one", call);
    }
    expect(bodies.every(body => body.prompt_cache_key === bodies[0].prompt_cache_key)).toBe(true);
    const messages = bodies.map(body => api === "chat" ? body.messages : body.input);
    expect(messages[1].slice(0, messages[0].length)).toEqual(messages[0]);
    expect(messages[2].slice(0, messages[1].length)).toEqual(messages[1]);
    expect(JSON.stringify(bodies[2])).toContain("source-event-0");
    expect(JSON.stringify(bodies[2])).toContain("Recorded finding");
    expect(entry.store.events("one")).toHaveLength(0);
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

test("zero cache hits preserve raw history until the character limit requires compaction", async () => {
  const { entry, capture } = fixture();
  const histories: string[] = [];
  for (let i = 0; i < 6; i++) {
    capture(`miss-${i}`, "PostToolUse", `raw-event-${i} ${"fixture output ".repeat(800)}`);
    await observeSession(entry.store, "one", async (_system, input, options) => {
      histories.push(JSON.stringify(options?.history));
      expect(Buffer.byteLength(input)).toBeLessThanOrEqual(8000);
      options?.onUsage?.({ purpose: "observation", input_tokens: 3000, cached_tokens: 0, uncached_tokens: 3000, output_tokens: 40, recorded_at: Date.now() });
      return `<observation><type>discovery</type><title>Finding ${i}</title><narrative>Verified durable finding ${i}</narrative></observation>`;
    });
  }
  expect(histories[2]).toContain("raw-event-0");
  expect(histories[2]).toContain("raw-event-1");
  const compacted = histories.find(history => history.includes("Previously recorded observations"));
  expect(compacted).toBeDefined();
  expect(compacted).not.toContain("raw-event-0");
  expect(compacted).not.toContain("raw-event-1");
  expect(compacted).toContain("Verified durable finding 0");
  expect(compacted).toContain("Verified durable finding 1");
  expect(Buffer.byteLength(compacted!)).toBeLessThan(5000);
  expect(entry.store.list()).toHaveLength(6);
});

test("unreported or mostly uncached requests preserve history across restart", async () => {
  const { entry, capture } = fixture();
  for (let i = 0; i < 3; i++) {
    capture(`unknown-${i}`, "Stop", `large raw history ${i} ${"fixture ".repeat(800)}`);
    await observeSession(entry.store, "one", async (_system, _input, options) => {
      if (i === 2) {
        expect(options?.history).toHaveLength(4);
        expect(JSON.stringify(options?.history)).toContain("large raw history 0");
        expect(JSON.stringify(options?.history)).toContain("large raw history 1");
        expect(JSON.stringify(options?.history)).toContain("Finding");
      }
      if (i === 1) options?.onUsage?.({ purpose: "observation", input_tokens: 10000, cached_tokens: 1000, uncached_tokens: 9000, output_tokens: 40, recorded_at: Date.now() });
      return "<observation><type>discovery</type><title>Finding</title><narrative>Verified outcome</narrative></observation>";
    });
    if (i === 1) { entry.store.close(); entry.store = new LocalStore(entry.dir); }
  }
});

test("history compacted at the message limit preserves its new prefix through repeated cache misses", async () => {
  const { entry, config, capture } = fixture();
  config.model.api = "responses";
  const bodies: any[] = [];
  const output = "<observation><type>discovery</type><title>Finding</title><narrative>Verified fixture</narrative></observation>";
  const call = modelCaller(config, "fixture-only", (async (_url, init) => {
    bodies.push(JSON.parse(init!.body as string));
    return Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: output }] }],
      usage: { input_tokens: 2000, input_tokens_details: { cached_tokens: 512 } } });
  }) as typeof fetch);
  for (let i = 0; i < 11; i++) {
    capture(`cold-${i}`, "Stop", `source-event-${i}`);
    await observeSession(entry.store, "one", call);
  }
  expect(bodies[7].input).toHaveLength(15);
  expect(bodies[8].input).toHaveLength(3);
  expect(JSON.stringify(bodies[8])).not.toContain("source-event-0");
  expect(JSON.stringify(bodies[8])).toContain("Verified fixture");
  expect(bodies[9].input.slice(0, bodies[8].input.length)).toEqual(bodies[8].input);
  expect(bodies[10].input.slice(0, bodies[9].input.length)).toEqual(bodies[9].input);
  expect(bodies.every(body => body.prompt_cache_key === bodies[0].prompt_cache_key)).toBe(true);
});

test("upgrading legacy history compacts it without making subsequent observations private", async () => {
  const { entry, capture } = fixture();
  capture("legacy", "PostToolUse", "<private>fictional private fixture</private> large legacy raw history");
  await observeSession(entry.store, "one", async () =>
    "<observation><type>discovery</type><title>Legacy outcome</title><narrative>Verified prior finding</narrative></observation>");
  entry.store.db.query("DELETE FROM metadata WHERE key LIKE 'observer_requested:%'").run();
  capture("upgraded", "Stop", "A new verified outcome");
  await observeSession(entry.store, "one", async (_system, _input, options) => {
    const history = JSON.stringify(options?.history);
    expect(history).not.toContain("large legacy raw history");
    expect(history).toContain("Verified prior finding");
    return "<observation><type>discovery</type><title>New outcome</title><narrative>Verified new finding</narrative></observation>";
  });
  expect(entry.store.list().find(memory => memory.title === "Legacy outcome")?.reason).toBe("no_project_context");
  expect(entry.store.list().find(memory => memory.title === "New outcome")?.reason).not.toBe("private_content");
});

test("tool batches wait for consolidation and repeated checkpoints share a persistent cooldown", async () => {
  const { entry, capture } = fixture();
  const now = Date.now();
  capture("tool");
  entry.store.db.query("UPDATE events SET created_at=?").run(now - 30000);
  expect(entry.store.observerSessions(now)).toHaveLength(0);
  expect(entry.store.observerSessions(now + 300000)).toHaveLength(1);
  capture("checkpoint", "Stop");
  expect(entry.store.observerSessions(now)).toHaveLength(1);
  await observeSession(entry.store, "one", async () => skip);
  entry.store.close();
  entry.store = new LocalStore(entry.dir);
  capture("next-checkpoint", "Stop");
  expect(entry.store.observerSessions(now + 60000)).toHaveLength(0);
  expect(entry.store.observerSessions(now + 121000)).toHaveLength(1);
  expect(entry.store.events("one")).toHaveLength(1);
});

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

test("failed model requests also keep a durable cooldown without deleting events", async () => {
  const { entry, capture } = fixture();
  const now = Date.now();
  capture("failure", "Stop");
  await expect(observeSession(entry.store, "one", async () => { throw new Error("fixture_unavailable"); })).rejects.toThrow();
  entry.store.close();
  entry.store = new LocalStore(entry.dir);
  expect(entry.store.observerSessions(now + 60000)).toHaveLength(0);
  expect(entry.store.observerSessions(now + 121000)).toHaveLength(1);
  expect(entry.store.events("one")).toHaveLength(1);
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
  expect(lengths).toEqual([0, 0, 0, 0, 2, 4]);
});

test("sensitive historical events stay redacted without blocking subsequent memories", async () => {
  const { entry, capture } = fixture();
  const secret = `sk-${crypto.randomUUID().replaceAll("-", "")}`;
  capture("private", "PostToolUse", `<private>Keep project retries; api_key=${secret}</private>`);
  await observeSession(entry.store, "one", async () => skip);
  capture("public", "Stop", "A verified public fix");
  await observeSession(entry.store, "one", async (_system, _input, options) => {
    expect(JSON.stringify(options?.history).includes(secret)).toBe(false);
    expect(JSON.stringify(options?.history)).toContain("Keep project retries");
    return "<observation><type>bugfix</type><title>Verified fix</title><narrative>Verified project behavior</narrative></observation>";
  });
  expect(entry.store.list()[0].reason).not.toBe("private_content");
});

test("healthy cache hits preserve eight request prefixes without extending the retention deadline", async () => {
  const { entry, capture } = fixture();
  const lengths: number[] = [];
  const started = Date.now() - 3600000;
  for (let i = 0; i < 9; i++) {
    capture(`turn-${i}`);
    await observeSession(entry.store, "one", async (_system, _input, options) => {
      lengths.push(options!.history!.length);
      options?.onUsage?.({ purpose: "observation", input_tokens: 3000, cached_tokens: 2500, uncached_tokens: 500, output_tokens: 20, recorded_at: Date.now() });
      return skip;
    });
    if (i === 0) entry.store.db.query("UPDATE observer_context SET created_at=?").run(started);
    if (i === 7) expect((entry.store.db.query("SELECT created_at FROM observer_context").get() as any).created_at).toBe(started);
  }
  expect(lengths).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 0]);
});

test("legacy privacy markers cannot block a new batch with preserved history after restart", async () => {
  const { entry, capture } = fixture();
  capture("private", "PostToolUse", "<private>fictional private fixture</private>");
  await observeSession(entry.store, "one", async () => skip);
  entry.store.db.query("UPDATE observer_context SET blocked=1").run();
  capture("miss", "Stop", "No new durable outcome");
  await observeSession(entry.store, "one", async () => skip);
  entry.store.close();
  entry.store = new LocalStore(entry.dir);
  capture("later", "Stop", "Verified outcome");
  await observeSession(entry.store, "one", async (_system, _input, options) => {
    expect(options?.history).toHaveLength(4);
    expect(JSON.stringify(options?.history)).not.toContain("<private>");
    return "<observation><type>discovery</type><title>Safe fixture</title><narrative>Verified outcome</narrative></observation>";
  });
  expect(entry.store.list()[0].state).toBe("local_only");
  expect(entry.store.list()[0].reason).not.toBe("private_content");
});

test("large multilingual inputs have an encoded byte limit and retain both ends", async () => {
  const { entry, capture } = fixture();
  capture("large", "Stop", `Beginning evidence ${'中文"\\\n'.repeat(2000)} Final verified outcome`);
  await observeSession(entry.store, "one", async (_system, input) => {
    expect(Buffer.byteLength(input)).toBeLessThanOrEqual(8000);
    const parsed = JSON.parse(input);
    expect(parsed.checkpoint).toBe(true);
    expect(parsed.events[0].content).toStartWith("Beginning evidence");
    expect(parsed.events[0].content).toEndWith("Final verified outcome");
    expect(parsed.events[0].content).toContain("[...truncated...]");
    return skip;
  });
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
