import { test, expect, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const teamUrl = "http://127.0.0.1:37821";
const localUrl = "http://127.0.0.1:37820";
const output = join(import.meta.dirname, "../output/acceptance");
const password = `A1!${randomBytes(24).toString("base64url")}`;

async function switchLanguage(page: Page, locale: "zh-CN" | "en-US") {
  await page.locator(".language").getByRole("combobox").click();
  await page.getByRole("option", { name: locale === "zh-CN" ? "简体中文" : "English", exact: true }).click();
  await expect(page.getByRole("combobox", { name: locale === "zh-CN" ? "语言" : "Language", exact: true })).toBeVisible();
}

// These workflows share the temporary team initialized by the first test.
test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page }, testInfo) => {
  await page.context().setExtraHTTPHeaders({ "X-E2E-Client": testInfo.title });
  await page.addInitScript(() => {
    if (!localStorage.getItem("starmem.locale")) localStorage.setItem("starmem.locale", "zh-CN");
  });
});

test("team workflows, permissions, locale persistence and responsive layouts", async ({ page, request }) => {
  await mkdir(output, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.name));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(teamUrl);
  await expect(page.getByRole("heading", { name: "设置管理员账号" })).toBeVisible();
  expect(await page.locator(".login-form input").evaluateAll(inputs => inputs.map(input => input.getAttribute("name"))))
    .toEqual(["name", "email", "password"]);
  await page.screenshot({ path: join(output, "setup-desktop-zh.png"), fullPage: true });
  await switchLanguage(page, "en-US");
  await expect(page.getByRole("heading", { name: "Set up administrator account" })).toBeVisible();
  await expect(page.getByLabel("Administrator email", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeVisible();
  await switchLanguage(page, "zh-CN");
  await page.getByLabel("管理员姓名", { exact: true }).fill("验收管理员");
  await page.getByLabel("管理员邮箱", { exact: true }).fill("test-admin@example.test");
  await page.getByLabel("管理员密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "显示密码", exact: true }).click();
  expect(await page.getByLabel("管理员密码", { exact: true }).getAttribute("type")).toBe("text");
  await page.getByRole("button", { name: "隐藏密码", exact: true }).click();
  await page.getByRole("button", { name: "继续", exact: true }).click();
  await page.getByLabel("团队名称", { exact: true }).fill("星记验收团队");
  await page.getByRole("button", { name: "上一页", exact: true }).click();
  // Keep assertions on secret fields boolean so failures cannot print credentials.
  expect(await page.getByLabel("管理员密码", { exact: true }).inputValue() === password).toBe(true);
  await page.getByRole("button", { name: "继续", exact: true }).click();
  await expect(page.getByLabel("团队名称", { exact: true })).toHaveValue("星记验收团队");
  await page.setViewportSize({ width: 320, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: join(output, "setup-step2-mobile-zh.png"), fullPage: true });
  await switchLanguage(page, "en-US");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await switchLanguage(page, "zh-CN");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route("**/api/auth/setup", route => route.fulfill({
    status: 401, contentType: "application/json", body: JSON.stringify({ error: { code: "invalid_setup_token" } }),
  }));
  await page.getByRole("button", { name: "创建管理员账号", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("初始化凭证不正确，请使用部署时生成的凭证");
  await switchLanguage(page, "en-US");
  await expect(page.getByRole("alert")).toHaveText("Incorrect setup token. Use the token generated during deployment.");
  await switchLanguage(page, "zh-CN");
  await page.unroute("**/api/auth/setup");
  await page.getByRole("button", { name: "创建管理员账号", exact: true }).click();
  await expect(page.getByRole("heading", { name: "项目记忆", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "准备你的第一个项目", exact: true })).toBeVisible();
  for (const width of [1440, 1024, 768, 701]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const label of ["项目协作", "项目管理", "团队管理"]) {
      await expect(page.getByRole("navigation").getByText(label, { exact: true })).toBeHidden();
    }
    await expect(page.getByRole("navigation").getByRole("button", { name: "冲突检测", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("navigation").getByRole("button", { name: "成员", exact: true }).click();
  await expect(page.getByRole("cell", { name: "test-admin@example.test", exact: true })).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "项目", exact: true }).click();
  await page.getByRole("button", { name: "新建项目", exact: true }).first().click();
  await page.getByRole("dialog").getByLabel("名称", { exact: true }).fill("星记验收项目");
  await page.getByRole("dialog").getByLabel("描述").fill("浏览器验收数据，位于隔离测试环境");
  await page.getByRole("dialog").getByRole("button", { name: "保存" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(page.getByRole("cell", { name: "星记验收项目", exact: false })).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "仓库", exact: true }).click();
  await page.locator(".heading-actions").getByRole("button", { name: "添加仓库", exact: true }).click();
  await page.getByRole("dialog").getByLabel("仓库", { exact: true }).fill("git@github.com:starmem-fixture/app.git");
  await page.getByRole("dialog").getByRole("button", { name: "保存" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(page.getByText("github.com/starmem-fixture/app", { exact: true })).toBeVisible();
  const repositoryRow = page.getByRole("row").filter({ hasText: "github.com/starmem-fixture/app" });
  await repositoryRow.getByRole("button", { name: "设置仓库代理" }).click();
  await page.getByRole("dialog").getByLabel("代理地址").fill("http://proxy.example:7890");
  await page.getByRole("dialog").getByRole("button", { name: "保存" }).click();
  await expect(repositoryRow.getByText("已配置")).toBeVisible();
  await repositoryRow.getByRole("button", { name: "设置仓库代理" }).click();
  await page.getByRole("dialog").getByLabel("代理地址").fill("");
  await page.getByRole("dialog").getByRole("checkbox").check();
  await page.getByRole("dialog").getByRole("button", { name: "保存" }).click();
  await expect(repositoryRow.getByText("未配置")).toBeVisible();
  await page.reload();
  await expect(page.getByText("github.com/starmem-fixture/app", { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "项目", exact: true })).toBeVisible();
  await page.goForward();
  await expect(page.getByText("github.com/starmem-fixture/app", { exact: true })).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "设备与集成", exact: true }).click();
  await page.getByRole("button", { name: "签发集成密钥", exact: true }).click();
  await page.getByRole("dialog").getByLabel("设备名称").fill("浏览器验收设备");
  await page.getByRole("dialog").getByRole("button", { name: "保存" }).click();
  await expect(page.getByRole("heading", { name: "设备密钥已签发" })).toBeVisible();
  const key = await page.getByRole("dialog").getByLabel("设备密钥", { exact: true }).inputValue();
  await page.getByRole("dialog").getByRole("button", { name: "关闭", exact: true }).last().click();
  const upload = await request.post(`${teamUrl}/v1/team/memories/batch`, { headers: { Authorization: `Bearer ${key}` },
    data: { memories: [
      { client_memory_id: crypto.randomUUID(), title: "项目隔离由服务端统一校验", type: "decision", summary: "设备身份、成员关系与仓库白名单共同决定共享项目，客户端不能指定项目权限。", facts: ["两个仓库可以绑定到同一个项目"], decisions: [], fixes: [], constraints: [], files: ["src/server/auth.ts"],
        repo: "github.com/starmem-fixture/app", branch: "main", commit: "", agent: "claude", created_at: Date.now(), policy_version: 1 },
      { client_memory_id: crypto.randomUUID(), title: "模型失败后的持久化重试", type: "bugfix", summary: "判定超时或输出无效时，记忆在本机等待重试，不会绕过判定上传。", facts: [], decisions: [], fixes: ["使用持久化上传队列"], constraints: [], files: ["src/local/sync.ts"],
        repo: "github.com/starmem-fixture/app", branch: "main", commit: "", agent: "codex", created_at: Date.now(), policy_version: 1 },
    ] } });
  expect(upload.status()).toBe(200);
  await page.getByRole("navigation").getByRole("button", { name: "项目记忆", exact: true }).click();
  await expect(page.getByRole("heading", { name: "项目隔离由服务端统一校验" })).toBeVisible();
  await expect(page.locator(".memory-row").first().locator(".status")).toHaveText("已共享");
  await page.setViewportSize({ width: 1440, height: 1000 });
  expect(await page.locator(".memory-main").first().evaluate(main => {
    const summary = main.querySelector("p")!;
    return Math.abs(summary.getBoundingClientRect().width - main.getBoundingClientRect().width) < 1;
  })).toBe(true);
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", "assets/brand.png?v=layers-20261117");
  await page.screenshot({ path: join(output, "team-desktop-zh.png"), fullPage: true });
  await page.getByLabel("搜索记忆").fill("持久化重试");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await expect(page.locator(".memory-row")).toHaveCount(1);
  await page.getByLabel("搜索记忆").fill("");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await expect(page.locator(".memory-row")).toHaveCount(2);
  await switchLanguage(page, "en-US");
  await expect(page.getByRole("heading", { name: "Project memories", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Project memories", exact: true })).toBeVisible();
  await page.screenshot({ path: join(output, "team-desktop-en.png"), fullPage: true });
  await switchLanguage(page, "zh-CN");
  await page.reload();
  await expect(page.getByRole("heading", { name: "项目记忆", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("navigation")).not.toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: join(output, "team-mobile-zh.png"), fullPage: true });
  await page.getByRole("button", { name: "概览", exact: true }).click();
  for (const [label, destination] of [["项目协作", "冲突检测"], ["项目管理", "仓库"], ["团队管理", "设备与集成"]]) {
    const group = page.getByRole("navigation").getByText(label, { exact: true });
    await expect(group).toBeVisible();
    const button = page.getByRole("navigation").getByRole("button", { name: destination, exact: true });
    expect((await group.boundingBox())!.y + (await group.boundingBox())!.height).toBeLessThanOrEqual((await button.boundingBox())!.y);
  }
  await page.screenshot({ path: join(output, "team-mobile-navigation-zh.png"), animations: "disabled", fullPage: true });
  await page.getByRole("navigation").getByRole("button", { name: "成员", exact: true }).click();
  await expect(page.getByRole("heading", { name: "成员", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("navigation").getByRole("button", { name: "审计记录", exact: true }).click();
  await expect(page.getByRole("cell", { name: "共享记忆", exact: true }).first()).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "项目记忆", exact: true }).click();
  await page.getByRole("heading", { name: "模型失败后的持久化重试" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "撤回", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "确认", exact: true }).click();
  await expect(page.locator(".memory-row")).toHaveCount(1);
  await page.getByRole("button", { name: "退出登录", exact: true }).click();
  await expect(page.getByRole("heading", { name: "登录星记", exact: true })).toBeVisible();
  await page.screenshot({ path: join(output, "login-desktop-zh.png"), fullPage: true });
  await page.setViewportSize({ width: 320, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: join(output, "login-mobile-zh.png"), fullPage: true });
  expect(errors).toEqual([]);
});

test("local dashboard, private note, queue, settings and locale persistence", async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(localUrl);
  await expect(page.getByRole("heading", { name: "本机私有", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "选择使用方式", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /仅本机使用/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /加入团队协作/ })).toBeVisible();
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(page.locator(".onboarding-choice button").first().locator("svg").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.locator(".memory-row")).toHaveCount(2);
  await page.screenshot({ path: join(output, "local-desktop-zh.png"), fullPage: true });
  await page.getByRole("button", { name: "新增记忆", exact: true }).click();
  await page.getByRole("dialog").getByLabel("标题", { exact: true }).fill("浏览器新增的本机记忆");
  await page.getByRole("dialog").getByLabel("摘要", { exact: true }).fill("这条记忆由本机看板创建。");
  await page.getByRole("dialog").getByRole("button", { name: "保存" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(page.locator(".memory-row")).toHaveCount(3);
  await expect(page.getByRole("navigation").getByRole("button", { name: "上传队列", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "登录团队", exact: true }).click();
  await page.getByRole("dialog").getByLabel("团队服务地址", { exact: true }).fill(teamUrl);
  await page.getByRole("dialog").getByLabel("邮箱", { exact: true }).fill("test-admin@example.test");
  await page.getByRole("dialog").getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("dialog").getByRole("button", { name: "显示密码", exact: true }).click();
  expect(await page.getByRole("dialog").getByLabel("密码", { exact: true }).evaluate(input => (input as HTMLInputElement).type === "text")).toBe(true);
  await page.getByRole("dialog").getByRole("button", { name: "隐藏密码", exact: true }).click();
  expect(await page.getByRole("dialog").getByLabel("密码", { exact: true }).evaluate(input => (input as HTMLInputElement).type === "password")).toBe(true);
  await page.getByRole("dialog").getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByRole("heading", { name: "共享记忆", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "项目隔离由服务端统一校验", exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "项目", exact: true }).click();
  await page.getByRole("option", { name: "星记验收项目", exact: true }).click();
  await expect(page.getByRole("heading", { name: "项目隔离由服务端统一校验", exact: true })).toBeVisible();
  await page.getByRole("heading", { name: "项目隔离由服务端统一校验", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.route("**/api/local/team/projects", route => route.fulfill({ status: 401, json: { error: { code: "unauthorized" } } }));
  const expiredRequest = page.waitForResponse(response => response.url().endsWith("/api/local/team/projects") && response.status() === 401);
  await page.clock.fastForward(30_000);
  await expiredRequest;
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(page.getByRole("button", { name: "登录团队", exact: true })).toBeVisible();
  await page.unroute("**/api/local/team/projects");
  await page.getByRole("navigation").getByRole("button", { name: "本机私有", exact: true }).click();
  await expect(page.getByRole("heading", { name: "浏览器新增的本机记忆", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "登录团队", exact: true }).first().click();
  await page.getByRole("dialog").getByLabel("团队服务地址", { exact: true }).fill(teamUrl);
  await page.getByRole("dialog").getByLabel("邮箱", { exact: true }).fill("test-admin@example.test");
  await page.getByRole("dialog").getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("dialog").getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByRole("heading", { name: "项目隔离由服务端统一校验", exact: true })).toBeVisible();
  await page.getByRole("heading", { name: "项目隔离由服务端统一校验", exact: true }).click();
  await page.route("**/api/local/team/projects", route => route.fulfill({ status: 403, json: { error: { code: "forbidden" } } }));
  const forbiddenRequest = page.waitForResponse(response => response.url().endsWith("/api/local/team/projects") && response.status() === 403);
  await page.clock.fastForward(30_000);
  await forbiddenRequest;
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("button", { name: "退出登录", exact: true })).toBeVisible();
  await page.unroute("**/api/local/team/projects");
  await page.getByRole("alert").getByRole("button", { name: "重试", exact: true }).click();
  await expect(page.getByRole("heading", { name: "项目隔离由服务端统一校验", exact: true })).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "上传队列", exact: true }).click();
  await expect(page.getByRole("heading", { name: "上传队列", exact: true })).toBeVisible();
  await expect(page.getByText("本机记忆范围", { exact: true })).toBeVisible();
  await expect(page.getByText("队列中的内容仍保存在本机", { exact: false })).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "设置", exact: true }).click();
  await expect(page.getByLabel("团队服务地址")).toBeVisible();
  await expect(page.locator("input[name=device_key]")).toHaveCount(0);
  const connected = await (await page.request.get(`${localUrl}/api/local/state`)).json();
  expect(connected.sync_connected).toBe(true);
  expect(connected.account.email === "test-admin@example.test").toBe(true);
  await expect(page.getByLabel("模型来源")).toHaveValue("auto");
  await expect(page.getByText("网络代理")).toHaveCount(0);
  await page.getByRole("tab", { name: "用量与缓存", exact: true }).click();
  await expect(page.locator(".usage-panel table").first().getByRole("row").filter({ hasText: "摘要生成" }).getByRole("cell", { name: "1,024", exact: true })).toBeVisible();
  await expect(page.locator(".usage-panel table").first().getByRole("row").filter({ hasText: "共享判定" }).getByRole("cell", { name: "未返回", exact: true })).toHaveCount(2);
  await switchLanguage(page, "en-US");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Usage & cache", exact: true }).click();
  await expect(page.locator(".usage-panel table").first().getByRole("row").filter({ hasText: "Sharing decision" }).getByRole("cell", { name: "Not reported", exact: true })).toHaveCount(2);
  await switchLanguage(page, "zh-CN");
  await page.reload();
  await expect(page.getByRole("heading", { name: "设置", exact: true })).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "本机私有", exact: true }).click();
  await expect(page.locator(".memory-row")).toHaveCount(3);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("navigation")).not.toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: join(output, "local-mobile-zh.png"), fullPage: true });
  await page.getByRole("button", { name: "概览", exact: true }).click();
  await page.getByRole("navigation").getByRole("button", { name: "设置", exact: true }).click();
  await expect(page.getByRole("navigation")).not.toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: join(output, "local-settings-mobile-zh.png"), fullPage: true });
});

test("public bilingual guide, downloads and mobile topics", async ({ page, request }) => {
  await page.goto(`${teamUrl}/#guide`);
  await expect(page.getByRole("heading", { name: "使用教程", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "创建账号与团队", exact: true })).toBeVisible();
  await page.screenshot({ path: join(output, "guide-desktop-zh.png"), fullPage: true });
  const downloadReady = page.waitForEvent("download");
  await page.getByRole("link", { name: "下载教程", exact: true }).click();
  expect((await downloadReady).suggestedFilename()).toBe("StarMem-user-guide.md");
  for (const [url, text] of [["/user-guide.md", "星记 StarMem 使用教程"], ["/user-guide.en.md", "StarMem User Guide"]]) {
    const response = await request.get(`${teamUrl}${url}`);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/markdown");
    expect(await response.text()).toContain(text);
  }
  const toc = page.getByRole("navigation", { name: "使用教程", exact: true });
  await toc.getByRole("button", { name: "安装本机与连接团队", exact: false }).click();
  await expect(page.locator("pre")).toContainText("bun install --frozen-lockfile");
  await switchLanguage(page, "en-US");
  await expect(page.getByRole("heading", { name: "Local installation", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download guide" })).toHaveJSProperty("href", `${teamUrl}/user-guide.en.md`);
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    const buttons = page.locator(".guide-topics button");
    for (let i = 0; i < 6; i++) {
      await buttons.nth(i).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  }
  await switchLanguage(page, "zh-CN");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: join(output, "guide-mobile-zh.png"), fullPage: true });
  await page.reload();
  await expect(page.getByRole("heading", { name: "使用教程", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "返回工作空间", exact: true }).click();
  await expect(page.getByRole("heading", { name: "登录星记", exact: true })).toBeVisible();
});

test("local activity, review history, replacement navigation and mobile file checks", async ({ page, request }) => {
  const ids: string[] = [];
  for (const title of ["演变验收：原有决策", "演变验收：当前决策"]) {
    const response = await request.post(`${localUrl}/api/local/memories`, {
      headers: { Origin: localUrl }, data: { title, type: "decision", summary: "隔离测试中的项目决策。", facts: [], decisions: [], fixes: [], constraints: [], files: [] },
    });
    expect(response.status()).toBe(201);
    ids.push((await response.json()).id);
  }
  await page.goto(localUrl);
  const openOld = () => page.getByRole("heading", { name: "演变验收：原有决策", exact: true }).click();
  await openOld();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("有效性").selectOption("needs_review");
  await dialog.getByLabel("复核备注").fill("等待新需求确认。");
  await dialog.getByRole("button", { name: "保存复核", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await openOld();
  await dialog.getByLabel("有效性").selectOption("superseded");
  await dialog.getByLabel("替代记忆 ID").fill(ids[1]);
  await dialog.getByLabel("依据", { exact: true }).selectOption("verified");
  await dialog.getByLabel("复核备注").fill("新需求已经确认。");
  await dialog.getByRole("button", { name: "保存复核", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.reload();
  await openOld();
  await dialog.getByRole("tab", { name: "记忆详情", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(dialog.getByRole("tab", { name: "处理时间线", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByText("等待新需求确认。", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("tabpanel", { name: "处理时间线", exact: true }).getByText("新需求已经确认。", { exact: true })).toBeVisible();
  await page.screenshot({ path: join(output, "local-activity-desktop-zh.png"), fullPage: true });
  await dialog.getByRole("tab", { name: "复核与演变", exact: true }).click();
  await dialog.getByRole("button", { name: "检查文件变化", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("无法判断");
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await page.screenshot({ path: join(output, "local-evolution-mobile-zh.png"), fullPage: true });
  await dialog.getByRole("button", { name: `演变验收：当前决策 ${ids[1]}`, exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "演变验收：当前决策", exact: true })).toBeVisible();
  await dialog.getByRole("tab", { name: "复核与演变", exact: true }).click();
  await expect(dialog.getByRole("button", { name: `演变验收：原有决策 ${ids[0]}`, exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await switchLanguage(page, "en-US");
  await openOld();
  await dialog.getByRole("tab", { name: "Activity", exact: true }).click();
  await expect(dialog.locator(".review-snapshot").first()).toContainText("Needs review");
  await expect(dialog.locator(".review-snapshot").last()).toContainText("Superseded");
  await expect(dialog.locator(".activity-list>li").filter({ hasText: "Review" })).toHaveCount(2);
});

test("team review history and replacement navigation", async ({ page }) => {
  await page.goto(teamUrl);
  await page.getByLabel("邮箱", { exact: true }).fill("test-admin@example.test");
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByRole("heading", { name: "项目记忆", exact: true })).toBeVisible();
  const device = await page.request.post(`${teamUrl}/api/devices`, { headers: { Origin: teamUrl }, data: { name: "演变验收设备" } });
  const key = (await device.json()).key;
  const uploaded = await page.request.post(`${teamUrl}/v1/team/memories/batch`, {
    headers: { Authorization: `Bearer ${key}` }, data: { memories: ["团队演变：旧决策", "团队演变：新决策"].map(title => ({
      client_memory_id: crypto.randomUUID(), title, type: "decision", summary: "隔离测试中的团队项目决策。",
      facts: [], decisions: [], fixes: [], constraints: [], files: [], repo: "github.com/starmem-fixture/app",
      branch: "main", commit: "", agent: "codex", created_at: Date.now(), policy_version: 1,
    })) },
  });
  expect(uploaded.status()).toBe(200);
  const ids = (await uploaded.json()).results.map((m: any) => m.id);
  await page.reload();
  await page.getByRole("heading", { name: "团队演变：旧决策", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("有效性").selectOption("superseded");
  await dialog.getByLabel("替代记忆 ID").fill(ids[1]);
  await dialog.getByLabel("复核备注").fill("团队已确认新决策。");
  await dialog.getByRole("button", { name: "保存复核", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole("heading", { name: "团队演变：旧决策", exact: true }).click();
  await dialog.getByRole("tab", { name: "处理时间线", exact: true }).click();
  await expect(dialog.getByRole("tabpanel", { name: "处理时间线", exact: true }).getByText("团队已确认新决策。", { exact: true })).toBeVisible();
  await page.screenshot({ path: join(output, "team-review-history-desktop-zh.png"), fullPage: true });
  await dialog.getByRole("tab", { name: "复核与演变", exact: true }).click();
  await dialog.getByRole("button", { name: `团队演变：新决策 ${ids[1]}`, exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "团队演变：新决策", exact: true })).toBeVisible();
  await dialog.getByRole("tab", { name: "复核与演变", exact: true }).click();
  await expect(dialog.getByRole("button", { name: `团队演变：旧决策 ${ids[0]}`, exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "检查文件变化", exact: true })).toHaveCount(0);
});

test("production interactions persist task edits, retain failed input, guard navigation and query real usage", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.name));
  const choose = async (label: string, option: string) => {
    await page.getByRole("combobox", { name: label, exact: true }).click();
    await page.getByRole("option", { name: option, exact: true }).click();
  };
  await page.goto(teamUrl);
  await page.getByLabel("邮箱", { exact: true }).fill("test-admin@example.test");
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByRole("navigation").getByRole("button", { name: "任务与风险", exact: true }).click();
  await page.getByRole("button", { name: "新建任务/风险", exact: true }).click();
  await page.getByRole("dialog").getByLabel("标题", { exact: true }).fill("正式交互验收任务");
  await page.getByRole("dialog").getByLabel("截止日期", { exact: true }).fill("2026-11-12");
  await page.route("**/api/projects/*/work-items", async route => {
    if (route.request().method() === "POST") await route.fulfill({ status: 503, json: { error: { code: "internal_error" } } });
    else await route.continue();
  });
  await page.getByRole("dialog").getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await expect(page.getByRole("dialog").getByLabel("标题", { exact: true })).toHaveValue("正式交互验收任务");
  await page.unroute("**/api/projects/*/work-items");
  await page.getByRole("dialog").getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("button", { name: "正式交互验收任务", exact: true }).click();
  await choose("状态", "进行中");
  await page.route("**/api/work-items/*", route => route.fulfill({ status: 503, json: { error: { code: "internal_error" } } }));
  await page.getByRole("dialog").getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "状态", exact: true })).toContainText("进行中");
  await page.unroute("**/api/work-items/*");
  await page.getByRole("dialog").getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByRole("dialog").getByText("已保存", { exact: true })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "关闭", exact: true }).click();
  await page.reload();
  const task = page.getByRole("row").filter({ hasText: "正式交互验收任务" });
  await expect(task).toContainText("进行中"); await expect(task).toContainText("2026-11-12");
  await page.getByRole("navigation").getByRole("button", { name: "设置", exact: true }).click();
  await page.getByLabel("名称", { exact: true }).fill("未保存的项目名称");
  await page.getByRole("navigation").getByRole("button", { name: "仓库", exact: true }).click();
  await expect(page.getByRole("heading", { name: "有未保存的更改", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "继续编辑", exact: true }).click();
  await expect(page.getByLabel("名称", { exact: true })).toHaveValue("未保存的项目名称");
  await page.getByRole("navigation").getByRole("button", { name: "仓库", exact: true }).click();
  await page.getByRole("button", { name: "放弃更改", exact: true }).click();
  await expect(page.getByRole("heading", { name: "仓库", exact: true })).toBeVisible();
  await page.screenshot({ path: join(output, "production-team-dark.png"), fullPage: true });
  await page.getByRole("navigation").getByRole("button", { name: "任务与风险", exact: true }).click();
  await page.getByRole("row").filter({ hasText: "正式交互验收任务" }).getByRole("button", { name: "移除", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "确认", exact: true }).click();
  await expect(page.getByRole("button", { name: "正式交互验收任务", exact: true })).toHaveCount(0);

  await page.getByRole("navigation").getByRole("button", { name: "项目", exact: true }).click();
  await page.getByRole("button", { name: "新建项目", exact: true }).first().click();
  await page.getByRole("dialog").getByLabel("名称", { exact: true }).fill("筛选隔离项目");
  await page.getByRole("dialog").getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "项目记忆", exact: true }).click();
  await choose("类型", "功能");
  await choose("有效性", "待复核");
  await page.getByRole("tab", { name: "待复核", exact: true }).click();
  await choose("项目", "星记验收项目");
  await expect(page.getByRole("combobox", { name: "类型", exact: true })).toContainText("全部类型");
  await expect(page.getByRole("combobox", { name: "有效性", exact: true })).toContainText("全部状态");
  await expect(page.getByRole("tab", { name: "全部", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "项目隔离由服务端统一校验", exact: true })).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "设置", exact: true }).click();
  await page.getByLabel("名称", { exact: true }).fill("退出前未保存");
  await page.getByRole("button", { name: "退出登录", exact: true }).click();
  await expect(page.getByRole("heading", { name: "有未保存的更改", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "继续编辑", exact: true }).click();
  await expect(page.getByLabel("名称", { exact: true })).toHaveValue("退出前未保存");
  await page.getByRole("button", { name: "退出登录", exact: true }).click();
  await page.getByRole("button", { name: "放弃更改", exact: true }).click();
  await expect(page.getByRole("heading", { name: "登录星记", exact: true })).toBeVisible();

  await page.goto(localUrl);
  await switchLanguage(page, "zh-CN");
  await expect(page.getByRole("heading", { name: "本机私有", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "新增记忆", exact: true }).click();
  await page.getByRole("dialog").getByLabel("标题", { exact: true }).fill("失败保留输入验收");
  await page.getByRole("dialog").getByLabel("摘要", { exact: true }).fill("这是正式接口的隔离验收记录。");
  await page.route("**/api/local/memories", async route => {
    if (route.request().method() === "POST") await route.fulfill({ status: 503, json: { error: { code: "internal_error" } } });
    else await route.continue();
  });
  await page.getByRole("dialog").getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await expect(page.getByRole("dialog").getByLabel("标题", { exact: true })).toHaveValue("失败保留输入验收");
  await page.unroute("**/api/local/memories");
  await page.getByRole("dialog").getByRole("button", { name: "保存", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "失败保留输入验收", exact: true })).toBeVisible();
  await choose("类型", "功能");
  await expect(page.getByRole("heading", { name: "暂无记忆", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "清除筛选", exact: true }).click();
  await expect(page.getByRole("heading", { name: "失败保留输入验收", exact: true })).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("tab", { name: "用量与缓存", exact: true }).click();
  await choose("统计周期", "今天");
  await choose("类型", "共享判定");
  await expect(page.locator(".usage-panel .stat").first()).toContainText("380");
  await expect(page.locator(".usage-panel .stat").nth(1)).toContainText("未返回");
  await expect(page.getByRole("combobox", { name: "统计周期", exact: true })).toContainText("今天");
  await page.screenshot({ path: join(output, "production-usage-dark.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: join(output, "production-mobile-usage.png"), fullPage: true });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/local/usage?**", async route => {
    await new Promise(resolve => setTimeout(resolve, 500)); await route.continue();
  });
  await choose("统计周期", "最近 7 天");
  await expect(page.locator(".loading-label")).toBeVisible();
  expect(await page.locator(".loading-label .spin").evaluate(el => getComputedStyle(el).animationName)).toBe("none");
  await expect(page.locator(".loading-label")).not.toBeVisible();
  await page.unroute("**/api/local/usage?**");
  expect(errors).toEqual([]);
});

test("local configuration retains drafts across panels and retries, then reads saved settings", async ({ page }) => {
  await page.goto(`${localUrl}/#settings`);
  await expect(page.getByLabel("模型来源")).toBeVisible();
  const originalConfig = (await (await page.request.get(`${localUrl}/api/local/state`)).json()).config;
  await page.getByLabel("模型来源").selectOption("api");
  await page.getByLabel("模型接口地址").fill("http://127.0.0.1:9/v1");
  await page.getByLabel("模型名称").fill("draft-model");
  await page.getByLabel("接口类型", { exact: true }).selectOption("responses");
  await page.getByLabel("推理强度").selectOption("high");
  const key = randomBytes(20).toString("hex");
  await page.getByLabel("模型密钥", { exact: true }).fill(key);
  const modelField = page.locator("label").filter({ has: page.locator("input[name=model_key]") });
  await modelField.getByRole("button", { name: "显示密码", exact: true }).click();
  expect(await page.getByLabel("模型密钥", { exact: true }).getAttribute("type")).toBe("text");
  await modelField.getByRole("button", { name: "隐藏密码", exact: true }).click();
  await page.getByLabel("模型来源").selectOption("auto");
  await expect(page.getByLabel("模型名称")).not.toBeVisible();
  await page.getByLabel("模型来源").selectOption("api");
  await expect(page.getByLabel("模型名称")).toHaveValue("draft-model");
  expect(await page.getByLabel("模型密钥", { exact: true }).inputValue() === key).toBe(true);
  await page.getByRole("tab", { name: "用量与缓存", exact: true }).click();
  await page.getByRole("tab", { name: "连接与模型", exact: true }).click();
  await expect(page.getByLabel("模型名称")).toHaveValue("draft-model");
  let testFailure = "";
  const testRequests: any[] = [];
  await page.route("**/api/local/model/test", async route => {
    testRequests.push(route.request().postDataJSON());
    await new Promise(resolve => setTimeout(resolve, 350));
    await route.fulfill(testFailure ? { status: 400, json: { error: { code: testFailure } } }
      : { json: { ok: true, latency_ms: 123 } });
  });
  await page.getByRole("button", { name: "测试连接", exact: true }).click();
  await expect(page.getByRole("button", { name: "测试中…", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "保存", exact: true })).toBeDisabled();
  await expect(page.getByLabel("模型名称")).toBeDisabled();
  await expect(page.getByRole("status").filter({ hasText: "连接成功 · 123 ms" })).toBeVisible();
  expect(testRequests.length).toBe(1);
  expect(testRequests[0].model_key === key).toBe(true);
  expect(testRequests[0].model).toMatchObject({ source: "api", base_url: "http://127.0.0.1:9/v1", model: "draft-model", api: "responses", reasoning: "high" });
  expect((await (await page.request.get(`${localUrl}/api/local/state`)).json()).config).toEqual(originalConfig);
  expect(await page.getByLabel("模型密钥", { exact: true }).inputValue() === key).toBe(true);
  await page.getByLabel("模型密钥", { exact: true }).fill("");
  await expect(page.getByText("连接成功 · 123 ms", { exact: true })).not.toBeVisible();
  testFailure = "model_unavailable";
  await page.getByRole("button", { name: "测试连接", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("测试失败：模型服务暂时不可用");
  expect(testRequests[1]).not.toHaveProperty("model_key");
  await expect(page.getByLabel("模型名称")).toHaveValue("draft-model");
  testFailure = "model_endpoint_not_found";
  await page.getByRole("button", { name: "测试连接", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("HTTP 404");
  await page.getByLabel("模型密钥", { exact: true }).fill(key);
  await expect(page.getByRole("alert")).not.toBeVisible();
  await page.route("**/api/local/config", route => route.fulfill({ status: 503, json: { error: { code: "internal_error" } } }));
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(await page.getByLabel("模型密钥", { exact: true }).inputValue() === key).toBe(true);
  await page.unroute("**/api/local/config");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByText("已保存", { exact: true })).toBeVisible();
  expect(await page.getByLabel("模型密钥", { exact: true }).inputValue() === "").toBe(true);
  await page.reload();
  await expect(page.getByLabel("模型来源")).toHaveValue("api");
  await expect(page.getByLabel("模型名称")).toHaveValue("draft-model");
  await expect(page.getByLabel("接口类型", { exact: true })).toHaveValue("responses");
  await expect(page.getByLabel("推理强度")).toHaveValue("high");
  // Auto mode must save even when hidden API fields contain invalid drafts.
  await page.getByLabel("模型名称").fill("");
  await page.getByLabel("模型来源").selectOption("auto");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByText("已保存", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("模型来源")).toHaveValue("auto");
  testFailure = "";
  await page.getByRole("button", { name: "测试连接", exact: true }).click();
  await expect(page.getByText("连接成功 · 123 ms", { exact: true })).toBeVisible();
  expect(testRequests[3].model.source).toBe("auto");
  await page.unroute("**/api/local/model/test");
});

test("review drafts survive panel switches and errors with replacement validation and discard guards", async ({ page }) => {
  await page.goto(localUrl);
  await page.getByRole("heading", { name: "演变验收：原有决策", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("复核备注").fill("面板切换后保留的复核草稿");
  await dialog.getByRole("tab", { name: "处理时间线", exact: true }).click();
  await dialog.getByRole("tab", { name: "复核与演变", exact: true }).click();
  await dialog.getByRole("button", { name: /^演变验收：当前决策 / }).click();
  await expect(page.getByRole("heading", { name: "有未保存的更改", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "继续编辑", exact: true }).click();
  await dialog.getByRole("tab", { name: "记忆详情", exact: true }).click();
  await expect(dialog.getByLabel("复核备注")).toHaveValue("面板切换后保留的复核草稿");
  const replacement = dialog.getByLabel("替代记忆 ID");
  const replacementId = await replacement.inputValue();
  await replacement.fill("");
  await dialog.getByRole("button", { name: "保存复核", exact: true }).click();
  expect(await replacement.evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true);
  await replacement.fill("invalid-id");
  expect(await replacement.evaluate((input: HTMLInputElement) => input.validity.patternMismatch)).toBe(true);
  await replacement.fill(replacementId);
  await page.route("**/api/local/memories/*/review", route => route.fulfill({ status: 503, json: { error: { code: "internal_error" } } }));
  await dialog.getByRole("button", { name: "保存复核", exact: true }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByLabel("复核备注")).toHaveValue("面板切换后保留的复核草稿");
  await page.unroute("**/api/local/memories/*/review");
  await dialog.getByRole("button", { name: "保存复核", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.reload();
  await page.getByRole("heading", { name: "演变验收：原有决策", exact: true }).click();
  await expect(dialog.getByLabel("复核备注")).toHaveValue("面板切换后保留的复核草稿");
  // Restoring active status clears the previous replacement in the actual API.
  await dialog.getByLabel("有效性").selectOption("active");
  await expect(replacement).toBeDisabled();
  await dialog.getByRole("button", { name: "保存复核", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole("heading", { name: "演变验收：原有决策", exact: true }).click();
  await expect(replacement).toHaveValue("");
  await dialog.getByLabel("复核备注").fill("关闭时丢弃的草稿");
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await page.getByRole("button", { name: "放弃更改", exact: true }).click();
  await expect(dialog).not.toBeVisible();
});

test("team account filters, destructive retries and slow request cancellation use real resources", async ({ page }) => {
  await page.clock.install();
  await page.goto(teamUrl);
  await page.getByLabel("邮箱", { exact: true }).fill("test-admin@example.test");
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByRole("navigation").getByRole("button", { name: "项目", exact: true }).click();
  await expect(page.getByRole("heading", { name: "项目", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "星记验收项目", exact: false })).toBeVisible();
  await page.getByLabel("搜索当前列表").fill("不存在的项目");
  await expect(page.getByRole("heading", { name: "没有符合条件的记录", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "清除筛选", exact: true }).click();
  await expect(page.getByRole("cell", { name: "星记验收项目", exact: false })).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "成员", exact: true }).click();
  await expect(page.getByRole("heading", { name: "成员", exact: true })).toBeVisible();
  await expect(page.locator(".accounts-section")).toBeVisible();
  await page.getByLabel("搜索当前列表").fill("不存在的成员");
  await expect(page.getByRole("heading", { name: "没有符合条件的记录", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "清除筛选", exact: true }).click();
  await page.getByRole("button", { name: "创建账号", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名称", { exact: true }).fill("账号筛选验收");
  await dialog.getByLabel("邮箱", { exact: true }).fill("filter-account@example.test");
  await dialog.getByLabel("密码", { exact: true }).fill(password);
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toContainText("将 账号筛选验收 加入项目");
  await dialog.locator("select[name=project_id]").selectOption({ label: "星记验收项目" });
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.locator("dialog")).toHaveCount(0);
  const accounts = page.locator(".accounts-section");
  await accounts.getByLabel("搜索团队账号").fill("filter-account@example.test");
  await expect(accounts.locator("tbody tr")).toHaveCount(1);
  await accounts.getByRole("button", { name: "停用", exact: true }).click();
  await expect(dialog).toContainText("账号筛选验收");
  await expect(dialog).toContainText("该账号将无法登录或访问团队");
  await page.route("**/api/users/*", route => route.fulfill({ status: 503, json: { error: { code: "internal_error" } } }));
  await dialog.getByRole("button", { name: "确认", exact: true }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(accounts.locator("tbody tr")).toContainText("有效");
  await page.unroute("**/api/users/*");
  await dialog.getByRole("button", { name: "确认", exact: true }).click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(accounts.locator("tbody tr")).toContainText("已停用");
  await accounts.getByRole("combobox", { name: "账号状态", exact: true }).click();
  await page.getByRole("option", { name: "有效", exact: true }).click();
  await expect(accounts.getByRole("heading", { name: "没有符合条件的记录", exact: true })).toBeVisible();
  await accounts.getByRole("button", { name: "清除筛选", exact: true }).click();
  await page.reload();
  await expect(accounts.getByRole("row").filter({ hasText: "filter-account@example.test" })).toContainText("已停用");

  await page.route("**/api/projects", () => {});
  const stalled = page.waitForRequest(`${teamUrl}/api/projects`);
  await page.getByRole("button", { name: "刷新", exact: true }).click();
  await stalled;
  await expect(page.getByRole("button", { name: "刷新", exact: true })).toBeDisabled();
  await page.clock.runFor(200);
  await page.clock.fastForward(10_100);
  await expect(page.getByRole("button", { name: "取消等待", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "取消等待", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("已取消等待");
  await expect(page.getByRole("button", { name: "刷新", exact: true })).toBeEnabled();
  await page.unroute("**/api/projects");
  await page.getByRole("alert").getByRole("button", { name: "重试", exact: true }).click();
  await expect(accounts.getByRole("row").filter({ hasText: "filter-account@example.test" })).toContainText("已停用");
  await expect(page.getByRole("alert")).not.toBeVisible();
});

test("dialog exits retain the visual frame, block input, protect drafts and respect reduced motion", async ({ page }) => {
  await page.clock.install();
  await page.goto(localUrl);
  await expect(page.getByRole("heading", { name: "本机私有", exact: true })).toBeVisible();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  const beforeUnloadBlocked = () => page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  await page.getByRole("button", { name: "新增记忆", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "关闭", exact: true }).click();
  const exiting = page.locator(".dialog-exit dialog");
  await expect(exiting).toHaveCount(1);
  expect(await exiting.evaluate((dialog: HTMLDialogElement) => dialog.inert)).toBe(true);
  await expect(exiting).toHaveAttribute("aria-hidden", "true");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await exiting.evaluate(dialog => ({
    duration: getComputedStyle(dialog).animationDuration, direction: getComputedStyle(dialog).animationDirection,
  }))).toEqual({ duration: "0.16s", direction: "reverse" });
  await page.clock.runFor(159);
  await expect(exiting).toHaveCount(1);
  await page.clock.runFor(1);
  await expect(page.locator("dialog")).toHaveCount(0);

  await page.getByRole("button", { name: "新增记忆", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("标题", { exact: true }).fill("动效与刷新保护验收");
  await dialog.getByLabel("摘要", { exact: true }).fill("保存后重新读取真实记录。");
  expect(await beforeUnloadBlocked()).toBe(true);
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(exiting).toHaveCount(1);
  await page.clock.runFor(160);
  await expect(page.locator("dialog")).toHaveCount(0);
  expect(await beforeUnloadBlocked()).toBe(false);
  await page.getByRole("button", { name: "新增记忆", exact: true }).click();
  await expect(dialog.getByLabel("标题", { exact: true })).toHaveValue("");
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  // Reopening before the exit finishes must mount a fresh form.
  await page.getByRole("button", { name: "新增记忆", exact: true }).evaluate((button: HTMLButtonElement) => button.click());
  await expect(dialog.getByLabel("标题", { exact: true })).toHaveValue("");
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await page.clock.runFor(160);

  await page.getByRole("heading", { name: "动效与刷新保护验收", exact: true }).click();
  await dialog.getByLabel("复核备注").fill("未保存的复核草稿");
  expect(await beforeUnloadBlocked()).toBe(true);
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await page.getByRole("button", { name: "放弃更改", exact: true }).click();
  await expect(page.locator(".dialog-exit .drawer")).toHaveCount(1);
  await page.clock.runFor(160);
  await expect(page.locator("dialog")).toHaveCount(0);
  expect(await beforeUnloadBlocked()).toBe(false);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "新增记忆", exact: true }).click();
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(page.locator("dialog")).toHaveCount(0);
});

test("a project-assigned member signs into both clients without handling a device key", async ({ page }) => {
  const headers = { Origin: teamUrl };
  expect((await page.request.post(`${teamUrl}/api/auth/login`, { headers, data: { email: "test-admin@example.test", password } })).status()).toBe(200);
  const account = await (await page.request.post(`${teamUrl}/api/users`, { headers,
    data: { name: "账号登录验收成员", email: "account-client@example.test", password, role: "member" } })).json();
  const project = await (await page.request.post(`${teamUrl}/api/projects`, { headers, data: { name: "按账号分配的项目" } })).json();
  expect((await page.request.post(`${teamUrl}/api/projects/${project.id}/members`, { headers, data: { user_id: account.id } })).status()).toBe(200);
  expect((await page.request.post(`${teamUrl}/api/projects/${project.id}/repos`, { headers, data: { repo: "github.com/account-client/app" } })).status()).toBe(201);
  await page.request.post(`${teamUrl}/api/auth/logout`, { headers, data: {} });
  await page.goto(teamUrl);
  await page.getByLabel("邮箱", { exact: true }).fill("account-client@example.test");
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.locator(".workspace-label")).toHaveText("用户工作空间");
  await expect(page.getByRole("combobox", { name: "项目", exact: true })).toContainText("按账号分配的项目");
  await expect(page.getByRole("navigation").getByRole("button", { name: "设备与集成", exact: true })).toHaveCount(0);
  await expect(page.getByRole("navigation").getByRole("button", { name: "成员", exact: true })).toHaveCount(0);
  const assigned = await (await page.request.get(`${teamUrl}/api/projects`)).json();
  expect(assigned.projects.map((p: any) => p.id)).toEqual([project.id]);

  await page.goto(localUrl);
  await page.getByRole("button", { name: "登录团队", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("团队服务地址", { exact: true }).fill(teamUrl);
  await dialog.getByLabel("邮箱", { exact: true }).fill("account-client@example.test");
  await dialog.getByLabel("密码", { exact: true }).fill(password);
  await dialog.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByRole("heading", { name: "共享记忆", exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "项目", exact: true })).toContainText("按账号分配的项目");
  await page.reload();
  await expect(page.getByRole("combobox", { name: "项目", exact: true })).toContainText("按账号分配的项目");
  const state = await (await page.request.get(`${localUrl}/api/local/state`)).json();
  expect(state.sync_connected).toBe(true);
  expect(state.account.id === account.id).toBe(true);
  await page.getByRole("navigation").getByRole("button", { name: "设置", exact: true }).click();
  await expect(page.getByText("account-client@example.test", { exact: false }).first()).toBeVisible();
  await expect(page.locator("input[name=device_key]")).toHaveCount(0);
  await page.getByRole("button", { name: "退出登录", exact: true }).click();
  await expect(page.getByRole("heading", { name: "本机私有", exact: true })).toBeVisible();
  const disconnected = await (await page.request.get(`${localUrl}/api/local/state`)).json();
  expect(disconnected.sync_connected).toBe(false);
  expect(disconnected.account).toBeNull();
});

test("account CRUD and live permission changes update two signed-in clients without refresh", async ({ page, browser }) => {
  await page.goto(teamUrl);
  await page.getByLabel("邮箱", { exact: true }).fill("test-admin@example.test");
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByRole("navigation").getByRole("button", { name: "成员", exact: true }).click();
  await page.getByRole("button", { name: "创建账号", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名称", { exact: true }).fill("实时权限成员");
  await dialog.getByLabel("邮箱", { exact: true }).fill("live-member@example.test");
  await dialog.getByLabel("密码", { exact: true }).fill(password);
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toContainText("将 实时权限成员 加入项目");
  await dialog.locator("select[name=project_id]").selectOption({ label: "星记验收项目" });
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  const headers = { Origin: teamUrl }, accounts = page.locator(".accounts-section");
  const users = (await (await page.request.get(`${teamUrl}/api/users`)).json()).users;
  const account = users.find((u: any) => u.email === "live-member@example.test");
  const assignedProjects = (await (await page.request.get(`${teamUrl}/api/projects`)).json()).projects;
  await page.request.delete(`${teamUrl}/api/projects/${assignedProjects[0].id}/members/${account.id}`, { headers });
  const project = await (await page.request.post(`${teamUrl}/api/projects`, { headers, data: { name: "实时授权项目" } })).json();
  await page.request.post(`${teamUrl}/api/projects/${project.id}/repos`, { headers, data: { repo: "github.com/live-member/app" } });
  await page.request.post(`${teamUrl}/api/projects/${project.id}/members`, { headers, data: { user_id: account.id } });
  const device = await (await page.request.post(`${teamUrl}/api/devices`, { headers, data: { name: "实时权限数据设备" } })).json();
  expect((await page.request.post(`${teamUrl}/v1/team/memories/batch`, { headers: { Authorization: `Bearer ${device.key}` },
    data: { memories: [{ title: "授权后立即可见的知识", type: "decision", summary: "授权撤销后页面立即清理。",
      facts: [], decisions: [], fixes: [], constraints: [], files: [], client_memory_id: crypto.randomUUID(),
      repo: "github.com/live-member/app", branch: "main", commit: "", agent: "codex", created_at: Date.now(), policy_version: 1 }] } })).status()).toBe(200);
  const context = await browser.newContext({ extraHTTPHeaders: { "X-E2E-Client": "live-member" } });
  await context.addInitScript(() => localStorage.setItem("starmem.locale", "zh-CN"));
  const teamPage = await context.newPage(), localPage = await context.newPage();
  let memberPassword = password;
  const signIn = async () => {
    await teamPage.goto(teamUrl);
    await teamPage.getByLabel("邮箱", { exact: true }).fill("live-member@example.test");
    await teamPage.getByLabel("密码", { exact: true }).fill(memberPassword);
    await teamPage.getByRole("button", { name: "登录", exact: true }).click();
    await localPage.goto(localUrl);
    await localPage.getByRole("button", { name: "登录团队", exact: true }).first().click();
    const login = localPage.getByRole("dialog");
    await login.getByLabel("团队服务地址", { exact: true }).fill(teamUrl);
    await login.getByLabel("邮箱", { exact: true }).fill("live-member@example.test");
    await login.getByLabel("密码", { exact: true }).fill(memberPassword);
    await login.getByRole("button", { name: "登录", exact: true }).click();
    for (const client of [teamPage, localPage]) await expect(client.getByRole("heading", { name: "授权后立即可见的知识", exact: true })).toBeVisible();
  };
  const row = () => accounts.getByRole("row").filter({ hasText: "live-member@example.test" });
  try {
    await signIn();
    for (const client of [teamPage, localPage]) await client.getByRole("heading", { name: "授权后立即可见的知识", exact: true }).click();
    expect((await page.request.delete(`${teamUrl}/api/projects/${project.id}/members/${account.id}`, { headers })).status()).toBe(200);
    for (const client of [teamPage, localPage]) {
      await expect(client.getByRole("dialog")).toHaveCount(0, { timeout: 3000 });
      await expect(client.locator(".memory-row")).toHaveCount(0, { timeout: 3000 });
      await expect(client.getByRole("combobox", { name: "项目", exact: true })).not.toContainText("实时授权项目");
    }
    expect((await teamPage.request.get(`${teamUrl}/api/projects/${project.id}/memories`)).status()).toBe(403);
    expect((await page.request.post(`${teamUrl}/api/projects/${project.id}/members`, { headers, data: { user_id: account.id } })).status()).toBe(200);
    for (const client of [teamPage, localPage])
      await expect(client.getByRole("heading", { name: "授权后立即可见的知识", exact: true })).toBeVisible({ timeout: 3000 });
    await row().getByRole("button", { name: "编辑账号", exact: true }).click();
    await dialog.getByLabel("名称", { exact: true }).fill("已编辑的实时成员");
    await page.route(`**/api/users/${account.id}`, async route => route.request().method() === "PATCH"
      ? route.fulfill({ status: 503, json: { error: { code: "internal_error" } } }) : route.continue());
    await dialog.getByRole("button", { name: "保存", exact: true }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await expect(dialog.getByLabel("名称", { exact: true })).toHaveValue("已编辑的实时成员");
    await page.unroute(`**/api/users/${account.id}`);
    await dialog.getByRole("button", { name: "保存", exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(row()).toContainText("已编辑的实时成员");
    for (const client of [teamPage, localPage]) await expect(client.locator(".user-line")).toContainText("已编辑的实时成员", { timeout: 3000 });
    await row().getByRole("button", { name: "重置密码", exact: true }).click();
    memberPassword = `C3!${randomBytes(24).toString("base64url")}`;
    await dialog.getByLabel("新密码", { exact: true }).fill(memberPassword);
    await dialog.getByRole("button", { name: "保存", exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(teamPage.getByRole("heading", { name: "登录星记", exact: true })).toBeVisible({ timeout: 3000 });
    await expect(localPage.getByRole("button", { name: "登录团队", exact: true }).first()).toBeVisible({ timeout: 3000 });
    await signIn();
    await row().getByRole("button", { name: "停用", exact: true }).click();
    await dialog.getByRole("button", { name: "确认", exact: true }).click();
    await expect(teamPage.getByRole("heading", { name: "登录星记", exact: true })).toBeVisible({ timeout: 3000 });
    await expect(localPage.locator(".memory-row")).toHaveCount(0, { timeout: 3000 });
    await expect(row()).toContainText("已停用");
    await row().getByRole("button", { name: "启用", exact: true }).click();
    await dialog.getByRole("button", { name: "确认", exact: true }).click();
    await expect(row()).toContainText("有效");
    await signIn();
    await row().getByRole("button", { name: "删除账号", exact: true }).click();
    await expect(dialog).toContainText("已有团队记忆及审计记录保留");
    await dialog.getByRole("button", { name: "确认", exact: true }).click();
    await expect(row()).toHaveCount(0);
    await expect(teamPage.getByRole("heading", { name: "登录星记", exact: true })).toBeVisible({ timeout: 3000 });
    await expect(localPage.locator(".memory-row")).toHaveCount(0, { timeout: 3000 });
    expect((await page.request.get(`${teamUrl}/api/users/${account.id}`)).status()).toBe(404);
    const remaining = await (await page.request.get(`${teamUrl}/api/projects/${project.id}/memories`)).json();
    expect(remaining.total).toBe(1);
  } finally { await context.close(); }
});

test("manual sharing previews redaction, retains failed drafts and confirms a real project copy on mobile", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.name));
  await page.goto(localUrl);
  await page.getByRole("button", { name: "登录团队", exact: true }).first().click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("团队服务地址", { exact: true }).fill(teamUrl);
  await dialog.getByLabel("邮箱", { exact: true }).fill("test-admin@example.test");
  await dialog.getByLabel("密码", { exact: true }).fill(password);
  await dialog.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByRole("heading", { name: "共享记忆", exact: true })).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "本机私有", exact: true }).click();
  await page.getByRole("button", { name: "新增记忆", exact: true }).click();
  await dialog.getByLabel("标题", { exact: true }).fill("手动共享交互验收");
  await dialog.getByLabel("摘要", { exact: true }).fill("保留回滚版本与项目授权校验。");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await page.getByRole("heading", { name: "手动共享交互验收", exact: true }).click();
  await expect(dialog.getByText("共享价值与隐私检查分开处理", { exact: true })).toBeVisible();
  await expect(dialog.getByText(/手工笔记默认只留在本机/)).toBeVisible();
  let releaseOptions!: () => void;
  await page.route("**/api/local/team/share-options", async route => {
    await new Promise<void>(resolve => { releaseOptions = resolve; });
    await route.continue();
  });
  await dialog.getByRole("button", { name: "手动共享", exact: true }).click();
  await expect(dialog.getByRole("status")).toBeVisible();
  releaseOptions();
  await expect(dialog.getByLabel("标题", { exact: true })).toHaveValue("手动共享交互验收");
  await page.unroute("**/api/local/team/share-options");
  await page.setViewportSize({ width: 1440, height: 1000 });
  const projectPicker = dialog.getByRole("combobox", { name: "共享到项目", exact: true });
  const targetName = await projectPicker.innerText();
  await projectPicker.click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.screenshot({ path: join(output, "manual-share-project-menu.png"), animations: "disabled" });
  await page.getByRole("option", { name: targetName, exact: true }).click();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await page.screenshot({ path: join(output, "manual-share-edit-desktop.png"), animations: "disabled" });
  const secret = `sk-${randomBytes(24).toString("hex")}`;
  await dialog.getByLabel("摘要", { exact: true }).fill(`保留回滚版本。api_key=${secret}`);
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await page.getByRole("button", { name: "继续编辑", exact: true }).click();
  expect((await dialog.getByLabel("摘要", { exact: true }).inputValue()).includes(secret)).toBe(true);
  await page.route("**/share-preview", route => route.fulfill({ status: 503, json: { error: { code: "team_unavailable" } } }));
  await dialog.getByRole("button", { name: "脱敏预览", exact: true }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  expect((await dialog.getByLabel("摘要", { exact: true }).inputValue()).includes(secret)).toBe(true);
  await page.unroute("**/share-preview");
  await dialog.getByRole("button", { name: "脱敏预览", exact: true }).click();
  await expect(dialog.locator(".share-preview")).toBeVisible();
  expect((await dialog.innerText()).includes(secret)).toBe(false);
  await expect(dialog.locator(".share-preview")).toContainText("[REDACTED]");
  await page.setViewportSize({ width: 320, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.screenshot({ path: join(output, "manual-share-preview-mobile.png"), animations: "disabled" });
  const projectName = await dialog.locator(".share-target dd").first().innerText();
  await page.route("**/share", async route => {
    await new Promise(resolve => setTimeout(resolve, 400));
    await route.fulfill({ status: 503, json: { error: { code: "team_unavailable" } } });
  });
  await dialog.getByRole("button", { name: "确认共享", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "正在共享", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "关闭", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.locator(".share-preview")).toBeVisible();
  await page.unroute("**/share");
  await dialog.getByRole("button", { name: "确认共享", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "共享成功", exact: true })).toBeVisible();
  await page.screenshot({ path: join(output, "manual-share-success-mobile.png"), animations: "disabled" });
  await dialog.getByRole("button", { name: "查看共享记忆", exact: true }).click();
  await expect(page.getByRole("heading", { name: "共享记忆", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.getByRole("combobox", { name: "项目", exact: true }).locator(".select-value")).toHaveText(projectName);
  await page.getByRole("heading", { name: "手动共享交互验收", exact: true }).click();
  await expect(dialog.locator(".summary")).toContainText("保留回滚版本");
  expect((await dialog.innerText()).includes(secret)).toBe(false);
  await expect(dialog.getByText("手工笔记", { exact: true })).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(page.locator("dialog")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("manual preview loses sharing access immediately after project removal or account disable", async ({ page }) => {
  const headers = { Origin: teamUrl };
  expect((await page.request.post(`${teamUrl}/api/auth/login`, { headers, data: { email: "test-admin@example.test", password } })).status()).toBe(200);
  const account = await (await page.request.post(`${teamUrl}/api/users`, { headers,
    data: { name: "手动共享权限验收", email: "sharing-access@example.test", password, role: "member" } })).json();
  const project = await (await page.request.post(`${teamUrl}/api/projects`, { headers, data: { name: "共享权限变化验收" } })).json();
  await page.request.post(`${teamUrl}/api/projects/${project.id}/repos`, { headers, data: { repo: "github.com/sharing-access/app" } });
  const grant = () => page.request.post(`${teamUrl}/api/projects/${project.id}/members`, { headers, data: { user_id: account.id } });
  await grant();
  await page.goto(localUrl);
  await page.getByRole("button", { name: "登录团队", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("团队服务地址", { exact: true }).fill(teamUrl);
  await dialog.getByLabel("邮箱", { exact: true }).fill("sharing-access@example.test");
  await dialog.getByLabel("密码", { exact: true }).fill(password);
  await dialog.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByRole("heading", { name: "共享记忆", exact: true })).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "本机私有", exact: true }).click();
  await page.getByRole("button", { name: "新增记忆", exact: true }).click();
  await dialog.getByLabel("标题", { exact: true }).fill("待授权确认的共享草稿");
  await dialog.getByLabel("摘要", { exact: true }).fill("项目权限变化后应保留草稿并阻止上传。");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await page.getByRole("heading", { name: "待授权确认的共享草稿", exact: true }).click();
  await dialog.getByRole("button", { name: "手动共享", exact: true }).click();
  await dialog.getByLabel("摘要", { exact: true }).fill("用户补充的共享副本草稿。");
  await dialog.getByRole("button", { name: "脱敏预览", exact: true }).click();
  await expect(dialog.locator(".share-preview")).toBeVisible();
  await page.request.delete(`${teamUrl}/api/projects/${project.id}/members/${account.id}`, { headers });
  await expect(dialog.locator(".share-preview")).toHaveCount(0);
  await expect(dialog.getByLabel("摘要", { exact: true })).toHaveValue("用户补充的共享副本草稿。");
  await expect(dialog.getByRole("button", { name: "脱敏预览", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("alert")).toContainText("没有此项目");
  await grant();
  await expect(dialog.getByRole("button", { name: "脱敏预览", exact: true })).toBeEnabled();
  await dialog.getByRole("button", { name: "脱敏预览", exact: true }).click();
  await expect(dialog.locator(".share-preview")).toContainText("用户补充的共享副本草稿。");
  await page.request.patch(`${teamUrl}/api/users/${account.id}`, { headers, data: { disabled: true } });
  await expect(dialog.getByRole("button", { name: "登录团队", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "确认共享", exact: true })).toHaveCount(0);
  const listing = await (await page.request.get(`${teamUrl}/api/projects/${project.id}/memories`)).json();
  expect(listing.total).toBe(0);
});

test("signed-out local projects isolate notes, pagination and statistics with persistent selection", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.name));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(localUrl);
  await expect(page.getByRole("combobox", { name: "本地项目", exact: true }).locator(".select-value")).toHaveText("全部本地项目");
  const sharedSelection = await page.evaluate(() => localStorage.getItem("starmem.project"));
  const projects = (await (await page.request.get(`${localUrl}/api/local/memories?private=1`)).json()).projects;
  const second = projects.find((p: any) => p.name === "second-project");
  const directory = projects.find((p: any) => p.kind === "directory");
  const choose = async (name: string) => {
    await page.getByRole("combobox", { name: "本地项目", exact: true }).click();
    await page.getByRole("option", { name, exact: true }).click();
  };
  await choose("second-project");
  await expect(page.getByRole("heading", { name: "暂无记忆", exact: true })).toBeVisible();
  await expect(page.locator(".topbar-left strong")).toHaveText("second-project");
  await expect(page.locator(".list-heading>span")).toHaveText("0");
  await expect(page.getByRole("button", { name: "交接简报", exact: true })).toBeVisible();
  await choose("未归属");
  await expect(page.getByRole("heading", { name: "暂无记忆", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "新增记忆", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("标题", { exact: true }).fill("未归属的本机笔记");
  await dialog.getByLabel("摘要", { exact: true }).fill("未登录也可以按项目创建和查看本机笔记。");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("heading", { name: "未归属的本机笔记", exact: true })).toBeVisible();
  for (let n = 1; n <= 12; n++) {
    expect((await page.request.post(`${localUrl}/api/local/memories?local_project=${second.id}`, {
      headers: { Origin: localUrl }, data: { title: `第二项目笔记 ${n}`, summary: "只属于第二个本地项目。",
        type: n % 2 ? "decision" : "discovery", facts: [], decisions: [], fixes: [], constraints: [], files: [] },
    })).status()).toBe(201);
  }
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let started!: () => void;
  const requestStarted = new Promise<void>(resolve => { started = resolve; });
  await page.route("**/api/local/memories?**", async route => {
    if (new URL(route.request().url()).searchParams.get("local_project") === second.id) {
      started(); await held;
    }
    await route.continue();
  });
  await choose("second-project");
  await requestStarted;
  await expect(page.locator(".loading-surface")).toBeVisible();
  await expect(page.getByRole("heading", { name: "未归属的本机笔记", exact: true })).toHaveCount(0);
  release();
  await expect(page.locator(".memory-row")).toHaveCount(12);
  await page.unroute("**/api/local/memories?**");
  await expect(page.locator(".list-heading>span")).toHaveText("12");
  await expect(page.locator(".stat").filter({ hasText: "本机私有" }).locator("strong")).toHaveText("12");
  await page.getByRole("combobox", { name: "每页条数", exact: true }).click();
  await page.getByRole("option", { name: "每页 10 条", exact: true }).click();
  await expect(page.locator(".memory-row")).toHaveCount(10);
  await page.getByRole("button", { name: "下一页", exact: true }).click();
  await expect(page.locator(".memory-row")).toHaveCount(2);
  await expect(page.locator(".pagination")).toContainText("11–12 / 12");
  await page.screenshot({ path: join(output, "local-project-desktop.png"), animations: "disabled", fullPage: true });
  await choose("未归属");
  await expect(page.locator(".memory-row")).toHaveCount(1);
  await expect(page.locator(".pagination")).toContainText("1–1 / 1");
  await expect(page.getByRole("button", { name: "上一页", exact: true })).toBeDisabled();
  await page.reload();
  await expect(page.getByRole("combobox", { name: "本地项目", exact: true }).locator(".select-value")).toHaveText("未归属");
  await expect(page.getByRole("heading", { name: "未归属的本机笔记", exact: true })).toBeVisible();
  await page.route("**/api/local/memories?**", route => route.fulfill({ status: 503, json: { error: { code: "processing_failed" } } }));
  await choose("local-notes");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.locator(".memory-row")).toHaveCount(0);
  await page.unroute("**/api/local/memories?**");
  await page.getByRole("alert").getByRole("button", { name: "重试", exact: true }).click();
  await expect(page.getByRole("heading", { name: "暂无记忆", exact: true })).toBeVisible();
  expect((await page.request.post(`${localUrl}/api/local/memories?local_project=${directory.id}`, {
    headers: { Origin: localUrl }, data: { title: "普通目录的私有记忆", summary: "无需 Git 仓库也能区分本地目录。",
      type: "discovery", facts: [], decisions: [], fixes: [], constraints: [], files: [] },
  })).status()).toBe(201);
  await page.getByRole("button", { name: "刷新", exact: true }).click();
  await expect(page.getByRole("heading", { name: "普通目录的私有记忆", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 740 });
  await page.getByRole("button", { name: "概览", exact: true }).click();
  await page.getByRole("combobox", { name: "本地项目", exact: true }).click();
  await page.screenshot({ path: join(output, "local-project-mobile-menu.png"), animations: "disabled" });
  await page.getByRole("option", { name: "second-project", exact: true }).click();
  await expect(page.locator(".destination-rail")).not.toHaveClass(/mobile-open/);
  await expect(page.locator(".list-heading>span")).toHaveText("12");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: join(output, "local-project-mobile.png"), animations: "disabled", fullPage: true });
  await switchLanguage(page, "en-US");
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await page.getByRole("combobox", { name: "Local project", exact: true }).click();
  await page.getByRole("option", { name: "All local projects", exact: true }).click();
  await expect(page.locator(".topbar-left strong")).toHaveText("All local projects");
  expect(await page.evaluate(() => localStorage.getItem("starmem.project"))).toBe(sharedSelection);
  expect(errors).toEqual([]);
});
