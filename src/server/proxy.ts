import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { AppError } from "../shared/errors.ts";
import { createProxyFetch, type ProxyCredentials } from "../shared/http.ts";

type StoredProxy = { username: string; password: string };

function encryptionKey() {
  const raw = process.env.STARMEM_PROXY_ENCRYPTION_KEY || "";
  if (!raw) throw new AppError("proxy_encryption_not_configured");
  return createHash("sha256").update(raw).digest();
}

export function encryptProxyCredentials(credentials: ProxyCredentials) {
  if (!credentials.username && !credentials.password) return "";
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify({
    username: credentials.username || "",
    password: credentials.password || "",
  }), "utf8"), cipher.final()]);
  return [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptProxyCredentials(value: string): StoredProxy {
  if (!value) return { username: "", password: "" };
  const key = encryptionKey();
  try {
    const [ivValue, tagValue, dataValue] = value.split(".");
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivValue, "base64url"));
    decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(dataValue, "base64url")), decipher.final()]).toString("utf8")) as StoredProxy;
  } catch {
    throw new AppError("internal_error");
  }
}

export function repositoryProxy(row: { proxy_url?: string; proxy_credentials?: string }) {
  const credentials = row.proxy_url ? decryptProxyCredentials(row.proxy_credentials || "") : { username: "", password: "" };
  return {
    proxy_url: row.proxy_url || "",
    proxy_configured: !!row.proxy_url,
    credentials,
  };
}

export function repositoryRequest(row: { proxy_url?: string; proxy_credentials?: string }, request: typeof fetch = fetch) {
  const proxy = repositoryProxy(row);
  return createProxyFetch(proxy.proxy_url, proxy.credentials, request);
}
