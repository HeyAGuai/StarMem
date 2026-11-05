import { spawnSync } from "node:child_process";

export function normalizeRepo(raw: string): string | null {
  let value = raw.trim();
  if (!value || /[\s?#\\]/.test(value)) return null;
  const scp = /^(?:[^@/]+@)?([^/:]+):(.+)$/.exec(value);
  if (!value.includes("://") && scp && !/^[^/]+:\d+\//.test(value)) value = `ssh://${scp[1]}/${scp[2]}`;
  if (!value.includes("://")) value = `https://${value}`;
  try {
    const url = new URL(value);
    if (!["https:", "http:", "ssh:", "git:"].includes(url.protocol)) return null;
    const path = url.pathname.replace(/\/+$/, "").replace(/\.git$/i, "").replace(/^\/+/, "");
    if (!/^[\w.-]+(?:\/[\w.-]+)+$/.test(path) || path.split("/").some(p => p === "." || p === "..")) return null;
    return `${url.hostname.toLowerCase()}${url.port ? `:${url.port}` : ""}/${path.toLowerCase()}`;
  } catch {
    return null;
  }
}

export function gitContext(cwd: string) {
  const git = (...args: string[]) => {
    const result = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", timeout: 3000, stdio: ["ignore", "pipe", "ignore"] });
    return result.status === 0 ? result.stdout.trim() : "";
  };
  return {
    repo: normalizeRepo(git("remote", "get-url", "origin")) ?? "",
    branch: git("branch", "--show-current"),
    commit: git("rev-parse", "HEAD"),
    root: git("rev-parse", "--show-toplevel") || cwd,
  };
}
