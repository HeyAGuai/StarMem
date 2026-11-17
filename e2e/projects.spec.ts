import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const projects = Array.from({ length: 19 }, (_, i) => ({
  id: `project-${i}`, name: i === 0 ? "StarMem" : i === 1 ? "Halo 企业内容管理平台与多语言门户" : `项目 ${String(i + 1).padStart(2, "0")}`,
  description: "项目知识沉淀与团队协作的共享空间", member_role: i % 2 ? "member" : "admin",
  policy_prompt: "", policy_version: 1, memory_count: 280 - i, repo_count: 2, member_count: 5,
  created_at: Date.UTC(2026, 10, 1 + i), updated_at: Date.UTC(2026, 10, 20) - i * 86400000,
}));
const output = join(import.meta.dirname, "../output/acceptance");

test("project cards, directory pagination, filtering, visits and responsive themes", async ({ page }) => {
  await mkdir(output, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    window.EventSource = class extends EventTarget { close() {} } as any;
    localStorage.setItem("starmem.locale", "zh-CN");
    localStorage.setItem("starmem.theme", "light");
    localStorage.setItem("starmem.project", "project-0");
    localStorage.setItem("starmem.recentProjects.another-user", '["project-18"]');
  });
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    const body = path === "/api/info" ? { mode: "team" }
      : path === "/api/me" ? { user: { id: "directory-user", name: "设计验收", role: "admin", locale: "zh-CN" } }
      : path === "/api/projects" ? { projects }
      : { memories: [], total: 0 };
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("http://127.0.0.1:37821/#projects");
  await expect(page.locator(".project-card")).toHaveCount(3);
  await expect(page.locator(".project-card").first().getByRole("button", { name: "StarMem", exact: true })).toBeVisible();
  await expect(page.locator(".project-table tbody tr")).toHaveCount(8);
  expect(await page.locator(".project-card").first().evaluate(element => element.getBoundingClientRect().height)).toBeCloseTo(216, 1);
  await expect(page.getByRole("status")).toContainText("共 19 个项目");
  await page.screenshot({ path: join(output, "projects-b-desktop-light.png"), fullPage: true });
  const pagination = page.getByRole("navigation", { name: "项目分页" });
  await pagination.getByRole("button", { name: "第 3 页", exact: true }).click();
  await expect(page.locator(".project-table tbody tr")).toHaveCount(3);
  await pagination.getByRole("button", { name: "上一页" }).click();
  await expect(page.locator(".project-table tbody tr")).toHaveCount(8);
  await page.getByLabel("搜索项目名称或描述").fill("项目 19");
  await expect(page.locator(".project-table tbody tr")).toHaveCount(1);
  await expect(page.getByRole("status")).toContainText("显示 1–1，共 1 个项目");
  await page.getByRole("button", { name: "打开项目 项目 19", exact: true }).click();
  await expect(page).toHaveURL(/#memories$/);
  await page.locator(".team-navigation").getByRole("button", { name: "项目", exact: true }).click();
  await expect(page.locator(".project-card").first().getByRole("button", { name: "项目 19", exact: true })).toBeVisible();
  await expect(page.locator(".project-table tbody tr")).toHaveCount(8);
  await page.getByRole("button", { name: "我管理的", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("共 10 个项目");
  await page.getByRole("combobox", { name: "每页条数" }).click();
  await page.getByRole("option", { name: "16 条 / 页", exact: true }).click();
  await expect(page.locator(".project-table tbody tr")).toHaveCount(10);
  await page.getByRole("combobox", { name: "排序" }).click();
  await page.getByRole("option", { name: "最新创建", exact: true }).click();
  await expect(page.locator(".project-table tbody tr").first()).toContainText("项目 19");
  await page.getByRole("button", { name: "项目 19的项目操作", exact: true }).click();
  await expect(page.locator(".project-action-menu").getByRole("button", { name: "设置" })).toBeVisible();
  await page.keyboard.press("Escape");
  for (const width of [1024, 768, 701, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.locator(".project-card").first().evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
  await page.screenshot({ path: join(output, "projects-b-mobile-light.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.getByRole("button", { name: "切换深色主题" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.screenshot({ path: join(output, "projects-b-desktop-dark.png"), fullPage: true });
  await page.locator(".language").getByRole("combobox").click();
  await page.getByRole("option", { name: "English" }).click();
  await expect(page.getByRole("heading", { name: "Recently Used" })).toBeVisible();
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.screenshot({ path: join(output, "projects-b-mobile-en-dark.png"), fullPage: true });
  expect(errors).toEqual([]);
});
