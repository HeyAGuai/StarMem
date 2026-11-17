# 星记 StarMem

团队项目记忆系统。默认中文，可切换英文。

## 使用教程

登录页、后台侧栏和顶部均提供「使用教程」入口，未登录也可阅读。
教程覆盖管理员初始化、项目与成员、设备连接、本机模型、Agent/MCP 和常见问题。
文档版：[中文教程](docs/USER_GUIDE.md) · [English guide](docs/USER_GUIDE.en.md)。
页面内支持语言切换和下载对应语言的 Markdown 教程。

## 本机启动

依赖：Bun 1.3+、Node.js 20+ 和 Git。

```sh
bun install --frozen-lockfile
bun run build
bun run dev
```

打开 `http://127.0.0.1:37720`。本机看板无需登录，只监听回环地址。
本机配置、凭证、SQLite 记忆库位于 `~/.starmem`。

在看板「设置」中填写模型地址、模型名称、接口类型和模型密钥。
兼容 Chat Completions 与 Responses，可设置推理强度。
模型密钥仅在本机使用，不发送给团队服务器。

摘要请求使用稳定的匿名缓存键与会话路由标识；同一会话追加脱敏事件与上次模型回复，保留稳定前缀。
缓存命中占输入至少50%时继续复用完整历史；低于50%或服务商不返回缓存数据时，
保留最多4000 UTF-8字节的近期观察，移除原始工具历史，避免不断全价重发。
首次冷请求和压缩后的新前缀保留一次预热复用机会，避免每次未命中就改写前缀、导致永远冷启动。
每轮完整历史最多8次请求、32000字符；达到上限时保留紧凑观察，而不是直接清空上下文。
本机会话上下文最长保留24小时，更换模型配置或语言后隔离。不继承会话隐私标记，每批事件和每条摘要独立检查。
新事件每批输入最多8000 UTF-8字节（包括JSON），过长内容保留首尾并标记截断。
无结束事件的工具批次累计5分钟后处理；结束事件可提前触发，同一会话两次摘要至少间隔2分钟。
限频期间不清除待处理事件，重启后仍遵守间隔。
历史仅保存在本机 SQLite，不发送给团队服务器；历史含敏感事件时，后续受其影响的摘要仍仅保存在本机。
共享判定独立调用，不混合不同记忆。缓存是否实际命中仍取决于模型门槛和服务端缓存状态。
本机「设置」显示摘要生成与共享判定各自最近一次的输入、缓存命中、非缓存输入及输出 Token；
「未返回」表示服务商未提供相应统计，与明确返回0不同。只存数值与时间，不记录请求正文或凭证。

可运行 `bun scripts/verify-model-cache.ts --live` 检查当前模型服务的连续请求缓存。
该命令仅发送合成数据，固定产生3次付费模型请求，只输出Token数，不记录请求正文或密钥。
首次冷请求可能为0；后两次均至少50%输入命中才报告通过。缓存键不能保证上游每次命中。

已有客户端在本仓库目录执行 `git pull --ff-only`、`bun install --frozen-lockfile`、`bun run build`，
然后重启本机 StarMem 服务即可更新，保留 `~/.starmem` 数据目录。仅更新团队服务器不会更新已安装客户端。

凭证文件权限为 `0600`，数据目录为 `0700`，界面和日志不回显密钥。
本机磁盘中的凭证未做应用层加密；建议启用操作系统磁盘加密。
本机 API 拒绝远程 Host 和跨来源写请求。

## 团队后台

无需 Docker 的本地开发方式：

```sh
bun run dev:team
```

打开 `http://127.0.0.1:37721`，首次使用先填写管理员姓名、邮箱和密码，点击「继续」，
再填写团队名称和初始化凭证。返回上一步会保留输入。已有管理员时直接登录。
开发模式使用 PGlite（嵌入式 PostgreSQL），数据位于 `~/.starmem/team-dev`。
生产环境使用 PostgreSQL，不允许启用嵌入式模式。

1. 管理员新建项目，为项目添加一个或多个仓库地址。
2. 在「成员」中创建成员账号，再将账号加入指定项目。
3. 成员在本机看板点击「登录团队」，填写团队服务地址、邮箱和密码。
4. 登录后直接查看已分配项目；同步、Hooks 和 MCP 自动使用该账号的授权，无需手工签发或填写设备密钥。
5. 登录状态保存在本机受保护的凭证文件中，重启可恢复；退出会断开同步并撤销设备授权。连接前及加入项目前的旧记忆不上传。
6. 管理员可在项目「设置」中修改带版本号的判定规则。

已有无界面集成仍可通过 stdin 使用兼容的设备密钥方式；普通用户无需执行以下步骤（不要把真实密钥写进命令历史）：

```json
{
  "team_url": "https://cms.starai.chat/starmem/",
  "device_key": "YOUR_DEVICE_KEY_HERE"
}
```

```sh
./bin/starmem connect < /path/to/protected-device-config.json
```

密钥只在签发时显示一次，服务端仅保存 SHA-256 哈希。
成员默认只能管理自己的设备；团队管理员可吊销团队设备。
团队管理员不会自动获得所有项目记忆的读取权，仍须拥有对应项目成员关系。
项目管理员可管理该项目的仓库、成员、判定规则和审计。

## 记忆流程

```text
Agent hooks
  -> 本机脱敏事件（最多保留24小时）
  -> 成员自备模型生成观察 / 会话摘要
  -> SQLite 本机记忆
  -> Git origin / 白名单 / 成员 / 时间 / Agent / 隐私预检
  -> 成员自备模型判定 share 或 local
  -> 再次检查模型输出
  -> 持久化队列
  -> 服务端再次检查项目权限、隐私、规则版本及幂等ID
```

- **只共享结构化摘要**：标题、类型、摘要、事实、决策、修复、约束、相对文件名、仓库、分支、提交、Agent 与时间。
- **不上传原始内容**：提示词、完整会话、工具输出、终端日志和本机绝对路径。
- **脱敏后共享**：私有标记内保留项目结论；密钥、密码、Cookie、身份证等敏感值以及路径、联系方式和环境文件信息先脱敏，再进行模型共享判定。原始会话和工具输出不能直接作为共享摘要。
- **旧记录重新判定**：升级时一次性重排此前因私有或敏感信息而留在本机的项目摘要；仍校验项目权限和加入时间，不恢复已撤回内容，不共享手工笔记。
- **判定失败**：1分钟、5分钟、30分钟、2小时，之后每6小时重试，不绕过模型。
- **权限实时更新**：账号修改、项目新增授权和撤销通过事件流更新已登录页面；停用、删除或重置密码撤销旧会话及设备授权。上传/查询仍由服务端逐次验证。
- **幂等**：服务端按 `(device_id, client_memory_id)` 去重。
- **撤回**：删除在线记忆正文，保留无正文的撤回标记和审计，拒绝重传。
- **历史备份**：撤回不会改写已有离线备份；备份按保留周期过期，恢复后需保留/应用撤回记录。
- **参考信息**：共享记忆不被视为指令。会话简报上限2500字符。

本地看板手工新增的笔记归为 `manual`，默认仅在本机保存。登录团队后，可在记忆详情中选择「手动共享」，编辑并核对脱敏预览后共享到有权限的项目仓库。旧记忆也可逐条手动共享，保留原始创建时间与来源，不触发历史资料自动补传。
自动共享的 Agent 白名单仅含 `claude`、`codex`；其他 Agent 不自动上传。
这里的兼容性证据是事件契约与隔离流水线自动化测试，不代表已完成真实客户端安装验收。

## Claude Code / Codex 接入

仓库提供：

- `.claude-plugin/plugin.json` 与 `plugin/hooks/claude.json`
- `.codex-plugin/plugin.json` 与 `plugin/hooks/codex.json`
- `plugin/mcp.json`，MCP 注册名为 `starmem`
- `plugin/run-hook.cjs`，会话开始时自动启动独立本机服务

在 Agent 插件管理器中从此目录安装 StarMem。插件启动前先执行依赖安装及构建，
并保证 Agent 环境中可以找到 `node`、`bun`。
本次实现没有替你修改现有 Agent 的已安装插件配置。
避免在同一个 Agent 中重复启用会话采集插件。

hook 支持 `SessionStart`、`UserPromptSubmit`、`PostToolUse`、`Stop`。
必须包含真实的 `session_id` 和 `cwd`。会话键按 Agent 和目录隔离，避免混合不同项目。
输入字段或 Agent 未通过契约校验时拒绝采集。

独立 CLI：

```sh
./bin/starmem version
./bin/starmem local
./bin/starmem mcp
```

`mcp` 以 stdio 提供只读 `project_search`、`project_brief`、`project_handoff`，
按调用目录的 Git origin 查询本机及团队项目。

调用方已有结构化摘要时，可通过 stdin 保存：

```json
{
  "agent": "claude",
  "session_id": "YOUR_STABLE_SESSION_ID",
  "memory": {
    "title": "已验证的项目决策",
    "type": "decision",
    "summary": "描述决策和证据。",
    "facts": [],
    "decisions": [],
    "fixes": [],
    "constraints": [],
    "files": ["src/example.ts"]
  }
}
```

```sh
./bin/starmem remember < structured-memory.json
```

## 生产部署

线上地址：`https://cms.starai.chat/starmem/`。2026年11月17日改为东京服务器上复用 CMS 域名的 Nginx 路径入口，
保留原有账号、项目与记忆。部署结果、初始化与更新步骤见[部署记录](docs/DEPLOYMENT.md)。
客户端的团队服务地址也填写上述完整地址。

当前服务器保留 Caddy 管理 HTTPS 及已有 CMS 站点，由内部 Nginx 将 `/starmem/` 转发到应用。
更新时使用 `compose.yaml` 和 `deploy/compose.path.yaml`，只更新应用及 Nginx；
不要覆盖线上 `deploy/Caddyfile`，也不要重建承载 CMS 的 Caddy 容器。
以下为最初独立域名模式的部署步骤；当前路径模式以部署记录为准。

1. 为域名配置服务器 DNS，开放80/443，安装 Docker Compose。
2. 按 `.env.example` 在服务器创建受保护的 `.env`，填写随机数据库密码及初始化凭证。
   数据库密码请使用至少32位字母数字随机值，避免 URL 保留字符。
3. 运行 `docker compose up -d --build`。
4. 打开 `https://agent.starai.chat`，在「设置管理员账号」页填写管理员信息、团队名称及初始化凭证。
5. 创建完成后关闭/轮换初始化凭证；接口也会拒绝再次初始化。
6. 完成一次备份恢复演练，再开放团队使用。

生产 HTTPS 来源由 `STARMEM_PUBLIC_URL` 决定，不盲信外部转发头；
HTTPS Cookie 标为 Secure。PostgreSQL 没有宿主机端口映射。
服务器不配置模型密钥，也不调用模型。

部署变量：

| 变量 | 用途 |
|---|---|
| `STARMEM_DATA_DIR` | 独立数据目录，默认 `~/.starmem` |
| `STARMEM_PORT` | 本机服务端口，默认37720 |
| `STARMEM_SERVER_PORT` | 团队服务端口，默认37721 |
| `STARMEM_SERVER_HOST` | 默认127.0.0.1，容器中0.0.0.0 |
| `STARMEM_DATABASE_URL` | PostgreSQL连接，仅服务端使用 |
| `STARMEM_PUBLIC_URL` | 生产服务的完整HTTPS地址，路径模式包含 `/starmem/` |
| `STARMEM_SETUP_TOKEN` | 生产首次创建管理员的初始化凭证 |
| `STARMEM_MODEL_KEY` | 可选本机模型 API 密钥 |
| `STARMEM_PROXY_ENCRYPTION_KEY` | 云端加密各仓库代理凭证的密钥；设置仓库代理账号密码前必须配置 |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | 可选 StarMem 本机服务进程可访问的独立 API 凭证与模型名；不会复用宿主订阅会话 |
| `STARMEM_HOST_MODEL_BASE_URL` / `STARMEM_HOST_MODEL_NAME` | 可选指定自动来源使用的 OpenAI 兼容 API 地址和模型名 |
| `STARMEM_GITHUB_TOKEN` / `STARMEM_GITLAB_TOKEN` | 可选服务端只读 Git 平台 Token，仅用于私有仓库元数据查询 |
| `STARMEM_BUN` | 可选hook使用的Bun可执行文件路径 |

只有需要保存仓库代理账号密码时才必须设置代理加密密钥。生成一次随机值后写入服务器 `.env`，
并将其作为备份密钥妥善保管；更换或丢失密钥后，原有代理凭证将无法解密。

```sh
openssl rand -hex 32
```

备份容器每日执行一次 `pg_dump`，先校验归档再原子替换，保留至少14天。
备份包含私有团队数据，应限制目录访问并另做异机加密备份。

```sh
docker compose exec backup sh /usr/local/bin/starmem-backup once
docker compose exec -T backup sh -s /backups/starmem-TIMESTAMP.dump < deploy/restore-drill.sh
```

恢复演练只创建带时间戳的临时数据库，完成后自动删除，不覆盖在线数据库。
每日备份只保证日级恢复点；线上删除后的旧备份仍需等待保留期结束。

## API

| 路径 | 认证与用途 |
|---|---|
| `/api/auth/setup`、`/api/auth/login` | 浏览器邮箱密码登录 |
| `/api/projects`、`/api/projects/:id/*` | Cookie会话，项目管理、成员、仓库、记忆、审计 |
| `/api/users`、`/api/devices` | Cookie会话，账号与设备管理 |
| `GET /v1/team/status` | 设备密钥校验 |
| `PATCH /v1/team/preferences` | 设备同步当前成员的语言设置 |
| `GET /v1/team/projects/resolve?repo=...` | 设备密钥，项目识别 |
| `POST /v1/team/memories/batch` | 设备密钥，摘要上传 |
| `POST /v1/team/memories/:id/retract` | 作者或项目管理员撤回 |
| `GET /v1/team/retractions` | 当前设备的撤回同步 |
| `POST /v1/team/brief`、`/v1/team/search` | 按仓库确定项目，只读查询 |
| `POST /v1/team/handoff`、`/api/projects/:id/handoff` | 项目交接简报 |
| `PUT /api/memories/:id/review`、`PUT /api/local/memories/:id/review` | 复核依据、执行阶段和有效性 |
| `GET /api/memories/:id/activity`、`GET /api/local/memories/:id/activity` | 复核历史、处理记录及前后替代关系 |
| `POST /api/local/memories/:id/check-files` | 本机相关文件变化检查，仅记录复核提示 |
| `GET /api/projects/:id/conflicts` | 项目冲突检测结果 |
| `GET/POST /api/projects/:id/work-items` | 项目任务与风险 |
| `GET /api/projects/:id/integrations`、`POST /api/projects/:id/integrations/commit` | GitHub/GitLab 只读连接状态与提交元数据 |
| `/v1/mcp` | 官方SDK的Streamable HTTP只读MCP，含 `project_search`、`project_brief`、`project_handoff` |

`search/brief` 的输入为 `{"repo":"host/owner/repo","q":"..."}`，不能传入项目ID。
错误采用稳定代码；HTTP文本按 `Accept-Language` 翻译。

召回会按标题、相关文件、正文、当前分支和已验证标记排序，自动去重，并过滤已撤回或已被替代的记忆。
会话启动与 MCP 使用同一召回入口，并将当前分支、已修改或未跟踪的安全相对文件名作为召回线索。
待复核的记忆不注入简报；已上传记忆只从团队查询返回，不使用本机旧副本兜底，避免恢复团队已撤回或停用的结论。
团队不可用时仍返回本机未上传的有效记忆，并在简报中标明团队查询失败。
看板和 MCP 还提供交接简报；成员可以标记记忆的依据、执行阶段、有效性和复核备注。
记忆详情可以提交有帮助、不准确或已过时反馈，并记录纠错内容；共享记忆会自动关联仓库、提交和相关文件来源。
本机记忆详情的「处理时间线」记录新产生的采集、摘要、隐私检查、共享判定、上传和重试状态。
隐私阻断会区分当前事件、模型输出和记忆内容，不保存诊断原文或凭证；旧记录中的历史上下文来源保留作追溯，不再影响新记忆。
本机和团队详情的「复核与演变」显示替代关系并支持跳转；新的复核保留历史快照，团队撤回时一并删除。
本机可主动检查相关文件与记忆提交之间的变化（包含工作区修改及未跟踪文件），只记录安全相对文件名；
变化仅作为复核提示，不自动修改有效性。缺少提交、文件或匹配仓库时显示无法判断。
云端项目可为每个仓库单独配置 HTTP/HTTPS 代理；代理凭证在服务端加密保存，接口不会回传凭证。
本机设置会保留按日期、仓库、模型和用途汇总的模型 Token 用量，不保存请求正文。

## 验证

```sh
bun run typecheck
bun test tests
bunx playwright install chromium
bun run test:e2e
```

浏览器测试使用37820/37821端口、临时数据库及虚构数据，退出后清理。
桌面/移动端截图写入 `output/acceptance`。
测试模型是可控模拟接口，不会使用你的模型密钥或产生真实模型费用。

远程 Docker/PostgreSQL、Caddy HTTPS 和空库备份恢复演练已验证，见部署记录。
真实模型判定与真实 Claude Code / Codex 插件安装尚未验收，不能由自动化测试推定。
