import { test, expect, type Locator } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const localUrl = "http://127.0.0.1:37820";
const output = join(import.meta.dirname, "../output/acceptance");

async function contrast(locator: Locator) {
  return locator.evaluate(element => {
    const context = document.createElement("canvas").getContext("2d")!;
    const rgb = (color: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data];
    };
    const luminance = (color: number[]) => color.slice(0, 3).map(value => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
    let parent: Element | null = element;
    let background = [255, 255, 255, 255];
    while (parent) {
      const color = rgb(getComputedStyle(parent).backgroundColor);
      if (color[3] === 255) { background = color; break; }
      parent = parent.parentElement;
    }
    const front = luminance(rgb(getComputedStyle(element).color)), back = luminance(background);
    return (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05);
  });
}

for (const theme of ["light", "dark"]) {
  test(`${theme} memory states, settings and responsive layout stay readable`, async ({ page }) => {
    await mkdir(output, { recursive: true });
    await page.addInitScript(theme => {
      localStorage.setItem("starmem.theme", theme);
      localStorage.setItem("starmem.locale", "zh-CN");
    }, theme);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(localUrl);
    const row = page.locator(".memory-row").first();
    await expect(row).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => [...document.fonts].some(face => face.family.includes("Wix Madefor Text") && face.status === "loaded"))).toBe(true);
    await expect(page.locator(".context-panel")).not.toHaveAttribute("open");
    expect((await row.boundingBox())!.y).toBeLessThan(640);
    for (const state of ["default", "hover"]) {
      if (state === "hover") await row.hover();
      for (const selector of [".memory-heading h3", ".memory-main>p", ".memory-meta", ".type", ".status"]) {
        expect(await contrast(row.locator(selector)), `${theme} ${state} ${selector}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    await page.screenshot({ path: join(output, `ui-${theme}-hover.png`), animations: "disabled" });
    await page.getByRole("combobox", { name: "类型", exact: true }).click();
    const selected = page.getByRole("listbox").getByRole("option", { selected: true });
    await expect(selected.locator("svg")).toBeVisible();
    expect(await contrast(selected)).toBeGreaterThanOrEqual(4.5);
    await selected.hover();
    expect(await contrast(selected)).toBeGreaterThanOrEqual(4.5);
    await page.keyboard.press("ArrowDown");
    const focused = page.locator('[role="option"]:focus');
    expect(await focused.evaluate(element => getComputedStyle(element).outlineStyle)).toBe("solid");
    await page.screenshot({ path: join(output, `ui-${theme}-selection.png`), animations: "disabled" });
    await page.keyboard.press("Escape");
    await row.click();
    const drawer = page.locator("dialog.drawer[open]");
    await expect(drawer).toBeVisible();
    expect(await contrast(drawer.locator(".memory-detail>h2"))).toBeGreaterThanOrEqual(4.5);
    const drawerBounds = (await drawer.boundingBox())!;
    expect(drawerBounds.y).toBe(0);
    expect(drawerBounds.height).toBe(900);
    await page.screenshot({ path: join(output, `ui-${theme}-drawer.png`), animations: "disabled" });
    await page.keyboard.press("Escape");
    await page.getByRole("navigation").getByRole("button", { name: "设置", exact: true }).click();
    await expect(page.getByLabel("团队服务地址")).toBeVisible();
    expect(await contrast(page.getByLabel("团队服务地址"))).toBeGreaterThanOrEqual(4.5);
    await page.getByRole("combobox", { name: "模型来源", exact: true }).click();
    await page.getByRole("option", { name: "自定义 API", exact: true }).click();
    await expect(page.getByLabel("模型接口地址")).toBeVisible();
    expect(await contrast(page.getByLabel("模型接口地址"))).toBeGreaterThanOrEqual(4.5);
    const sections = page.locator(".local-settings-grid>.settings-section");
    const [teamBounds, modelBounds] = await sections.evaluateAll(elements => elements.map(element => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    }));
    expect(modelBounds.x).toBeGreaterThan(teamBounds.x + teamBounds.width);
    expect(modelBounds.y).toBe(teamBounds.y);
    await page.screenshot({ path: join(output, `ui-${theme}-settings.png`), animations: "disabled" });
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileTeam = (await sections.nth(0).boundingBox())!, mobileModel = (await sections.nth(1).boundingBox())!;
    expect(mobileModel.y).toBeGreaterThan(mobileTeam.y + mobileTeam.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: join(output, `ui-${theme}-settings-mobile.png`), animations: "disabled", fullPage: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("navigation").getByRole("button", { name: "本机私有", exact: true }).click();
    await page.getByRole("button", { name: "放弃更改", exact: true }).click();
    await expect(row).toBeVisible();
    for (const width of [320, 375, 390, 768, 980, 1100, 1280, 1920]) {
      await page.setViewportSize({ width, height: width === 1280 ? 800 : 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${theme} at ${width}`).toBe(true);
      const brand = (await page.locator(".deck-brand").boundingBox())!;
      const tools = (await page.locator(".deck-tools").boundingBox())!;
      expect(brand.x + brand.width <= tools.x || brand.y + brand.height <= tools.y, `${theme} header groups at ${width}`).toBe(true);
      const toolbarBounds = await page.locator(".records-toolbar").boundingBox();
      expect(toolbarBounds!.x + toolbarBounds!.width).toBeLessThanOrEqual(width);
      await expect(page.getByRole("combobox", { name: "本地项目", exact: true })).toBeVisible();
      if (width === 390) await page.screenshot({ path: join(output, `ui-${theme}-mobile.png`), animations: "disabled" });
      if (width === 1280) await page.screenshot({ path: join(output, `ui-${theme}-1280x800.png`), animations: "disabled" });
      if (width === 375) await page.screenshot({ path: join(output, `ui-${theme}-375-full.png`), animations: "disabled", fullPage: true });
    }
  });
}
