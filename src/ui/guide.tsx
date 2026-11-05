import { useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, BookOpen, Check, Copy, Download, ExternalLink } from "lucide-react";

const commands = {
  install: "git clone https://github.com/shibiao97/StarMem.git\ncd StarMem\nbun install --frozen-lockfile\nbun run build\nbun run start",
  mcp: '{\n  "mcpServers": {\n    "starmem": {\n      "command": "/ABSOLUTE/PATH/TO/StarMem/bin/starmem",\n      "args": ["mcp"]\n    }\n  }\n}',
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
        ["凭证用途", "管理员密码用于网页登录；初始化凭证只用于首次创建团队；设备密钥用于本机连接团队。模型密钥另在本机设置。"],
      ], note: "初始化凭证不正确：向部署人员索取部署令牌，不要填写管理员密码。没有账号：联系团队管理员。" },
      { title: "项目、仓库与成员", summary: "先确定项目范围，再登记仓库与成员。", steps: [
        ["创建项目", "在「项目」点击「新建项目」，填写名称和描述。一个业务项目可以同时关联前端、服务端和管理端仓库。"],
        ["登记仓库", "在项目目录运行下方命令，将得到的 origin 地址登记到「仓库 → 添加仓库」。支持 HTTPS 和 SSH 地址，无需填写本机目录。"],
        ["加入成员", "团队管理员先在「成员 → 账号」创建账号，再在当前项目点击「添加成员」。团队账号存在不代表已获得项目权限。"],
      ], code: commands.repo, note: "看不到项目：请管理员把你的账号加入该项目。管理员也需要项目成员关系才能读取项目记忆。" },
      { title: "安装本机与连接团队", summary: "团队后台保存共享摘要，本机服务负责个人记忆与模型调用。", steps: [
        ["准备运行环境", "需要 Git、Bun 1.3+、Node.js 20+，以及此私有仓库的读取权限。执行下方命令，保持终端中的本机服务运行。"],
        ["签发设备密钥", "在团队后台「设备密钥」点击「签发设备密钥」。每台电脑单独签发，立即复制保存，关闭后无法再次读取完整密钥。"],
        ["填写本机设置", "打开本机看板的「设置」，填写团队地址 https://agent.starai.chat 和设备密钥，再填写模型 API 地址、模型名称、接口类型及自己的模型密钥，点击「保存」。"],
      ], code: commands.install, note: "默认本机看板为 http://127.0.0.1:37720。模型密钥只保存在本机。接入团队和加入项目前的旧记忆不会自动上传。", local: true },
      { title: "接入 Agent 与 MCP", summary: "查询使用 MCP；自动生成记忆还需要本机服务、模型和 Hooks。", steps: [
        ["只读 MCP 配置", "下方是通用 stdio MCP 配置。把占位路径替换为实际 StarMem 目录的绝对路径，按客户端支持的格式添加。Bun 必须在客户端 PATH 中可用。MCP 应在目标项目目录运行，凭 Git origin 识别项目。"],
        ["Claude / Codex 采集文件", "仓库包含 .claude-plugin/plugin.json、.codex-plugin/plugin.json、plugin/hooks/ 和启动器。是否支持这些 Hooks 取决于客户端版本；安装前核对客户端的插件格式。不要同时启用 StarMem 与 Claude-Mem 的采集插件。"],
        ["接入后核验", "先确认 MCP 可列出 project_search、project_brief，再在已登记仓库中进行一次新会话。检查本机看板是否生成摘要、上传队列是否共享成功、团队后台能否查询。"],
      ], code: commands.mcp, note: "目前已通过的是事件契约与模拟流水线测试，真实 Claude / Codex 安装尚未验收。仅配置 MCP 不会自动采集会话；不要把示例当作已验证的一键安装命令。" },
      { title: "日常使用与撤回", summary: "先看本机状态，再看项目共享结果。", steps: [
        ["本机记忆", "在「本机私有」查看摘要，在「上传队列」查看等待判定、重试或共享结果。手工新增的记忆只在本机保存。"],
        ["项目查询", "在团队后台选择项目，再搜索「项目记忆」。打开记录可查看作者、仓库、相关文件及摘要。Agent 可通过只读 MCP 查询当前仓库的简报。"],
        ["撤回内容", "打开自己上传的记忆，点击「撤回」并确认；项目管理员也能删除项目内记忆。在线正文删除后不再参与查询，旧备份按保留期过期。"],
      ], note: "只有通过本机隐私预检与模型共享判定的新摘要才会上传。模型失败时等待重试，不会绕过判定。原始会话与工具输出不发送给团队服务器。" },
      { title: "常见问题", summary: "按现象找到下一步检查位置。", steps: [
        ["没有共享记忆", "检查当前 Git origin 是否已登记、账号是否加入项目、本机是否连接团队、模型是否配置。旧记忆和手工笔记不自动共享。"],
        ["设备密钥无效", "确认填写的是当前成员签发的设备密钥，检查设备是否被吊销或账号被停用。不要用模型密钥或初始化凭证代替。"],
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
        ["Separate credentials", "Passwords sign in to the website. The setup token initializes the team once. Device keys connect a local computer. Configure your model key separately on that computer."],
      ], note: "Incorrect setup token: ask the deployment administrator for the deployment token. Do not use your password. No account: contact your team administrator." },
      { title: "Projects & membership", summary: "Define the project boundary, then register repositories and members.", steps: [
        ["Create a project", "Open Projects → New project. One business project can contain frontend, backend and administration repositories."],
        ["Register origins", "Run the command below in your project. Add its Git origin under Repositories → Add repository. HTTPS and SSH origins are accepted; local folder paths are not needed."],
        ["Add members", "A team administrator creates accounts under Members → Account, then adds them to the selected project. An account alone does not grant project access."],
      ], code: commands.repo, note: "Missing project: ask an administrator to add you. Team administrators also need project membership to read project memories." },
      { title: "Local installation", summary: "The team server stores shared summaries. Local services handle private memories and model calls.", steps: [
        ["Prepare your computer", "Install Git, Bun 1.3+ and Node.js 20+. You need read access to this private repository. Run the commands below and keep the local service running."],
        ["Issue a device key", "Open Device keys → Issue device key. Issue one per computer. Copy the key immediately; the complete key cannot be retrieved after closing the dialog."],
        ["Connect local settings", "Open local Settings. Enter https://agent.starai.chat and your device key. Configure your model API URL, model name, API type and model key, then Save."],
      ], code: commands.install, note: "The default local dashboard is http://127.0.0.1:37720. Model keys stay local. Memories predating team connection or project membership are not uploaded.", local: true },
      { title: "Agents & MCP", summary: "MCP reads memories. Automatic collection also needs the local service, a model and Hooks.", steps: [
        ["Read-only MCP", "The example below is a generic stdio MCP configuration. Replace the placeholder with the absolute StarMem path and adapt it to your client. Bun must be on the client PATH. Run MCP in the target repository so Git origin can identify the project."],
        ["Claude / Codex collection", "The repository includes .claude-plugin/plugin.json, .codex-plugin/plugin.json and plugin/hooks/. Hook support depends on the client version. Check the client's plugin format before installing. Enable only one of StarMem or Claude-Mem collection."],
        ["Verify your connection", "Check that MCP exposes project_search and project_brief. Start a new session in a registered repository. Verify a local summary, successful sharing in the queue, then query it in the team dashboard."],
      ], code: commands.mcp, note: "Event contracts and simulated pipelines have passed tests. Real Claude / Codex installation remains unverified. MCP alone does not collect sessions; this example is not a verified one-command installer." },
      { title: "Daily use & retraction", summary: "Check local processing, then check the shared project result.", steps: [
        ["Local memories", "Browse Private memories and inspect the Upload queue for classification or retry states. Manually added notes stay local."],
        ["Project search", "Select a project and search Project memories. Open a record for its author, origin, related files and summary. Agents can read the current repository brief through MCP."],
        ["Retract a memory", "Open your shared memory and confirm Retract. Project administrators can also delete project memories. Online content stops appearing in search; older backups expire on their retention schedule."],
      ], note: "Only new summaries passing privacy checks and model classification are uploaded. Model failures retry rather than bypass classification. Raw sessions and tool outputs are not sent to the team server." },
      { title: "Troubleshooting", summary: "Start with the symptom and check the relevant configuration.", steps: [
        ["No shared memories", "Check the Git origin allowlist, project membership, device connection and local model configuration. Old memories and manual notes do not automatically share."],
        ["Invalid device key", "Use a device key issued for your account. Check revocation and account status. Do not substitute a model key or setup token."],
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
        {"local" in topic && <a className="secondary" href="http://127.0.0.1:37720" target="_blank" rel="noreferrer">{text.local}<ExternalLink size={15} /></a>}
        <p className="guide-note">{topic.note}</p><footer className="guide-pager"><button className="secondary" disabled={index === 0} onClick={() => select(index - 1)}><ArrowLeft size={16} />{text.topics[Math.max(0, index - 1)].title}</button>
          {index < text.topics.length - 1 && <button className="primary" onClick={() => select(index + 1)}>{text.topics[index + 1].title}<ArrowRight size={16} /></button>}</footer>
      </article></main></div>;
}
