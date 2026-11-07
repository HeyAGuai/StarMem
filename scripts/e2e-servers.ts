import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { embeddedDatabase, migrate } from "../src/server/db.ts";
import { createTeamApp } from "../src/server/app.ts";
import { createLocalApp } from "../src/local/app.ts";
import { LocalStore } from "../src/local/store.ts";

const dir = mkdtempSync(join(tmpdir(), "starmem-e2e-"));
spawnSync("git", ["init", "-q", dir]);
spawnSync("git", ["-C", dir, "remote", "add", "origin", "https://github.com/starmem-fixture/app.git"]);
const db = embeddedDatabase();
await migrate(db);
const store = new LocalStore(join(dir, "local"));
store.recordUsage({ purpose: "observation", input_tokens: 1280, cached_tokens: 1024, uncached_tokens: 256, output_tokens: 55, recorded_at: Date.now() });
store.recordUsage({ purpose: "classification", input_tokens: 380, cached_tokens: null, uncached_tokens: null, output_tokens: 40, recorded_at: Date.now() });
store.add({ title: "隔离测试：项目记忆按仓库识别", type: "decision", summary: "团队服务通过仓库白名单和成员关系确定项目范围。", facts: [], decisions: [], fixes: [], constraints: [], files: ["src/server/auth.ts"] },
  { repo: "github.com/starmem-fixture/app", cwd: dir, branch: "main", commit: "", agent: "claude", session_id: "fixture" });
store.add({ title: "隔离测试：模型失败后暂存重试", type: "bugfix", summary: "模型不可用时，记忆保留在本地等待下一次处理。", facts: [], decisions: [], fixes: [], constraints: [], files: [] },
  { repo: "github.com/starmem-fixture/app", cwd: dir, branch: "main", commit: "", agent: "codex", session_id: "fixture" });
for (const [repo, cwd] of [["github.com/starmem-fixture/second-project", join(dir, "second")], ["", join(dir, "local-notes")], ["", ""]]) {
  const memory = store.add({ title: "项目筛选历史记录", type: "discovery", summary: "用于验证私有记忆为空的项目仍可选择。", facts: [], decisions: [], fixes: [], constraints: [], files: [] },
    { repo, cwd, branch: "", commit: "", agent: "manual", session_id: "fixture-projects" });
  store.update(memory.id, { state: "retracted" });
}
const local = createLocalApp(store, join(dir, "local"), dir);
const localServer = Bun.serve({ hostname: "127.0.0.1", port: 37820, idleTimeout: 60, fetch: local.app.fetch });
const team = createTeamApp(db);
const teamServer = Bun.serve({ hostname: "127.0.0.1", port: 37821, idleTimeout: 60,
  fetch: request => team.fetch(request, { ip: request.headers.get("X-E2E-Client") || "local" }) });
const stop = async () => {
  await localServer.stop(true); await teamServer.stop(true); store.close(); await db.close();
  rmSync(dir, { recursive: true }); process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
console.log("StarMem isolated browser test servers ready.");
