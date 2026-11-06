import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalStore } from "../src/local/store.ts";
import { createLocalApp } from "../src/local/app.ts";
import { readConfig, readSecrets, writeSecrets } from "../src/local/config.ts";
import { normalizeHook, observeSession } from "../src/local/observer.ts";
import { modelCaller } from "../src/local/model.ts";
import { createProxyFetch } from "../src/shared/http.ts";
const content = { title: "Private project note", type: "discovery" as const, summary: "Verified local project behavior.", facts: [], decisions: [], fixes: [], constraints: [], files: [] };

const fixtures: { dir: string; store: LocalStore }[] = [];
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "starmem-local-"));
  const store = new LocalStore(dir);
  fixtures.push({ dir, store });
  return { dir, store, ...createLocalApp(store, dir, dir) };
}
afterEach(() => { for (const { dir, store } of fixtures.splice(0)) { store.close(); rmSync(dir, { recursive: true }); } });
const request = (app: any, path: string, body?: unknown, extra: Record<string, string> = {}, method = "POST") => app.request(`http://127.0.0.1:37720${path}`,
  { method, headers: { Origin: "http://127.0.0.1:37720", "Content-Type": "application/json", ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });

test("local service rejects remote origins and DNS rebinding hosts", async () => {
  const { app } = fixture();
  expect((await request(app, "/api/local/memories", content, { Origin: "http://bad.invalid" })).status).toBe(403);
  expect((await app.request("http://bad.invalid/api/local/state")).status).toBe(403);
  expect((await app.request("http://127.0.0.1:37720/api/local/memories", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(content) })).status).toBe(403);
});
test("private dashboard stores manual memories and locale without exposing secrets", async () => {
  const { app, dir } = fixture();
  const modelSecret = crypto.randomUUID();
  writeSecrets({ model_key: modelSecret }, dir);
  const created = await request(app, "/api/local/memories", content);
  expect(created.status).toBe(201);
  const createdId = (await created.json()).id;
  const reviewed = await request(app, `/api/local/memories/${createdId}/review`, {
    validity: "needs_review", evidence: "hypothesis", stage: "modified", note: "Fixture review",
  }, {}, "PUT");
  expect(reviewed.status).toBe(200);
  const listing = await app.request("http://127.0.0.1:37720/api/local/memories");
  expect((await listing.json()).memories[0].review.evidence).toBe("hypothesis");
  const stateText = await (await app.request("http://127.0.0.1:37720/api/local/state")).text();
  expect(stateText.includes(modelSecret)).toBe(false);
  expect((await request(app, "/api/local/locale", { locale: "en-US" }, {}, "PATCH")).status).toBe(200);
  expect(readConfig(dir).locale).toBe("en-US");
  expect(statSync(join(dir, "credentials.json")).mode & 0o777).toBe(0o600);
  expect(statSync(dir).mode & 0o777).toBe(0o700);
});
test("legacy local proxy settings migrate away while device and model keys remain", () => {
  const dir = mkdtempSync(join(tmpdir(), "starmem-config-"));
  writeFileSync(join(dir, "settings.json"), JSON.stringify({
    team_url: "https://agent.starai.chat", proxy_url: "http://127.0.0.1:7890",
    model: { base_url: "https://api.openai.com/v1", model: "fixture", api: "chat", reasoning: "low" },
    locale: "zh-CN", connected_at: null,
  }));
  writeFileSync(join(dir, "credentials.json"), JSON.stringify({
    device_key: "fixture-device-key", model_key: "fixture-model-key",
    proxy_username: "legacy-user", proxy_password: "legacy-password",
  }));
  expect(readConfig(dir).model.source).toBe("auto");
  expect(JSON.parse(readFileSync(join(dir, "settings.json"), "utf8"))).not.toHaveProperty("proxy_url");
  writeSecrets({ model_key: "updated-model-key" }, dir);
  expect(readSecrets(dir)).toEqual({ device_key: "fixture-device-key", model_key: "updated-model-key" });
  rmSync(dir, { recursive: true });
});
test("same upstream session ID cannot mix repositories or agents", () => {
  const raw = { session_id: "one", cwd: "/tmp/a", hook_event_name: "Stop", last_assistant_message: "done" };
  expect(normalizeHook("claude", raw).session_id).not.toBe(normalizeHook("codex", raw).session_id);
  expect(normalizeHook("claude", raw).session_id).not.toBe(normalizeHook("claude", { ...raw, cwd: "/tmp/b" }).session_id);
});
test("observer retains new events that arrive while a model request is in flight", async () => {
  const { store, dir } = fixture();
  store.capture({ id: "one", session_id: "one", cwd: dir, agent: "claude", event: "Stop", content: "A verified project decision" });
  await observeSession(store, "one", async () => {
    store.capture({ id: "two", session_id: "one", cwd: dir, agent: "claude", event: "PostToolUse", content: "New event" });
    return "<observation><type>decision</type><title>Verified choice</title><narrative>Known project behavior</narrative></observation>";
  });
  expect(store.events("one").map(e => e.id)).toEqual(["two"]);
  expect(store.list().length).toBe(1);
});
test("model provider supports chat and Responses without leaking provider errors", async () => {
  const dir = mkdtempSync(join(tmpdir(), "starmem-model-"));
  const config = readConfig(dir);
  config.model.source = "api";
  config.model.model = "test-model";
  for (const mode of ["chat", "responses"] as const) {
    config.model.api = mode;
    let captured: any;
    const call = modelCaller(config, "fixture-only", (async (url: any, init: any) => {
      captured = { url, body: JSON.parse(init.body) };
      return Response.json(mode === "chat" ? { choices: [{ message: { content: "OK" } }] } :
        { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "OK" }] }] });
    }) as any);
    expect(await call("system", "input")).toBe("OK");
    expect(captured.url.endsWith(mode === "chat" ? "/chat/completions" : "/responses")).toBe(true);
    if (mode === "responses") { expect(captured.body.store).toBe(false); expect(captured.body.reasoning.effort).toBe("low"); }
  }
  await expect(modelCaller(config, "fixture-only", (async () => new Response("sensitive-provider-debug", { status: 500 })) as any)("system", "input")).rejects.toThrow("model_unavailable");
  rmSync(dir, { recursive: true });
});
test("automatic model source uses only a callable API and rejects missing host API credentials", async () => {
  const envKeys = ["STARMEM_HOST_MODEL_KEY", "STARMEM_HOST_MODEL_NAME", "OPENAI_API_KEY", "OPENAI_MODEL"] as const;
  const previous = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  for (const key of envKeys) delete process.env[key];
  const { dir } = fixture();
  const config = readConfig(dir);
  try {
    await expect(modelCaller(config, "", fetch)("system", "input")).rejects.toThrow("host_model_unavailable");
    process.env.OPENAI_API_KEY = "fixture-api-key";
    process.env.OPENAI_MODEL = "fixture-model";
    let captured: any;
    const call = modelCaller(config, "", (async (url: any, init: any) => {
      captured = { url, authorization: init.headers.Authorization };
      return Response.json({ choices: [{ message: { content: "OK" } }] });
    }) as any);
    expect(await call("system", "input")).toBe("OK");
    expect(captured.url).toContain("/chat/completions");
    expect(captured.authorization).toBe("Bearer fixture-api-key");
  } finally {
    for (const key of envKeys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
test("proxy fetch carries configured proxy without exposing credentials", async () => {
  let captured: any;
  const request = createProxyFetch("http://127.0.0.1:7890", { username: "proxy-user", password: "proxy-secret" },
    (async (url: any, init: any) => { captured = { url, init }; return Response.json({ ok: true }); }) as any);
  await request("https://example.test", { method: "GET" });
  expect(captured.url).toBe("https://example.test");
  expect(captured.init.proxy).toContain("proxy-user");
  expect(captured.init.proxy).toContain("proxy-secret");
});
