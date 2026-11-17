import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const output = join(import.meta.dirname, "../output/acceptance");
const now = Date.UTC(2026, 10, 17);
const memory = {
  id: "design-memory", title: "路径部署保留项目上下文", summary: "团队服务使用项目权限和仓库范围筛选记忆，保留来源以便核验。",
  type: "decision", validity: "active", repo: "github.com/example/starmem", user_id: "layout-admin",
  user_name: "设计验收", created_at: now, updated_at: now, facts: [], decisions: [], fixes: [], constraints: [], files: [],
};
const project = {
  id: "layout-project", name: "StarMem", description: "项目知识沉淀与团队协作",
  member_role: "admin", policy_prompt: "", policy_version: 1, memory_count: 1, repo_count: 1, member_count: 2,
  created_at: now, updated_at: now,
};
const user = { id: "layout-admin", name: "设计验收", email: "layout@example.test", role: "admin", locale: "zh-CN" };
const fixtures: Record<string, unknown> = {
  "/api/info": { mode: "team" },
  "/api/me": { user },
  "/api/projects": { projects: [project] },
  "/api/users": { users: [user] },
  "/api/devices": { devices: [{ id: "device", name: "开发工作站", user_name: user.name, key_suffix: "demo", created_at: now }] },
  "/api/projects/layout-project/memories": { memories: [memory], total: 1 },
  "/api/projects/layout-project/repos": { repos: [{ repo: memory.repo, proxy_configured: false }] },
  "/api/projects/layout-project/members": { members: [{ ...user, joined_at: now }] },
  "/api/projects/layout-project/work-items": { work_items: [{ id: "work", title: "统一相关页面布局", description: "保留现有字段与权限", kind: "task", status: "in_progress", priority: "high", owner: user.name, due_date: "2026-11-20" }] },
  "/api/projects/layout-project/integrations": { integrations: [{ repo: memory.repo, provider: "GitHub", configured: true }] },
  "/api/projects/layout-project/conflicts": { conflicts: [{ id: "conflict", status: "open", memory_a: memory, memory_b: { ...memory, id: "second", title: "检查代理路径" }, reason: "路径配置需要核对", created_at: now }] },
  "/api/projects/layout-project/audit": { audit: [{ id: "audit", action: "memory.created", actor_name: user.name, target_id: memory.id, reason: "人工录入", created_at: now }] },
};
const views = [
  { view: "memories", title: "项目记忆", columns: 0 },
  { view: "conflicts", title: "冲突检测", columns: 5 },
  { view: "work", title: "任务与风险", columns: 7 },
  { view: "integrations", title: "Git 集成", columns: 4 },
  { view: "repositories", title: "仓库", columns: 4 },
  { view: "members", title: "成员", columns: 5 },
  { view: "devices", title: "设备与集成", columns: 6 },
  { view: "audit", title: "审计记录", columns: 5 },
  { view: "settings", title: "设置", columns: 0 },
];

for (const theme of ["light", "dark"]) {
  test(`all team views share B geometry and retain table fields in ${theme}`, async ({ page }) => {
    await mkdir(output, { recursive: true });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(theme => {
      window.EventSource = class extends EventTarget { close() {} } as any;
      localStorage.setItem("starmem.locale", "zh-CN");
      localStorage.setItem("starmem.theme", theme);
      localStorage.setItem("starmem.project", "layout-project");
      localStorage.setItem("starmem.motion", "paused");
    }, theme);
    await page.route("**/api/**", route => route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(fixtures[new URL(route.request().url()).pathname] || {}),
    }));
    for (const { view, title, columns } of views) {
      await page.setViewportSize({ width: 1440, height: 960 });
      await page.goto(`http://127.0.0.1:37821/#${view}`);
      await expect(page.locator("h1")).toHaveText(title);
      await expect(page.locator(".loading-surface")).toHaveCount(0);
      await page.evaluate(() => document.fonts.ready);
      const header = (await page.locator(".command-deck").boundingBox())!;
      expect(header.height, `${view} header`).toBe(64);
      const content = (await page.locator("main.content").boundingBox())!;
      expect(content.width, `${view} shared content width`).toBe(1360);
      if (columns) {
        await expect(page.locator("table").first().locator("thead th")).toHaveCount(columns);
        await expect(page.locator("table").first().locator("tbody tr")).toHaveCount(1);
      }
      if (["memories", "work", "members", "settings"].includes(view)) {
        await page.screenshot({ path: join(output, `unified-${view}-${theme}.png`), animations: "disabled", fullPage: true });
      }
      for (const width of [768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${view} ${theme} ${width}`).toBe(true);
        const heading = (await page.locator("h1").boundingBox())!;
        expect(heading.x + heading.width, `${view} heading at ${width}`).toBeLessThanOrEqual(width);
      }
      if (view === "work") {
        await page.screenshot({ path: join(output, `unified-work-mobile-${theme}.png`), animations: "disabled", fullPage: true });
      }
    }
    expect(errors).toEqual([]);
  });
}
