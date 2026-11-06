import { createContext, useContext, useEffect, useRef, useState, type ChangeEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Bug, Check, ChevronDown, Copy, Eye, EyeOff, FileText, FolderGit2, GitBranch, Globe2, KeyRound, Laptop, Lightbulb, ListFilter, LoaderCircle, LockKeyhole, LogOut, Menu, Pencil, Plus, RefreshCw, Search, Settings2, ShieldCheck, Sparkles, Trash2, Upload, Users, X } from "lucide-react";
import { zh, en, type TextKey } from "./i18n.ts";
import { Guide } from "./guide.tsx";
import { memoryTypes, type LocalConfig, type MemoryActivity } from "../shared/types.ts";
import "./style.css";

type Locale = "zh-CN" | "en-US";
const readView = () => {
  const hash = location.hash.slice(1);
  return ["memories", "projects", "repositories", "members", "devices", "audit", "conflicts", "work", "integrations", "settings", "queue", "guide"].includes(hash) ? hash : "memories";
};
const I18n = createContext({ locale: "zh-CN" as Locale, t: (key: string, vars?: Record<string, string | number>): string => key });
const useI18n = () => useContext(I18n);
class ApiError extends Error { constructor(public code: string, public status: number) { super(code); } }
async function api(path: string, body?: unknown, method?: string, extra?: Record<string, string>) {
  let response: Response;
  try {
    response = await fetch(path, { method: method || (body === undefined ? "GET" : "POST"), credentials: "same-origin",
      headers: { "Content-Type": "application/json", "Accept-Language": localStorage.getItem("starmem.locale") || "zh-CN", ...extra },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  } catch { throw new ApiError("connectionFailed", 0); }
  let value: any;
  try { value = await response.json(); } catch { throw new ApiError("internal_error", response.status); }
  if (!response.ok) throw new ApiError(value.error?.code || "error", response.status);
  return value;
}
const code = (error: unknown) => error instanceof ApiError ? error.code : "error";
const formatDate = (value: number | string, locale: string) => value ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(Number(value))) : "-";
const number = (value: number, locale: string) => new Intl.NumberFormat(locale).format(value);
type Memory = Record<string, any>;
type Project = { id: string; name: string; description: string; member_role: string; policy_prompt: string; policy_version: number; memory_count: number; repo_count: number; member_count: number };
type User = { id: string; name: string; role: string; locale: Locale };
type Field = { name: string; label: string; type?: string; value?: string; required?: boolean; minLength?: number; maxLength?: number; placeholder?: string; hint?: string; options?: { value: string; label: string }[] };
type Dialog = { title: string; fields: Field[]; submit: (data: Record<string, string | boolean>) => Promise<void> };
type Confirmation = { title: string; body?: string; action: () => Promise<void> };

function IconButton({ title, onClick, children, disabled = false }: { title: string; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return <button className="icon-button" type="button" title={title} aria-label={title} onClick={onClick} disabled={disabled}>{children}</button>;
}
function Brand({ small = false }: { small?: boolean }) {
  const { t } = useI18n();
  return <div className={`brand ${small ? "small" : ""}`}><img src="/assets/brand.png" alt="" /><span>{t("product")}</span></div>;
}
function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  return <div className="password-input"><input {...props} type={visible ? "text" : "password"} />
    <button type="button" className="icon-button" aria-label={t(visible ? "hidePassword" : "showPassword")}
      title={t(visible ? "hidePassword" : "showPassword")} aria-pressed={visible} onClick={() => setVisible(!visible)}>
      {visible ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>;
}
function Empty({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return <div className="empty"><div className="empty-icon"><FolderGit2 size={25} /></div><h3>{title}</h3>{detail && <p>{detail}</p>}{children}</div>;
}
function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="modal" onCancel={close} onClick={e => { if (e.target === ref.current) close(); }}>
    <header><h2>{title}</h2><IconButton title={t("close")} onClick={close}><X size={19} /></IconButton></header>{children}
  </dialog>;
}
function FormDialog({ dialog, close }: { dialog: Dialog; close: () => void }) {
  const { t } = useI18n();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return <Modal title={dialog.title} close={() => !busy && close()}><form onSubmit={async e => {
    e.preventDefault(); setBusy(true); setError("");
    const form = e.currentTarget;
    const values = Object.fromEntries(new FormData(form)) as Record<string, string | boolean>;
    for (const field of dialog.fields.filter(field => field.type === "checkbox")) {
      values[field.name] = (form.elements.namedItem(field.name) as HTMLInputElement).checked;
    }
    try { await dialog.submit(values); close(); } catch (e) { setError(code(e)); } finally { setBusy(false); }
  }}><div className="form-body">{dialog.fields.map(field => field.type === "checkbox"
    ? <label className="checkbox-field" key={field.name}><input name={field.name} type="checkbox" />{field.label}{field.hint && <small>{field.hint}</small>}</label>
    : <label key={field.name}>{field.label}
    {field.options ? <select name={field.name} defaultValue={field.value} required={field.required}>{field.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
      : field.type === "textarea" ? <textarea name={field.name} defaultValue={field.value} placeholder={field.placeholder} required={field.required} rows={4} />
      : <input name={field.name} type={field.type || "text"} defaultValue={field.value} placeholder={field.placeholder} required={field.required}
        minLength={field.minLength} maxLength={field.maxLength || 500} autoComplete={field.type === "password" ? "new-password" : "off"} />}
      {field.hint && <small className="field-hint">{field.hint}</small>}</label>)}{error && <div role="alert" className="error">{t(error)}</div>}</div><footer><button type="button" className="secondary" onClick={close} disabled={busy}>{t("cancel")}</button>
    <button className="primary" disabled={busy}>{busy ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />}{t("save")}</button></footer></form></Modal>;
}
function ConfirmDialog({ value, close, changed }: { value: Confirmation; close: () => void; changed: () => void }) {
  const { t } = useI18n();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return <Modal title={value.title} close={() => !busy && close()}><div className="form-body">{value.body && <p>{value.body}</p>}{error && <div role="alert" className="error">{t(error)}</div>}</div>
    <footer><button className="secondary" onClick={close} disabled={busy}>{t("cancel")}</button><button className="danger" disabled={busy} onClick={async () => {
      setBusy(true); try { await value.action(); changed(); close(); } catch (e) { setError(code(e)); } finally { setBusy(false); }
    }}>{busy ? <LoaderCircle size={16} className="spin" /> : <Trash2 size={16} />}{t("confirm")}</button></footer></Modal>;
}
function Login({ setup, tokenRequired, onLogin }: { setup: boolean; tokenRequired: boolean; onLogin: () => void }) {
  const { t } = useI18n();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [values, setValues] = useState({ name: "", email: "", password: "", team: "", setupToken: "" });
  const value = (name: keyof typeof values) => ({ value: values[name], onChange: (e: ChangeEvent<HTMLInputElement>) => {
    setValues(current => ({ ...current, [name]: e.target.value })); setError("");
  } });
  return <main className="login-page"><header className="auth-brand"><Brand /></header><section className="login-form">
    <img className="auth-symbol" src="/assets/brand.png" alt="" /><h1>{t(setup ? "setupTitle" : "loginTitle")}</h1>
    <p className="auth-description">{t(setup ? "setupIntro" : "loginIntro")}</p>
    {setup && <ol className="setup-steps" aria-label={t("setupProgress")}>{["adminDetails", "teamDetails"].map((key, i) =>
      <li key={key} aria-current={step === i ? "step" : undefined} className={i <= step ? "step-active" : ""}><span>{i < step ? <Check size={13} /> : i + 1}</span>{t(key)}</li>)}</ol>}
    <form onSubmit={async e => {
      e.preventDefault(); setError("");
      if (setup && step === 0) { setStep(1); return; }
      setBusy(true);
      const { setupToken, ...account } = values;
      const data = setup ? account : { email: values.email, password: values.password };
      try { await api(`/api/auth/${setup ? "setup" : "login"}`, data, undefined, setupToken ? { "X-Setup-Token": setupToken } : {}); onLogin(); }
      catch (e) { setError(code(e)); } finally { setBusy(false); }
    }}>
      {(!setup || step === 0) && <>
        {setup && <label>{t("adminName")}<input name="name" required maxLength={80} autoComplete="name" {...value("name")} /></label>}
        <label>{t(setup ? "adminEmail" : "email")}<input name="email" type="email" required autoComplete="username" maxLength={200} {...value("email")} /></label>
        <div className="auth-field"><label htmlFor="auth-password">{t(setup ? "adminPassword" : "password")}</label><PasswordInput id="auth-password" name="password" required minLength={setup ? 12 : 1} maxLength={128}
          autoComplete={setup ? "new-password" : "current-password"} placeholder={setup ? t("passwordHint") : ""} {...value("password")} /></div>
      </>}
      {setup && step === 1 && <><label>{t("teamName")}<input name="team" required maxLength={100} {...value("team")} /></label>
        <div className="auth-field"><label htmlFor="setup-token">{t("setupToken")}</label><PasswordInput id="setup-token" name="setupToken" required={tokenRequired} autoComplete="off" {...value("setupToken")} /></div>
        <div className="field-hint">{t(tokenRequired ? "setupTokenHelp" : "devSetupTokenHelp")} <a href="#guide">{t("readGuide")}</a></div></>}
      {error && <div role="alert" className="error">{t(error)}</div>}
      <div className="auth-actions">{setup && step === 1 && <button type="button" className="secondary" disabled={busy} onClick={() => { setStep(0); setError(""); }}><ArrowLeft size={16} />{t("previous")}</button>}
        <button className="primary full" disabled={busy}>{busy ? <LoaderCircle size={17} className="spin" /> : <ArrowRight size={17} />}{t(setup ? step === 0 ? "continueSetup" : "setup" : "signIn")}</button></div>
    </form><a className="auth-help" href="#guide"><BookOpen size={16} />{t("guide")}</a></section><div className="login-foot"><ShieldCheck size={14} />{t("footerTeam")}</div></main>;
}
function Detail({ memory, close, retract, canRetract, retry, canReview, saveReview, isLocal, open }: { memory: Memory; close: () => void; retract: () => void; canRetract: boolean; retry?: () => void; canReview: boolean; saveReview: (review: Record<string, string | null>) => Promise<void>; isLocal: boolean; open: (memory: Memory) => void }) {
  const { t, locale } = useI18n();
  const review = memory.review || { validity: "active", superseded_by: null, evidence: "unspecified", stage: "unknown", note: "" };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("details");
  const [activity, setActivity] = useState<{ activity: MemoryActivity[]; evolution: { replacement: Memory | null; predecessors: Memory[] } } | null>(null);
  const activityPath = (id: string) => isLocal ? `/api/local/memories/${id}/activity` : `/api/memories/${id}/activity`;
  useEffect(() => {
    let cancelled = false;
    api(activityPath(memory.id)).then(result => { if (!cancelled) setActivity(result); })
      .catch(e => { if (!cancelled) setError(code(e)); });
    return () => { cancelled = true; };
  }, [memory.id, isLocal]);
  async function openRelated(id: string) {
    setBusy(true); setError("");
    try { open((await api(activityPath(id))).memory); } catch (e) { setError(code(e)); } finally { setBusy(false); }
  }
  async function checkFiles() {
    setBusy(true); setError("");
    try {
      await api(`/api/local/memories/${memory.id}/check-files`, {});
      setActivity(await api(activityPath(memory.id)));
    } catch (e) { setError(code(e)); } finally { setBusy(false); }
  }
  const freshness = activity?.activity.filter(event => event.kind === "freshness").at(-1);
  const memoryLink = (m: Memory) => <button className="memory-relation" key={m.id} disabled={busy} onClick={() => void openRelated(m.id)}>
    <FileText size={16} /><span>{m.title}<small>{m.id}</small></span><ArrowRight size={16} /></button>;
  return <Modal title={t("details")} close={close}><article className="memory-detail"><div className="badges"><span className={`type type-${memory.type}`}>{t(memory.type)}</span><Status state={memory.state || "uploaded"} /></div>
    <h2>{memory.title}</h2><div className="detail-tabs" role="tablist" aria-label={t("details")}>{["details", "activity", "evolution"].map(key => <button type="button" role="tab" key={key}
      id={`tab-${key}`} aria-controls={`panel-${key}`} aria-selected={tab === key} tabIndex={tab === key ? 0 : -1} onClick={() => setTab(key)}
      onKeyDown={event => {
        const tabs = ["details", "activity", "evolution"], index = tabs.indexOf(key);
        const next = event.key === "ArrowRight" ? (index + 1) % tabs.length : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length
          : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
        if (next < 0) return;
        event.preventDefault(); setTab(tabs[next]);
        event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
      }}>{t(key)}</button>)}</div>
    {error && <div role="alert" className="error">{t(error)}</div>}
    {tab === "details" && <div role="tabpanel" id="panel-details" aria-labelledby="tab-details"><p className="summary">{memory.summary}</p>
    {["facts", "decisions", "fixes", "constraints", "files"].map(key => memory[key]?.length ? <section key={key}><h3>{t(key)}</h3>
      <ul>{memory[key].map((item: string, i: number) => <li key={i}>{key === "files" ? <code>{item}</code> : item}</li>)}</ul></section> : null)}
    <dl className="detail-meta">{["repo", "branch", "commit", "agent", "author", "device"].map(key => memory[key] ? <div key={key}><dt>{t(key === "repo" ? "repository" : key)}</dt><dd>{memory[key]}</dd></div> : null)}
      <div><dt>{t("createdAt")}</dt><dd>{formatDate(memory.created_at, locale)}</dd></div>
      {memory.reason && <div><dt>{t("reason")}</dt><dd>{t(memory.reason)}</dd></div>}
      <div><dt>{t("validity")}</dt><dd>{t(review.validity)}</dd></div><div><dt>{t("evidence")}</dt><dd>{t(review.evidence)}</dd></div>
      <div><dt>{t("stage")}</dt><dd>{t(review.stage === "unknown" ? "unknownStage" : review.stage)}</dd></div><div><dt>{t("feedback")}</dt><dd>{t(review.feedback || "none")}</dd></div>
      {memory.attempts > 0 && <div><dt>{t("attempts")}</dt><dd>{number(memory.attempts, locale)}</dd></div>}
      {memory.next_retry && <div><dt>{t("nextRetry")}</dt><dd>{formatDate(memory.next_retry, locale)}</dd></div>}
    </dl>{memory.sources?.length > 0 && <section className="source-list"><h3>{t("sources")}</h3><ul>{memory.sources.map((source: any) => <li key={source.id}><a href={source.url} target="_blank" rel="noreferrer">{source.title || source.locator}</a><span>{t(source.kind)}</span></li>)}</ul></section>}{canReview && <form className="review-form" onSubmit={async e => {
      e.preventDefault(); setBusy(true); setError("");
      try {
        const values = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
        await saveReview({ ...values, superseded_by: values.superseded_by || null });
        close();
      }
      catch (e) { setError(code(e)); } finally { setBusy(false); }
    }}><h3>{t("review")}</h3><div className="form-grid">
      <label>{t("validity")}<select name="validity" aria-label={t("validity")} defaultValue={review.validity}><option value="active">{t("active")}</option><option value="needs_review">{t("needs_review")}</option><option value="superseded">{t("superseded")}</option></select></label>
      <label>{t("evidence")}<select name="evidence" aria-label={t("evidence")} defaultValue={review.evidence}>{["unspecified", "requirement", "proposal", "hypothesis", "verified"].map(v => <option key={v} value={v}>{t(v)}</option>)}</select></label>
      <label>{t("stage")}<select name="stage" aria-label={t("stage")} defaultValue={review.stage}>{["unknown", "modified", "tested", "committed", "deployed"].map(v => <option key={v} value={v}>{t(v === "unknown" ? "unknownStage" : v)}</option>)}</select></label>
      <label>{t("feedback")}<select name="feedback" aria-label={t("feedback")} defaultValue={review.feedback || "none"}>{["none", "helpful", "inaccurate", "outdated"].map(v => <option key={v} value={v}>{t(v)}</option>)}</select></label>
    </div><label>{t("supersededBy")}<input name="superseded_by" defaultValue={review.superseded_by || ""} placeholder={t("memoryId")} /></label>
    <label>{t("correction")}<textarea name="correction" defaultValue={review.correction || ""} maxLength={2000} rows={3} /></label>
    <label>{t("reviewNote")}<textarea name="note" defaultValue={review.note} maxLength={1000} rows={2} /></label>
    <button className="secondary" disabled={busy}><Check size={16} />{t("saveReview")}</button></form>}</div>}
    {tab === "activity" && <div role="tabpanel" id="panel-activity" aria-labelledby="tab-activity">
      {!activity ? <p className="field-hint">{t(error ? "error" : "loading")}</p> : !activity.activity.length ? <p className="field-hint">{t("noActivity")}</p> :
        <ol className="activity-list">{activity.activity.map(event => <li key={event.id}>
          <div className="activity-heading"><strong>{t(`activity_${event.kind}`)}</strong><time>{formatDate(event.created_at, locale)}</time></div>
          <p>{t(event.kind === "freshness" ? `freshness_${event.status}` : ["completed", "blocked", "passed"].includes(event.status) ? `activity_${event.status}` : event.status)}
            {event.reason && <> · {t(event.reason)}</>}</p>
          {event.privacy_scope && <p className="field-hint">{t(`privacy_${event.privacy_scope}`)}</p>}
          {!!event.next_retry && <p className="field-hint">{t("nextRetry")}: {formatDate(event.next_retry, locale)}</p>}
          {event.review && <div className="review-snapshot"><p>{t(event.review.validity)} · {t(event.review.evidence)} · {t(event.review.stage === "unknown" ? "unknownStage" : event.review.stage)}</p>
            {event.review.superseded_by && <code>{event.review.superseded_by}</code>}
            {event.review.note && <p>{event.review.note}</p>}{event.review.correction && <p>{t("correction")}: {event.review.correction}</p>}</div>}
          {!!event.files?.length && <ul>{event.files.map(file => <li key={file}><code>{file}</code></li>)}</ul>}
        </li>)}</ol>}
    </div>}
    {tab === "evolution" && <div role="tabpanel" id="panel-evolution" aria-labelledby="tab-evolution">
      <dl className="detail-meta"><div><dt>{t("validity")}</dt><dd>{t(review.validity)}</dd></div></dl>
      {isLocal && <section className="freshness-section"><div className="section-heading"><h3>{t("fileFreshness")}</h3>
        <button type="button" className="secondary" onClick={() => void checkFiles()} disabled={busy}><RefreshCw size={16} />{t("checkFiles")}</button></div>
        {freshness && <><p role="status">{t(`freshness_${freshness.status}`)}</p><time className="field-hint">{formatDate(freshness.created_at, locale)}</time>
          {!!freshness.files?.length && <ul>{freshness.files.map(file => <li key={file}><code>{file}</code></li>)}</ul>}</>}
      </section>}
      {!activity ? <p className="field-hint">{t(error ? "error" : "loading")}</p> : <>
        <section><h3>{t("replacementMemory")}</h3>{activity.evolution.replacement ? memoryLink(activity.evolution.replacement) :
          <p className="field-hint">{t(review.superseded_by ? "replacementUnavailable" : "noReplacement")}</p>}</section>
        <section><h3>{t("previousMemories")}</h3>{activity.evolution.predecessors.length ? activity.evolution.predecessors.map(memoryLink) : <p className="field-hint">{t("noPredecessors")}</p>}</section>
      </>}
    </div>}
    </article>{(canRetract || retry) && <footer>{retry && <button className="secondary" onClick={retry}><RefreshCw size={16} />{t("retry")}</button>}{canRetract && <button className="danger" onClick={retract}><Trash2 size={16} />{t("retract")}</button>}</footer>}</Modal>;
}
function Status({ state }: { state: string }) {
  const { t } = useI18n();
  return <span className={`status status-${state}`}><span />{t(state)}</span>;
}
function MemoryRows({ memories, open }: { memories: Memory[]; open: (m: Memory) => void }) {
  const { t, locale } = useI18n();
  return <div className="memory-list">{memories.map(memory => {
    const Icon = memory.type === "bugfix" ? Bug : memory.type === "decision" ? GitBranch : memory.type === "feature" ? Sparkles : memory.type === "discovery" ? Lightbulb : FileText;
    const author = memory.author || memory.agent;
    return <button className="memory-row" key={memory.id} onClick={() => open(memory)}>
      <div className={`memory-icon icon-${memory.type}`}><Icon size={19} /></div><div className="memory-main"><div className="memory-heading"><h3>{memory.title}</h3><span className={`type type-${memory.type}`}>{t(memory.type)}</span></div>
        <p>{memory.summary}</p><div className="memory-meta">{author && <span className="memory-author"><span className="author-mark">{author.slice(0, 1).toUpperCase()}</span>{author}</span>}{memory.repo && <span className="repo-inline"><GitBranch size={12} />{memory.repo}</span>}<time>{formatDate(memory.created_at, locale)}</time></div></div>
      <div className="memory-end"><Status state={memory.state || "uploaded"} /><ArrowUpRight size={16} /></div></button>;
  })}</div>;
}

function LocalSettings({ state, changed }: { state: any; changed: () => void }) {
  const { t, locale } = useI18n();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const config = state?.config as LocalConfig | undefined;
  const [modelSource, setModelSource] = useState(config?.model.source || "auto");
  if (!config) return null;
  return <form className="settings-form" onSubmit={async e => {
    e.preventDefault(); setBusy(true); setError(""); setSaved(false);
    const form = e.currentTarget;
    const d = Object.fromEntries(new FormData(form)) as Record<string, string>;
    try {
      await api("/api/local/config", { config: { team_url: d.team_url, locale, model: {
        source: d.model_source, base_url: d.base_url || config.model.base_url, model: d.model || config.model.model,
        api: d.api || config.model.api, reasoning: d.reasoning || config.model.reasoning,
      } },
        ...(d.device_key ? { device_key: d.device_key } : {}), ...(d.model_key ? { model_key: d.model_key } : {}),
      }, "PUT");
      (form.elements.namedItem("device_key") as HTMLInputElement).value = "";
      (form.elements.namedItem("model_key") as HTMLInputElement).value = "";
      changed(); setSaved(true);
    } catch (e) { setError(code(e)); } finally { setBusy(false); }
  }}><section className="settings-section"><h2><Users size={18} />{t("teamConnection")}</h2><Status state={state.device_configured ? "connected" : "disconnected"} />
    <label>{t("teamUrl")}<input name="team_url" type="url" required defaultValue={config.team_url} /></label>
    <label>{t("deviceKey")}<input name="device_key" type="password" autoComplete="off" placeholder={t("keepKey")} /></label></section>
    <section className="settings-section"><h2><Laptop size={18} />{t("model")}</h2><Status state={state.model_configured ? "configured" : "unconfigured"} />
      <label>{t("modelSource")}<select name="model_source" value={modelSource} onChange={e => setModelSource(e.target.value as "auto" | "api")}><option value="auto">{t("autoModel")}</option><option value="api">{t("apiModel")}</option></select></label>
      <p className="field-hint">{t("modelSourceHint")}</p>
      {modelSource === "auto" ? <p className="field-hint">{t("autoModelDetails")}</p> : <>
        <label>{t("modelBaseUrl")}<input name="base_url" type="url" required defaultValue={config.model.base_url} /></label>
        <div className="form-grid"><label>{t("modelName")}<input name="model" required defaultValue={config.model.model} /></label><label>{t("modelApi")}<select name="api" defaultValue={config.model.api}><option value="chat">{t("chat")}</option><option value="responses">{t("responses")}</option></select></label></div>
        <div className="form-grid"><label>{t("modelKey")}<input name="model_key" type="password" autoComplete="off" placeholder={t("keepKey")} /></label><label>{t("reasoning")}<select name="reasoning" defaultValue={config.model.reasoning}>{["none", "low", "medium", "high"].map(v => <option key={v} value={v}>{t(v)}</option>)}</select></label></div>
      </>}
    </section><section className="settings-section"><h2><FileText size={18} />{t("modelUsage")}</h2>
      <div className="table-scroll"><table><thead><tr><th>{t("type")}</th>{["inputTokens", "cachedTokens", "uncachedTokens", "outputTokens"].map(key => <th key={key}>{t(key)}</th>)}<th>{t("time")}</th></tr></thead>
        <tbody>{([["observation", "summaryGeneration"], ["classification", "sharingDecision"]] as const).map(([purpose, label]) => {
          const usage = state.model_usage?.[purpose];
          return <tr key={purpose}><td>{t(label)}</td>{["input_tokens", "cached_tokens", "uncached_tokens", "output_tokens"].map(key => <td key={key}>
            {usage ? usage[key] == null ? t("usageNotReturned") : number(usage[key], locale) : "-"}</td>)}<td>{usage ? formatDate(usage.recorded_at, locale) : t("noModelRequest")}</td></tr>;
        })}</tbody></table></div>
      {!!state.model_usage_daily?.length && <div className="table-scroll usage-history"><table><thead><tr><th>{t("day")}</th><th>{t("repository")}</th><th>{t("model")}</th><th>{t("type")}</th><th>{t("requests")}</th><th>{t("inputTokens")}</th><th>{t("outputTokens")}</th></tr></thead>
        <tbody>{state.model_usage_daily.map((row: any, i: number) => <tr key={`${row.day}-${row.repo}-${row.model}-${row.purpose}-${i}`}><td>{row.day}</td><td>{row.repo || "-"}</td><td>{row.model || "-"}</td><td>{t(row.purpose === "observation" ? "summaryGeneration" : "sharingDecision")}</td>
          <td>{number(Number(row.requests), locale)}</td><td>{row.input_tokens == null ? t("usageNotReturned") : number(Number(row.input_tokens), locale)}</td><td>{row.output_tokens == null ? t("usageNotReturned") : number(Number(row.output_tokens), locale)}</td></tr>)}</tbody></table></div>}
    </section>{error && <div role="alert" className="error">{t(error)}</div>}<div className="settings-actions"><button className="primary" disabled={busy}><Check size={16} />{t("save")}</button>{saved && <span role="status" className="accent">{t("saved")}</span>}</div></form>;
}

function App() {
  const [locale, setLocale] = useState<Locale>((localStorage.getItem("starmem.locale") as Locale) === "en-US" ? "en-US" : "zh-CN");
  const t = (key: string, vars?: Record<string, string | number>) => {
    const dictionary = locale === "en-US" ? en : zh;
    let value: string = dictionary[key as TextKey] || dictionary.unknown;
    for (const [name, replacement] of Object.entries(vars || {})) value = value.replace(`{${name}}`, String(replacement));
    return value;
  };
  const [info, setInfo] = useState<any>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authResolved, setAuthResolved] = useState(false);
  const [view, setView] = useState(readView);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState(localStorage.getItem("starmem.project") || "");
  const [local, setLocal] = useState<any>(null);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [records, setRecords] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [more, setMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [selected, setSelected] = useState<Memory | null>(null);
  const [issuedKey, setIssuedKey] = useState("");
  const [handoff, setHandoff] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const isLocal = info?.mode === "local";
  const project = projects.find(p => p.id === projectId);
  const projectAdmin = project?.member_role === "admin";
  const changed = () => setRevision(n => n + 1);
  const navigate = (next: string) => { setMobileNav(false); if (location.hash !== `#${next}`) location.hash = next; };
  const selectProject = (id: string) => { setRecords([]); setMemories([]); setSelected(null); setProjectId(id); localStorage.setItem("starmem.project", id); setOffset(0); setSearch(""); setQ(""); };
  const mutate = async (path: string, body?: unknown, method?: string) => { await api(path, body, method); changed(); setNotice("saved"); };

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = locale === "zh-CN" ? "星记 StarMem" : "StarMem";
  }, [locale]);
  useEffect(() => {
    const onHash = () => {
      if (readView() === view) { setMobileNav(false); return; }
      setRecords([]); setAccounts([]); setMemories([]); setSelected(null); setDialog(null); setConfirmation(null); setIssuedKey("");
      setView(readView()); setError(""); setSearch(""); setQ(""); setOffset(0); setFilter(""); setMobileNav(false); setLoading(true);
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [view]);
  useEffect(() => {
    if (info && view !== "guide" && (isLocal ? !["memories", "queue", "settings"].includes(view) : view === "queue")) navigate("memories");
  }, [info?.mode, view]);
  useEffect(() => { if (notice) { const timer = setTimeout(() => setNotice(""), 3500); return () => clearTimeout(timer); } }, [notice]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await api("/api/info");
        if (cancelled) return;
        setInfo(result);
        if (result.mode === "team") {
          try {
            const { user } = await api("/api/me");
            if (!cancelled) {
              setUser(user);
              if (!localStorage.getItem("starmem.locale")) { setLocale(user.locale); localStorage.setItem("starmem.locale", user.locale); }
            }
          } catch (e) { if (!(e instanceof ApiError && e.status === 401)) throw e; }
        }
        if (!cancelled) setAuthResolved(true);
      } catch (e) { if (!cancelled) setError(code(e)); }
      finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [authResolved ? "ready" : revision]);
  useEffect(() => {
    if (!info || (!isLocal && !user) || view === "guide") return;
    let cancelled = false;
    (async () => {
      setLoading(true); setError("");
      try {
        if (isLocal) {
          const state = await api("/api/local/state");
          if (!cancelled) {
            setLocal(state);
            if (!localStorage.getItem("starmem.locale")) {
              setLocale(state.config.locale);
              localStorage.setItem("starmem.locale", state.config.locale);
            }
          }
          if (view !== "settings") {
            const result = await api(`/api/local/memories?q=${encodeURIComponent(search)}&state=${encodeURIComponent(filter)}&offset=${offset}&queue=${view === "queue" ? "1" : "0"}`);
            if (!cancelled) { setMemories(result.memories); setMore(result.more); }
          }
        } else {
          const { projects: list } = await api("/api/projects");
          if (cancelled) return;
          setProjects(list);
          const active = list.find((p: Project) => p.id === projectId) || list[0];
          if (active && active.id !== projectId) { selectProject(active.id); return; }
          if (view === "members" && user?.role === "admin") {
            const result = await api("/api/users");
            if (!cancelled) setAccounts(result.users);
          }
          if (view === "devices") {
            const result = await api("/api/devices");
            if (!cancelled) setRecords(result.devices);
          } else if (view === "projects") { /* Project rows use the scoped project list. */ }
          else if (active) {
            if (view === "memories") {
              const result = await api(`/api/projects/${active.id}/memories?q=${encodeURIComponent(search)}&offset=${offset}`);
              if (!cancelled) { setMemories(result.memories); setTotal(result.total); setMore(offset + result.memories.length < result.total); }
            } else if (["repositories", "members", "audit", "conflicts", "work", "integrations"].includes(view)) {
              const suffix = view === "repositories" ? "repos" : view;
              const path = view === "conflicts" ? "conflicts" : view === "work" ? "work-items" : view === "integrations" ? "integrations" : suffix;
              const result = await api(`/api/projects/${active.id}/${path}`);
              if (!cancelled) setRecords(result[view === "repositories" ? "repos" : view === "work" ? "work_items" : view]);
            }
          } else { setMemories([]); setRecords([]); }
        }
      } catch (e) {
        if (!cancelled) { setError(code(e)); if (e instanceof ApiError && e.status === 401) setUser(null); }
      } finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [info?.mode, user?.id, projectId, view, search, filter, offset, revision]);
  useEffect(() => {
    if (!isLocal) return;
    let timer: number | undefined;
    const stop = () => {
      if (timer !== undefined) {
        window.clearInterval(timer);
        timer = undefined;
      }
    };
    const start = () => {
      if (!document.hidden && timer === undefined) timer = window.setInterval(changed, 30000);
    };
    const onVisibilityChange = () => {
      if (document.hidden) stop();
      else { start(); changed(); }
    };
    start();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => { stop(); document.removeEventListener("visibilitychange", onVisibilityChange); };
  }, [isLocal]);

  async function switchLocale(value: Locale) {
    setLocale(value); localStorage.setItem("starmem.locale", value);
    try {
      if (isLocal) await api("/api/local/locale", { locale: value }, "PATCH");
      else if (user) await api("/api/me", { locale: value }, "PATCH");
    } catch (e) { setError(code(e)); }
  }
  const roleOptions = ["member", "admin"].map(v => ({ value: v, label: t(v) }));
  const nameField = (label = t("name"), placeholder = ""): Field => ({ name: "name", label, required: true, placeholder });
  function createProject() {
    setDialog({ title: t("newProject"), fields: [nameField(t("name"), t("projectPlaceholder")), { name: "description", label: t("description"), type: "textarea" }],
      submit: async data => { const result = await api("/api/projects", data); selectProject(result.id); changed(); } });
  }
  function addRepo() {
    setDialog({ title: t("addRepo"), fields: [
      { name: "repo", label: t("repository"), required: true, placeholder: t("repoPlaceholder") },
      { name: "proxy_url", label: t("proxyUrl"), type: "url", placeholder: t("proxyOptional"), hint: t("cloudProxyHint") },
      { name: "proxy_username", label: t("proxyUsername"), maxLength: 300, placeholder: t("proxyOptional") },
      { name: "proxy_password", label: t("proxyPassword"), type: "password", maxLength: 1000, placeholder: t("proxyOptional") },
    ],
      submit: data => mutate(`/api/projects/${projectId}/repos`, data) });
  }
  function editRepoProxy(repo: any) {
    setDialog({ title: t("editRepoProxy"), fields: [
      { name: "repo", label: t("repository"), required: true, value: repo.repo },
      { name: "proxy_url", label: t("proxyUrl"), type: "url", value: repo.proxy_url, placeholder: t("proxyOptional"), hint: t("cloudProxyHint") },
      { name: "proxy_username", label: t("proxyUsername"), maxLength: 300, placeholder: t("keepProxyCredential") },
      { name: "proxy_password", label: t("proxyPassword"), type: "password", maxLength: 1000, placeholder: t("keepProxyCredential") },
      { name: "clear_proxy_credentials", label: t("clearProxyCredentials"), type: "checkbox", hint: t("clearProxyCredentialsHint") },
    ], submit: data => mutate(`/api/projects/${projectId}/repos/proxy`, data, "PUT") });
  }
  function createAccount() {
    setDialog({ title: t("createAccount"), fields: [nameField(), { name: "email", label: t("email"), type: "email", required: true },
      { name: "password", label: t("password"), type: "password", required: true, minLength: 12, maxLength: 128, placeholder: t("passwordHint") },
      { name: "role", label: t("role"), options: roleOptions, value: "member" }], submit: data => mutate("/api/users", data) });
  }
  async function addMember() {
    try {
      const { users } = await api("/api/users");
      setDialog({ title: t("addMember"), fields: [{ name: "user_id", label: t("member"), required: true,
        options: users.filter((u: any) => !u.disabled).map((u: any) => ({ value: u.id, label: `${u.name} · ${u.email}` })) },
        { name: "role", label: t("role"), options: roleOptions, value: "member" }], submit: data => mutate(`/api/projects/${projectId}/members`, data) });
    } catch (e) { setError(code(e)); }
  }
  function createDevice() {
    setDialog({ title: t("newDevice"), fields: [nameField(t("deviceName"), t("devicePlaceholder"))], submit: async data => {
      const result = await api("/api/devices", data); setIssuedKey(result.key); changed();
    } });
  }
  function addNote() {
    setDialog({ title: t("addNote"), fields: [{ name: "title", label: t("title"), placeholder: t("noteTitle"), required: true },
      { name: "type", label: t("type"), value: "discovery", options: memoryTypes.map(value => ({ value, label: t(value) })) },
      { name: "summary", label: t("summary"), type: "textarea", placeholder: t("noteSummary"), required: true }],
      submit: data => mutate("/api/local/memories", { ...data, facts: [], decisions: [], fixes: [], constraints: [], files: [] }) });
  }
  function createWorkItem() {
    setDialog({ title: t("newWorkItem"), fields: [
      { name: "kind", label: t("kind"), value: "task", options: [{ value: "task", label: t("task") }, { value: "risk", label: t("risk") }] },
      { name: "title", label: t("title"), required: true }, { name: "description", label: t("description"), type: "textarea" },
      { name: "priority", label: t("priority"), value: "medium", options: ["low", "medium", "high", "critical"].map(v => ({ value: v, label: t(v) })) },
      { name: "owner", label: t("owner") }, { name: "due_date", label: t("dueDate"), type: "date" },
    ], submit: data => mutate(`/api/projects/${projectId}/work-items`, data) });
  }
  function askRetract(memory: Memory) {
    setSelected(null);
    setConfirmation({ title: t("confirmRetract"), body: t("confirmRetractBody"),
      action: () => mutate(isLocal ? `/api/local/memories/${memory.id}/retract` : `/api/memories/${memory.id}/retract`, {}) });
  }
  async function openHandoff() {
    try {
      const result = await api(isLocal ? `/api/local/handoff?q=${encodeURIComponent(search)}` : `/api/projects/${projectId}/handoff`);
      setHandoff(result.brief);
    } catch (e) { setError(code(e)); }
  }
  async function saveReview(memory: Memory, review: Record<string, string | null>) {
    await api(isLocal ? `/api/local/memories/${memory.id}/review` : `/api/memories/${memory.id}/review`, review, "PUT");
    changed();
  }
  const language = <label className="language"><Globe2 size={15} /><select aria-label={t("language")} value={locale} onChange={e => void switchLocale(e.target.value as Locale)}>
    <option value="zh-CN">简体中文</option><option value="en-US">English</option></select></label>;
  const title = isLocal ? view === "memories" ? t("privateMemories") : t(view) : t(view);
  const nav = isLocal ? [
    { key: "memories", icon: FileText, label: "privateMemories" }, { key: "queue", icon: Upload, label: "queue" }, { key: "settings", icon: Settings2, label: "settings" },
  ] : [
    { key: "memories", icon: FileText, label: "memories" }, { key: "projects", icon: FolderGit2, label: "projects" },
    { key: "repositories", icon: GitBranch, label: "repositories" }, { key: "members", icon: Users, label: "members" },
    { key: "conflicts", icon: ShieldCheck, label: "conflicts" }, { key: "work", icon: Check, label: "workItems" },
    { key: "integrations", icon: Globe2, label: "integrations" }, { key: "devices", icon: KeyRound, label: "devices" },
    ...(projectAdmin ? [{ key: "audit", icon: ShieldCheck, label: "audit" }, { key: "settings", icon: Settings2, label: "settings" }] : []),
  ];
  const stats = local?.stats || {};
  const localTotal = Object.values(stats).reduce<number>((sum, n) => sum + Number(n), 0);
  const visibleMemories = isLocal && view === "queue" && !filter ? memories.filter(m => ["pending_classification", "approved", "failed_retrying"].includes(m.state)) : memories;

  return <I18n.Provider value={{ locale, t }}>
    {view === "guide" ? <Guide locale={locale} brand={<Brand />} language={language} />
    : !info ? <div className="initial"><Brand />{error ? <><p role="alert">{t(error)}</p><button className="secondary" onClick={changed}>{t("retry")}</button></> : <LoaderCircle className="spin" />}</div>
    : !isLocal && !user ? <><div className="login-language">{language}</div><Login setup={!!info.setup_required} tokenRequired={info.setup_token_required !== false} onLogin={() => { setAuthResolved(false); changed(); }} /></>
    : <div className="app-shell">
      <aside className={`sidebar ${mobileNav ? "mobile-open" : ""}`}><Brand /><div className="workspace-label">{t(isLocal ? "localWorkspace" : "teamWorkspace")}</div>
        {!isLocal && <div className="project-picker"><FolderGit2 size={15} /><select aria-label={t("project")} value={projectId} onChange={e => selectProject(e.target.value)}>
          {!projects.length && <option value="">{t("noProject")}</option>}{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select><ChevronDown size={13} /></div>}
        <nav aria-label={t("overview")}>{nav.map(({ key, icon: Icon, label }) => <div className="nav-item" key={key}>
          {!isLocal && key === "repositories" && <div className="nav-group">{t("manage")}</div>}
          <button className={view === key ? "nav-active" : ""} onClick={() => navigate(key)} aria-current={view === key ? "page" : undefined}>
          <Icon size={17} /><span>{t(label)}</span>{key === "queue" && stats.failed_retrying > 0 && <span className="nav-count">{number(stats.failed_retrying, locale)}</span>}</button></div>)}</nav>
        <div className="sidebar-bottom"><a className="sidebar-help" href="#guide"><BookOpen size={17} />{t("guide")}<ArrowUpRight size={14} /></a><div className="sidebar-status"><span className="live-dot" />{t(isLocal ? "footerLocal" : "footerTeam")}</div>
          {!isLocal && <div className="user-line"><span className="avatar">{user?.name.slice(0, 1)}</span><div><strong>{user?.name}</strong><small>{t(user?.role || "member")}</small></div>
            <IconButton title={t("signOut")} onClick={async () => { await api("/api/auth/logout", {}); setUser(null); }}><LogOut size={16} /></IconButton></div>}</div>
      </aside>
      {mobileNav && <button className="nav-scrim" aria-label={t("close")} onClick={() => setMobileNav(false)} />}
      <div className="app-main"><header className="topbar"><div className="topbar-left"><span className="mobile-menu"><IconButton title={t("overview")} onClick={() => setMobileNav(!mobileNav)}><Menu size={20} /></IconButton></span>
        <span>{t(isLocal ? "localWorkspace" : "teamWorkspace")}</span><span className="breadcrumb-slash">/</span><strong>{isLocal ? local?.context?.repo?.split("/").slice(-1)[0] || t("privateMemories") : project?.name || t("projects")}</strong></div>
        <div className="topbar-actions"><a className="topbar-help" href="#guide" title={t("guide")}><BookOpen size={16} /><span>{t("guide")}</span></a>{language}</div></header>
        <main className="content"><div className="page-heading"><div><h1>{title}</h1>{!isLocal && project?.description && <p className="page-description">{project.description}</p>}</div><div className="heading-actions">
          <IconButton title={t("refresh")} onClick={changed} disabled={loading}><RefreshCw size={17} className={loading ? "spin" : ""} /></IconButton>
          {["memories", "queue"].includes(view) && (isLocal ? local?.context?.repo : projectId) && <button className="secondary" onClick={() => void openHandoff()}><FileText size={16} />{t("handoff")}</button>}
          {isLocal && view === "memories" && <button className="primary" onClick={addNote}><Plus size={16} />{t("addNote")}</button>}
          {isLocal && view === "queue" && <button className="primary" onClick={async () => { try { await api("/api/local/process", {}); changed(); } catch (e) { setError(code(e)); } }}><RefreshCw size={16} />{t("process")}</button>}
          {!isLocal && view === "projects" && user?.role === "admin" && <button className="primary" onClick={createProject}><Plus size={16} />{t("newProject")}</button>}
          {!isLocal && view === "repositories" && projectAdmin && <button className="primary" onClick={addRepo}><Plus size={16} />{t("addRepo")}</button>}
          {!isLocal && view === "members" && projectAdmin && user?.role === "admin" && <button className="primary" onClick={() => void addMember()}><Plus size={16} />{t("addMember")}</button>}
          {!isLocal && view === "work" && <button className="primary" onClick={createWorkItem}><Plus size={16} />{t("newWorkItem")}</button>}
          {!isLocal && view === "devices" && <button className="primary" onClick={createDevice}><Plus size={16} />{t("newDevice")}</button>}
        </div></div>
        {error && <div role="alert" className="error page-alert">{t(error)}</div>}{notice && <div role="status" className="toast"><Check size={16} />{t(notice)}</div>}
        {(isLocal ? !!local : !loading) && view === "memories" && !search && (isLocal ? !local?.model_configured || !local?.device_configured : !project || project.repo_count === 0) &&
          <section className="onboarding" aria-label={t("getStarted")}><div className="onboarding-heading"><div><span className="eyebrow">{t("getStarted")}</span><h2>{t(isLocal ? "connectWorkspace" : "prepareProject")}</h2></div><a href="#guide">{t("readGuide")}<ArrowUpRight size={14} /></a></div>
            <div className="onboarding-steps">{(isLocal ? [
              { title: "teamConnection", done: !!local?.device_configured, action: () => navigate("settings"), icon: Users },
              { title: "model", done: !!local?.model_configured, action: () => navigate("settings"), icon: Laptop },
              { title: "agentSetup", done: false, action: () => navigate("guide"), icon: BookOpen },
            ] : [
              { title: "newProject", done: !!project, action: user?.role === "admin" ? createProject : undefined, icon: FolderGit2 },
              { title: "addRepo", done: !!project?.repo_count, action: projectAdmin ? () => navigate("repositories") : undefined, icon: GitBranch },
              { title: "newDevice", done: false, action: () => navigate("devices"), icon: KeyRound },
            ]).map(({ title, done, action, icon: Icon }, i) => <button key={title} disabled={done || !action} onClick={action}><span className={`onboarding-number ${done ? "done" : ""}`}>{done ? <Check size={16} /> : i + 1}</span><Icon size={17} /><strong>{t(title)}</strong>{!done && <ArrowRight size={16} />}</button>)}</div></section>}
        {["memories", "queue"].includes(view) && <>
          <div className="stats-band">{(isLocal ? [
            ["totalMemories", localTotal, FileText], ["sharedMemories", stats.uploaded || 0, Upload],
            ["pending", (stats.pending_classification || 0) + (stats.approved || 0), ListFilter], ["localOnly", stats.local_only || 0, LockKeyhole],
          ] : [["sharedMemories", project?.memory_count || 0, FileText], ["repoCount", project?.repo_count || 0, GitBranch], ["memberCount", project?.member_count || 0, Users]]).map(([label, value, Icon]: any) => <div className="stat" key={label}><Icon size={16} /><span>{t(label)}</span><strong>{number(value, locale)}</strong></div>)}</div>
          <div className={`memory-layout ${isLocal ? "" : "team-memory-layout"}`}><section className="records-section">
            <div className="records-toolbar"><div className="list-heading"><FileText size={16} /><h2>{t(view === "queue" ? "pendingMemories" : "allMemories")}</h2><span>{number(isLocal ? visibleMemories.length : total, locale)}</span></div><form className="search" onSubmit={e => { e.preventDefault(); setSearch(q); setOffset(0); }}><Search size={16} />
              <input aria-label={t("search")} placeholder={t("searchPlaceholder")} value={q} onChange={e => setQ(e.target.value)} /><button title={t("searchAction")} aria-label={t("searchAction")}><ArrowRight size={16} /></button></form>
              {isLocal && <select aria-label={t("status")} value={filter} onChange={e => { setFilter(e.target.value); setOffset(0); }}><option value="">{t("all")}</option>
                {(view === "queue" ? ["pending_classification", "approved", "failed_retrying"] : ["uploaded", "local_only", "pending_classification", "approved", "failed_retrying", "retracted"]).map(s => <option key={s} value={s}>{t(s)}</option>)}</select>}
              </div>
            {loading && !visibleMemories.length ? <div className="loading"><LoaderCircle className="spin" size={20} />{t("loading")}</div> : visibleMemories.length ?
              <MemoryRows memories={visibleMemories} open={setSelected} /> : <Empty title={t(view === "queue" ? "noQueue" : "noMemories")} detail={t(view === "queue" ? "noQueueDetail" : "noMemoriesDetail")}>
                <a className="secondary" href="#guide"><BookOpen size={16} />{t("readGuide")}</a></Empty>}
            {(offset > 0 || more) && <div className="pagination"><button className="secondary" disabled={offset === 0} onClick={() => setOffset(n => Math.max(0, n - 50))}><ArrowLeft size={15} />{t("previous")}</button>
              <button className="secondary" disabled={!more} onClick={() => setOffset(n => n + 50)}>{t("next")}<ArrowRight size={15} /></button></div>}
          </section>{isLocal && <aside className="context-panel"><div className="context-title"><ShieldCheck size={17} /><h2>{t("localStatus")}</h2></div>
            <ContextItem label={t("repository")} value={local?.context?.repo || t("noRepoContext")} /><ContextItem label={t("branch")} value={local?.context?.branch || "-"} />
              <ContextItem label={t("project")} value={local?.project?.name || t("unregisteredRepo")} /><div className="context-row"><span>{t("teamConnection")}</span><Status state={local?.device_configured ? "connected" : "disconnected"} /></div>
              <div className="context-row"><span>{t("model")}</span><Status state={local?.model_configured ? "configured" : "unconfigured"} /></div>
              {local?.observer_error && <div className="context-warning">{t(local.observer_error)}</div>}{local?.connection_error && <div className="context-warning">{t(local.connection_error)}</div>}
              <ContextItem label={t("lastProcessed")} value={formatDate(local?.last_processed_at, locale)} />
              <button className="text-button" onClick={() => navigate("settings")}>{t("settings")}<ArrowRight size={15} /></button>
          </aside>}</div>
        </>}
        {!isLocal && view === "projects" && (projects.length ? <div className="table-scroll"><table><thead><tr><th>{t("project")}</th><th>{t("sharedMemories")}</th><th>{t("repoCount")}</th><th>{t("memberCount")}</th><th>{t("role")}</th><th /></tr></thead>
          <tbody>{projects.map(p => <tr key={p.id}><td><strong>{p.name}</strong><small>{p.description}</small></td><td>{number(p.memory_count, locale)}</td><td>{number(p.repo_count, locale)}</td><td>{number(p.member_count, locale)}</td><td>{t(p.member_role)}</td>
            <td><IconButton title={t("viewAll")} onClick={() => { selectProject(p.id); navigate("memories"); }}><ArrowRight size={17} /></IconButton></td></tr>)}</tbody></table></div> : <Empty title={t("noProject")} detail={t("noProjectDetail")}>{user?.role === "admin" && <button className="primary" onClick={createProject}><Plus size={16} />{t("newProject")}</button>}</Empty>)}
        {!isLocal && view === "repositories" && (records.length ? <div className="table-scroll"><table><thead><tr><th>{t("repository")}</th><th>{t("project")}</th><th>{t("proxy")}</th><th /></tr></thead><tbody>
          {records.map(r => <tr key={r.repo}><td><span className="cell-with-icon"><GitBranch size={17} /><code>{r.repo}</code></span></td><td>{project?.name}</td><td><Status state={r.proxy_configured ? "configured" : "unconfigured"} /></td><td>{projectAdmin && <span className="row-actions"><IconButton title={t("editRepoProxy")} onClick={() => editRepoProxy(r)}><Pencil size={16} /></IconButton><IconButton title={t("remove")} onClick={() => setConfirmation({ title: t("confirmRemove"), action: () => mutate(`/api/projects/${projectId}/repos`, { repo: r.repo }, "DELETE") })}><Trash2 size={16} /></IconButton></span>}</td></tr>)}</tbody></table></div> : <Empty title={t("noRepos")} detail={t("noReposDetail")} />)}
        {!isLocal && view === "members" && <>
          {records.length ? <div className="table-scroll"><table><thead><tr><th>{t("member")}</th><th>{t("email")}</th><th>{t("role")}</th><th>{t("createdAt")}</th><th /></tr></thead><tbody>
            {records.map(r => <tr key={r.id}><td><span className="cell-with-icon"><span className="avatar">{r.name.slice(0, 1)}</span><strong>{r.name}</strong></span></td><td>{r.email}</td><td>{t(r.role)}</td><td>{formatDate(r.joined_at, locale)}</td><td>{projectAdmin && r.id !== user?.id && <IconButton title={t("remove")} onClick={() => setConfirmation({ title: t("confirmRemove"), action: () => mutate(`/api/projects/${projectId}/members/${r.id}`, undefined, "DELETE") })}><Trash2 size={16} /></IconButton>}</td></tr>)}
          </tbody></table></div> : <Empty title={t("noMembers")} />}
          {user?.role === "admin" && <section className="accounts-section"><div className="section-heading"><h2>{t("account")}</h2><button className="secondary" onClick={createAccount}><Plus size={15} />{t("createAccount")}</button></div>
            <div className="table-scroll"><table><thead><tr><th>{t("name")}</th><th>{t("email")}</th><th>{t("role")}</th><th>{t("status")}</th><th /></tr></thead><tbody>{accounts.map(r => <tr key={r.id}><td>{r.name}</td><td>{r.email}</td><td>{t(r.role)}</td><td><Status state={r.disabled ? "disabled" : "active"} /></td><td>{r.id !== user.id && <button className="text-button" onClick={() => setConfirmation({ title: t(r.disabled ? "enable" : "confirmDisable"), action: () => mutate(`/api/users/${r.id}`, { disabled: !r.disabled }, "PATCH") })}>{t(r.disabled ? "enable" : "disable")}</button>}</td></tr>)}</tbody></table></div></section>}
        </>}
        {!isLocal && view === "devices" && (records.length ? <div className="table-scroll"><table><thead><tr><th>{t("device")}</th><th>{t("member")}</th><th>{t("deviceKey")}</th><th>{t("status")}</th><th>{t("createdAt")}</th><th /></tr></thead><tbody>
          {records.map(r => <tr key={r.id}><td><span className="cell-with-icon"><Laptop size={18} /><strong>{r.name}</strong></span></td><td>{r.user_name}</td><td><code>****{r.key_suffix}</code></td><td><Status state={r.revoked_at ? "revoked" : "active"} /></td><td>{formatDate(r.created_at, locale)}</td><td>{!r.revoked_at && <IconButton title={t("revoke")} onClick={() => setConfirmation({ title: t("confirmRevoke"), body: t("confirmRevokeBody"), action: () => mutate(`/api/devices/${r.id}/revoke`, {}) })}><Trash2 size={16} /></IconButton>}</td></tr>)}</tbody></table></div> : <Empty title={t("noDevices")} detail={t("noDevicesDetail")} />)}
        {!isLocal && view === "audit" && (records.length ? <div className="table-scroll"><table><thead><tr><th>{t("action")}</th><th>{t("actor")}</th><th>{t("target")}</th><th>{t("reason")}</th><th>{t("time")}</th></tr></thead><tbody>{records.map(r => <tr key={r.id}><td>{t(r.action)}</td><td>{r.actor_name}</td><td><code className="truncate-id">{r.target_id}</code></td><td>{t(r.reason)}</td><td>{formatDate(r.created_at, locale)}</td></tr>)}</tbody></table></div> : <Empty title={t("noAudit")} />)}
        {!isLocal && view === "conflicts" && (records.length ? <div className="table-scroll"><table><thead><tr><th>{t("status")}</th><th>{t("memory")}</th><th>{t("conflictReason")}</th><th>{t("time")}</th><th /></tr></thead><tbody>{records.map(r => <tr key={r.id}><td><Status state={r.status} /></td><td><button className="text-button" onClick={() => setSelected(r.memory_a)}>{r.memory_a.title}</button><br /><button className="text-button" onClick={() => setSelected(r.memory_b)}>{r.memory_b.title}</button></td><td>{r.reason}</td><td>{formatDate(r.created_at, locale)}</td><td>{projectAdmin && r.status === "open" && <button className="text-button" onClick={() => mutate(`/api/conflicts/${r.id}`, { status: "resolved" }, "PATCH")}>{t("resolve")}</button>}</td></tr>)}</tbody></table></div> : <Empty title={t("noConflicts")} detail={t("noConflictsDetail")} />)}
        {!isLocal && view === "work" && (records.length ? <div className="table-scroll"><table><thead><tr><th>{t("kind")}</th><th>{t("title")}</th><th>{t("status")}</th><th>{t("priority")}</th><th>{t("owner")}</th><th>{t("dueDate")}</th><th /></tr></thead><tbody>{records.map(r => <tr key={r.id}><td>{t(r.kind)}</td><td><strong>{r.title}</strong><small>{r.description}</small></td><td>{t(r.status)}</td><td>{t(r.priority)}</td><td>{r.owner || "-"}</td><td>{r.due_date || "-"}</td><td>{projectAdmin && <IconButton title={t("remove")} onClick={() => setConfirmation({ title: t("confirmRemove"), action: () => mutate(`/api/work-items/${r.id}`, undefined, "DELETE") })}><Trash2 size={16} /></IconButton>}</td></tr>)}</tbody></table></div> : <Empty title={t("noWorkItems")} detail={t("noWorkItemsDetail")} />)}
        {!isLocal && view === "integrations" && (records.length ? <div className="table-scroll"><table><thead><tr><th>{t("repository")}</th><th>{t("provider")}</th><th>{t("status")}</th><th>{t("link")}</th></tr></thead><tbody>{records.map(r => <tr key={r.repo}><td><code>{r.repo}</code></td><td>{r.provider}</td><td><Status state={r.configured ? "configured" : "available"} /></td><td>{r.url && <a href={r.url} target="_blank" rel="noreferrer"><ArrowUpRight size={15} /></a>}</td></tr>)}</tbody></table></div> : <Empty title={t("noIntegrations")} detail={t("noIntegrationsDetail")} />)}
        {view === "settings" && (isLocal ? <LocalSettings key={local?.config?.team_url} state={local} changed={changed} /> : project && <form className="settings-form" key={project.id} onSubmit={async e => {
          e.preventDefault(); const data = Object.fromEntries(new FormData(e.currentTarget)); try { await mutate(`/api/projects/${project.id}`, data, "PATCH"); } catch (e) { setError(code(e)); }
        }}><section className="settings-section"><h2>{t("project")}</h2><label>{t("name")}<input name="name" defaultValue={project.name} required maxLength={100} /></label>
          <label>{t("description")}<textarea name="description" defaultValue={project.description} rows={3} maxLength={1000} /></label></section>
          <section className="settings-section"><div className="section-heading"><h2>{t("policy")}</h2><span>{t("policyVersion")} {project.policy_version}</span></div><label>{t("policy")}<textarea name="policy_prompt" defaultValue={project.policy_prompt} placeholder={t("policyPlaceholder")} rows={6} maxLength={4000} /></label></section>
          <button className="primary"><Check size={16} />{t("save")}</button></form>)}
      </main><footer className="page-footer"><span>StarMem</span><span>{t(isLocal ? "footerLocal" : "footerTeam")}</span></footer></div>
    </div>}
    {dialog && <FormDialog dialog={dialog} close={() => setDialog(null)} />}
    {confirmation && <ConfirmDialog value={confirmation} close={() => setConfirmation(null)} changed={changed} />}
    {selected && <Detail key={`${isLocal}-${selected.id}`} memory={selected} isLocal={isLocal} open={setSelected} close={() => setSelected(null)} canRetract={isLocal ? selected.state === "uploaded" : projectAdmin || selected.user_id === user?.id}
      canReview={selected.state !== "retracted" && (!isLocal || selected.state !== "uploaded") && (isLocal || projectAdmin || selected.user_id === user?.id)} saveReview={review => saveReview(selected, review)} retract={() => askRetract(selected)}
      retry={isLocal && selected.state === "failed_retrying" ? async () => {
        try { await mutate(`/api/local/memories/${selected.id}/retry`, {}); setSelected(null); } catch (e) { setError(code(e)); }
      } : undefined} />}
    {issuedKey && <Modal title={t("keyIssued")} close={() => setIssuedKey("")}><div className="form-body"><p>{t("keyOnce")}</p><div className="key-output"><input type="password" value={issuedKey} readOnly aria-label={t("deviceKey")} />
      <IconButton title={t("copy")} onClick={async () => { try { await navigator.clipboard.writeText(issuedKey); setNotice("copied"); } catch { setError("error"); } }}><Copy size={18} /></IconButton></div></div><footer><button className="primary" onClick={() => setIssuedKey("")}>{t("close")}</button></footer></Modal>}
    {handoff && <Modal title={t("handoff")} close={() => setHandoff("")}><div className="form-body"><pre className="handoff-output">{handoff}</pre></div></Modal>}
  </I18n.Provider>;
}
function ContextItem({ label, value }: { label: string; value: string }) {
  return <div className="context-item"><span>{label}</span><strong>{value}</strong></div>;
}
createRoot(document.getElementById("root")!).render(<App />);
