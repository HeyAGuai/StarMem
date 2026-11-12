import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const localUrl = "http://127.0.0.1:37820";
const output = join(import.meta.dirname, "../output/acceptance");
test.beforeAll(() => mkdir(output, { recursive: true }).then(() => {}));
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("starmem.locale", "zh-CN"));
});

test("processing refreshes preserve the visible list and keyboard focus", async ({ page }) => {
  let requests = 0, completed = 0;
  await page.route("**/api/local/state", async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), processing: true } });
  });
  await page.route("**/api/local/memories?*", async route => {
    const response = await route.fetch();
    if (++requests > 1) await new Promise(resolve => setTimeout(resolve, 2600));
    await route.fulfill({ response });
    completed++;
  });
  await page.goto(localUrl);
  const row = page.locator(".memory-row").first();
  await expect(row).toBeVisible();
  await row.focus();
  const original = await row.elementHandle();
  await expect.poll(() => completed, { timeout: 15000 }).toBeGreaterThanOrEqual(3);
  expect(await original!.evaluate(element => element.isConnected)).toBe(true);
  await expect(row).toBeFocused();
  await expect(page.locator(".loading-surface")).toHaveCount(0);
});

test("failed refreshes retain current records, while failed searches never display stale records or an empty result", async ({ page }) => {
  await page.goto(localUrl);
  const row = page.locator(".memory-row").first();
  await expect(row).toBeVisible();
  const original = await row.elementHandle();
  await page.route("**/api/local/memories?*", route => route.fulfill({ status: 503, json: { error: { code: "processing_failed" } } }));
  await page.getByRole("button", { name: "刷新", exact: true }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(await original!.evaluate(element => element.isConnected)).toBe(true);
  const searched = page.waitForResponse(response => new URL(response.url()).searchParams.get("q") === "no-matching-memory");
  await page.getByRole("textbox", { name: "搜索记忆", exact: true }).fill("no-matching-memory");
  await searched;
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.locator(".memory-row")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "暂无记忆", exact: true })).toHaveCount(0);
  await page.unroute("**/api/local/memories?*");
  await page.getByRole("alert").getByRole("button", { name: "重试", exact: true }).click();
  await expect(page.getByRole("heading", { name: "暂无记忆", exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("memory summaries use the available width and grow with their content", async ({ page }) => {
  const summary = "记忆摘要应完整呈现事实、决策与后续安排，长内容自然换行，阅读时不必逐条打开详情。".repeat(10);
  await page.route("**/api/local/memories?*", async route => {
    const response = await route.fetch(), data = await response.json();
    data.memories[0].summary = summary;
    await route.fulfill({ response, json: data });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(localUrl);
  const text = page.locator(".memory-main>p").first();
  await expect(text).toHaveText(summary);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const bounds = await text.evaluate(element => ({
      height: element.clientHeight, fullHeight: element.scrollHeight,
      lineHeight: parseFloat(getComputedStyle(element).lineHeight),
    }));
    expect(bounds.height).toBeGreaterThan(bounds.lineHeight * 2);
    expect(bounds.fullHeight).toBeLessThanOrEqual(bounds.height + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: join(output, `workbench-summary-${width}.png`), animations: "disabled" });
  }
});

test("project menu matches the picker, keeps search visible and contains long names", async ({ page }) => {
  const longName = "project-with-a-long-name-for-memory-review-and-cross-team-coordination";
  await page.route("**/api/local/memories?*", async route => {
    const response = await route.fetch(), data = await response.json();
    data.projects.push({ id: "long-project", name: longName, repo: "", kind: "directory", total: 1 });
    await route.fulfill({ response, json: data });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(localUrl);
  await expect(page.locator(".memory-row").first()).toBeVisible();
  await page.getByRole("combobox", { name: "本地项目", exact: true }).click();
  const picker = (await page.locator(".project-picker").boundingBox())!;
  const popup = page.locator(".select-popup");
  await expect(popup).toBeVisible();
  expect((await popup.boundingBox())!.width).toBeGreaterThanOrEqual(picker.width - 2);
  await page.screenshot({ path: join(output, "workbench-project-menu.png"), animations: "disabled" });
  const search = popup.getByRole("textbox");
  await search.fill("cross-team");
  await expect(page.getByRole("option", { name: new RegExp(longName) })).toBeVisible();
  await expect(search).toBeFocused();
  expect(await popup.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("combobox", { name: "本地项目", exact: true })).toBeFocused();
});

test("background motion can pause, reduced motion stays still and navigation transitions finish", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(localUrl);
  await expect(page.locator(".memory-row").first()).toBeVisible();
  const signature = () => page.locator(".ambient-background").evaluate(canvas => {
    const element = canvas as HTMLCanvasElement;
    const pixels = element.getContext("2d")!.getImageData(0, 0, 36, element.height).data;
    return pixels.reduce((hash, value, index) => (hash + value * (index % 97)) >>> 0, 0);
  });
  await expect.poll(signature).toBeGreaterThan(0);
  const moving = await signature();
  await expect.poll(signature).not.toBe(moving);
  await page.getByRole("button", { name: "暂停背景动效", exact: true }).click();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const paused = await signature();
  await page.waitForTimeout(200);
  expect(await signature()).toBe(paused);
  await page.getByRole("button", { name: "开启背景动效", exact: true }).click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const reduced = await signature();
  await page.waitForTimeout(200);
  expect(await signature()).toBe(reduced);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.getByRole("navigation").getByRole("button", { name: "设置", exact: true }).click();
  const content = page.locator("main.content");
  await expect(page.getByLabel("团队服务地址")).toBeVisible();
  expect(await content.evaluate(element => getComputedStyle(element).animationName)).toBe("page-in");
  await expect.poll(() => content.evaluate(element => element.getAnimations().length)).toBe(0);
  await page.getByRole("navigation").getByRole("button", { name: "本机私有", exact: true }).click();
  await expect(page.locator(".memory-row").first()).toBeVisible();
});
