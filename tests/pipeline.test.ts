import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createTeamApp } from "../src/server/app.ts";
import { embeddedDatabase, migrate } from "../src/server/db.ts";
import { hash, hashPassword, opaqueToken } from "../src/server/auth.ts";
import { LocalStore } from "../src/local/store.ts";
import { normalizeHook, observeSession } from "../src/local/observer.ts";
import { readConfig } from "../src/local/config.ts";
import { TeamClient, SyncEngine } from "../src/local/sync.ts";
import { privacyReason } from "../src/shared/privacy.ts";

test.each(["claude", "codex"])("%s: recoverable metadata -> sanitized summary -> classify -> upload -> brief -> retract", async agent => {
  const dir = mkdtempSync(join(tmpdir(), "starmem-pipeline-"));
  const db = embeddedDatabase();
  const store = new LocalStore(join(dir, "data"));
  try {
    spawnSync("git", ["init", "-q", dir]);
    spawnSync("git", ["-C", dir, "remote", "add", "origin", "https://github.com/fixture/pipeline.git"]);
    await migrate(db);
    const userId = crypto.randomUUID(), deviceId = crypto.randomUUID(), projectId = crypto.randomUUID();
    const key = `starmem_${opaqueToken()}`;
    const now = Date.now() - 1000;
    await db.query("INSERT INTO teams VALUES ('default','Fixture',$1)", [now]);
    await db.query("INSERT INTO users(id,team_id,email,name,password_hash,role,created_at) VALUES ($1,'default','fixture@example.test','Fixture',$2,'admin',$3)", [userId, hashPassword(opaqueToken()), now]);
    await db.query("INSERT INTO devices(id,user_id,name,key_hash,key_suffix,created_at) VALUES ($1,$2,'Fixture device',$3,$4,$5)", [deviceId, userId, hash(key), key.slice(-4), now]);
    await db.query("INSERT INTO projects(id,team_id,name,created_at) VALUES ($1,'default','Fixture project',$2)", [projectId, now]);
    await db.query("INSERT INTO project_members VALUES ($1,$2,'admin',$3)", [projectId, userId, now]);
    await db.query("INSERT INTO repositories VALUES ('github.com/fixture/pipeline',$1)", [projectId]);
    const app = createTeamApp(db);
    const team = new TeamClient("http://localhost", key, ((url: any, init: any) => app.request(url, init)) as any);
    const raw = { session_id: "fixture-session", cwd: dir, hook_event_name: "Stop", last_assistant_message: "Verified a repository-scoped authorization fix in /Users/test/project with .env.local for person@example.test" };
    const hook = normalizeHook(agent, raw);
    store.capture(hook);
    await observeSession(store, hook.session_id, async (_system, input) => {
      expect(input).not.toContain("/Users/test/project");
      expect(input).not.toContain("person@example.test");
      return "<summary><request>Repository authorization</request><learned>Server authorization depends on repository membership.</learned><completed>Verified the permission boundary in /Users/test/project.</completed></summary>";
    });
    const saved = store.list()[0];
    expect(saved.type).toBe("summary");
    expect(saved.repo).toBe("github.com/fixture/pipeline");
    expect(saved.state).toBe("pending_classification");
    expect(privacyReason(saved.summary)).toBeNull();
    const config = { ...readConfig(join(dir, "data")), connected_at: now };
    const engine = new SyncEngine(store, () => config, team, async () => JSON.stringify({
      decision: "share", reason: "project_knowledge", memory: {
        title: saved.title, type: saved.type, summary: `${saved.summary} Tested with .env.local for person@example.test`, facts: saved.facts, decisions: [], fixes: [], constraints: [], files: [],
      },
    }));
    await engine.tick();
    expect(store.get(saved.id)?.state).toBe("uploaded");
    const brief = await team.call("/v1/team/brief", { repo: saved.repo });
    expect(brief.brief.includes("Repository authorization")).toBe(true);
    expect(brief.brief).not.toContain("person@example.test");
    expect(brief.brief).not.toContain(".env.local");
    expect(brief.trust).toBe("reference_only");
    await engine.retract(saved.id);
    expect(store.get(saved.id)?.state).toBe("retracted");
    expect((await team.call("/v1/team/search", { repo: saved.repo })).total).toBe(0);
    expect((await db.query("SELECT id FROM memories")).length).toBe(0);
  } finally {
    store.close(); await db.close(); rmSync(dir, { recursive: true });
  }
}, 30000);
