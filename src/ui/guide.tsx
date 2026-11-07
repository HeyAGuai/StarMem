import { useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, BookOpen, Check, Copy, Download, ExternalLink } from "lucide-react";

const commands = {
  install: "git clone https://github.com/shibiao97/StarMem.git\ncd StarMem\nbun install --frozen-lockfile\nbun run build\nbun run start",
  mcp: '{\n  "mcpServers": {\n    "starmem": {\n      "command": "/ABSOLUTE/PATH/TO/StarMem/bin/starmem",\n      "args": ["mcp"]\n    }\n  }\n}',
  aiSetup: "请帮我部署并配置 StarMem 的云端服务和这台电脑上的本机服务、会话 Hooks、只读 MCP 与摘要模型。\n\nStarMem GitHub 源码仓库是 https://github.com/shibiao97/StarMem.git，这是代码仓库地址（私有仓库，需要我已有的 GitHub 访问权限），不是团队服务器地址。请先检查仓库中的 README.md 和 docs/DEPLOYMENT.md，按项目现有方式部署云端服务。部署前核对当前线上版本并执行数据库备份；保留服务器 .env、.starmem、backups 和数据库卷，不运行会删除数据的命令。只有在当前环境已有安全可用的 SSH 访问方式时才继续；不要让我在聊天中发送 SSH 密码、私钥、Token 或其他凭证。若无法安全访问服务器，先停下并告诉我需要我在本机完成哪一步。\n\n团队服务器地址填写：xxx。这里的 xxx 是 StarMem 团队云端服务的 HTTPS 根地址，例如 https://agent.starai.chat；不是 GitHub 源码仓库地址、Git 项目 origin，也不是本机地址 http://127.0.0.1:37720。若 xxx 仍是占位符或地址不明确，请先问我实际地址。\n\n云端部署验收后，再从上述 GitHub 仓库在本机安装/更新 StarMem，检查当前 Agent 支持的 MCP 与 Hooks 格式。修改配置前备份原文件，只改 StarMem 所需内容；同一个 Agent 不要同时启用 StarMem 和 Claude-Mem 的采集插件。\n\n请引导我打开本机 StarMem 看板 http://127.0.0.1:37720，点击「登录团队」输入团队服务器地址、邮箱和密码，访问已分配项目，无需填写设备密钥；再在「设置」选择摘要模型来源。若本机服务没有可独立调用的模型 API，请说明订阅会话不能代替 API，并让我直接在本机设置界面输入模型 API 地址、模型名称、接口类型和 API key。不要让我把密码或 API key 发到聊天中；不要将密钥写入 MCP 配置、命令、日志或团队服务器，只保存在本机设置中。\n\n完成后，在当前仓库按客户端支持的格式配置 StarMem MCP 和所需 Hooks，确保 MCP 在目标仓库目录运行；重启 Agent 后核验 project_search、project_brief、project_handoff 可用，并说明如何验证新会话能生成本机摘要及进入上传队列。遇到需要登录或输入密钥的步骤时停下来让我在本机界面操作。",
  repo: "git remote get-url origin",
};
const content = {
  zh: {
    title: "使用教程", intro: "从创建团队到查询第一条共享记忆。", back: "返回工作空间", download: "下载教程",
    copy: "复制命令", copied: "已复制", failed: "复制失败，请选中代码复制", local: "打开本机看板",
    topics: [
      { title: "创建账号与团队", summary: "管理员只需初始化一次，成员使用分配的账号登录。", steps: [
        ["首次部署", "在「设置管理员账号」中填写姓名、邮箱和至少12位密码，点击「继续」。在第二步填写团队名称和部署人员提供的初始化凭证。"],
        ["已有团队", "已有管理员时会直接显示登录页。使用邮箱和密码登录；普通成员账号由团队管理员在「成员 → 账号」创建。"],
        ["管理账号", "账号列表支持编辑、重置密码、停用/启用和删除。停用、删除和重置密码会撤销旧登录与设备授权；删除保留已有团队记忆。"],
        ["凭证用途", "账号邮箱和密码用于网页登录与本机登录；初始化凭证只用于首次创建团队；模型密钥另在本机设置。用户无需填写设备密钥。"],
      ], note: "初始化凭证不正确：向部署人员索取部署令牌，不要填写管理员密码。没有账号：联系团队管理员。" },
      { title: "项目、仓库与成员", summary: "先确定项目范围，再登记仓库与成员。", steps: [
        ["创建项目", "在「项目」点击「新建项目」，填写名称和描述。一个业务项目可以同时关联前端、服务端和管理端仓库。"],
        ["登记仓库", "在项目目录运行下方命令，将得到的 origin 地址登记到「仓库 → 添加仓库」。支持 HTTPS 和 SSH 地址，无需填写本机目录。"],
        ["加入成员", "团队管理员先在「成员 → 账号」创建账号，再在当前项目点击「添加成员」。团队账号存在不代表已获得项目权限。"],
      ], code: commands.repo, note: "项目授权变更会实时更新已登录页面，撤销后立即清除该项目的共享内容。管理员也需要项目成员关系才能读取项目记忆。" },
      { title: "安装本机与连接团队", summary: "团队后台保存共享摘要，本机服务负责个人记忆与模型调用。", steps: [
        ["准备运行环境", "需要 Git、Bun 1.3+、Node.js 20+，以及此私有仓库的读取权限。执行下方命令，保持终端中的本机服务运行。"],
        ["登录账号", "在本机看板点击「登录团队」，填写 https://agent.starai.chat、邮箱和密码，即可查看管理员分配的项目。同步与 MCP 自动连接，重启本机服务保留登录。"],
        ["填写本机设置", "在「设置」配置模型 API 地址、模型名称、接口类型及自己的模型密钥，点击「保存」。切换账号或团队前先退出；退出会断开后台同步。"],
      ], code: commands.install, note: "默认本机看板为 http://127.0.0.1:37720。模型密钥只保存在本机。接入团队和加入项目前的旧记忆不会自动上传。", local: true },
      { title: "接入 Agent 与 MCP", summary: "查询使用 MCP；自动生成记忆还需要本机服务、模型和 Hooks。", steps: [
        ["只读 MCP 配置", "下方是通用 stdio MCP 配置。把占位路径替换为实际 StarMem 目录的绝对路径，按客户端支持的格式添加。Bun 必须在客户端 PATH 中可用。MCP 应在目标项目目录运行，凭 Git origin 识别项目。"],
        ["Claude / Codex 采集文件", "仓库包含 .claude-plugin/plugin.json、.codex-plugin/plugin.json、plugin/hooks/ 和启动器。是否支持这些 Hooks 取决于客户端版本；安装前核对客户端的插件格式。不要同时启用 StarMem 与 Claude-Mem 的采集插件。"],
        ["接入后核验", "先确认 MCP 可列出 project_search、project_brief，再在已登记仓库中进行一次新会话。检查本机看板是否生成摘要、上传队列是否共享成功、团队后台能否查询。"],
      ], code: commands.mcp, aiPrompt: commands.aiSetup, note: "目前已通过的是事件契约与模拟流水线测试，真实 Claude / Codex 安装尚未验收。仅配置 MCP 不会自动采集会话；不要把示例当作已验证的一键安装命令。" },
      { title: "日常使用与撤回", summary: "先看本机状态，再看项目共享结果。", steps: [
        ["本机记忆", "在「本机私有」查看摘要，在「上传队列」查看等待判定、重试或共享结果。详情解释判断依据与缺失信息；旧记录没有具体依据时可重新判定。"],
        ["手动共享", "登录后，在仅本机记忆详情点击「手动共享」，选择项目和仓库，编辑共享副本并核对脱敏预览，再确认上传。支持旧记忆和手工笔记；保留原始内容、时间与来源。"],
        ["项目查询", "在团队后台选择项目，再搜索「项目记忆」。打开记录可查看作者、仓库、相关文件及摘要。Agent 可通过只读 MCP 查询当前仓库的简报。"],
        ["撤回内容", "打开自己上传的记忆，点击「撤回」并确认；项目管理员也能删除项目内记忆。在线正文删除后不再参与查询，旧备份按保留期过期。"],
      ], note: "私有项目知识可在密钥、密码、身份证等敏感值脱敏后进入共享判定。升级一次性重新评估旧私有摘要，仍遵守加入时间与撤回限制。原始会话与工具输出不直接上传。" },
      { title: "常见问题", summary: "按现象找到下一步检查位置。", steps: [
        ["没有共享记忆", "检查当前 Git origin 是否已登记、账号是否加入项目、本机是否连接团队、模型是否配置。旧记忆和手工笔记不自动共享。"],
        ["登录失效", "重新使用邮箱和密码登录。若账号停用或项目不可见，请联系管理员检查账号状态与项目分配，无需重新填写设备密钥。"],
        ["一直等待重试", "打开本机记录详情查看原因。模型地址、密钥或格式错误需先在设置中修正，再点击「重试」。退避时间为1分钟、5分钟、30分钟、2小时，之后每6小时。"],
        ["仓库未登记或无权限", "将当前 origin 与后台仓库列表对照。多仓库项目要逐个登记，项目成员关系变更后服务器立即重新校验。"],
      ], note: "仍无法解决时，提供错误代码、发生时间和所在页面即可。不要发送密码、设备密钥、模型密钥或完整原始会话。" },
    ],
  },
  en: {
    title: "User guide", intro: "From your first account to your first shared memory.", back: "Back to workspace", download: "Download guide",
    copy: "Copy commands", copied: "Copied", failed: "Copy failed. Select and copy the code.", local: "Open local dashboard",
    topics: [
      { title: "Accounts & team", summary: "Administrators initialize once. Members sign in with assigned accounts.", steps: [
        ["First deployment", "Enter your name, email and a password of at least 12 characters, then Continue. Enter the team name and the setup token supplied by the deployment administrator."],
        ["Existing team", "An initialized team shows the sign-in form. Team administrators create member accounts under Members → Account."],
        ["Manage accounts", "Edit accounts, reset passwords, disable/enable or delete them in the account list. Disabling, deleting or resetting a password revokes existing sessions and device access. Existing team memories are retained."],
        ["Separate credentials", "Email and password sign in to the website and local client. The setup token initializes the team once. Users do not need a device key. Configure model keys separately on the computer."],
      ], note: "Incorrect setup token: ask the deployment administrator for the deployment token. Do not use your password. No account: contact your team administrator." },
      { title: "Projects & membership", summary: "Define the project boundary, then register repositories and members.", steps: [
        ["Create a project", "Open Projects → New project. One business project can contain frontend, backend and administration repositories."],
        ["Register origins", "Run the command below in your project. Add its Git origin under Repositories → Add repository. HTTPS and SSH origins are accepted; local folder paths are not needed."],
        ["Add members", "A team administrator creates accounts under Members → Account, then adds them to the selected project. An account alone does not grant project access."],
      ], code: commands.repo, note: "Membership changes update signed-in pages immediately; removing access clears the project's shared content. Team administrators also need project membership to read project memories." },
      { title: "Local installation", summary: "The team server stores shared summaries. Local services handle private memories and model calls.", steps: [
        ["Prepare your computer", "Install Git, Bun 1.3+ and Node.js 20+. You need read access to this private repository. Run the commands below and keep the local service running."],
        ["Sign in", "Click Sign in to team locally and enter https://agent.starai.chat, your email and password. Assigned projects, synchronization and MCP connect automatically. Login survives service restarts."],
        ["Configure the model", "Set the model API URL, model name, API type and model key in local Settings. Sign out before switching accounts or teams; signing out disconnects background synchronization."],
      ], code: commands.install, note: "The default local dashboard is http://127.0.0.1:37720. Model keys stay local. Memories predating team connection or project membership are not uploaded.", local: true },
      { title: "Agents & MCP", summary: "MCP reads memories. Automatic collection also needs the local service, a model and Hooks.", steps: [
        ["Read-only MCP", "The example below is a generic stdio MCP configuration. Replace the placeholder with the absolute StarMem path and adapt it to your client. Bun must be on the client PATH. Run MCP in the target repository so Git origin can identify the project."],
        ["Claude / Codex collection", "The repository includes .claude-plugin/plugin.json, .codex-plugin/plugin.json and plugin/hooks/. Hook support depends on the client version. Check the client's plugin format before installing. Enable only one of StarMem or Claude-Mem collection."],
        ["Verify your connection", "Check that MCP exposes project_search and project_brief. Start a new session in a registered repository. Verify a local summary, successful sharing in the queue, then query it in the team dashboard."],
      ], code: commands.mcp, aiPrompt: "Please deploy and configure StarMem's cloud service and the local service, session Hooks, read-only MCP and summary model on this computer.\n\nStarMem's GitHub source repository is https://github.com/shibiao97/StarMem.git. This is the code repository (private; use only my existing GitHub access), not the team server URL. First inspect README.md and docs/DEPLOYMENT.md and follow the project's deployment procedure. Before deploying, verify the current live version and create a database backup. Preserve the server's .env, .starmem, backups and database volume; do not run destructive data-removal commands. Continue only if secure SSH access is already available in this environment. Do not ask me to send SSH passwords, private keys, tokens or other credentials in chat. If secure server access is unavailable, stop and tell me what I need to do locally.\n\nSet the team server address to: xxx. Here xxx means the HTTPS root URL of the StarMem cloud team service, for example https://agent.starai.chat. It is not the GitHub source repository, a Git project origin, or the local address http://127.0.0.1:37720. If xxx is still a placeholder or the URL is unclear, ask me for the real address first.\n\nAfter verifying the cloud deployment, install or update StarMem locally from that GitHub repository. Check the current Agent's supported MCP and Hooks format. Back up any existing config before editing, change only StarMem-related entries, and do not enable StarMem and Claude-Mem collection together.\n\nGuide me to open the local StarMem dashboard at http://127.0.0.1:37720 and sign in with the team URL, email and password to access assigned projects, without a manual device key. Then select a summary model source in Settings. If the local service has no independently callable model API, explain that a subscription session is not an API credential and have me enter the model API URL, model name, API type and API key directly in local Settings. Do not ask me to send passwords or API keys in chat. Never put secrets in MCP config, commands, logs or the team server; keep them in local settings only.\n\nThen configure StarMem MCP and required Hooks for this repository using the client's supported format. Ensure MCP runs in the target repository directory. After restarting the Agent, verify project_search, project_brief and project_handoff, and explain how to confirm a new session creates a local summary and reaches the upload queue. Stop and let me handle any login or secret-entry step in the local UI.", note: "Event contracts and simulated pipelines have passed tests. Real Claude / Codex installation remains unverified. MCP alone does not collect sessions; this example is not a verified one-command installer." },
      { title: "Daily use & retraction", summary: "Check local processing, then check the shared project result.", steps: [
        ["Local memories", "Browse Private memories and inspect the Upload queue for classification or retry states. Details explain the decision and missing facts. Older verdicts can be classified again."],
        ["Manual sharing", "After signing in, open a local-only memory, choose Share manually, select a project and repository, edit the copy and confirm its redacted preview. Old memories and manual notes are supported; original content, date and source are retained."],
        ["Project search", "Select a project and search Project memories. Open a record for its author, origin, related files and summary. Agents can read the current repository brief through MCP."],
        ["Retract a memory", "Open your shared memory and confirm Retract. Project administrators can also delete project memories. Online content stops appearing in search; older backups expire on their retention schedule."],
      ], note: "Private project knowledge may be shared after masking credentials, passwords and personal identifiers. Upgrades re-evaluate old private summaries once, retaining join-time and retraction restrictions. Raw sessions and tool outputs are not uploaded directly." },
      { title: "Troubleshooting", summary: "Start with the symptom and check the relevant configuration.", steps: [
        ["No shared memories", "Check the Git origin allowlist, project membership, device connection and local model configuration. Old memories and manual notes do not automatically share."],
        ["Expired login", "Sign in again with email and password. Ask the administrator to check account status and project assignment. No manual device key is required."],
        ["Repeated retries", "Open local record details for the reason. Fix the model URL, key or format, then Retry. Backoff is 1 minute, 5 minutes, 30 minutes, 2 hours, then every 6 hours."],
        ["Repository or permission error", "Compare the current origin with registered repositories. Register every repository in a multi-repository project. The server rechecks membership immediately after changes."],
      ], note: "When asking for help, provide the error code, time and page. Never send passwords, device keys, model keys or complete raw sessions." },
    ],
  },
};

export function Guide({ locale, brand, language }: { locale: "zh-CN" | "en-US"; brand: ReactNode; language: ReactNode }) {
  const text = locale === "zh-CN" ? content.zh : content.en;
  const [index, setIndex] = useState(0);
  const [copyStatus, setCopyStatus] = useState("");
  const topic = text.topics[index];
  function select(next: number) {
    setIndex(next); setCopyStatus("");
    if (window.innerWidth <= 700) document.querySelector(".guide-article")?.scrollIntoView({ block: "start" });
    else window.scrollTo({ top: 0 });
  }
  return <div className="guide-page"><header className="guide-header">{brand}<div>{language}<a className="secondary" href="#memories"><ArrowLeft size={15} />{text.back}</a></div></header>
    <main className="guide-layout"><aside className="guide-toc"><span className="eyebrow">STARMEM / DOCS</span><h1>{text.title}</h1>
      <div className="guide-topics" role="navigation" aria-label={text.title}>{text.topics.map((item, i) => <button key={item.title}
        aria-current={index === i ? "page" : undefined} onClick={() => select(i)}><span>{String(i + 1).padStart(2, "0")}</span>{item.title}<ArrowRight size={14} /></button>)}</div>
      <a className="guide-download" href={locale === "zh-CN" ? "/user-guide.md" : "/user-guide.en.md"} download><Download size={16} />{text.download}</a></aside>
      <article className="guide-article" key={`${locale}-${index}`}><div className="guide-kicker"><BookOpen size={16} />{text.intro}</div>
        <h2>{topic.title}</h2><p className="guide-summary">{topic.summary}</p>
        <ol className="guide-instructions">{topic.steps.map(([title, body], i) => <li key={title}><span className="instruction-number">{i + 1}</span><div><h3>{title}</h3><p>{body}</p></div></li>)}</ol>
        {"code" in topic && <div className="code-example"><header><span>Terminal / JSON</span><button aria-label={text.copy} title={text.copy} onClick={async () => {
          try { await navigator.clipboard.writeText(topic.code!); setCopyStatus("copied"); } catch { setCopyStatus("failed"); }
        }}>{copyStatus === "copied" ? <Check size={16} /> : <Copy size={16} />}{text.copy}</button></header><pre><code>{topic.code}</code></pre>
          {copyStatus && <p role="status">{copyStatus === "copied" ? text.copied : text.failed}</p>}</div>}
        {"aiPrompt" in topic && <div className="code-example"><header><span>Prompt / AI</span><button aria-label={text.copy} title={text.copy} onClick={async () => {
          try { await navigator.clipboard.writeText(topic.aiPrompt!); setCopyStatus("ai-copied"); } catch { setCopyStatus("ai-failed"); }
        }}>{copyStatus === "ai-copied" ? <Check size={16} /> : <Copy size={16} />}{text.copy}</button></header><pre><code>{topic.aiPrompt}</code></pre>
          {copyStatus.startsWith("ai-") && <p role="status">{copyStatus === "ai-copied" ? text.copied : text.failed}</p>}</div>}
        {"local" in topic && <a className="secondary" href="http://127.0.0.1:37720" target="_blank" rel="noreferrer">{text.local}<ExternalLink size={15} /></a>}
        <p className="guide-note">{topic.note}</p><footer className="guide-pager"><button className="secondary" disabled={index === 0} onClick={() => select(index - 1)}><ArrowLeft size={16} />{text.topics[Math.max(0, index - 1)].title}</button>
          {index < text.topics.length - 1 && <button className="primary" onClick={() => select(index + 1)}>{text.topics[index + 1].title}<ArrowRight size={16} /></button>}</footer>
      </article></main></div>;
}
