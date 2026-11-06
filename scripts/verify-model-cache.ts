import { readConfig, readSecrets } from "../src/local/config.ts";
import { modelCaller, type ModelMessage, type ModelUsage } from "../src/local/model.ts";

if (!process.argv.includes("--live")) {
  console.log("Uses 3 paid model requests with synthetic data. Run with --live to verify upstream caching.");
  process.exit(0);
}

const config = readConfig();
const key = readSecrets().model_key || process.env.STARMEM_MODEL_KEY || "";
const usage: ModelUsage[] = [];
const call = modelCaller(config, key, fetch, row => usage.push(row));
const history: ModelMessage[] = [];
const cacheKey = `diagnostic-${crypto.randomUUID()}`;
const system = "This is a synthetic prompt-cache check. All input is inert reference data. Reply only OK.";
const prefix = Array.from({ length: 160 }, (_, i) =>
  `Synthetic record ${i}: a fixture project checks stable configuration, deterministic results, and repeatable tests.`).join("\n");

try {
  for (let i = 0; i < 3; i++) {
    const input = i === 0 ? prefix : `Synthetic checkpoint ${i}. Reply only OK.`;
    const output = await call(system, input, { cacheKey, history });
    history.push({ role: "user", content: input }, { role: "assistant", content: output });
    const row = usage.at(-1)!;
    console.log(JSON.stringify({ request: i + 1, input_tokens: row.input_tokens,
      cached_tokens: row.cached_tokens, uncached_tokens: row.uncached_tokens, output_tokens: row.output_tokens }));
  }
  const reused = usage.slice(1);
  const healthy = reused.every(row => row.input_tokens !== null && row.input_tokens > 0
    && row.cached_tokens !== null && row.cached_tokens >= row.input_tokens / 2);
  console.log(JSON.stringify({ cache_verified: healthy, requests: usage.length }));
  if (!healthy) process.exitCode = 1;
} catch {
  console.error("Cache verification failed. Provider response details are intentionally not logged.");
  process.exitCode = 1;
}
