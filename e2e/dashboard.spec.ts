import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const teamUrl = "http://127.0.0.1:37821";
const localUrl = "http://127.0.0.1:37820";
const output = join(import.meta.dirname, "../output/acceptance");
const password = `A1!${randomBytes(24).toString("base64url")}`;

// These workflows share the temporary team initialized by the first test.
test.describe.configure({ mode: "serial" });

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
  await page.getByLabel("语言").selectOption("en-US");
  await expect(page.getByRole("heading", { name: "Set up administrator account" })).toBeVisible();
  await expect(page.getByLabel("Administrator email", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeVisible();
  await page.getByLabel("Language").selectOption("zh-CN");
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
  await page.getByLabel("语言").selectOption("en-US");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByLabel("Language").selectOption("zh-CN");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route("**/api/auth/setup", route => route.fulfill({
    status: 401, contentType: "application/json", body: JSON.stringify({ error: { code: "invalid_setup_token" } }),
  }));
  await page.getByRole("button", { name: "创建管理员账号", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("初始化凭证不正确，请使用部署时生成的凭证");
  await page.getByLabel("语言").selectOption("en-US");
  await expect(page.getByRole("alert")).toHaveText("Incorrect setup token. Use the token generated during deployment.");
  await page.getByLabel("Language").selectOption("zh-CN");
  await page.unroute("**/api/auth/setup");
  await page.getByRole("button", { name: "创建管理员账号", exact: true }).click();
  await expect(page.getByRole("heading", { name: "项目记忆", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "准备你的第一个项目", exact: true })).toBeVisible();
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
  await page.getByRole("button", { name: "添加仓库", exact: true }).click();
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
  await page.getByRole("navigation").getByRole("button", { name: "设备密钥", exact: true }).click();
  await page.getByRole("button", { name: "签发设备密钥", exact: true }).click();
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
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: join(output, "team-desktop-zh.png"), fullPage: true });
  await page.getByLabel("搜索记忆").fill("持久化重试");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await expect(page.locator(".memory-row")).toHaveCount(1);
  await page.getByLabel("搜索记忆").fill("");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await expect(page.locator(".memory-row")).toHaveCount(2);
  await page.getByLabel("语言").selectOption("en-US");
  await expect(page.getByRole("heading", { name: "Project memories", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Project memories", exact: true })).toBeVisible();
  await page.screenshot({ path: join(output, "team-desktop-en.png"), fullPage: true });
  await page.getByLabel("Language").selectOption("zh-CN");
  await page.reload();
  await expect(page.getByRole("heading", { name: "项目记忆", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("navigation")).not.toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: join(output, "team-mobile-zh.png"), fullPage: true });
  await page.getByRole("button", { name: "概览", exact: true }).click();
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
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(localUrl);
  await expect(page.getByRole("heading", { name: "本机私有", exact: true })).toBeVisible();
  await expect(page.locator(".memory-row")).toHaveCount(2);
  await page.screenshot({ path: join(output, "local-desktop-zh.png"), fullPage: true });
  await page.getByRole("button", { name: "新增记忆", exact: true }).click();
  await page.getByRole("dialog").getByLabel("标题", { exact: true }).fill("浏览器新增的本机记忆");
  await page.getByRole("dialog").getByLabel("摘要", { exact: true }).fill("这条记忆由本机看板创建。");
  await page.getByRole("dialog").getByRole("button", { name: "保存" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(page.locator(".memory-row")).toHaveCount(3);
  await page.getByRole("navigation").getByRole("button", { name: "上传队列", exact: true }).click();
  await expect(page.getByRole("heading", { name: "上传队列", exact: true })).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "设置", exact: true }).click();
  await expect(page.getByLabel("团队服务地址")).toBeVisible();
  await expect(page.getByLabel("模型来源")).toHaveValue("auto");
  await expect(page.getByText("网络代理")).toHaveCount(0);
  await expect(page.getByRole("row").filter({ hasText: "摘要生成" }).getByRole("cell", { name: "1,024", exact: true })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "共享判定" }).getByRole("cell", { name: "未返回", exact: true })).toHaveCount(2);
  await page.getByLabel("语言").selectOption("en-US");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Sharing decision" }).getByRole("cell", { name: "Not reported", exact: true })).toHaveCount(2);
  await page.getByLabel("Language").selectOption("zh-CN");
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
  await page.getByLabel("语言").selectOption("en-US");
  await expect(page.getByRole("heading", { name: "Local installation", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download guide" })).toHaveAttribute("href", "/user-guide.en.md");
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    const buttons = page.locator(".guide-topics button");
    for (let i = 0; i < 6; i++) {
      await buttons.nth(i).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  }
  await page.getByLabel("Language").selectOption("zh-CN");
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
  await expect(dialog.getByText("新需求已经确认。", { exact: true })).toBeVisible();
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
  await page.getByLabel("语言").selectOption("en-US");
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
  await expect(dialog.getByText("团队已确认新决策。", { exact: true })).toBeVisible();
  await page.screenshot({ path: join(output, "team-review-history-desktop-zh.png"), fullPage: true });
  await dialog.getByRole("tab", { name: "复核与演变", exact: true }).click();
  await dialog.getByRole("button", { name: `团队演变：新决策 ${ids[1]}`, exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "团队演变：新决策", exact: true })).toBeVisible();
  await dialog.getByRole("tab", { name: "复核与演变", exact: true }).click();
  await expect(dialog.getByRole("button", { name: `团队演变：旧决策 ${ids[0]}`, exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "检查文件变化", exact: true })).toHaveCount(0);
});
