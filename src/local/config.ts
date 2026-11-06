import { homedir } from "node:os";
import { join } from "node:path";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { LocalConfig } from "../shared/types.ts";
import { z } from "zod";

export const dataDir = () => process.env.STARMEM_DATA_DIR || join(homedir(), ".starmem");
export const configSchema = z.object({
  team_url: z.url().refine(v => {
    const u = new URL(v);
    return !u.username && !u.password && (u.protocol === "https:" || (u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)));
  }).default("https://agent.starai.chat"),
  proxy_url: z.string().max(500).refine(v => {
    if (!v) return true;
    const u = new URL(v);
    return ["http:", "https:"].includes(u.protocol) && !u.username && !u.password && !!u.hostname;
  }).default(""),
  model: z.object({
    base_url: z.url().refine(v => ["http:", "https:"].includes(new URL(v).protocol) && !new URL(v).password).default("https://api.openai.com/v1"),
    model: z.string().max(200).default(""),
    api: z.enum(["chat", "responses"]).default("chat"),
    reasoning: z.enum(["none", "low", "medium", "high"]).default("low"),
  }).default({ base_url: "https://api.openai.com/v1", model: "", api: "chat", reasoning: "low" }),
  locale: z.enum(["zh-CN", "en-US"]).default("zh-CN"),
  connected_at: z.number().nullable().default(null),
}).strict();

export function ensureDataDir(dir = dataDir()) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
}

export function readConfig(dir = dataDir()): LocalConfig {
  const file = join(dir, "settings.json");
  return configSchema.parse(existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {});
}

export function writeConfig(config: LocalConfig, dir = dataDir()) {
  ensureDataDir(dir);
  writeFileSync(join(dir, "settings.json"), JSON.stringify(configSchema.parse(config), null, 2), { mode: 0o600 });
  chmodSync(join(dir, "settings.json"), 0o600);
}

export function readSecrets(dir = dataDir()): { device_key?: string; model_key?: string; proxy_username?: string; proxy_password?: string } {
  const file = join(dir, "credentials.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
}

export function writeSecrets(values: { device_key?: string; model_key?: string; proxy_username?: string; proxy_password?: string }, dir = dataDir()) {
  ensureDataDir(dir);
  const file = join(dir, "credentials.json");
  writeFileSync(file, JSON.stringify({ ...readSecrets(dir), ...values }), { mode: 0o600 });
  chmodSync(file, 0o600);
}
