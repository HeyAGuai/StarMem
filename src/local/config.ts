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
  }).default("https://starmem.example.com/starmem/"),
  model: z.object({
    source: z.enum(["auto", "api"]).default("auto"),
    base_url: z.url().refine(v => ["http:", "https:"].includes(new URL(v).protocol) && !new URL(v).password).default("https://api.openai.com/v1"),
    model: z.string().max(200).default(""),
    api: z.enum(["chat", "responses"]).default("chat"),
    reasoning: z.enum(["none", "low", "medium", "high"]).default("low"),
  }).default({ source: "auto", base_url: "https://api.openai.com/v1", model: "", api: "chat", reasoning: "low" }),
  locale: z.enum(["zh-CN", "en-US"]).default("zh-CN"),
  connected_at: z.number().nullable().default(null),
}).strict();

export function ensureDataDir(dir = dataDir()) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
}

export function readConfig(dir = dataDir()): LocalConfig {
  const file = join(dir, "settings.json");
  if (!existsSync(file)) return configSchema.parse({});
  const raw = JSON.parse(readFileSync(file, "utf8"));
  const { proxy_url: _legacyProxyUrl, ...current } = raw;
  const config = configSchema.parse(current);
  if ("proxy_url" in raw) writeConfig(config, dir);
  return config;
}

export function writeConfig(config: LocalConfig, dir = dataDir()) {
  ensureDataDir(dir);
  writeFileSync(join(dir, "settings.json"), JSON.stringify(configSchema.parse(config), null, 2), { mode: 0o600 });
  chmodSync(join(dir, "settings.json"), 0o600);
}

export interface LocalAccount {
  token: string;
  url: string;
  cookie: string;
  expires: number;
  device_id: string;
  user: { id: string; name: string; email: string; role: "admin" | "member"; locale: "zh-CN" | "en-US" };
}

export interface LocalSecrets {
  device_key?: string;
  model_key?: string;
  account?: LocalAccount | null;
}

export function readSecrets(dir = dataDir()): LocalSecrets {
  const file = join(dir, "credentials.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
}

export function writeSecrets(values: LocalSecrets, dir = dataDir()) {
  ensureDataDir(dir);
  const file = join(dir, "credentials.json");
  const previous = readSecrets(dir);
  const credentials = {
    ...(previous.device_key !== undefined ? { device_key: previous.device_key } : {}),
    ...(previous.model_key !== undefined ? { model_key: previous.model_key } : {}),
    ...(previous.account !== undefined ? { account: previous.account } : {}),
    ...values,
  };
  writeFileSync(file, JSON.stringify(credentials), { mode: 0o600 });
  chmodSync(file, 0o600);
}

export function teamKey(dir = dataDir(), url = readConfig(dir).team_url) {
  const secrets = readSecrets(dir);
  if (secrets.account && (secrets.account.expires <= Date.now() || secrets.account.url !== url.replace(/\/$/, ""))) return "";
  return secrets.device_key || "";
}
