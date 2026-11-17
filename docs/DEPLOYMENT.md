# 星记 StarMem 生产部署记录

## 当前部署：2026年11月17日

- 入口：`https://cms.starai.chat/starmem/`，客户端填写同一完整地址。
- 服务器仍为 `43.153.167.228`，SSH 别名 `tencent-tokyo-sub2api`，目录 `/opt/starmem`。
- Caddy 保留80/443及 CMS 根路径，将 `cms.starai.chat` 下的 `/starmem` 和 `/starmem/*` 转发到内部 Nginx；Nginx 剥离路径前缀后转发到 `app:37721`。
- `deploy/compose.path.yaml` 增加 Nginx，`deploy/nginx.conf` 定义路径；应用、Nginx和数据库均不发布宿主机端口。
- `STARMEM_PUBLIC_URL=https://cms.starai.chat/starmem/`，浏览器资源、API、事件流和教程下载保留路径，登录 Cookie 限定为 `/starmem/`。
- 当前线上 Caddy 配置对应 `deploy/Caddyfile.tokyo`。旧域名和 IP 入口跳转到 CMS 域名路径；IP 跳转入口保留 Let's Encrypt 的 `shortlived` 证书配置及 `default_sni`。
- 发布基于 `f2d68e6` 加本次未提交修改，镜像为 `starmem:20261117-ui`。`DEPLOYED_COMMIT` 仍表示原 Git 提交；增量发布记录及包哈希分别见服务器 `DEPLOYED_RELEASE`、`DEPLOYED_SOURCE_SHA256`，最终入口配置哈希见 `DEPLOYED_CONFIG_SHA256`。
- 同日修正语言菜单、记忆摘要宽度和浏览器图标，并同步本机插件的源码与构建资源。本机数据仍在 `~/.starmem`，账号及模型配置不变。

部署前应用容器已停止，数据库仍运行。新版本恢复应用，并保留1个账号、3个项目和161条记忆。
备份 `starmem-20261117T014802Z.dump` 已恢复到独立临时数据库验证，包含上述数据和177条审计；
演练结束自动删除临时数据库，未覆盖线上数据库。按用户要求，发布验收后清理部署回滚副本、
旧镜像、上传包和临时发布目录；`/opt/starmem/backups` 中的日常数据库备份继续保留。

验证：162项单元/集成测试、22条浏览器流程、类型检查和构建通过。
隔离路径环境验证初始化、刷新保持登录、实时事件及教程下载；公网验证 HTTPS 证书、路径跳转、
健康检查、静态资源、未登录权限和 CMS。未使用真实管理员密码验证生产登录。

### 路径模式更新

先备份数据库，上传并构建已验证的应用源码，保留 `.env`、`.starmem`、`backups`、数据库卷和线上 Caddy 配置。
在 `/opt/starmem` 执行：

```sh
sudo docker compose exec -T backup sh /usr/local/bin/starmem-backup once
sudo docker compose -f compose.yaml -f deploy/compose.path.yaml build app
sudo docker compose -f compose.yaml -f deploy/compose.path.yaml up -d --no-build --wait --wait-timeout 120 app
sudo docker compose -f compose.yaml -f deploy/compose.path.yaml up -d --no-build --force-recreate --wait --wait-timeout 120 nginx
curl --fail https://cms.starai.chat/starmem/health
curl --fail --output /dev/null https://cms.starai.chat/
```

重新创建 Nginx 可确保它解析到新应用容器地址。仅在入口配置有变化时验证并热加载 Caddy，
保留其 `halo_cms` 网络连接；不要直接以仓库原始 `deploy/Caddyfile` 覆盖线上文件。
Caddy 的 `/data` 证书卷必须持久保存，用于自动续期。部署回滚副本已按要求清理；
后续更新如需保留回滚版本，应在发布前另行准备。恢复 Caddy 配置时同样使用热加载。

## 历史：2026年11月5日独立域名部署

部署日期：2026年11月5日（Asia/Shanghai）。

- GitHub：`https://github.com/shibiao97/StarMem`，私有仓库，分支 `main`。
- 网站：`https://agent.starai.chat`。
- 服务器：`43.153.167.228`，SSH 别名 `tencent-tokyo-sub2api`，部署目录 `/opt/starmem`。
- 初始应用实现提交：`88f3644cdaa51af373981cbcfa1f984cc9fa5506`。
  当前完整发布提交保存在服务器 `DEPLOYED_COMMIT`，包含后续界面修正。
- Bun 1.4.4、PostgreSQL 17、Caddy 2；Docker Compose 项目名为 `starmem`。
- 代码由已提交的 `git archive HEAD` 上传，无需把 GitHub 访问凭证放到服务器。

## 已验证

| 检查 | 结果 |
|---|---|
| 冻结依赖安装、生产镜像构建 | 通过 |
| 镜像排除凭证 | 不含 `.env`、初始化凭证文件或 `.starmem` |
| 应用及 PostgreSQL 健康检查 | healthy |
| Caddy、每日备份容器 | 运行中，配置自动重启 |
| HTTPS | 客户端正常验证证书，`/health` 返回 `StarMem / ok` |
| HTTP | 308 跳转 HTTPS |
| 数据库连接及迁移 | `/api/info` 返回团队模式，等待首次初始化 |
| 未登录访问项目 | 401 |
| 无初始化凭证调用 setup | 401 |
| 外部 Origin | 403 |
| 浏览器页面 | 初始部署页面在桌面1471px及手机390px无横向溢出；管理员首屏修正见下文 |
| 数据库网络 | PostgreSQL、应用端口没有宿主机映射，仅 Caddy 发布80/443 |
| 文件权限 | `.env`、初始化凭证为0600，备份目录为0700 |
| 备份恢复 | `starmem-20261105T075038Z.dump` 成功恢复到独立临时数据库 |
| 演练清理 | 临时恢复库已删除，线上库没有被覆盖 |

备份恢复时尚无账号、项目、记忆和审计数据，各表计数均为0。
本次证明了初始数据库结构可归档和恢复，没有验证业务数据规模下的恢复时间。
每日备份位于同机 `/opt/starmem/backups`，尚未配置异机备份。

服务器原来只有 Nginx 默认欢迎页。已停止并禁用 Nginx 服务，保留其全部配置，
由 Compose 中的 Caddy 接管80/443。其他采集工具的安装与用户数据没有改动。

## 首次初始化

打开网站，在「设置管理员账号」页先填写管理员姓名、管理员邮箱、管理员密码，
点击「继续」，再填写团队名称和初始化凭证。按钮为「创建管理员账号」。
没有预置或公开的管理员账号。

初始化凭证存放在服务器：

```text
/opt/starmem/.starmem/deployment/setup-token.txt
```

当前工作目录也有一份权限为0600的本机副本：

```text
.starmem/deployment/setup-token.txt
```

凭证不进入 Git、镜像、文档正文或日志。「初始化凭证」填写上述文件中保存的部署令牌，
管理员密码由管理员另行设置。完成首次创建后，服务端拒绝再次初始化。
之后按 README 创建项目、仓库、成员及设备密钥。

### 管理员首屏修正

2026年11月5日调整首次初始化页，将管理员信息置于团队名称之前，
中英文标题和按钮均明确表示创建管理员账号。
仍由原初始化接口一次创建团队及首个管理员；项目在初始化登录后单独创建。
类型检查、UI构建及现有两条完整浏览器流程通过，包含初始化页中英文切换、
字段顺序和创建管理员后新建项目。
初始化凭证缺失或不匹配时，返回专用的 `invalid_setup_token` 错误，
中英文页面明确提示使用部署时生成的凭证。

## 更新

### 2026年11月5日界面与教程

重整登录、后台、表格与移动端布局，提高文字对比度；初始化分两步填写，
返回保留输入，支持密码显隐。导航地址保留当前页面，支持刷新及前进后退。
补充配置引导和空状态说明；管理员无项目时也可进入账号管理。

登录前后均可访问 `/#guide` 的中英文教程，覆盖账号、项目、仓库、成员、
本机与设备、Agent/MCP、日常使用和故障排查。支持下载对应语言的 Markdown。
`/api/info` 仅返回是否需要初始化凭证的布尔值，不返回凭证。

发布前验证：类型检查、UI构建、67项单元/集成测试和3条完整浏览器流程通过。
浏览器使用隔离数据库与虚构账号，检查桌面、手机、双语教程和文档下载，
没有使用线上管理员凭证。线上完整发布提交以 `DEPLOYED_COMMIT` 为准。

从已验证的本地提交推送并部署：

```sh
git push origin main
git archive HEAD | ssh tencent-tokyo-sub2api 'tar -xf - -C /opt/starmem'
git rev-parse HEAD | ssh tencent-tokyo-sub2api 'tee /opt/starmem/DEPLOYED_COMMIT >/dev/null'
ssh tencent-tokyo-sub2api \
  'cd /opt/starmem && sudo docker compose build app && sudo docker compose up -d --wait --wait-timeout 90'
curl --fail https://agent.starai.chat/health
```

保留服务器 `.env`、`.starmem`、`backups` 和数据库卷。
更新前先备份，不使用 `docker compose down -v`。
凭证必须始终置于镜像构建排除目录；不要在源码根目录另放凭证副本。

## 运维

在服务器 `/opt/starmem` 运行：

```sh
sudo docker compose ps
sudo docker compose exec -T backup sh /usr/local/bin/starmem-backup once
sudo docker compose exec -T backup sh -s /backups/starmem-TIMESTAMP.dump < deploy/restore-drill.sh
```

恢复演练脚本只创建并删除临时数据库，不覆盖线上数据库。
正式恢复须另外安排，旧备份中可能仍含撤回前的正文。
每日备份保留至少14天。

## 验证边界

最近发布前，线上已存在管理员，更新保留现有账号及数据库卷。真实管理员登录、成员真实数据、真实模型网关、
Claude Code / Codex 实际插件安装与完整会话尚未验收。
自动化测试使用模拟模型，不能作为这些场景已经通过的证据。
