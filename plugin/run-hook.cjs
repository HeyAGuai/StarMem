// StarMem hook launcher. Does not edit another memory plugin's configuration.
const { spawn, spawnSync } = require("node:child_process");
const { existsSync } = require("node:fs");
const { homedir } = require("node:os");
const { join, resolve } = require("node:path");
const root = resolve(__dirname, "..");
const bun = process.env.STARMEM_BUN || (existsSync(join(homedir(), ".bun", "bin", process.platform === "win32" ? "bun.exe" : "bun"))
  ? join(homedir(), ".bun", "bin", process.platform === "win32" ? "bun.exe" : "bun") : "bun");
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => { input += chunk; if (input.length > 1024 * 1024) process.exit(0); });
process.stdin.on("end", async () => {
  try {
    const data = JSON.parse(input);
    if (data.hook_event_name === "SessionStart") {
      let ready = false;
      try {
        const response = await fetch(`http://127.0.0.1:${process.env.STARMEM_PORT || "37720"}/health`, { signal: AbortSignal.timeout(800) });
        ready = (await response.json()).product === "StarMem";
      } catch {}
      if (!ready) {
        const child = spawn(bun, [join(root, "src/cli.ts"), "local"], { detached: true, stdio: "ignore", env: process.env, cwd: data.cwd || process.cwd() });
        child.on("error", () => {});
        child.unref();
      }
    }
    const result = spawnSync(bun, [join(root, "src/cli.ts"), "hook", process.argv[2]], { input, encoding: "utf8", timeout: 19000, env: process.env });
    process.stdout.write(result.status === 0 && result.stdout.trim() ? result.stdout : "{}\n");
  } catch {
    process.stdout.write("{}\n");
  }
});
