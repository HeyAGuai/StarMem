import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import * as Icons from "lucide-react";
import { modules, stateCatalog, motion } from "./catalog";

type View = keyof typeof modules | "spec";
type Mode = "local" | "team";
type Scenario = typeof stateCatalog[number][0];
type Memory = { id: number; title: string; summary: string; file: string; type: string; evidence: string; time: string; state: string; stage?: string; scope?: "private" | "shared"; feedback?: string; replacement?: string; correction?: string; note?: string };
type Overlay = { kind: string; data?: any; step?: string };
const initialMemories: Memory[] = [
  { id: 1, title: "统一本地模型的提示缓存路由", summary: "按会话与模型隔离缓存，减少重复请求的输入成本。", file: "src/local/model.ts", type: "问题修复", evidence: "已验证", time: "10 分钟前", state: "有效" },
  { id: 2, title: "隐私判断仅针对当前批次", summary: "可脱敏的路径和元数据先清理，再进入共享判定。", file: "src/shared/privacy.ts", type: "决策", evidence: "原始需求", time: "28 分钟前", state: "有效" },
  { id: 3, title: "项目记忆默认使用中文生成", summary: "保留代码标识符，观察与分类结果优先输出中文。", file: "src/local/observer.ts", type: "功能", evidence: "已验证", time: "1 小时前", state: "有效" },
  { id: 4, title: "记忆生命周期与来源追溯", summary: "记录有效性、适用阶段和关联来源，便于后续复核。", file: "src/local/store.ts", type: "发现", evidence: "未说明", time: "2 小时前", state: "待复核" },
  { id: 5, title: "Git 仓库接入采用只读权限", summary: "关联仓库纳入同一个项目，统一检索团队共享记忆。", file: "src/integrations/git.ts", type: "决策", evidence: "方案建议", time: "昨天", state: "有效" },
];
const privateMemories = initialMemories.map((m, i) => ({ ...m, title: ["StarMem 本机开发上下文", "提示缓存命中率的排查记录", "个人工作约定：默认使用中文", "本机模型连接的排查备忘", "尚未共享的项目实现草稿"][i], summary: ["当前分支 main，继续完善本地记忆检索与列表布局。", "记录请求格式与提示前缀检查过程，供后续排查。", "说明与生成内容优先使用中文，代码标识符保持原样。", "已检查连接状态与请求格式，继续观察运行结果。", "记录实现思路与待验证假设，留在本机整理。"][i] }));
const projectsSeed = [{ name: "StarMem", repos: 2, members: 6, memories: 96, role: "项目管理员", initial: "S" }, { name: "QuickSika", repos: 4, members: 8, memories: 218, role: "成员", initial: "Q" }, { name: "SLP", repos: 1, members: 3, memories: 24, role: "成员", initial: "L" }];
const AppContext = createContext<any>(null);
const useApp = () => useContext(AppContext);
const delay = (ms = 900) => new Promise(resolve => setTimeout(resolve, ms));
function useProjectData<T,>(project: string, seed: T[]) {
  const [records, setRecords] = useState<Record<string, T[]>>({ StarMem: seed });
  const rows = records[project] || [];
  const update = (value: T[] | ((previous: T[]) => T[])) => setRecords(previous => ({
    ...previous, [project]: typeof value === "function" ? value(previous[project] || []) : value,
  }));
  return [rows, update] as const;
}
function Icon({ name, size = 17, ...rest }: { name: string; size?: number; [key: string]: any }) {
  const Component = (Icons as any)[name] || Icons.Circle;
  return <Component size={size} strokeWidth={1.6} {...rest} />;
}
function Brand({ subtitle }: { subtitle: string }) {
  return <div className="brand"><svg viewBox="0 0 36 36" aria-hidden="true"><path fill="currentColor" d="M18 2 34 11 18 20 2 11Z" /><path fill="var(--text)" d="m2 18 7-4 9 5 9-5 7 4-16 9Z" /><path fill="currentColor" d="m2 25 7-4 9 5 9-5 7 4-16 9Z" /></svg><div><div className="brand-name">StarMem</div><small>星记 · {subtitle}</small></div></div>;
}
function Button({ children, icon, primary, danger, small, busy, className = "", ...rest }: any) {
  const ref = useRef<HTMLButtonElement>(null);
  const width = busy ? ref.current?.getBoundingClientRect().width : undefined;
  return <button ref={ref} aria-busy={busy || undefined} style={width ? { width } : undefined} className={`button ${primary ? "primary" : ""} ${danger ? "danger" : ""} ${small ? "small" : ""} ${className}`} {...rest} disabled={busy || rest.disabled}>
    {busy ? <Icon name="LoaderCircle" className="spinner" size={15} /> : icon ? <Icon name={icon} size={15} /> : null}{children}
  </button>;
}
function IB({ label, icon, danger, className = "", ...rest }: any) {
  return <button type="button" title={label} aria-label={label} className={`icon-button ${danger ? "danger" : ""} ${className}`} {...rest}><Icon name={icon} /></button>;
}
function Badge({ children, tone = "" }: any) { return <span className={`badge ${tone}`}>{children}</span>; }
function Modal({ title, children, footer, close, drawer, wide, busy = false }: any) {
  const ref = useRef<HTMLDialogElement>(null);
  const dismiss = () => { if (!busy) close(); };
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => { if (el.open) el.close(); };
  }, []);
  return <dialog ref={ref} aria-label={title} className={`${drawer ? "drawer" : ""} ${wide ? "wide" : ""}`} onCancel={e => { e.preventDefault(); dismiss(); }} onClick={e => { if (e.target === ref.current) dismiss(); }}>
    <div className="modal-inner"><header className="modal-header"><h2>{title}</h2><IB label="关闭" icon="X" onClick={dismiss} disabled={busy} /></header><div className="modal-body">{children}</div>{footer && <footer className="modal-footer">{footer}</footer>}</div>
  </dialog>;
}
type Option = string | { label: string; value: string; icon?: string; description?: string };
function Select({ value, options, onChange, label, searchable, icon, className = "", disabled = false, compact = false }: { value: string; options: Option[]; onChange: (v: string) => void; label: string; searchable?: boolean; icon?: string; className?: string; disabled?: boolean; compact?: boolean }) {
  const [open, setOpen] = useState(false), [query, setQuery] = useState("");
  const ref = useRef<HTMLButtonElement>(null), popup = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState({ left: 0, top: 0, width: 200 });
  const opts = options.map(o => typeof o === "string" ? { label: o, value: o } : o);
  const shown = opts.filter(o => o.label.toLowerCase().includes(query.toLowerCase()));
  const selected = opts.find(o => o.value === value);
  useEffect(() => {
    if (!open) return;
    popup.current?.showPopover();
    const place = () => {
      const r = ref.current!.getBoundingClientRect(), height = popup.current?.getBoundingClientRect().height || 0;
      const width = Math.min(innerWidth - 24, Math.max(r.width, searchable ? 288 : 180));
      setRect({ left: Math.max(12, Math.min(r.left, innerWidth - width - 12)), top: r.bottom + height + 18 > innerHeight ? Math.max(12, r.top - height - 6) : r.bottom + 6, width });
    };
    place();
    const hide = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !popup.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); ref.current?.focus(); }
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
        e.preventDefault();
        const all = Array.from(popup.current?.querySelectorAll<HTMLButtonElement>("[role=option]") || []);
        let index = all.indexOf(document.activeElement as HTMLButtonElement);
        index = e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : (index + (e.key === "ArrowUp" ? -1 : 1) + all.length) % all.length;
        all[index]?.focus();
      }
      if (e.key === "Tab") setOpen(false);
    };
    document.addEventListener("mousedown", hide); document.addEventListener("keydown", key);
    window.addEventListener("resize", place); document.addEventListener("scroll", place, true);
    popup.current?.querySelector<HTMLInputElement>("input")?.focus();
    return () => { document.removeEventListener("mousedown", hide); document.removeEventListener("keydown", key); window.removeEventListener("resize", place); document.removeEventListener("scroll", place, true); };
  }, [open]);
  const toggle = () => {
    const r = ref.current!.getBoundingClientRect();
    setRect({ left: Math.max(12, Math.min(r.left, innerWidth - Math.max(r.width, searchable ? 288 : 180) - 12)), top: r.bottom + 6, width: Math.max(r.width, searchable ? 288 : 180) });
    setQuery(""); setOpen(v => !v);
  };
  return <><button ref={ref} type="button" className={`${compact ? "icon-button" : "filter-button"} ${className}`} onClick={toggle} aria-label={label} title={label} aria-haspopup="listbox" aria-expanded={open} disabled={disabled}>
    {compact ? <Icon name="MoreHorizontal" size={17} /> : <>{icon && <Icon name={icon} size={15} />}<span className="clip">{selected?.label || value || label}</span><Icon name="ChevronDown" size={14} /></>}
  </button>{open && <div ref={popup} popover="manual" className="popup" style={rect} role="listbox" aria-label={label} onClick={e => e.stopPropagation()}>
    {searchable && <div className="search-box"><Icon name="Search" size={15} /><input aria-label={`搜索${label}`} value={query} onChange={e => setQuery(e.target.value)} placeholder={`搜索${label}…`} /></div>}
    {shown.map(o => <button key={o.value} type="button" role="option" aria-selected={o.value === value} onClick={() => { onChange(o.value); setOpen(false); ref.current?.focus(); }}>
      {o.icon && <Icon name={o.icon} />}<span className="grow">{o.label}{"description" in o && <small>{o.description}</small>}</span>{o.value === value && <Icon name="Check" size={15} />}
    </button>)}{!shown.length && <div className="popup-title">没有匹配的选项</div>}
  </div>}</>;
}
function Field({ name, label, type = "text", required, hint, value, onChange, options, placeholder, error, minLength, maxLength, disabled = false }: any) {
  const [show, setShow] = useState(false);
  const id = `field-${name}`;
  return <div className="field"><label htmlFor={id}>{label}{required && <span className="dim"> *</span>}</label>
    {options ? <><Select value={value || ""} options={options} label={label} onChange={v => onChange(v)} searchable={options.length > 7} disabled={disabled} /><input name={name} value={value || ""} type="hidden" /></>
      : type === "textarea" ? <textarea id={id} name={name} className="control" value={value} onChange={e => onChange?.(e.target.value)} required={required} maxLength={maxLength} placeholder={placeholder} aria-invalid={!!error} disabled={disabled} />
      : <div className={type === "password" ? "password" : ""}><input id={id} name={name} type={type === "password" && show ? "text" : type} className="control" value={value} onChange={e => onChange?.(e.target.value)} onInput={type === "date" ? e => onChange?.(e.currentTarget.value) : undefined} required={required} minLength={minLength} maxLength={maxLength} placeholder={placeholder} aria-invalid={!!error} autoComplete={type === "password" ? "new-password" : "off"} disabled={disabled} />{type === "password" && <IB label={show ? "隐藏密码" : "显示密码"} icon={show ? "EyeOff" : "Eye"} onClick={() => setShow(!show)} disabled={disabled} />}</div>}
    {hint && <div className="hint">{hint}</div>}{error && <div className="field-error">{error}</div>}
  </div>;
}
function Tabs({ items, active, onChange, count }: any) {
  return <div className="tabs" role="tablist" onKeyDown={e => {
    const index = items.findIndex((x: any) => (typeof x === "string" ? x : x.value) === active);
    const next = e.key === "ArrowRight" ? (index + 1) % items.length : e.key === "ArrowLeft" ? (index + items.length - 1) % items.length : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : -1;
    if (next >= 0) { e.preventDefault(); onChange(typeof items[next] === "string" ? items[next] : items[next].value); e.currentTarget.querySelectorAll<HTMLButtonElement>("button")[next]?.focus(); }
  }}>{items.map((x: any) => { const value = typeof x === "string" ? x : x.value; return <button key={value} type="button" role="tab" aria-selected={active === value} tabIndex={active === value ? 0 : -1} onClick={() => onChange(value)}>{typeof x === "string" ? x : x.label}</button>; })}{count && <span className="tab-count">{count}</span>}</div>;
}
function Search({ value, onChange, placeholder = "搜索标题、内容或来源" }: any) {
  return <div className="search-box"><Icon name="Search" size={16} /><input type="search" aria-label={placeholder} placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)} />{value && <IB label="清空搜索" icon="X" onClick={() => onChange("")} />}</div>;
}
function Skeleton({ long = false }: any) {
  return <div aria-busy="true" role="status" aria-label="正在加载数据"><div className="load-status"><Icon name="LoaderCircle" className="spinner" size={15} />{long ? "请求耗时较长，请稍候" : "正在加载…"}</div>{[0, 1, 2, 3, 4].map(i => <div key={i} className="skeleton-row"><div className="skeleton-lines"><div className="skeleton" style={{ width: `${62 + i * 3}%` }} /><div className="skeleton" style={{ width: `${83 - i * 5}%`, height: 9 }} /><div className="skeleton" style={{ width: "35%", height: 8 }} /></div><div className="skeleton" /><div className="skeleton" /><div className="skeleton" /></div>)}</div>;
}
function Empty({ icon = "Inbox", title, message, children }: any) {
  return <div className="empty-state"><div className="empty-icon"><Icon name={icon} size={34} /></div><h2>{title}</h2><p>{message}</p><div className="actions">{children}</div></div>;
}
function StateBoundary({ children }: any) {
  const a = useApp();
  const retry = () => a.refresh();
  if (a.pending || a.scenario === "loading" || a.scenario === "slow") return <><Skeleton long={a.scenario === "slow"} />{a.scenario === "slow" && <div className="actions"><Button icon="RefreshCw" onClick={retry}>重新加载</Button><Button onClick={() => a.setScenario("ready")}>取消等待</Button></div>}</>;
  if (a.scenario === "error") return <Empty icon="CircleAlert" title="数据加载失败" message="服务器暂时无法响应，已保留搜索条件。"><Button primary icon="RefreshCw" onClick={retry}>重试</Button></Empty>;
  if (a.scenario === "offline") return <Empty icon="WifiOff" title="连接已断开" message={a.mode === "local" ? "本机私有记忆不受影响，团队数据暂时不可用。" : "检查网络连接后重试，当前页面不会清空已输入的内容。"}><Button primary icon="RefreshCw" onClick={retry}>重新连接</Button>{a.mode === "local" && <Button onClick={() => { a.setScenario("ready"); a.go("private"); }}>查看私有记忆</Button>}</Empty>;
  if (a.scenario === "forbidden") return <Empty icon="ShieldAlert" title="没有访问权限" message="当前账号不属于此项目，或已失去项目权限。"><Button primary onClick={() => { a.setScenario("ready"); a.go(a.mode === "local" ? "private" : "projects"); }}>返回可访问页面</Button></Empty>;
  if (a.scenario === "expired") return <Empty icon="LogIn" title="登录已过期" message="重新登录后继续查看账号对应项目的共享记忆。"><Button primary icon="LogIn" onClick={() => a.open({ kind: "login" })}>重新登录</Button>{a.mode === "local" && <Button onClick={() => { a.logout(); }}>回到私有记忆</Button>}</Empty>;
  if (a.scenario === "empty") return <Empty title={a.view === "shared" ? "项目还没有共享记忆" : "这里还没有记录"} message={a.view === "private" ? "添加一条私有记忆，或等待本机采集完成。" : "完成对应配置后，数据将显示在这里。"}>{a.primaryAction && <Button primary icon="Plus" onClick={a.primaryAction}>{a.primaryLabel}</Button>}<Button onClick={() => a.setScenario("ready")}>返回列表</Button></Empty>;
  return children;
}
function Pagination({ page, onChange, total, size, onSize }: any) {
  const pages = Math.max(1, Math.ceil(total / size));
  return <div className="pagination"><span>显示 {total ? (page - 1) * size + 1 : 0}–{Math.min(page * size, total)} 条，共 {total} 条</span><span className="grow" /><Select label="每页条数" value={String(size)} options={[2, 5, 20].map(n => ({ value: String(n), label: `每页 ${n} 条` }))} onChange={v => { onSize(Number(v)); onChange(1); }} /><span>{page} / {pages}</span><IB label="上一页" icon="ChevronLeft" disabled={page === 1} onClick={() => onChange(page - 1)} /><IB label="下一页" icon="ChevronRight" disabled={page >= pages} onClick={() => onChange(page + 1)} /></div>;
}
function Memories() {
  const a = useApp(), local = a.view === "private";
  const [tab, setTab] = useState("全部"), [type, setType] = useState("全部类型"), [status, setStatus] = useState("全部状态"), [sort, setSort] = useState("最近更新"), [page, setPage] = useState(1), [size, setSize] = useState(5);
  const data: Memory[] = local ? a.privateData : a.sharedData;
  let rows = data.filter(m => (!a.filterQuery || (m.title + m.summary + m.file).toLowerCase().includes(a.filterQuery.toLowerCase())) && (type === "全部类型" || m.type === type) && (status === "全部状态" || m.state === status) && (tab !== "待复核" || m.state === "待复核") && (tab !== "我贡献的" || m.id % 2));
  if (sort === "最早创建") rows = [...rows].reverse();
  const count = rows.length;
  useEffect(() => setPage(1), [a.filterQuery]);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(count / size)));
  rows = rows.slice((currentPage - 1) * size, currentPage * size);
  const change = (setter: any, value: string) => { setter(value); setPage(1); a.transition(); };
  return <><Tabs items={local ? ["全部", "待复核"] : ["全部", "最近更新", "我贡献的", "待复核"]} active={tab} onChange={(v: string) => change(setTab, v)} count={`${count} 条记忆`} />
    <div className="toolbar"><Search value={a.query} onChange={a.setQuery} /><div className="grow" /><Select label="记忆类型" value={type} options={["全部类型", "问题修复", "决策", "功能", "发现"]} onChange={v => change(setType, v)} /><Select label="记忆状态" value={status} options={["全部状态", "有效", "待复核", "已替代"]} onChange={v => change(setStatus, v)} /><Select label="排序" icon="ArrowDownWideNarrow" value={sort} options={["最近更新", "最早创建"]} onChange={v => change(setSort, v)} /></div>
    <StateBoundary>{rows.length ? <><div className="table-scroll"><table className="memory-table"><thead><tr><th>记忆内容</th><th>{local ? "保存位置" : "共享范围"}</th><th className="evidence-col">依据</th><th>更新时间</th><th /></tr></thead><tbody>{rows.map(m => <tr key={m.id}><td className="summary-col"><button className="memory-title" onClick={() => a.open({ kind: "detail", data: m })}>{m.title}</button><p className="memory-summary">{m.summary}</p><div className="memory-source"><Icon name="GitBranch" size={12} /><span className="mono">{m.file}</span><span>· main</span><span>· {m.type}</span></div></td><td className="scope-col"><Badge tone={local ? "" : "cyan"}>{local ? "本机私有" : "团队共享"}</Badge></td><td className="evidence-col"><span className="row muted"><Icon name="ShieldCheck" size={13} />{m.evidence}</span></td><td className="date-col">{m.time}</td><td className="row-action-col"><Select compact label={`${m.title}操作`} value="" options={["查看详情", "活动时间线", "演进关系", ...(local || a.canManage ? ["修改复核"] : []), ...(!local && a.canManage ? ["撤回共享"] : [])]} onChange={v => a.open({ kind: v === "撤回共享" ? "retract" : v === "修改复核" ? "review" : "detail", data: m, step: v })} /></td></tr>)}</tbody></table></div><Pagination page={currentPage} size={size} onSize={setSize} onChange={(n: number) => { setPage(n); a.transition(); }} total={count} /></> : <Empty icon="SearchX" title={data.length ? "没有找到匹配记忆" : "这里还没有记忆"} message={data.length ? "尝试减少关键词或清除筛选条件。" : "添加私有记忆，或等待此项目同步共享内容。"}><Button icon="X" onClick={() => { a.setQuery(""); setType("全部类型"); setStatus("全部状态"); setTab("全部"); }}>清除筛选</Button>{local && <Button primary onClick={a.primaryAction}>添加私有记忆</Button>}</Empty>}</StateBoundary>
  </>;
}
function Queue() {
  const a = useApp(), [tab, setTab] = useState("全部"), [processing, setProcessing] = useState(false), [progress, setProgress] = useState(0), [done, setDone] = useState(false), [error, setError] = useState("");
  const [rows, setRows] = useState([{ id: 1, title: "统一本地模型提示缓存路由", state: "等待分类", note: "等待下一轮处理" }, { id: 2, title: "项目记忆默认使用中文生成", state: "已通过判定", note: "等待上传" }, { id: 3, title: "Git 仓库关联规则", state: "等待重试", note: "模型服务暂不可用" }, { id: 4, title: "本机工作目录的排查记录", state: "仅本机保留", note: "不进入本轮共享" }]);
  useEffect(() => {
    if (!processing) return;
    const id = setInterval(() => setProgress(p => Math.min(100, p + 20)), 400);
    return () => clearInterval(id);
  }, [processing]);
  useEffect(() => {
    if (progress !== 100) return;
    if (a.consumeMutationFailure()) { setProcessing(false); setError("本轮处理失败，原记录已保留。检查连接后重新处理。"); return; }
    const eligible = rows.filter(r => ["等待分类", "已通过判定"].includes(r.state)).length;
    setProcessing(false); setDone(true); setRows(r => r.map(x => ["等待分类", "已通过判定"].includes(x.state) ? { ...x, state: "已上传", note: "已同步到 StarMem" } : x)); a.toast(`处理完成：${eligible} 条已同步，未上传条目保留`);
  }, [progress]);
  a.processQueue.current = () => { if (!processing) { setProgress(0); setDone(false); setError(""); setProcessing(true); } };
  useEffect(() => { a.setQueueBusy(processing); return () => a.setQueueBusy(false); }, [processing]);
  return <><Tabs items={["全部", "等待分类", "已通过判定", "等待重试", "仅本机保留"]} active={tab} onChange={(v: string) => { setTab(v); a.transition(); }} />
    {processing && <div className="stack" style={{ marginBottom: 24 }} role="status"><div className="row between"><span className="row"><Icon name="LoaderCircle" className="spinner" />{progress < 40 ? "正在分类记忆" : progress < 80 ? "正在同步团队" : "正在更新本机状态"}</span><span className="dim">{progress}%</span></div><div className="progress-track" role="progressbar" aria-label="队列处理进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: `${progress}%` }} /></div></div>}
    {error && <div className="error-banner" role="alert">{error}<Button small icon="RefreshCw" onClick={() => a.processQueue.current()}>重试处理</Button></div>}
    {done && <div className="info-band"><Icon name="CircleCheck" /><span>本轮处理完成，失败条目保留在队列中，可单独重试。</span><span className="grow" /><IB label="关闭处理结果" icon="X" onClick={() => setDone(false)} /></div>}
    <StateBoundary><div className="table-scroll"><table><thead><tr><th>记忆</th><th>处理状态</th><th>说明</th><th>操作</th></tr></thead><tbody>{rows.filter(r => tab === "全部" || r.state === tab).map(r => <tr key={r.id}><td><button className="memory-title" onClick={() => a.open({ kind: "detail", data: { ...initialMemories[r.id - 1], title: r.title, scope: r.state === "已上传" ? "shared" : "private" }, step: "活动时间线" })}>{r.title}</button></td><td><Badge tone={r.state === "等待重试" ? "amber" : r.state === "已上传" ? "cyan" : ""}>{r.state}</Badge></td><td className="muted">{r.note}</td><td>{r.state === "等待重试" ? <Button small icon="RefreshCw" disabled={processing} onClick={() => a.open({ kind: "retry", data: r, onSuccess: () => setRows(rows.map(x => x.id === r.id ? { ...x, state: "等待分类", note: "已重新排队" } : x)) })}>重试</Button> : <IB label="查看处理记录" icon="ArrowUpRight" onClick={() => a.open({ kind: "detail", data: { ...initialMemories[r.id - 1], title: r.title, scope: r.state === "已上传" ? "shared" : "private" }, step: "活动时间线" })} />}</td></tr>)}</tbody></table></div>{!rows.some(r => tab === "全部" || r.state === tab) && <Empty title="当前状态没有记录" message="可切换其他处理状态。" />}</StateBoundary>
  </>;
}
function DataTable({ headers, rows }: any) {
  if (!rows.length) return <Empty icon="SearchX" title="没有符合条件的记录" message="调整搜索条件，或通过页面右上角添加记录。" />;
  return <div className="table-scroll"><table><thead><tr>{headers.map((h: string) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r: any[], i: number) => <tr key={i}>{r.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>;
}
function WorkState({ item }: any) {
  const a = useApp(), [busy, setBusy] = useState(false), [error, setError] = useState(""), [selection, setSelection] = useState(item.state);
  const change = async (state = selection) => {
    setSelection(state);
    setBusy(true); setError(""); await delay();
    setBusy(false);
    if (a.consumeMutationFailure()) { setError("更新失败，请重试"); return; }
    a.setWorkItems((rows: any[]) => rows.map(w => w.id === item.id ? { ...w, state } : w));
    a.toast("状态已更新");
  };
  return <div className="stack">{a.canManage ? <div className="row"><Select label={`修改${item.title}状态`} value={error || busy ? selection : item.state} options={["待处理", "进行中", "已完成"]} disabled={busy} onChange={change} />{busy && <Icon name="LoaderCircle" className="spinner" />}</div> : <Badge>{item.state}</Badge>}{error && <div role="alert" className="field-error">{error}<Button small icon="RefreshCw" onClick={() => void change()}>重试</Button></div>}</div>;
}
function Management() {
  const a = useApp(), [filter, setFilter] = useState("全部"), [sub, setSub] = useState("项目成员");
  const filtered = (value: string) => !a.filterQuery || value.toLowerCase().includes(a.filterQuery.toLowerCase());
  const action = (kind: string, data: any, label: string, icon = "Pencil") => <IB label={label} icon={icon} onClick={() => a.open({ kind, data })} />;
  const filterOptions: Record<string, string[]> = { projects: ["全部", "项目管理员", "成员"], repositories: ["全部", "已配置", "未配置"], members: sub === "团队账号" ? ["全部", "正常", "已停用"] : ["全部", "项目管理员", "成员"], conflicts: ["全部", "待复核", "已解决"], work: ["全部", "任务", "风险"], integrations: ["全部", "只读可用", "未配置"], devices: ["全部", "有效", "已撤销"], audit: ["全部", "更新复核信息", "添加仓库", "同步共享记忆", "创建设备"] };
  const match = (value: string) => filter === "全部" || value === filter;
  let body: React.ReactNode;
  if (a.view === "projects") body = <DataTable headers={["项目", "共享记忆", "仓库", "成员", "我的角色", ""]} rows={a.projects.filter((p: any) => filtered(p.name) && match(p.role)).map((p: any) => [<div className="row"><span className="avatar project">{p.initial}</span><div className="table-name">{p.name}<small>{p.name === "StarMem" ? "团队项目记忆" : "项目工作空间"}</small></div></div>, p.memories, p.repos, p.members, <Badge tone={p.role === "项目管理员" ? "purple" : ""}>{p.role}</Badge>, <IB label={`进入${p.name}`} icon="ArrowRight" onClick={() => a.selectProject(p.name)} />])} />;
  else if (a.view === "repositories") body = <DataTable headers={["仓库", "项目", "代理", "操作"]} rows={a.repositories.filter((r: any) => filtered(r.repo) && match(r.proxy ? "已配置" : "未配置")).map((r: any) => [<span className="row mono"><Icon name="GitBranch" />{r.repo}</span>, a.project, <Badge tone={r.proxy ? "cyan" : ""}>{r.proxy ? "已配置" : "未配置"}</Badge>, a.canManage && <div className="table-action">{action("repoProxy", r, "配置仓库代理")}{action("removeRepo", r, "移除仓库", "Trash2")}</div>])} />;
  else if (a.view === "members") {
    body = sub === "团队账号" ? <DataTable headers={["姓名", "邮箱", "团队角色", "状态", "操作"]} rows={a.members.filter((m: any) => filtered(m.name + m.email) && match(m.disabled ? "已停用" : "正常")).map((m: any) => [m.name, m.email, m.role, <Badge tone={m.disabled ? "" : "cyan"}>{m.disabled ? "已停用" : "正常"}</Badge>, m.name !== "shibiao" && a.role === "管理员" && <Button small onClick={() => a.open({ kind: m.disabled ? "enableAccount" : "disableAccount", data: m })}>{m.disabled ? "启用" : "停用"}</Button>])} /> : <DataTable headers={["成员", "邮箱", "项目角色", "加入时间", "操作"]} rows={a.members.filter((m: any) => !m.removed && filtered(m.name + m.email) && match(m.role === "管理员" ? "项目管理员" : m.role)).map((m: any) => [<div className="row"><span className="avatar">{m.name.slice(0, 1).toUpperCase()}</span>{m.name}</div>, m.email, m.role === "管理员" ? "项目管理员" : m.role, "2026年11月6日", m.name !== "shibiao" && a.canManage && action("removeMember", m, "移除成员", "UserMinus")])} />;
  } else if (a.view === "conflicts") body = <DataTable headers={["状态", "冲突记忆", "冲突原因", "发现时间", "操作"]} rows={a.conflicts.filter((c: any) => (filter === "全部" || c.state === filter) && filtered(c.title)).map((c: any) => [<Badge tone={c.state === "待复核" ? "amber" : "cyan"}>{c.state}</Badge>, <button className="memory-title" onClick={() => a.open({ kind: "conflict", data: c })}>{c.title}<small className="muted">两条关联记忆存在不同表述</small></button>, "共享判定范围不一致", "20 分钟前", <Button small icon="Columns2" onClick={() => a.open({ kind: "conflict", data: c })}>对照复核</Button>])} />;
  else if (a.view === "work") body = <DataTable headers={["类型", "标题", "状态", "优先级", "负责人", "截止日期", ""]} rows={a.workItems.filter((w: any) => (filter === "全部" || w.kind === filter) && filtered(w.title)).map((w: any) => [<Badge tone={w.kind === "风险" ? "amber" : "purple"}>{w.kind}</Badge>, <button className="memory-title" onClick={() => a.open({ kind: "workDetail", data: w })}>{w.title}</button>, <WorkState item={w} />, <Badge tone={w.priority === "高" ? "amber" : ""}>{w.priority}</Badge>, w.owner || "未分配", w.due || "未设置", a.canManage && action("removeWork", w, "删除任务或风险", "Trash2")])} />;
  else if (a.view === "integrations") body = <DataTable headers={["仓库", "平台", "连接状态", "操作"]} rows={a.repositories.filter((r: any) => filtered(r.repo) && match("只读可用")).map((r: any) => [<span className="mono">{r.repo}</span>, "GitHub", <Badge tone="cyan">只读可用</Badge>, <div className="actions"><Button small icon="GitCommitHorizontal" onClick={() => a.open({ kind: "commit", data: r })}>查询提交来源</Button><IB label="查看仓库来源" icon="ArrowUpRight" onClick={() => a.open({ kind: "source", data: r })} /></div>])} />;
  else if (a.view === "devices") body = <DataTable headers={["设备", "所属账号", "密钥", "状态", "创建时间", "操作"]} rows={a.devices.filter((d: any) => filtered(d.name) && match(d.revoked ? "已撤销" : "有效")).map((d: any) => [<span className="row"><Icon name="Laptop" />{d.name}</span>, "shibiao", <span className="mono">****{d.suffix}</span>, <Badge tone={d.revoked ? "" : "cyan"}>{d.revoked ? "已撤销" : "有效"}</Badge>, "2026年11月6日", !d.revoked && action("revokeDevice", d, "撤销设备密钥", "Trash2")])} />;
  else body = <DataTable headers={["操作", "执行人", "目标", "原因", "时间", ""]} rows={["更新复核信息", "添加仓库", "同步共享记忆", "创建设备"].filter(s => (filter === "全部" || s === filter) && filtered(s)).map((s, i) => [s, "shibiao", <span className="mono">{["memory-demo-01", "repo-demo-02", "memory-demo-03", "device-demo-04"][i]}</span>, "用户操作", "今天 16:30", action("auditDetail", { title: s, id: i }, "查看审计详情", "ArrowUpRight")])} />;
  return <>{a.view === "members" && <Tabs items={a.role === "管理员" ? ["项目成员", "团队账号"] : ["项目成员"]} active={sub} onChange={(v: string) => { setSub(v); setFilter("全部"); a.transition(); }} />}
    <div className="toolbar"><Search value={a.query} onChange={a.setQuery} placeholder="搜索当前列表" /><div className="grow" />{filterOptions[a.view] && <Select label="列表筛选" value={filter} options={filterOptions[a.view]} onChange={v => { setFilter(v); a.transition(); }} />}{a.view === "members" && sub === "团队账号" && a.role === "管理员" && <Button icon="UserPlus" onClick={() => a.open({ kind: "account" })}>创建账号</Button>}</div>
    <StateBoundary>{body}</StateBoundary>
  </>;
}
function Settings() {
  const a = useApp(), local = a.view === "localSettings";
  const [source, setSource] = useState(a.savedSettings.source || "自动读取"), [tab, setTab] = useState(local ? "连接与模型" : "基本信息"), [values, setValues] = useState<any>({ team: "https://team.example.com", base: "https://api.example.com/v1", model: "configured-model", protocol: "Responses", reasoning: "中", key: "", device: "", name: a.project, description: "团队项目记忆与协作空间", policy: "优先共享项目事实、已验证修复与可追溯决策。可脱敏元数据先清理，再进入共享判定。", ...a.savedSettings });
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const update = (key: string) => (value: string) => { setValues({ ...values, [key]: value }); a.setDirty(true); };
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError("");
    await delay();
    if (a.consumeMutationFailure()) { setError("保存失败，输入内容已保留，请重试。"); setBusy(false); return; }
    a.setSavedSettings({ ...values, key: "", device: "", source }); a.setDirty(false); setBusy(false); a.toast("设置已保存");
  };
  return <><Tabs items={local ? ["连接与模型", "用量与缓存"] : ["基本信息", "共享规则"]} active={tab === "连接与模型" && !local ? "基本信息" : tab} onChange={setTab} />
    {local && tab === "用量与缓存" ? <Usage /> : <StateBoundary><div className="panel-enter" key={`${local ? "local" : "team"}-${tab}`}><div className="settings-layout"><form onSubmit={save} className="stack">
      {local ? <><section className="form-section"><div className="section-heading"><h2>团队连接</h2><Badge tone={a.loggedIn ? "cyan" : ""}>{a.loggedIn ? "已登录" : "未登录"}</Badge></div><Field name="team-server" label="团队服务器" type="url" value={values.team} onChange={update("team")} required /><div className="row"><span className="muted grow">{a.loggedIn ? "当前账号：shibiao" : "本机私有记忆无需登录即可使用"}</span><Button icon={a.loggedIn ? "LogOut" : "LogIn"} onClick={() => a.loggedIn ? a.open({ kind: "logout" }) : a.open({ kind: "login" })} type="button">{a.loggedIn ? "退出账号" : "登录团队"}</Button></div></section>
        <section className="form-section"><div className="section-heading"><h2>本机模型</h2><Badge tone="cyan">已连接</Badge></div><div className="model-source">{["自动读取", "自定义 API"].map(s => <button key={s} type="button" className={source === s ? "active" : ""} onClick={() => { setSource(s); a.setDirty(true); }}>{s}</button>)}</div>{source === "自动读取" ? <div className="info-band"><Icon name="Laptop" /><span>使用本机已有模型连接配置。凭证仅在本机读取与使用。</span></div> : <div className="stack panel-enter"><Field name="model-base" label="API 地址" type="url" required value={values.base} onChange={update("base")} /><div className="field-grid"><Field name="model-name" label="模型名称" required value={values.model} onChange={update("model")} /><Field name="protocol" label="接口协议" value={values.protocol} options={["Chat Completions", "Responses"]} onChange={update("protocol")} /></div><div className="field-grid"><Field name="model-key" label="API 密钥" type="password" placeholder="留空保留原配置" value={values.key} onChange={update("key")} /><Field name="reasoning" label="推理强度" value={values.reasoning} options={["无", "低", "中", "高"]} onChange={update("reasoning")} /></div></div>}</section>
        <section className="form-section"><h2>显示与偏好</h2><Field name="locale" label="界面语言" value={a.locale} options={["简体中文", "English"]} onChange={(v: string) => { a.setLocale(v); a.toast("语言偏好已更新；此审阅稿展示中文业务内容"); }} /></section></>
        : <section className="form-section">{tab === "共享规则" ? <><div className="section-heading"><h2>共享规则</h2><Badge>版本 3</Badge></div><Field name="policy" label="项目共享规则" type="textarea" value={values.policy} maxLength={4000} onChange={update("policy")} hint="项目规则用于共享判定；未说明依据与阶段不等于禁止共享。" /></> : <><h2>项目信息</h2><Field name="project-name" label="项目名称" required value={values.name} maxLength={100} onChange={update("name")} /><Field name="description" label="项目描述" type="textarea" maxLength={1000} value={values.description} onChange={update("description")} /></>}</section>}
      {error && <div className="error-banner" role="alert"><Icon name="CircleAlert" size={16} />{error}</div>}
      <div className="form-actions"><Button primary icon="Check" busy={busy} type="submit" disabled={!a.canManage && !local}>{busy ? "保存中…" : "保存设置"}</Button>{a.dirty && <span className="dim">有未保存的更改</span>}</div>
    </form><aside className="settings-aside"><h3>{local ? "本地工作台" : "项目管理权限"}</h3><p>{local ? "私有记忆、本机模型配置与用量仅属于当前设备。" : "只有项目管理员能够更新项目名称、描述与共享规则。"}</p><p>保存失败时保留输入；离开前确认未保存的更改。</p></aside></div></div></StateBoundary>}
  </>;
}
function Usage() {
  const a = useApp(), [period, setPeriod] = useState("最近 7 天"), [source, setSource] = useState("全部请求"), [missing, setMissing] = useState(false);
  const requests = [{ type: "摘要生成", input: 16420, cached: 12300, output: 2080, date: "2026-11-06", time: "今天 16:40" }, { type: "共享判定", input: 8260, cached: 5940, output: 1040, date: "2026-11-06", time: "今天 16:42" }, { type: "摘要生成", input: 18400, cached: 12000, output: 2180, date: "2026-11-05", time: "昨天 15:10" }, { type: "共享判定", input: 9200, cached: 6200, output: 1300, date: "2026-10-20", time: "10 月 20 日" }].filter(r => (source === "全部请求" || r.type === source) && (period === "今天" ? r.date === "2026-11-06" : period === "最近 7 天" ? r.date >= "2026-10-31" : true));
  const sum = (key: "input" | "cached" | "output") => requests.reduce((total, r) => total + r[key], 0);
  const format = (n: number) => n.toLocaleString("en-US");
  const daily = [...new Set(requests.map(r => r.date))].map(date => { const rows = requests.filter(r => r.date === date); return [date, "starmem", "configured-model", rows.length, format(rows.reduce((n, r) => n + r.input, 0)), format(rows.reduce((n, r) => n + r.output, 0))]; });
  return <div className="stack"><div className="toolbar"><Select label="统计周期" value={period} options={["今天", "最近 7 天", "最近 30 天"]} onChange={v => { setPeriod(v); a.transition(); }} /><Select label="请求类型" value={source} options={["全部请求", "摘要生成", "共享判定"]} onChange={v => { setSource(v); a.transition(); }} /><div className="grow" /><label className="checkbox"><input type="checkbox" checked={missing} onChange={e => setMissing(e.target.checked)} />用量未返回状态</label></div>
    <StateBoundary><div className="metric-band">{[["输入 Token", format(sum("input")), "服务返回"], ["缓存 Token", missing ? "未返回" : format(sum("cached")), missing ? "不可推断为 0" : `命中率 ${(100 * sum("cached") / sum("input")).toFixed(1)}%`], ["非缓存输入", missing ? "—" : format(sum("input") - sum("cached")), "按服务用量计算"], ["输出 Token", format(sum("output")), "不推算费用"]].map(([l, v, n]) => <div className="metric" key={l}><div className="metric-label">{l}</div><div className="metric-value">{v}</div><span className="metric-note">{n}</span></div>)}</div>
    {missing && <div className="info-band"><Icon name="Info" /><span>服务未返回缓存用量，本页显示“未返回”，不将其记为 0，也不计算命中率。</span></div>}
    <h2>最近请求</h2><DataTable headers={["用途", "输入 Token", "缓存 Token", "非缓存输入", "输出 Token", "时间"]} rows={requests.map(r => [r.type, format(r.input), missing ? "未返回" : format(r.cached), missing ? "未返回" : format(r.input - r.cached), format(r.output), r.time])} />
    <h2>每日用量</h2><DataTable headers={["日期", "仓库", "模型", "请求数", "输入", "输出"]} rows={daily} /></StateBoundary>
  </div>;
}
function Detail({ data: original, initialTab, close }: any) {
  const app = useApp();
  const local = original.scope === "private" || app.view === "private";
  const data = app.view === "queue" ? original : (local ? app.privateData : app.sharedData).find((m: Memory) => m.id === original.id) || original;
  const a = useApp(), [tab, setTab] = useState(initialTab === "活动时间线" ? "活动" : initialTab === "演进关系" ? "演进" : "内容");
  const [loading, setLoading] = useState(true), [checking, setChecking] = useState(false), [checked, setChecked] = useState(false), [error, setError] = useState("");
  useEffect(() => { const id = setTimeout(() => setLoading(false), 700); return () => clearTimeout(id); }, [data.id]);
  const check = async () => { setChecking(true); setError(""); await delay(1200); setChecking(false); if (a.consumeMutationFailure()) setError("文件检查失败，请确认当前仓库仍可访问。"); else setChecked(true); };
  return <Modal title="记忆详情" drawer close={close} footer={<><Button icon="FileText" onClick={() => a.open({ kind: "handoff" })}>交接摘要</Button><span className="grow" />{!local && a.canManage && <Button danger icon="Undo2" onClick={() => a.open({ kind: "retract", data })}>撤回共享</Button>}{(local || a.canManage) && <Button primary icon="Pencil" onClick={() => a.open({ kind: "review", data })}>修改复核</Button>}</>}>
    <div className="row"><Badge tone={local ? "" : "cyan"}>{local ? "本机私有" : "团队共享"}</Badge><Badge tone="purple">{data.state}</Badge><Badge>{data.type}</Badge></div><h2 className="drawer-title">{data.title}</h2><p className="dim" style={{ fontSize: 11 }}>更新于 {data.time} · {local ? "本机采集" : "贡献者 shibiao"}</p>
    <Tabs items={["内容", "活动", "演进"]} active={tab} onChange={setTab} />
    <div className="panel-enter" key={tab} role="tabpanel">
      {tab === "内容" ? <><section className="detail-section"><h3>记忆摘要</h3><p className="drawer-summary">{data.summary}</p></section><section className="detail-section"><h3>事实与约束</h3><ul className="detail-list">{(local ? ["当前内容保存在本机。", "不会因登录团队而自动上传。"] : ["内容属于当前项目共享范围。", "变更通过复核与活动记录追溯。"]).map(text => <li key={text}>{text}</li>)}</ul></section><section className="detail-section"><h3>元数据</h3><dl className="drawer-meta">{[["仓库", data.file === "本机笔记" ? "未关联" : "example-org/starmem"], ["分支", data.file === "本机笔记" ? "未关联" : "main"], ["依据", data.evidence], ["执行阶段", data.stage || "未说明"], ["反馈", data.feedback || "未评价"], ["代理", data.file === "本机笔记" ? "手工添加" : "Codex"], ["贡献者", "shibiao"], ["有效性", data.state]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section><section className="detail-section"><h3>关联来源</h3>{data.file === "本机笔记" ? <p className="muted">手工添加的本机笔记，未关联仓库来源。</p> : <button className="source-row" onClick={() => a.open({ kind: "source", data })}><Icon name="GitBranch" /><div className="grow"><span className="mono">{data.file}</span><small>{a.project} / main · GitHub</small></div><Icon name="ArrowUpRight" size={15} /></button>}</section></>
        : loading ? <Skeleton /> : tab === "活动" ? <div className="timeline">{[...(local ? [["本机保存", "仅保存在当前设备，尚未上传", data.time]] : [["共享同步", "已同步到项目空间", data.time], ["共享判定", "已通过当前批次判定", "12 分钟前"]]), ["复核更新", `${data.state} · ${data.evidence}`, "15 分钟前"], ["记忆生成", "从当前批次提取结构化记忆", "18 分钟前"]].map(([title, text, time]) => <div className="timeline-item" key={title}><Icon name="Clock3" size={14} /><div><h3>{title}</h3><p>{text}</p></div><time>{time}</time></div>)}</div>
        : <div className="stack">{local && data.file !== "本机笔记" && <section className="detail-section"><div className="section-heading"><h3>文件新鲜度</h3><Button small busy={checking} icon="RefreshCw" onClick={check}>{checking ? "检查中…" : "检查文件变化"}</Button></div>{checked && <div className="info-band" style={{ marginTop: 15 }}><Icon name="FileWarning" /><span>有文件发生变化<br /><span className="mono">{data.file}</span></span></div>}{error && <div className="error-banner">{error}<Button small onClick={check}>重试</Button></div>}</section>}<section className="detail-section"><h3>替代记忆</h3><p className="muted">{data.replacement ? `替代记忆：${data.replacement}` : "当前记忆尚未被替代。"}</p></section><section className="detail-section"><h3>之前的记忆</h3>{data.id === 1 ? <button className="source-row" onClick={() => a.open({ kind: "detail", data: { ...data, id: data.id + 100, title: "早期缓存路由方案", state: "已替代", time: "3 天前" } })}><Icon name="History" /><div className="grow">早期缓存路由方案<small>已由当前记忆替代</small></div><Icon name="ArrowRight" size={15} /></button> : <p className="muted">暂无已确认的之前版本。</p>}</section></div>}
      {(data.correction || data.note) && <section className="detail-section"><h3>复核补充</h3>{data.correction && <p className="drawer-summary">{data.correction}</p>}{data.note && <p className="drawer-summary">{data.note}</p>}</section>}
    </div>
  </Modal>;
}
const formDefinitions: Record<string, any> = {
  note: { title: "添加私有记忆", submit: "保存到本机", fields: [{ name: "title", label: "标题", required: true, maxLength: 500 }, { name: "type", label: "类型", options: ["发现", "决策", "功能", "问题修复"], value: "发现" }, { name: "summary", label: "摘要", type: "textarea", required: true, maxLength: 4000 }], notice: "手工添加的记忆保存在本机，不会因登录而自动上传。" },
  project: { title: "新建项目", submit: "创建项目", fields: [{ name: "name", label: "项目名称", required: true, maxLength: 100 }, { name: "description", label: "项目描述", type: "textarea", maxLength: 1000 }] },
  repo: { title: "关联仓库", submit: "关联仓库", fields: [{ name: "repo", label: "仓库标识", required: true, placeholder: "github.com/example-org/project" }, { name: "proxy", label: "代理地址", type: "url", placeholder: "可选" }, { name: "username", label: "代理用户名", placeholder: "可选" }, { name: "password", label: "代理密码", type: "password", placeholder: "可选" }], notice: "私有仓库访问权限由服务器配置；原型不访问真实仓库。" },
  repoProxy: { title: "仓库代理配置", submit: "保存配置", fields: [{ name: "repo", label: "仓库", required: true }, { name: "proxy", label: "代理地址", type: "url", placeholder: "https://proxy.example.com" }, { name: "username", label: "代理用户名", placeholder: "留空保留原凭证" }, { name: "password", label: "代理密码", type: "password", placeholder: "留空保留原凭证" }], checkbox: "清除已保存的代理凭证" },
  member: { title: "添加项目成员", submit: "添加成员", fields: [{ name: "user", label: "已有账号", required: true, options: ["林舟 · lin@example.com", "陈悦 · chen@example.com", "周宁 · zhou@example.com"] }, { name: "role", label: "项目角色", options: ["成员", "项目管理员"], value: "成员" }], notice: "只能添加已有团队账号。创建新账号由团队管理员操作。" },
  account: { title: "创建团队账号", submit: "创建账号", fields: [{ name: "name", label: "姓名", required: true, maxLength: 80 }, { name: "email", label: "邮箱", type: "email", required: true }, { name: "password", label: "初始密码", type: "password", required: true, minLength: 12, hint: "至少 12 个字符" }, { name: "role", label: "团队角色", options: ["成员", "管理员"], value: "成员" }] },
  device: { title: "创建设备密钥", submit: "创建设备", fields: [{ name: "name", label: "设备名称", required: true, placeholder: "例如：开发工作站" }], notice: "创建后密钥只展示一次，关闭后无法再次查看完整内容。" },
  work: { title: "新建任务或风险", submit: "创建", fields: [{ name: "kind", label: "类型", options: ["任务", "风险"], value: "任务" }, { name: "title", label: "标题", required: true }, { name: "description", label: "描述", type: "textarea" }, { name: "priority", label: "优先级", options: ["低", "中", "高", "严重"], value: "中" }, { name: "owner", label: "负责人" }, { name: "due", label: "截止日期", type: "date" }] },
  review: { title: "修改复核与反馈", submit: "保存复核", fields: [{ name: "validity", label: "有效性", options: ["有效", "待复核", "已替代"], value: "有效" }, { name: "evidence", label: "依据", options: ["未说明", "原始需求", "方案建议", "待验证假设", "已验证"], value: "未说明" }, { name: "stage", label: "执行阶段", options: ["未说明", "已修改", "已测试", "已提交", "已部署"], value: "未说明" }, { name: "feedback", label: "反馈", options: ["未评价", "有帮助", "不准确", "已过时"], value: "未评价" }, { name: "replacement", label: "替代记忆", placeholder: "输入替代记忆编号，可选" }, { name: "correction", label: "更正内容", type: "textarea", maxLength: 2000 }, { name: "note", label: "复核说明", type: "textarea", maxLength: 1000 }], notice: "依据、阶段与反馈是独立信息；未说明不影响正常共享。" },
  commit: { title: "查询提交来源", submit: "查询", fields: [{ name: "commit", label: "提交编号", required: true, placeholder: "输入完整提交 SHA 或合法引用" }], notice: "通过已配置的只读仓库集成查询提交，不执行代码写入。" },
};
function FormOverlay({ kind, data, close }: any) {
  const a = useApp(), def = formDefinitions[kind];
  const [values, setValues] = useState<any>(() => Object.fromEntries(def.fields.map((f: any) => [f.name, (f.name === "validity" ? data?.state : f.name === "proxy" ? data?.proxy ? "https://proxy.example.com" : "" : data?.[f.name]) || f.value || ""])));
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [clear, setClear] = useState(false), [validation, setValidation] = useState<any>({}), [dirty, setDirty] = useState(false), [discard, setDiscard] = useState(false);
  const requestClose = () => { if (!busy) dirty ? setDiscard(true) : close(); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError(""); const errs: any = {};
    for (const f of def.fields) if (f.required && !values[f.name]?.trim()) errs[f.name] = `请填写${f.label}`;
    if (values.validity === "已替代" && !values.replacement) errs.replacement = "已替代的记忆需要指定替代记忆";
    if (values.commit && !/^[a-zA-Z0-9._/-]{4,64}$/.test(values.commit)) errs.commit = "请输入合法的提交编号或引用";
    setValidation(errs); if (Object.keys(errs).length) return;
    setBusy(true); await delay();
    if (a.consumeMutationFailure()) { setError("提交失败，输入已保留。请检查连接后重试。"); setBusy(false); return; }
    if (kind === "note") a.setPrivateData([{ id: Date.now(), ...values, file: "本机笔记", evidence: "未说明", time: "刚刚", state: "有效" }, ...a.privateData]);
    if (kind === "project") a.setProjects([...a.projects, { name: values.name, initial: values.name[0].toUpperCase(), repos: 0, members: 1, memories: 0, role: "项目管理员" }]);
    if (kind === "repo") a.setRepositories([...a.repositories, { repo: values.repo, proxy: !!values.proxy }]);
    if (kind === "repoProxy") a.setRepositories(a.repositories.map((r: any) => r.repo === data.repo ? { ...r, repo: values.repo, proxy: !!values.proxy && !clear } : r));
    if (kind === "member") { const [name, email] = values.user.split(" · "); a.setMembers([...a.members, { name, email, role: values.role }]); }
    if (kind === "account") a.setMembers([...a.members, { name: values.name, email: values.email, role: values.role }]);
    if (kind === "device") {
      a.setDevices([...a.devices, { id: Date.now(), name: values.name, suffix: "DEMO", revoked: false }]);
      a.open({ kind: "issuedKey", data: { name: values.name } }); return;
    }
    if (kind === "work") a.setWorkItems([...a.workItems, { ...values, id: Date.now(), state: "待处理" }]);
    if (kind === "review") {
      const setter = a.view === "private" || data?.scope === "private" ? a.setPrivateData : a.setSharedData;
      setter((rows: any) => rows.map((r: any) => r.id === data.id ? { ...r, state: values.validity, evidence: values.evidence, stage: values.stage, feedback: values.feedback, replacement: values.replacement, correction: values.correction, note: values.note } : r));
    }
    if (kind === "commit") { a.open({ kind: "commitResult", data: values }); return; }
    a.toast(kind === "review" ? "复核信息已保存" : kind === "note" ? "已保存到本机" : "操作已完成"); close();
  };
  const formId = `form-${kind}`;
  return <Modal title={def.title} close={requestClose} busy={busy} wide={kind === "review" || kind === "work"} footer={discard ? <><Button onClick={() => setDiscard(false)}>继续编辑</Button><Button danger onClick={close}>放弃更改并关闭</Button></> : <><Button onClick={requestClose} disabled={busy}>取消</Button><Button primary type="submit" form={formId} busy={busy}>{busy ? "提交中…" : def.submit}</Button></>}>
    <form id={formId} onSubmit={submit} className="stack">
      {discard && <div className="error-banner" role="alert">有未保存的更改，关闭后本次输入将丢失。</div>}
      {def.notice && <div className="info-band"><Icon name="Info" size={16} /><span>{def.notice}</span></div>}
      <div className={kind === "review" || kind === "work" ? "field-grid" : "stack"}>{def.fields.map((f: any) => <Field key={f.name} {...f} value={values[f.name]} disabled={busy} onChange={(v: string) => { setDirty(true); setValues({ ...values, [f.name]: v }); setValidation({ ...validation, [f.name]: "" }); }} error={validation[f.name]} />)}</div>
      {def.checkbox && <label className="checkbox"><input type="checkbox" checked={clear} disabled={busy} onChange={e => { setDirty(true); setClear(e.target.checked); }} />{def.checkbox}</label>}
      {error && <div className="error-banner" role="alert"><Icon name="CircleAlert" size={16} />{error}</div>}
    </form>
  </Modal>;
}
const confirms: Record<string, [string, string, string]> = {
  removeRepo: ["移除仓库关联", "仓库将从当前项目解除关联，远程仓库内容不受影响。", "移除仓库"],
  removeMember: ["移除项目成员", "该成员将无法继续访问此项目的共享记忆。", "移除成员"],
  disableAccount: ["停用团队账号", "停用后该账号无法继续访问团队服务。", "停用账号"],
  enableAccount: ["启用团队账号", "恢复该账号的团队访问权限。", "启用账号"],
  revokeDevice: ["撤销设备密钥", "此设备将无法继续使用该密钥同步。撤销后不可恢复原密钥。", "撤销密钥"],
  retract: ["撤回共享记忆", "团队检索将不再返回此记忆。本机记录和操作历史保留。", "撤回共享"],
  removeWork: ["删除任务或风险", "确认删除这条项目记录？", "删除记录"],
  logout: ["退出团队账号", "本机私有记忆保留；项目列表、团队数据与账号登录状态将移除。", "退出账号"],
  retry: ["重新处理这条记忆", "该记录将重新进入队列，等待下一轮分类与同步。", "重新排队"],
};
function Confirmation({ kind, data, close, onSuccess }: any) {
  const a = useApp(), [title, message, action] = confirms[kind], [busy, setBusy] = useState(false), [error, setError] = useState("");
  const confirm = async () => {
    setBusy(true); setError(""); await delay();
    if (a.consumeMutationFailure()) { setBusy(false); setError("操作失败，尚未改变原记录，请重试。"); return; }
    if (kind === "removeRepo") a.setRepositories(a.repositories.filter((r: any) => r.repo !== data.repo));
    if (kind === "removeMember") a.setMembers(a.members.map((m: any) => m.email === data.email ? { ...m, removed: true } : m));
    if (kind === "disableAccount" || kind === "enableAccount") a.setMembers(a.members.map((m: any) => m.email === data.email ? { ...m, disabled: kind === "disableAccount" } : m));
    if (kind === "revokeDevice") a.setDevices(a.devices.map((d: any) => d.id === data.id ? { ...d, revoked: true } : d));
    if (kind === "removeWork") a.setWorkItems(a.workItems.filter((w: any) => w.id !== data.id));
    if (kind === "retract") a.setSharedData(a.sharedData.filter((m: any) => m.id !== data.id));
    if (kind === "logout") { a.logout(); return; }
    onSuccess?.(); a.toast("操作已完成"); if (kind === "retract") a.dismissAll(); else close();
  };
  return <Modal title={title} close={close} busy={busy} footer={<><Button onClick={close} disabled={busy}>取消</Button><Button danger busy={busy} onClick={confirm}>{busy ? "处理中…" : action}</Button></>}><div className="stack"><p className="drawer-summary">{message}</p>{data?.title || data?.name || data?.repo ? <div className="code-preview">{data.title || data.name || data.repo}</div> : null}{error && <div role="alert" className="error-banner">{error}</div>}</div></Modal>;
}
function LoginForm({ local = false, close }: any) {
  const a = useApp(), [busy, setBusy] = useState(false), [error, setError] = useState(""), [setup, setSetup] = useState(0), [values, setValues] = useState<any>({ email: "", password: "", server: "https://team.example.com", name: "", team: "", setupToken: "" });
  const update = (name: string) => (v: string) => { setValues({ ...values, [name]: v }); setError(""); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (setup === 1) { setSetup(2); return; }
    setBusy(true); setError(""); await delay(1100);
    if (a.consumeMutationFailure()) { setBusy(false); setError("登录未成功，请检查账号、密码或服务器连接。"); return; }
    a.completeLogin();
    a.toast(setup ? "团队初始化完成" : "登录成功");
  };
  const content = <form id="login-form" onSubmit={submit} className="stack">
    {setup > 0 && <div className="auth-steps">{["管理员账号", "团队信息"].map((s, i) => <div key={s} className={`step ${setup === i + 1 ? "current" : ""}`}><span className="step-number">{i + 1}</span>{s}</div>)}</div>}
    {local && <Field name="login-server" label="团队服务器" value={values.server} onChange={update("server")} type="url" required />}
    {setup !== 2 && <>{setup === 1 && <Field name="admin-name" label="管理员姓名" value={values.name} onChange={update("name")} required />}<Field name="login-email" label="邮箱" type="email" value={values.email} onChange={update("email")} placeholder="name@example.com" required /><Field name="login-password" label={setup ? "管理员密码" : "密码"} type="password" value={values.password} onChange={update("password")} required minLength={setup ? 12 : 1} hint={setup ? "至少 12 个字符" : undefined} /></>}
    {setup === 2 && <><Field name="team-name" label="团队名称" required value={values.team} onChange={update("team")} /><Field name="setup-token" label="初始化令牌" type="password" required value={values.setupToken} onChange={update("setupToken")} hint="由服务器部署者提供；不在原型中保存。" /></>}
    {error && <div className="error-banner" role="alert"><Icon name="CircleAlert" size={16} />{error}</div>}
    <Button type="submit" primary busy={busy} className="full" icon="ArrowRight">{busy ? "正在连接…" : setup === 1 ? "继续" : setup === 2 ? "完成初始化" : "登录"}</Button>
    {setup === 2 && <Button type="button" onClick={() => setSetup(1)} icon="ArrowLeft">上一步</Button>}
    {!local && <button type="button" className="inline-link" onClick={() => setSetup(setup ? 0 : 1)}>{setup ? "返回账号登录" : "首次部署：初始化团队"}</button>}
    {local && <Button onClick={close} type="button" className="subtle">暂不登录</Button>}
  </form>;
  if (local) return <Modal title="登录团队" close={close} busy={busy}>{content}</Modal>;
  return <div className="auth-page"><header className="auth-header"><Brand subtitle="团队控制台" /><Badge>服务器团队端</Badge></header><main className="auth-form"><h1>{setup ? "初始化团队" : "登录团队"}</h1><p className="muted">StarMem 团队工作台</p>{content}</main><footer className="auth-footer">team.example.com · 团队共享记忆</footer></div>;
}
function SpecialOverlay({ overlay, close }: any) {
  const a = useApp(), { kind, data } = overlay, [busy, setBusy] = useState(false), [result, setResult] = useState(false), [show, setShow] = useState(false), [error, setError] = useState("");
  const [handoffReady, setHandoffReady] = useState(false);
  useEffect(() => { if (kind !== "handoff") return; const id = setTimeout(() => setHandoffReady(true), 800); return () => clearTimeout(id); }, [kind]);
  const [workState, setWorkState] = useState(data?.state || "待处理");
  useEffect(() => setWorkState(data?.state || "待处理"), [data?.id, data?.state]);
  const saveWorkState = async (state = workState) => {
    setWorkState(state); setBusy(true); setError("");
    await delay();
    setBusy(false);
    if (a.consumeMutationFailure()) { setError("更新失败，状态尚未保存；保留当前选择，可重试。"); return; }
    a.setWorkItems((rows: any[]) => rows.map(w => w.id === data.id ? { ...w, state } : w));
    a.toast("状态已更新");
  };
  const copy = async (value: string) => {
    setError("");
    try { if (a.consumeMutationFailure()) throw new Error("demo"); await navigator.clipboard.writeText(value); setResult(true); a.toast("已复制"); } catch { setError("复制失败，请选择文本后手动复制。"); }
  };
  if (kind === "issuedKey") return <Modal title="设备密钥已创建" close={close} footer={<Button primary onClick={close}>完成</Button>}><div className="stack"><div className="info-band"><Icon name="KeyRound" /><span>密钥仅在此处展示一次。关闭后只能查看末尾标识。</span></div><p className="muted">{data.name}</p><div className="key-output"><input className="control" type={show ? "text" : "password"} readOnly value="DEMO_ONLY_NOT_A_REAL_KEY" aria-label="设备密钥演示" /><IB label={show ? "隐藏密钥" : "显示密钥"} icon={show ? "EyeOff" : "Eye"} onClick={() => setShow(!show)} /><IB label="复制密钥" icon={result ? "Check" : "Copy"} onClick={() => copy("DEMO_ONLY_NOT_A_REAL_KEY")} /></div>{error && <div className="error-banner">{error}</div>}<small className="dim">原型展示占位符，不会产生真实凭证。</small></div></Modal>;
  if (kind === "handoff") {
    const text = `# ${a.project} 交接摘要\n\n## 当前结论\n- 提示缓存按会话与模型隔离。\n- 隐私判断仅检查当前批次。\n\n## 待验证事项\n- 真实服务的缓存用量返回情况。\n\n## 来源\n- src/local/model.ts\n- src/shared/privacy.ts\n\n原型演示数据`;
    return <Modal title="交接摘要" close={close} wide footer={<><Button icon={result ? "Check" : "Copy"} disabled={!handoffReady} onClick={() => copy(text)}>{result ? "已复制" : "复制摘要"}</Button><Button primary onClick={close}>关闭</Button></>}><HandoffContent text={text} ready={handoffReady} />{error && <div className="error-banner">{error}</div>}</Modal>;
  }
  if (kind === "conflict") return <Modal title="冲突对照复核" close={close} wide footer={<><Button onClick={close}>稍后处理</Button>{a.canManage && <Button primary icon="Check" busy={busy} disabled={data.state === "已解决"} onClick={async () => { setBusy(true); setError(""); await delay(); if (a.consumeMutationFailure()) { setBusy(false); setError("保存失败，冲突仍为待复核。"); return; } a.setConflicts(a.conflicts.map((c: any) => c.id === data.id ? { ...c, state: "已解决" } : c)); a.toast("冲突已标记解决，记忆内容未自动改写"); close(); }}>{busy ? "保存中…" : data.state === "已解决" ? "已解决" : "标记已解决"}</Button>}</>}><div className="info-band"><Icon name="TriangleAlert" /><span>共享判定范围不一致，请对照来源后决定。</span></div><div className="comparison">{["A", "B"].map((s, i) => <section key={s}><Badge tone={i ? "purple" : "cyan"}>记忆 {s}</Badge><h2 style={{ marginTop: 14, fontSize: 16 }}>{i ? "按会话继承隐私状态" : "隐私判断仅针对当前批次"}</h2><p>共享判断应<span className="conflict-mark">{i ? "继承会话历史隐私标记" : "只检查当前批次内容"}</span>，可脱敏元数据先清理。</p><small className="dim">{i ? "旧版方案建议" : "后续需求调整"}</small><div style={{ marginTop: 18 }}><Button small icon="ArrowUpRight" onClick={() => a.open({ kind: "detail", data: initialMemories[i] })}>查看完整记忆</Button></div></section>)}</div>{error && <div className="error-banner">{error}</div>}</Modal>;
  if (kind === "workDetail") return <Modal title="任务与风险详情" drawer close={close} footer={<Button primary onClick={close}>关闭</Button>}><div className="stack"><div className="row"><Badge tone={data.kind === "风险" ? "amber" : "purple"}>{data.kind}</Badge><Badge>{a.workItems.find((w: any) => w.id === data.id)?.state || data.state}</Badge></div><h2>{data.title}</h2><p className="drawer-summary">{data.description || "跟进项目进展，记录需要处理的工作与风险。"}</p><dl className="drawer-meta">{[["负责人", data.owner], ["优先级", data.priority], ["截止日期", data.due || "未设置"]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><Field name="work-state" label="处理状态" options={["待处理", "进行中", "已完成"]} value={workState} disabled={busy || !a.canManage} onChange={(state: string) => { if (a.canManage) void saveWorkState(state); }} />{busy && <div className="load-status" aria-live="polite"><Icon name="LoaderCircle" className="spinner" />正在保存状态…</div>}{error && <div className="error-banner" role="alert">{error}<Button small icon="RefreshCw" disabled={busy} onClick={() => void saveWorkState()}>重试</Button></div>}</div></Modal>;
  if (kind === "source" || kind === "commitResult") return <Modal title={kind === "source" ? "来源详情" : "提交来源结果"} drawer close={close} footer={<><Button icon="Copy" onClick={() => copy(`https://github.com/example-org/starmem/blob/main/${data?.file || "README.md"}`)}>复制来源链接</Button><Button primary onClick={close}>关闭</Button></>}><div className="stack"><Badge tone="cyan">只读来源</Badge><h2>{kind === "source" ? data?.file || data?.repo || "example-org/starmem" : "缓存路由调整"}</h2><p className="drawer-summary">来源属于当前项目关联仓库；此处仅展示原型中的示例记录。</p><div className="code-preview">仓库：example-org/starmem{"\n"}分支：main{"\n"}提交：{data?.commit || "demo-commit"}{"\n"}作者：示例贡献者{"\n"}文件：src/local/model.ts</div><section><h3>关联记忆</h3><button className="source-row" style={{ marginTop: 12 }} onClick={() => a.open({ kind: "detail", data: initialMemories[0] })}><span className="grow">统一本地模型的提示缓存路由</span><Icon name="ArrowRight" /></button></section>{error && <div className="error-banner">{error}</div>}</div></Modal>;
  if (kind === "auditDetail") return <Modal title="审计记录" drawer close={close} footer={<Button onClick={close}>关闭</Button>}><div className="stack"><Badge>用户操作</Badge><h2>{data.title}</h2><dl className="drawer-meta">{[["执行人", "shibiao"], ["目标", "demo-record"], ["项目", a.project], ["时间", "2026-11-06 16:30"]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><div className="code-preview">结果：已完成{"\n"}凭证：&lt;REDACTED&gt;{"\n"}会话正文：不记录</div></div></Modal>;
  if (kind === "unsaved") return <Modal title="有未保存的更改" close={close} footer={<><Button onClick={close}>继续编辑</Button><Button danger onClick={() => { a.setDirty(false); close(); overlay.data(); }}>放弃更改并离开</Button></>}><p className="drawer-summary">离开后，本次尚未保存的配置内容将丢失。</p></Modal>;
  return null;
}
function HandoffContent({ text, ready }: any) {
  return !ready ? <div className="load-status" role="status"><Icon name="LoaderCircle" className="spinner" />正在生成交接摘要…</div> : <pre className="code-preview panel-enter">{text}</pre>;
}
function Guide() {
  const a = useApp(), [section, setSection] = useState("本地使用");
  const text: any = {
    "本地使用": ["本地页面默认打开私有记忆，无需团队账号。", "本机模型采集当前批次内容，个人笔记只保存在当前设备。", "本机设置中可选择自动读取模型配置或填写自定义 API。"],
    "账号与项目": ["登录团队后，在共享记忆入口选择账号所属项目。", "退出账号立即回到私有记忆，并清除账号项目与共享数据。", "服务器团队端负责项目与成员管理，不读取本机私有记忆。"],
    "共享规则": ["可脱敏的路径和元数据先清理，再进入共享判定。", "当前批次凭证、显式私有内容仍会阻止共享。", "依据未说明、阶段未说明与未评价，不需要手动确认才能共享。"],
    "用量与缓存": ["缓存用量由模型服务返回，原型数据不代表真实账单。", "服务未返回缓存用量时显示“未返回”，不能将其推断为零。", "用量只统计本机能够观察到的请求，不据此推算未配置的价格。"],
  };
  return <div className="review-sections"><nav aria-label="指南章节">{Object.keys(text).map(s => <button key={s} className={section === s ? "active" : ""} onClick={() => setSection(s)}>{s}</button>)}</nav><article className="guide-content panel-enter" key={section}><h2>{section}</h2>{text[section].map((p: string) => <p style={{ marginBottom: 17 }} key={p}>{p}</p>)}<Button icon="ArrowLeft" onClick={() => a.go(a.mode === "local" ? "private" : "shared")}>返回工作台</Button></article></div>;
}
function Spec() {
  const a = useApp(), [tab, setTab] = useState("功能地图");
  return <><Tabs items={["功能地图", "动画与状态", "权限与边界"]} active={tab} onChange={setTab} />
    {tab === "功能地图" ? <div className="catalog-grid">{Object.entries(modules).map(([key, mod]) => <div className="catalog-item" key={key}><h3 className="row"><Icon name={mod.icon} />{mod.title}</h3><div>{mod.actions.join(" · ")}</div><div className="mono dim" style={{ marginTop: 10 }}>{mod.api}</div><Button small icon="ArrowRight" onClick={() => a.visitModule(key as View)}>查看功能</Button></div>)}</div>
      : tab === "动画与状态" ? <div className="stack"><div className="motion-samples"><div className="motion-sample"><Icon name="LoaderCircle" className="spinner" size={25} />Spinner 800ms / linear</div><div className="motion-sample"><div className="skeleton" style={{ width: 140 }} />Skeleton 1400ms</div><div className="motion-sample"><Button onClick={() => a.open({ kind: "detail", data: initialMemories[0] })}>演示抽屉</Button>240ms / ease-out</div><div className="motion-sample"><Button onClick={() => a.open({ kind: "note" })}>演示弹窗</Button>200ms / 淡入 + 位移</div><div className="motion-sample"><Button onClick={() => a.toast("操作已完成")}>演示反馈</Button>200ms / 3.2s 后关闭</div><div className="motion-sample"><Select label="演示选择器" value="默认状态" options={["默认状态", "选中状态", "其他选项"]} onChange={() => a.toast("选项已切换")} />140ms / 下移 4px</div></div><DataTable headers={["场景", "规则", "保留内容"]} rows={[["首次进入", "150ms 后显示骨架，完成后 180ms 淡入", "固定表头与布局"], ["再次加载", "保留搜索条件，防止旧请求覆盖新请求", "筛选和分页状态"], ["按钮提交", "原位 Spinner，禁用重复提交", "原按钮宽度"], ["失败", "就地错误与重试，不自动关闭表单", "用户输入"], ["退出账号", "立即移除团队可见数据", "本机私有记忆"], ["减少动态效果", "尊重系统偏好，去除位移与循环动画", "状态文字和可访问提示"]]} /></div>
      : <DataTable headers={["功能", "未登录本地", "已登录本地", "团队成员", "管理员"]} rows={[["本机私有记忆", "可用", "可用", "不可见", "不可见"], ["项目共享记忆", "不可见", "按账号项目", "按账号项目", "按账号项目"], ["同步队列", "不上传", "可用", "不适用", "不适用"], ["本机模型与用量", "可用", "可用", "不适用", "不适用"], ["仓库/成员/规则", "不适用", "前往团队控制台", "只读或隐藏", "按项目权限操作"], ["创建账号", "不可用", "不可用", "不可用", "团队管理员"], ["审计", "不可用", "不可用", "隐藏", "项目管理员"]]} />}
  </>;
}
function App() {
  const params = new URLSearchParams(location.search);
  const [mode, setMode] = useState<Mode>(params.get("mode") === "team" ? "team" : "local"), [loggedIn, setLoggedIn] = useState(params.get("auth") === "1");
  const [view, setView] = useState<View>(() => {
    const v = params.get("view") as View;
    const allowed = mode === "local" ? ["private", "localSettings", "guide", "spec", ...(loggedIn ? ["shared", "queue"] : [])] : ["shared", "projects", "repositories", "members", "conflicts", "work", "integrations", "devices", "audit", "settings", "guide", "spec"];
    return allowed.includes(v) ? v : mode === "local" ? "private" : "shared";
  });
  const [scenario, setScenario] = useState<Scenario>(stateCatalog.some(s => s[0] === params.get("scenario")) ? params.get("scenario") as Scenario : "ready"), [pending, setPending] = useState(false), [role, setRole] = useState("管理员"), [theme, setTheme] = useState("dark"), [locale, setLocale] = useState("简体中文");
  const [overlay, setOverlay] = useState<Overlay | null>(null), [toastValue, setToast] = useState(""), [query, setQuery] = useState(""), [searchValue, setSearchValue] = useState(""), [failMutation, setFailMutation] = useState(false), [mobile, setMobile] = useState(false), [dirty, setDirty] = useState(false), [queueBusy, setQueueBusy] = useState(false), [settingsByScope, setSettingsByScope] = useState<Record<string, any>>({}), [project, setProject] = useState("StarMem");
  const settingsScope = mode === "local" ? "local" : `team:${project}`;
  const savedSettings = settingsByScope[settingsScope] || {};
  const setSavedSettings = (values: any) => setSettingsByScope(previous => ({ ...previous, [settingsScope]: values }));
  const [projects, setProjects] = useState(projectsSeed), [privateData, setPrivateData] = useState(privateMemories), [sharedData, setSharedData] = useProjectData(project, initialMemories);
  const [repositories, setRepositories] = useProjectData(project, [{ repo: "github.com/example-org/starmem", proxy: false }, { repo: "github.com/example-org/starmem-docs", proxy: true }]);
  const [members, setMembers] = useProjectData<any>(project, [{ name: "shibiao", email: "admin@example.com", role: "管理员" }, { name: "林舟", email: "lin@example.com", role: "成员" }, { name: "陈悦", email: "chen@example.com", role: "成员" }]);
  const [devices, setDevices] = useState([{ id: 1, name: "开发工作站", suffix: "DEMO", revoked: false }, { id: 2, name: "测试设备", suffix: "TEST", revoked: true }]);
  const [conflicts, setConflicts] = useProjectData(project, [{ id: 1, title: "共享隐私判定范围冲突", state: "待复核" }, { id: 2, title: "缓存路由的会话隔离范围", state: "待复核" }]);
  const [workItems, setWorkItems] = useProjectData<any>(project, [{ id: 1, kind: "任务", title: "核验真实模型缓存用量", state: "进行中", priority: "高", owner: "林舟", due: "2026-11-12" }, { id: 2, kind: "风险", title: "服务未返回缓存 Token", state: "待处理", priority: "中", owner: "陈悦", due: "2026-11-15" }]);
  const processQueue = useRef<() => void>(() => {}), request = useRef(0), overlayHistory = useRef<Overlay[]>([]), mutationFailure = useRef(false);
  const consumeMutationFailure = () => {
    if (!mutationFailure.current) return false;
    mutationFailure.current = false;
    setFailMutation(false);
    return true;
  };
  const toggleMutationFailure = () => {
    mutationFailure.current = !mutationFailure.current;
    setFailMutation(mutationFailure.current);
  };
  const canManage = role === "管理员" && (project === "StarMem" || projects.find(p => p.name === project)?.role === "项目管理员");
  useEffect(() => { document.documentElement.classList.toggle("light", theme === "light"); }, [theme]);
  useEffect(() => { const id = setTimeout(() => setToast(""), motion.toast); return () => clearTimeout(id); }, [toastValue]);
  useEffect(() => { const id = setTimeout(() => { setQuery(searchValue); }, motion.searchDebounce); return () => clearTimeout(id); }, [searchValue]);
  useEffect(() => { if (query) transition(); }, [query]);
  useEffect(() => { history.replaceState(null, "", `?mode=${mode}&auth=${loggedIn ? 1 : 0}&view=${view}&scenario=${scenario}`); }, [mode, loggedIn, view, scenario]);
  const transition = () => {
    const n = ++request.current;
    setPending(false);
    setTimeout(() => { if (n === request.current) setPending(true); }, motion.pendingDelay);
    setTimeout(() => { if (n === request.current) setPending(false); }, 650);
  };
  const toast = (message: string) => setToast(message);
  const open = (o: Overlay) => { if (overlay && ["detail", "source", "conflict", "commitResult"].includes(overlay.kind) && o.kind !== "logout") overlayHistory.current.push(overlay); setOverlay(o); };
  const close = () => {
    const dialog = document.querySelector("dialog[open]");
    if (dialog?.classList.contains("closing")) return;
    dialog?.classList.add("closing");
    setTimeout(() => setOverlay(overlayHistory.current.pop() || null), matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : motion.exit);
  };
  const dismissAll = () => { overlayHistory.current = []; close(); };
  const completeLogin = () => { setLoggedIn(true); setScenario("ready"); overlayHistory.current = []; setOverlay(null); resetView("shared"); };
  const resetView = (next: View) => { setView(next); setSearchValue(""); setQuery(""); setScenario("ready"); setMobile(false); transition(); };
  const go = (next: View) => { if (dirty && next !== view) { open({ kind: "unsaved", data: () => resetView(next) }); return; } if ((next === "shared" || next === "queue") && mode === "local" && !loggedIn) { open({ kind: "login" }); return; } resetView(next); };
  const logout = () => { setLoggedIn(false); setScenario("ready"); setProject("StarMem"); setSharedData([]); overlayHistory.current = []; setOverlay(null); setDirty(false); setSearchValue(""); setQuery(""); setView(mode === "local" ? "private" : "shared"); toast("已退出团队账号"); };
  const switchMode = (next: Mode) => { const action = () => { setMode(next); setView(next === "local" ? "private" : "shared"); setSearchValue(""); setQuery(""); setScenario("ready"); setMobile(false); setDirty(false); }; if (dirty) open({ kind: "unsaved", data: action }); else action(); };
  const selectProject = (name: string) => { const action = () => { setProject(name); setDirty(false); resetView("shared"); }; if (dirty) open({ kind: "unsaved", data: action }); else action(); };
  const primaryMap: Record<string, [string, string]> = { private: ["添加私有记忆", "note"], projects: ["新建项目", "project"], repositories: ["关联仓库", "repo"], members: ["添加成员", "member"], work: ["新建任务或风险", "work"], devices: ["创建设备", "device"] };
  const primary = primaryMap[view];
  const primaryAllowed = view === "private" || view === "devices" || view === "work" || (view === "projects" ? role === "管理员" : canManage);
  const primaryAction = primary && primaryAllowed ? () => open({ kind: primary[1] }) : undefined;
  const refresh = () => { setScenario("ready"); transition(); };
  const title = view === "spec" ? "交互设计索引" : modules[view]?.title || "私有记忆";
  const navKeys: View[] = mode === "local" ? ["private", "shared", ...(loggedIn ? ["queue" as View] : []), "localSettings"] : ["shared", "projects", "repositories", "members", "conflicts", "work", "integrations", "devices", ...(canManage ? ["audit" as View, "settings" as View] : [])];
  const metrics = view === "private" ? [["私有记忆", privateData.length, "本机保存"], ["当前设备", "1", "本地工作台"], ["记忆采集", "运行中", "本机服务"], ["本机模型", "已连接", "可正常使用"]]
    : view === "queue" ? [["等待分类", "1", "当前队列"], ["等待同步", "1", "已通过判定"], ["等待重试", "1", "自动保留"], ["本机保留", "1", "不上传"]]
    : [["共享记忆", sharedData.length, "当前项目"], ["关联仓库", repositories.length, "项目仓库"], ["项目成员", members.filter(m => !m.removed).length, "协作成员"], ["待处理冲突", conflicts.filter(c => c.state === "待复核").length, "需要复核"]];
  const visitModule = (next: View) => {
    const mod = modules[next as keyof typeof modules];
    if (mod && "team" in mod) { setMode("team"); resetView(next); return; }
    if (mod && "local" in mod) {
      setMode("local");
      if ("auth" in mod && !loggedIn) { resetView("private"); open({ kind: "login" }); return; }
      resetView(next);
      return;
    }
    go(next);
  };
  const subtitle = view === "private" ? "当前设备 · 本机保存"
    : view === "shared" ? `${project} · 账号项目共享`
    : view === "queue" ? "本机处理与团队同步"
    : view === "localSettings" ? "本机模型、连接与缓存用量"
    : view === "spec" ? "功能、状态与动效的开发对照"
    : `${project} · 团队项目`;
  const context = { mode, setMode, loggedIn, setLoggedIn, completeLogin, visitModule, dismissAll, view, go, scenario, setScenario, pending, queueBusy, setQueueBusy, role, setRole, theme, setTheme, locale, setLocale, project, selectProject, query: searchValue, filterQuery: query, setQuery: setSearchValue, transition, refresh, toast, open, close, logout, primaryAction, primaryLabel: primary?.[0], canManage, consumeMutationFailure, dirty, setDirty, savedSettings, setSavedSettings, processQueue, projects, setProjects, privateData, setPrivateData, sharedData: loggedIn ? sharedData : [], setSharedData, repositories, setRepositories, members, setMembers, devices, setDevices, conflicts, setConflicts, workItems, setWorkItems };
  const viewBody = () => view === "private" || view === "shared" ? <Memories /> : view === "queue" ? <Queue /> : view === "localSettings" || view === "settings" ? <Settings /> : view === "guide" ? <Guide /> : view === "spec" ? <Spec /> : <Management />;
  return <AppContext.Provider value={context}>
    <div className="review-bar" aria-label="原型审阅工具"><div className="review-title"><Icon name="Figma" size={14} /><span>交互原型</span></div><button className={mode === "local" ? "selected" : ""} onClick={() => switchMode("local")}>本地端</button><button className={mode === "team" ? "selected" : ""} onClick={() => switchMode("team")}>团队端</button><span className="review-divider" /><Select label="演示状态" value={scenario} options={stateCatalog.map(([value, label]) => ({ value, label }))} onChange={v => { setPending(false); ++request.current; setScenario(v as Scenario); }} /><button className={failMutation ? "selected" : ""} aria-pressed={failMutation} title="仅下一次操作失败，随后可直接重试" onClick={toggleMutationFailure}><Icon name="FlaskConical" size={12} />下次操作失败{failMutation ? "开" : "关"}</button><button onClick={() => { setRole(role === "管理员" ? "成员" : "管理员"); if (["settings", "audit"].includes(view)) resetView("shared"); }}>{role}</button><button onClick={() => { setView("spec"); setScenario("ready"); }}><Icon name="Map" size={12} />功能地图</button><span className="review-tag">演示数据 · 不连接实际服务</span></div>
    {mode === "team" && !loggedIn && view !== "spec" ? <LoginForm /> : <div className="app">
      {mobile && <button className="mobile-scrim" aria-label="关闭导航" onClick={() => setMobile(false)} />}
      <aside className={`sidebar ${mobile ? "open" : ""}`}><Brand subtitle={mode === "local" ? "本地工作台" : "团队控制台"} />
        {mode === "team" || (loggedIn && view === "shared") ? <div><Select className="space-switch" label="项目" value={project} icon="FolderGit2" searchable options={projects.map(p => ({ label: p.name, value: p.name, description: `${p.repos} 个仓库 · ${p.role}` }))} onChange={selectProject} /></div> : <div className="space-switch"><Icon name="Monitor" size={24} className="accent" /><div>本机空间<small>当前设备</small></div></div>}
        <nav className="nav" aria-label="主导航"><div className="nav-label">{mode === "local" ? loggedIn ? "本机与团队" : "本机" : "团队控制台"}</div>{navKeys.map(key => { const mod = modules[key as keyof typeof modules]; return <button key={key} className={view === key ? "active" : ""} onClick={() => go(key)} aria-current={view === key ? "page" : undefined}><Icon name={mod.icon} /><span>{mod.title}</span>{key === "shared" && !loggedIn && mode === "local" ? <Icon name="LockKeyhole" size={12} style={{ marginLeft: "auto" }} /> : ["private", "shared", "conflicts"].includes(key) ? <span className="count">{key === "private" ? privateData.length : key === "shared" ? sharedData.length : conflicts.filter(c => c.state === "待复核").length}</span> : null}</button>; })}</nav>
        <div className="sidebar-bottom"><button className="account-link" onClick={() => go("guide")}><span className="row"><Icon name="BookOpen" size={16} />使用指南</span><Icon name="ArrowUpRight" size={14} /></button><div className="online"><span className="dot" />{mode === "local" ? "本机服务运行中" : "团队服务已连接"}</div><div className="account"><span className="avatar">{loggedIn ? "SB" : <Icon name="Monitor" />}</span><div className="grow">{loggedIn ? "shibiao" : "未登录"}<small>{loggedIn ? mode === "local" ? "团队账号 · 已登录" : canManage ? "项目管理员" : "项目成员" : "当前设备"}</small></div>{loggedIn ? <IB label="退出账号" icon="LogOut" onClick={() => open({ kind: "logout" })} /> : <IB label="登录团队" icon="LogIn" onClick={() => open({ kind: "login" })} />}</div>{mode === "local" && loggedIn && <button className="account-link" onClick={() => switchMode("team")}>团队控制台<Icon name="ArrowUpRight" size={14} /></button>}</div>
      </aside>
      <div className="main"><header className="topbar"><div className="breadcrumb"><IB className="mobile-toggle" label="展开导航" icon="Menu" onClick={() => setMobile(true)} /><span className="space-label">{mode === "local" ? "本地工作台" : "团队控制台"}</span><span>/</span>{(view === "shared" || mode === "team") && <><span>{project}</span><span>/</span></>}<strong>{title}</strong></div><div className="top-actions"><button className="global-search" onClick={() => { go(mode === "local" ? "private" : "shared"); setTimeout(() => document.querySelector<HTMLInputElement>('input[type="search"]')?.focus(), 100); }} title="搜索记忆"><Icon name="Search" size={16} /><span>搜索记忆、来源…</span></button><IB label={theme === "dark" ? "切换浅色主题" : "切换深色主题"} icon={theme === "dark" ? "Sun" : "Moon"} onClick={() => setTheme(theme === "dark" ? "light" : "dark")} />{!loggedIn && mode === "local" && <Button primary icon="LogIn" onClick={() => open({ kind: "login" })}>登录团队</Button>}</div></header>
        <main className="content"><div className="page-heading"><div><h1>{title}</h1><p>{subtitle}</p></div><div className="actions"><IB label="刷新" icon="RefreshCw" onClick={refresh} disabled={pending} />{["private", "shared"].includes(view) && <Button icon="FileText" onClick={() => open({ kind: "handoff" })}><span className="heading-action-label">交接摘要</span></Button>}{view === "queue" && <Button primary icon="Play" busy={queueBusy} onClick={() => processQueue.current()}>{queueBusy ? "处理中…" : "开始处理"}</Button>}{primaryAction && <Button primary icon="Plus" onClick={primaryAction}><span className="heading-action-label">{primary[0]}</span></Button>}</div></div>
          {["private", "shared", "queue"].includes(view) && <div className="metric-band">{metrics.map(([label, value, note]) => <div className="metric" key={label}><div className="metric-label">{label}</div><span className="metric-value">{value}</span><span className="metric-note">{note}</span></div>)}</div>}
          <div className="panel-content panel-enter" key={`${mode}-${view}-${project}`}>{viewBody()}</div>
        </main>
      </div>
    </div>}
    {overlay && (overlay.kind === "login" ? <LoginForm key="login" local close={close} /> : overlay.kind === "detail" ? <Detail key={`detail-${overlay.data.id}`} data={overlay.data} initialTab={overlay.step} close={close} /> : formDefinitions[overlay.kind] ? <FormOverlay key={overlay.kind} {...overlay} close={close} /> : confirms[overlay.kind] ? <Confirmation key={overlay.kind} {...overlay} close={close} /> : <SpecialOverlay key={overlay.kind} overlay={overlay} close={close} />)}
    {toastValue && <div className="toast" role="status"><Icon name="CircleCheck" size={17} /><span className="grow">{toastValue}</span><IB label="关闭提示" icon="X" onClick={() => setToast("")} /></div>}
  </AppContext.Provider>;
}
createRoot(document.getElementById("root")!).render(<App />);
