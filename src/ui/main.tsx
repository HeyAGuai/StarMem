import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Bug, Check, ChevronDown, FileText, FolderGit2, GitBranch, Globe2, KeyRound, Laptop, Lightbulb, ListFilter, LoaderCircle, LockKeyhole, LogIn, LogOut, Menu, Moon, Pause, Pencil, Play, Plus, RefreshCw, Search, Settings2, ShieldCheck, Sparkles, Sun, Trash2, Upload, Users, X } from "lucide-react";
import { zh, en, type TextKey } from "./i18n.ts";
import { Guide } from "./guide.tsx";
import { memoryTypes, type LocalConfig, type MemoryActivity } from "../shared/types.ts";
import { api, appUrl, ApiError, errorCode as code } from "./api.ts";
import { I18n, useI18n, type Locale } from "./context.tsx";
import { AsyncAction, CopyContent, DialogPresence, DiscardPrompt, Loading, PanelError, PasswordInput, SelectControl, Tabs, useUnloadGuard } from "./controls.tsx";
import { CommitLookup, LocalAccountLogin, ProjectSettings, UsagePanel, WorkDetail } from "./panels.tsx";
import { ManualShare } from "./sharing.tsx";
import { AmbientBackground } from "./motion.tsx";
import { ProjectDirectory, rememberProject, type Project } from "./projects.tsx";
import { TeamNavigation } from "./team-navigation.tsx";
import "./style.css";
import "./workspace.css";
import "./projects.css";
import "./workbench.css";

const readView = () => {
  const hash = location.hash.slice(1);
  return ["memories", "shared", "projects", "repositories", "members", "devices", "audit", "conflicts", "work", "integrations", "settings", "queue", "guide"].includes(hash) ? hash : "memories";
};
const formatDate = (value: number | string, locale: string) => value ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(Number(value))) : "-";
const number = (value: number, locale: string) => new Intl.NumberFormat(locale).format(value);
type Memory = Record<string, any>;
type User = { id: string; name: string; role: string; locale: Locale };
type Field = { name: string; label: string; type?: string; value?: string; required?: boolean; minLength?: number; maxLength?: number; placeholder?: string; hint?: string; options?: { value: string; label: string }[] };
type Dialog = { title: string; fields: Field[]; submit: (data: Record<string, string | boolean>) => Promise<void> };
type Confirmation = { title: string; body?: string; action: () => Promise<void> };

function IconButton({ title, onClick, children, disabled = false }: { title: string; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return <button className="icon-button" type="button" title={title} aria-label={title} onClick={onClick} disabled={disabled}>{children}</button>;
}
function Brand({ small = false }: { small?: boolean }) {
  const { t } = useI18n();
  return <div className={`brand ${small ? "small" : ""}`}><svg viewBox="0 0 36 36" aria-hidden="true"><path fill="currentColor" d="M18 2 34 11 18 20 2 11Z" /><path fill="var(--text)" d="m2 18 7-4 9 5 9-5 7 4-16 9Z" /><path fill="currentColor" d="m2 25 7-4 9 5 9-5 7 4-16 9Z" /></svg><span>{t("product")}</span></div>;
}
function Empty({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return <div className="empty"><div className="empty-icon"><FolderGit2 size={25} /></div><h3>{title}</h3>{detail && <p>{detail}</p>}{children}</div>;
}
function Modal({ title, children, close, drawer = false, busy = false }: { title: string; children: ReactNode; close: () => void; drawer?: boolean; busy?: boolean }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className={`modal ${drawer ? "drawer" : ""}`} onCancel={e => { e.preventDefault(); if (!busy) close(); }} onClick={e => { if (e.target === ref.current && !busy) close(); }}>
    <header><h2>{title}</h2><IconButton title={t("close")} onClick={close} disabled={busy}><X size={19} /></IconButton></header>{children}
  </dialog>;
}
function FormDialog({ dialog, close }: { dialog: Dialog; close: () => void }) {
  const { t } = useI18n();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false), [discard, setDiscard] = useState(false);
  useUnloadGuard(dirty);
  const dismiss = () => { if (!busy) dirty ? setDiscard(true) : close(); };
  return <><Modal title={dialog.title} close={dismiss} busy={busy}><form onInput={() => setDirty(true)} onChange={() => setDirty(true)} onSubmit={async e => {
    e.preventDefault(); setBusy(true); setError("");
    const form = e.currentTarget;
    const values = Object.fromEntries(new FormData(form)) as Record<string, string | boolean>;
    for (const field of dialog.fields.filter(field => field.type === "checkbox")) {
      values[field.name] = (form.elements.namedItem(field.name) as HTMLInputElement).checked;
    }
    try { await dialog.submit(values); close(); } catch (e) { setError(code(e)); } finally { setBusy(false); }
  }}><fieldset disabled={busy} className="form-body">{dialog.fields.map(field => field.type === "checkbox"
    ? <label className="checkbox-field" key={field.name}><input name={field.name} type="checkbox" />{field.label}{field.hint && <small>{field.hint}</small>}</label>
    : <label key={field.name}>{field.label}
    {field.options ? <select name={field.name} defaultValue={field.value} required={field.required}>{field.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
      : field.type === "textarea" ? <textarea name={field.name} defaultValue={field.value} placeholder={field.placeholder} required={field.required} rows={4} />
      : field.type === "password" ? <PasswordInput name={field.name} aria-label={field.label} defaultValue={field.value} placeholder={field.placeholder} required={field.required} minLength={field.minLength} maxLength={field.maxLength || 500} autoComplete="new-password" />
      : <input name={field.name} type={field.type || "text"} defaultValue={field.value} placeholder={field.placeholder} required={field.required}
        minLength={field.minLength} maxLength={field.maxLength || 500} autoComplete={field.type === "password" ? "new-password" : "off"} />}
      {field.hint && <small className="field-hint">{field.hint}</small>}</label>)}{error && <div role="alert" className="error">{t(error)}</div>}</fieldset><footer><button type="button" className="secondary" onClick={dismiss} disabled={busy}>{t("cancel")}</button>
    <button className="primary" aria-busy={busy} disabled={busy}>{busy ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />}{t("save")}</button></footer></form></Modal>
    <DialogPresence>{discard && <DiscardPrompt keep={() => setDiscard(false)} discard={close} />}</DialogPresence></>;
}
function ConfirmDialog({ value, close, changed }: { value: Confirmation; close: () => void; changed: () => void }) {
  const { t } = useI18n();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return <Modal title={value.title} busy={busy} close={() => !busy && close()}><div className="form-body">{value.body && <p>{value.body}</p>}{error && <div role="alert" className="error">{t(error)}</div>}</div>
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
    <div className="auth-symbol"><Brand /></div><h1>{t(setup ? "setupTitle" : "loginTitle")}</h1>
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
      <fieldset disabled={busy} className="auth-fields">{(!setup || step === 0) && <>
        {setup && <label>{t("adminName")}<input name="name" required maxLength={80} autoComplete="name" {...value("name")} /></label>}
        <label>{t(setup ? "adminEmail" : "email")}<input name="email" type="email" required autoComplete="username" maxLength={200} {...value("email")} /></label>
        <div className="auth-field"><label htmlFor="auth-password">{t(setup ? "adminPassword" : "password")}</label><PasswordInput id="auth-password" name="password" required minLength={setup ? 12 : 1} maxLength={128}
          autoComplete={setup ? "new-password" : "current-password"} placeholder={setup ? t("passwordHint") : ""} {...value("password")} /></div>
      </>}
      {setup && step === 1 && <><label>{t("teamName")}<input name="team" required maxLength={100} {...value("team")} /></label>
        <div className="auth-field"><label htmlFor="setup-token">{t("setupToken")}</label><PasswordInput id="setup-token" name="setupToken" required={tokenRequired} autoComplete="off" {...value("setupToken")} /></div>
        <div className="field-hint">{t(tokenRequired ? "setupTokenHelp" : "devSetupTokenHelp")} <a href="#guide">{t("readGuide")}</a></div></>}
      </fieldset>{error && <div role="alert" className="error">{t(error)}</div>}
      <div className="auth-actions">{setup && step === 1 && <button type="button" className="secondary" disabled={busy} onClick={() => { setStep(0); setError(""); }}><ArrowLeft size={16} />{t("previous")}</button>}
        <button className="primary full" disabled={busy}>{busy ? <LoaderCircle size={17} className="spin" /> : <ArrowRight size={17} />}{t(setup ? step === 0 ? "continueSetup" : "setup" : "signIn")}</button></div>
    </form><a className="auth-help" href="#guide"><BookOpen size={16} />{t("guide")}</a></section><div className="login-foot"><ShieldCheck size={14} />{t("footerTeam")}</div></main>;
}
function Detail({ memory, close, retract, canRetract, retry, canReview, saveReview, isLocal, open, teamPrefix = "/api", signedIn = false, login, shared, changed, accessVersion = 0 }: { memory: Memory; close: () => void; retract: () => void; canRetract: boolean; retry?: () => Promise<void>; canReview: boolean; saveReview: (review: Record<string, string | null>) => Promise<void>; isLocal: boolean; open: (memory: Memory) => void; teamPrefix?: string; signedIn?: boolean; login: () => void; shared: (projectId: string) => void; changed: () => void; accessVersion?: number }) {
  const { t, locale } = useI18n();
  const review = memory.review || { validity: "active", superseded_by: null, evidence: "unspecified", stage: "unknown", note: "" };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("details");
  const [revision, setRevision] = useState(0), [dirty, setDirty] = useState(false);
  useUnloadGuard(dirty);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [reviewValidity, setReviewValidity] = useState(review.validity);
  const [activityLoading, setActivityLoading] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [activity, setActivity] = useState<{ memory: Memory; activity: MemoryActivity[]; evolution: { replacement: Memory | null; predecessors: Memory[] } } | null>(null);
  const activityPath = (id: string) => isLocal ? `/api/local/memories/${id}/activity` : `${teamPrefix}/memories/${id}/activity`;
  useEffect(() => {
    let cancelled = false;
    setActivityLoading(true); setError("");
    api(activityPath(memory.id)).then(result => { if (!cancelled) setActivity(result); })
      .catch(e => { if (!cancelled) setError(code(e)); }).finally(() => { if (!cancelled) setActivityLoading(false); });
    return () => { cancelled = true; };
  }, [memory.id, isLocal, revision, teamPrefix]);
  const liveMemory = activity?.memory || memory;
  useEffect(() => {
    if (!isLocal || !["pending_classification", "approved"].includes(liveMemory.state)) return;
    const timer = setInterval(() => setRevision(n => n + 1), 2000);
    return () => clearInterval(timer);
  }, [isLocal, liveMemory.state]);
  memory = liveMemory;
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
  const guard = (action: () => void) => dirty ? setPendingAction(() => action) : action();
  const decision = activity?.activity.filter(event => event.kind === "classification").at(-1);
  const canShare = isLocal && memory.state === "local_only" && !memory.remote_id;
  const canReclassify = canShare && !memory.manual_share_pending && ["insufficient_context", "not_project_relevant", "private", "sensitive"].includes(memory.reason);
  const discardPrompt = <DialogPresence>{pendingAction && <DiscardPrompt keep={() => setPendingAction(null)} discard={() => {
    const action = pendingAction; setPendingAction(null); setDirty(false); action();
  }} />}</DialogPresence>;
  const memoryLink = (m: Memory) => <button className="memory-relation" key={m.id} disabled={busy} onClick={() => guard(() => void openRelated(m.id))}>
    <FileText size={16} /><span>{m.title}<small>{m.id}</small></span><ArrowRight size={16} /></button>;
  if (sharing) return <><Modal title={t("manualShare")} drawer busy={busy} close={() => guard(close)}>
    <ManualShare memory={memory as any} signedIn={signedIn} accessVersion={accessVersion} login={() => guard(login)}
      close={() => guard(close)} done={shared} changed={changed} dirtyChanged={setDirty} busyChanged={setBusy} /></Modal>{discardPrompt}</>;
  return <><Modal title={t("details")} drawer busy={busy} close={() => guard(close)}><article className="memory-detail"><div className="badges"><span className={`type type-${memory.type}`}>{t(memory.type)}</span><Status state={memory.manual_share_pending ? "sharing_unconfirmed" : memory.state || "uploaded"} /></div>
    <h2>{memory.title}</h2><Tabs label={t("details")} idPrefix="memory" values={["details", "activity", "evolution"].map(value => ({ value, label: t(value) }))} active={tab} onChange={setTab} />
    {error && <PanelError error={error} retry={() => setRevision(n => n + 1)} />}
    <div hidden={tab !== "details"} className="panel-enter" role="tabpanel" id="memory-panel-details" aria-labelledby="memory-tab-details">
    {isLocal && <section className="sharing-decision"><div className="section-heading"><h3><ShieldCheck size={17} />{t("sharingDecision")}</h3>
      <span className="field-hint">{t("decisionIsNotPrivacy")}</span></div>
      {activityLoading && !activity ? <Loading compact /> : <>
        {memory.manual_share_pending && <p role="status">{t("sharePendingHint")}</p>}
        <strong>{t(memory.reason || memory.state)}</strong>
        <p>{t(`sharingReason_${memory.reason || memory.state}`) === `sharingReason_${memory.reason || memory.state}`
          ? t("sharingReason_default") : t(`sharingReason_${memory.reason || memory.state}`)}</p>
        {decision?.decision_detail ? <div className="decision-explanation"><h4>{t("decisionBasis")}</h4><p>{decision.decision_detail.explanation}</p>
          {decision.decision_detail.evidence.length > 0 && <><h4>{t("decisionEvidence")}</h4><ul>{decision.decision_detail.evidence.map((line, i) => <li key={i}>{line}</li>)}</ul></>}
          {decision.decision_detail.missing_context.length > 0 && <><h4>{t("missingContext")}</h4><ul>{decision.decision_detail.missing_context.map((line, i) => <li key={i}>{line}</li>)}</ul></>}
          <small>{decision.project_name} · {t("policyVersion")} {decision.policy_version} · {formatDate(decision.created_at, locale)}</small></div>
          : ["insufficient_context", "not_project_relevant", "private", "sensitive"].includes(memory.reason) && <p className="field-hint">{t("decisionNotRecorded")}</p>}
        {canReclassify && <AsyncAction action={async () => {
          await api(`/api/local/memories/${memory.id}/reclassify`, {}); setRevision(n => n + 1); changed();
        }}><RefreshCw size={15} />{t("reclassify")}</AsyncAction>}
      </>}
    </section>}
    <p className="summary">{memory.summary}</p>
    {["facts", "decisions", "fixes", "constraints", "files"].map(key => memory[key]?.length ? <section key={key}><h3>{t(key)}</h3>
      <ul>{memory[key].map((item: string, i: number) => <li key={i}>{key === "files" ? <code>{item}</code> : item}</li>)}</ul></section> : null)}
    <dl className="detail-meta">{["repo", "branch", "commit", "agent", "author", "device"].map(key => memory[key] ? <div key={key}><dt>{t(key === "repo" ? "repository" : key)}</dt><dd>{key === "agent" ? t(memory[key]) : memory[key]}</dd></div> : null)}
      <div><dt>{t("createdAt")}</dt><dd>{formatDate(memory.created_at, locale)}</dd></div>
      {memory.reason && <div><dt>{t("reason")}</dt><dd>{t(memory.reason)}</dd></div>}
      <div><dt>{t("validity")}</dt><dd>{t(review.validity)}</dd></div><div><dt>{t("evidence")}</dt><dd>{t(review.evidence)}</dd></div>
      <div><dt>{t("stage")}</dt><dd>{t(review.stage === "unknown" ? "unknownStage" : review.stage)}</dd></div><div><dt>{t("feedback")}</dt><dd>{t(review.feedback || "none")}</dd></div>
      {memory.attempts > 0 && <div><dt>{t("attempts")}</dt><dd>{number(memory.attempts, locale)}</dd></div>}
      {memory.next_retry && <div><dt>{t("nextRetry")}</dt><dd>{formatDate(memory.next_retry, locale)}</dd></div>}
    </dl>{memory.sources?.length > 0 && <section className="source-list"><h3>{t("sources")}</h3><ul>{memory.sources.map((source: any) => <li key={source.id}>{/^https?:\/\//.test(source.url) ? <a href={source.url} target="_blank" rel="noreferrer">{source.title || source.locator}</a> : <span>{source.title || source.locator}</span>}<span>{t(source.kind)}</span></li>)}</ul></section>}
    {review.correction && <section><h3>{t("correction")}</h3><p>{review.correction}</p></section>}{review.note && <section><h3>{t("reviewNote")}</h3><p>{review.note}</p></section>}
    {canReview && <form className="review-form" onInput={() => setDirty(true)} onChange={() => setDirty(true)} onSubmit={async e => {
      e.preventDefault(); setBusy(true); setError("");
      try {
        const values = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
        await saveReview({ ...values, superseded_by: values.validity === "superseded" ? values.superseded_by : null });
        setDirty(false); close();
      }
      catch (e) { setError(code(e)); } finally { setBusy(false); }
    }}><fieldset disabled={busy}><h3>{t("review")}</h3><div className="form-grid">
      <label>{t("validity")}<select name="validity" aria-label={t("validity")} value={reviewValidity} onChange={e => setReviewValidity(e.target.value)}><option value="active">{t("active")}</option><option value="needs_review">{t("needs_review")}</option><option value="superseded">{t("superseded")}</option></select></label>
      <label>{t("evidence")}<select name="evidence" aria-label={t("evidence")} defaultValue={review.evidence}>{["unspecified", "requirement", "proposal", "hypothesis", "verified"].map(v => <option key={v} value={v}>{t(v)}</option>)}</select></label>
      <label>{t("stage")}<select name="stage" aria-label={t("stage")} defaultValue={review.stage}>{["unknown", "modified", "tested", "committed", "deployed"].map(v => <option key={v} value={v}>{t(v === "unknown" ? "unknownStage" : v)}</option>)}</select></label>
      <label>{t("feedback")}<select name="feedback" aria-label={t("feedback")} defaultValue={review.feedback || "none"}>{["none", "helpful", "inaccurate", "outdated"].map(v => <option key={v} value={v}>{t(v)}</option>)}</select></label>
    </div><label>{t("supersededBy")}<input name="superseded_by" defaultValue={review.superseded_by || ""} placeholder={t("memoryId")}
      disabled={reviewValidity !== "superseded"} required={reviewValidity === "superseded"}
      pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" /></label>
    <label>{t("correction")}<textarea name="correction" defaultValue={review.correction || ""} maxLength={2000} rows={3} /></label>
    <label>{t("reviewNote")}<textarea name="note" defaultValue={review.note} maxLength={1000} rows={2} /></label>
    <button className="secondary" disabled={busy} aria-busy={busy}>{busy ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />}{t("saveReview")}</button></fieldset></form>}</div>
    {tab === "activity" && <div className="panel-enter" role="tabpanel" id="memory-panel-activity" aria-labelledby="memory-tab-activity">
      {activityLoading ? <Loading compact /> : !activity ? null : !activity.activity.length ? <p className="field-hint">{t("noActivity")}</p> :
        <ol className="activity-list">{activity.activity.map(event => <li key={event.id}>
          <div className="activity-heading"><strong>{t(`activity_${event.kind}`)}</strong><time>{formatDate(event.created_at, locale)}</time></div>
          <p>{t(event.kind === "freshness" ? `freshness_${event.status}` : ["completed", "blocked", "passed"].includes(event.status) ? `activity_${event.status}` : event.status)}
            {event.reason && <> · {t(event.reason)}</>}</p>
          {event.privacy_scope && <p className="field-hint">{t(`privacy_${event.privacy_scope}`)}</p>}
          {event.decision_detail && <><p>{event.decision_detail.explanation}</p>
            {event.decision_detail.missing_context.length > 0 && <p className="field-hint">{t("missingContext")}: {event.decision_detail.missing_context.join("；")}</p>}</>}
          {!!event.next_retry && <p className="field-hint">{t("nextRetry")}: {formatDate(event.next_retry, locale)}</p>}
          {event.review && <div className="review-snapshot"><p>{t(event.review.validity)} · {t(event.review.evidence)} · {t(event.review.stage === "unknown" ? "unknownStage" : event.review.stage)}</p>
            {event.review.superseded_by && <code>{event.review.superseded_by}</code>}
            {event.review.note && <p>{event.review.note}</p>}{event.review.correction && <p>{t("correction")}: {event.review.correction}</p>}</div>}
          {!!event.files?.length && <ul>{event.files.map(file => <li key={file}><code>{file}</code></li>)}</ul>}
        </li>)}</ol>}
    </div>}
    {tab === "evolution" && <div className="panel-enter" role="tabpanel" id="memory-panel-evolution" aria-labelledby="memory-tab-evolution">
      <dl className="detail-meta"><div><dt>{t("validity")}</dt><dd>{t(review.validity)}</dd></div></dl>
      {isLocal && <section className="freshness-section"><div className="section-heading"><h3>{t("fileFreshness")}</h3>
        <button type="button" className="secondary" onClick={() => void checkFiles()} disabled={busy}>{busy ? <LoaderCircle size={16} className="spin" /> : <RefreshCw size={16} />}{t("checkFiles")}</button></div>
        {freshness && <><p role="status">{t(`freshness_${freshness.status}`)}</p><time className="field-hint">{formatDate(freshness.created_at, locale)}</time>
          {!!freshness.files?.length && <ul>{freshness.files.map(file => <li key={file}><code>{file}</code></li>)}</ul>}</>}
      </section>}
      {activityLoading ? <Loading compact /> : !activity ? null : <>
        <section><h3>{t("replacementMemory")}</h3>{activity.evolution.replacement ? memoryLink(activity.evolution.replacement) :
          <p className="field-hint">{t(review.superseded_by ? "replacementUnavailable" : "noReplacement")}</p>}</section>
        <section><h3>{t("previousMemories")}</h3>{activity.evolution.predecessors.length ? activity.evolution.predecessors.map(memoryLink) : <p className="field-hint">{t("noPredecessors")}</p>}</section>
      </>}
    </div>}
    </article>{(canRetract || retry || canShare) && <footer>{retry && <AsyncAction action={retry}><RefreshCw size={16} />{t("retry")}</AsyncAction>}{canRetract && <button className="danger" disabled={busy} onClick={() => guard(retract)}><Trash2 size={16} />{t("retract")}</button>}
      {canShare && <button className="primary" disabled={busy} onClick={() => guard(() => { setDirty(false); setSharing(true); })}><Upload size={16} />{t("manualShare")}</button>}</footer>}</Modal>
    {discardPrompt}</>;
}
function Status({ state }: { state: string }) {
  const { t } = useI18n();
  return <span className={`status status-${state}`}>{t(state)}</span>;
}
function MemoryRows({ memories, open }: { memories: Memory[]; open: (m: Memory) => void }) {
  const { t, locale } = useI18n();
  return <div className="memory-list">{memories.map(memory => {
    const Icon = memory.type === "bugfix" ? Bug : memory.type === "decision" ? GitBranch : memory.type === "feature" ? Sparkles : memory.type === "discovery" ? Lightbulb : FileText;
    const author = memory.author || (memory.agent === "manual" ? t("manual") : memory.agent);
    return <button className="memory-row" key={memory.id} onClick={() => open(memory)}>
      <div className={`memory-icon icon-${memory.type}`}><Icon size={19} /></div><div className="memory-main"><div className="memory-heading"><h3>{memory.title}</h3><span className={`type type-${memory.type}`}>{t(memory.type)}</span></div>
        <p>{memory.summary}</p><div className="memory-meta">{author && <span className="memory-author"><span className="author-mark">{author.slice(0, 1).toUpperCase()}</span>{author}</span>}{memory.repo && <span className="repo-inline"><GitBranch size={12} />{memory.repo}</span>}<time>{formatDate(memory.created_at, locale)}</time></div></div>
      <div className="memory-end"><Status state={memory.manual_share_pending ? "sharing_unconfirmed" : memory.state || "uploaded"} /><ArrowUpRight size={16} /></div></button>;
  })}</div>;
}

function LocalSettings({ state, changed, dirty, login }: { state: any; changed: () => void; dirty: (value: boolean) => void; login: () => void }) {
  const { t, locale } = useI18n();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [tab, setTab] = useState("connection");
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState("");
  const [testLatency, setTestLatency] = useState<number | null>(null);
  const config = state?.config as LocalConfig | undefined;
  const [modelSource, setModelSource] = useState(config?.model.source || "auto");
  const [modelApi, setModelApi] = useState(config?.model.api || "chat");
  const [reasoning, setReasoning] = useState(config?.model.reasoning || "none");
  if (!config) return null;
  const modelDraft = (d: Record<string, string>) => ({
    source: d.model_source, base_url: d.base_url || config.model.base_url, model: d.model || config.model.model,
    api: d.api || config.model.api, reasoning: d.reasoning || config.model.reasoning,
  });
  const edited = () => { dirty(true); setSaved(false); setTestError(""); setTestLatency(null); };
  return <><Tabs values={[{ value: "connection", label: t("connectionModel") }, { value: "usage", label: t("usageCache") }]} active={tab} onChange={setTab} />
    <div hidden={tab !== "usage"}>{tab === "usage" && <UsagePanel />}</div>
    <div hidden={tab !== "connection"}><form className="settings-form" onInput={edited} onChange={edited} onSubmit={async e => {
    e.preventDefault(); setBusy(true); setError(""); setSaved(false);
    const form = e.currentTarget;
    const d = Object.fromEntries(new FormData(form)) as Record<string, string>;
    try {
      await api("/api/local/config", { config: { team_url: d.team_url, locale, model: modelDraft(d) },
        ...(d.model_key ? { model_key: d.model_key } : {}),
      }, "PUT");
      const modelInput = form.elements.namedItem("model_key") as HTMLInputElement | null;
      if (modelInput) modelInput.value = "";
      dirty(false); changed(); setSaved(true);
    } catch (e) { setError(code(e)); } finally { setBusy(false); }
  }}><fieldset disabled={busy || testing} className="local-settings-grid"><section className="settings-section"><div className="settings-section-heading"><h2><Users size={18} />{t("teamConnection")}</h2><Status state={state.account ? "connected" : "disconnected"} /></div>
    <label>{t("teamUrl")}<input name="team_url" type="url" required readOnly={!!state.account} defaultValue={config.team_url} /></label>
    {state.account ? <p>{state.account.name} · {state.account.email}</p>
      : <button type="button" className="secondary" onClick={login}><LogIn size={16} />{t("loginTeam")}</button>}
    <p className="field-hint">{t("accountConnectionHint")}</p></section>
    <section className="settings-section"><div className="settings-section-heading"><h2><Laptop size={18} />{t("model")}</h2><Status state={state.model_configured ? "configured" : "unconfigured"} /></div>
      <label>{t("modelSource")}<SelectControl name="model_source" label={t("modelSource")} value={modelSource} disabled={busy || testing}
        options={[{ value: "auto", label: t("autoModel") }, { value: "api", label: t("apiModel") }]}
        onChange={value => { setModelSource(value as "auto" | "api"); edited(); }} /></label>
      <p className="field-hint">{t("modelSourceHint")}</p>
      {modelSource === "auto" && <p className="field-hint">{t("autoModelDetails")}</p>}
      <fieldset className="model-api-fields panel-enter" hidden={modelSource === "auto"} disabled={modelSource === "auto" || busy}>
        <label>{t("modelBaseUrl")}<input name="base_url" type="url" required defaultValue={config.model.base_url} /></label>
        <div className="form-grid"><label>{t("modelName")}<input name="model" required defaultValue={config.model.model} /></label><label>{t("modelApi")}<SelectControl name="api" label={t("modelApi")} value={modelApi} disabled={busy || testing}
          options={["chat", "responses"].map(value => ({ value, label: t(value) }))} onChange={value => { setModelApi(value as "chat" | "responses"); edited(); }} /></label></div>
        <div className="form-grid"><label>{t("modelKey")}<PasswordInput name="model_key" aria-label={t("modelKey")} autoComplete="off" placeholder={t("keepKey")} /></label><label>{t("reasoning")}<SelectControl name="reasoning" label={t("reasoning")} value={reasoning} disabled={busy || testing}
          options={["none", "low", "medium", "high"].map(value => ({ value, label: t(value) }))} onChange={value => { setReasoning(value as typeof reasoning); edited(); }} /></label></div>
      </fieldset>
      <div className="model-test-actions"><button type="button" className="secondary" disabled={busy || testing} aria-busy={testing} onClick={async e => {
        const form = e.currentTarget.form!;
        if (!form.reportValidity()) return;
        const d = Object.fromEntries(new FormData(form)) as Record<string, string>;
        setTesting(true); setTestError(""); setTestLatency(null);
        try {
          const result = await api("/api/local/model/test", { model: modelDraft(d), ...(d.model_key ? { model_key: d.model_key } : {}) }, "POST", undefined, undefined, 50000);
          setTestLatency(result.latency_ms);
        } catch (error) { setTestError(code(error)); } finally { setTesting(false); }
      }}>{testing ? <LoaderCircle size={16} className="spin" /> : <Play size={16} />}{t(testing ? "testingModel" : "testModelConnection")}</button>
        {testLatency !== null && <span role="status" className="accent">{t("modelTestSuccess", { ms: testLatency })}</span>}
      </div>
      {testError && <div role="alert" className="error">{t("modelTestFailed", { reason: t(testError) })}</div>}
    </section></fieldset>{error && <div role="alert" className="error">{t(error)}</div>}<div className="settings-actions"><button className="primary" disabled={busy || testing} aria-busy={busy}>{busy ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />}{t("save")}</button>{saved && <span role="status" className="accent">{t("saved")}</span>}</div></form></div></>;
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
  const [localProjects, setLocalProjects] = useState<{ id: string; name: string; repo: string; kind: string; total: number }[]>([]);
  const [localProjectId, setLocalProjectId] = useState(localStorage.getItem("starmem.localProject") || "");
  const [localStats, setLocalStats] = useState<Record<string, number>>({});
  const [local, setLocal] = useState<any>(null);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [records, setRecords] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [memoryType, setMemoryType] = useState(""), [validity, setValidity] = useState("");
  const [memoryTab, setMemoryTab] = useState("all"), [sort, setSort] = useState("updated"), [pageSize, setPageSize] = useState("20");
  const [listQuery, setListQuery] = useState(""), [listFilter, setListFilter] = useState("");
  const [accountQuery, setAccountQuery] = useState(""), [accountFilter, setAccountFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [more, setMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeVars, setNoticeVars] = useState<Record<string, string | number>>({});
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [createdAccount, setCreatedAccount] = useState<{ id: string; name: string } | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [selected, setSelected] = useState<Memory | null>(null);
  const [issuedKey, setIssuedKey] = useState("");
  const [handoff, setHandoff] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const [accountLogin, setAccountLogin] = useState(false), [loginTarget, setLoginTarget] = useState("shared");
  const [accessVersion, setAccessVersion] = useState(0);
  const [processing, setProcessing] = useState(false), [handoffOpen, setHandoffOpen] = useState(false), [handoffBusy, setHandoffBusy] = useState(false), [handoffError, setHandoffError] = useState("");
  const [workDetail, setWorkDetail] = useState<any>(null), [commitRepo, setCommitRepo] = useState<any>(null), [auditDetail, setAuditDetail] = useState<any>(null), [conflictDetail, setConflictDetail] = useState<any>(null);
  const [dirty, setDirty] = useState(false), [pendingNavigation, setPendingNavigation] = useState<(() => void) | null>(null);
  const [theme, setTheme] = useState(localStorage.getItem("starmem.theme") || "light"), [slow, setSlow] = useState(false);
  const [motionPaused, setMotionPaused] = useState(localStorage.getItem("starmem.motion") === "paused");
  const [panelBusy, setPanelBusy] = useState(false);
  useUnloadGuard(dirty);
  const activeRequest = useRef<AbortController | null>(null);
  const loadedScope = useRef(""), quietRefresh = useRef(false);
  const isLocal = info?.mode === "local";
  const sharedView = isLocal && view === "shared";
  const localMemory = isLocal && !sharedView;
  const teamPrefix = isLocal ? "/api/local/team" : "/api";
  const project = projects.find(p => p.id === projectId);
  const localProject = localProjects.find(p => p.id === localProjectId);
  const localProjectLabel = (p: typeof localProject) => !p ? t("allLocalProjects") : p.kind === "unassigned" ? t("unassignedProject")
    : `${p.name}${p.kind === "directory" ? ` · ${t("directoryProject")}` : ""}${localProjects.some(other => other.id !== p.id && other.name === p.name) ? ` · ${p.repo || p.id.slice(0, 6)}` : ""}`;
  const projectAdmin = project?.member_role === "admin";
  const changed = () => { quietRefresh.current = false; setRevision(n => n + 1); };
  const poll = () => {
    if (document.hidden || activeRequest.current) return;
    quietRefresh.current = true; setRevision(n => n + 1);
  };
  const guard = (action: () => void) => dirty ? setPendingNavigation(() => action) : action();
  const navigate = (next: string) => guard(() => {
    setMobileNav(false);
    if (isLocal && next === "shared" && !user) { setLoginTarget(next); setAccountLogin(true); return; }
    if (location.hash !== `#${next}`) location.hash = next;
  });
  const selectProject = (id: string) => {
    if (id === projectId) return;
    guard(() => { setRecords([]); setMemories([]); setSelected(null); setProjectId(id); localStorage.setItem("starmem.project", id); setOffset(0); setSearch(""); setQ(""); setFilter(""); setMemoryType(""); setValidity(""); setMemoryTab("all"); setListQuery(""); setListFilter(""); setAccountQuery(""); setAccountFilter(""); });
  };
  const selectLocalProject = (id: string) => {
    if (id === localProjectId) return;
    guard(() => {
      activeRequest.current?.abort();
      setLocalProjectId(id); localStorage.setItem("starmem.localProject", id);
      setMemories([]); setSelected(null); setTotal(0); setMore(false); setLocalStats({});
      setOffset(0); setHandoffOpen(false); setHandoff(""); setLoading(true); setMobileNav(false);
    });
  };
  const mutate = async (path: string, body?: unknown, method?: string) => { await api(path, body, method); changed(); setNotice("saved"); };

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = locale === "zh-CN" ? "星记 StarMem" : "StarMem";
  }, [locale]);
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem("starmem.theme", theme); }, [theme]);
  useEffect(() => {
    if (!isLocal && user && project && view !== "projects" && view !== "guide") rememberProject(user.id, project.id);
  }, [isLocal, user?.id, project?.id, view]);
  useEffect(() => { const timer = setTimeout(() => { setSearch(q); setOffset(0); }, 300); return () => clearTimeout(timer); }, [q]);
  useEffect(() => {
    if (!loading && !refreshing) { setSlow(false); return; }
    const timer = setTimeout(() => setSlow(true), 10000); return () => clearTimeout(timer);
  }, [loading, refreshing]);
  useEffect(() => {
    const onHash = () => {
      if (dirty && readView() !== view) {
        const next = readView(); history.replaceState(null, "", `#${view}`);
        setPendingNavigation(() => () => { location.hash = next; }); return;
      }
      if (readView() === view) { setMobileNav(false); return; }
      loadedScope.current = "";
      setRecords([]); setAccounts([]); setMemories([]); setSelected(null); setDialog(null); setConfirmation(null); setIssuedKey("");
      setWorkDetail(null); setCommitRepo(null); setAuditDetail(null); setConflictDetail(null); setHandoffOpen(false);
      setView(readView()); setError(""); setSearch(""); setQ(""); setOffset(0); setFilter(""); setMemoryType(""); setValidity(""); setMemoryTab("all"); setListQuery(""); setListFilter(""); setAccountQuery(""); setAccountFilter(""); setMobileNav(false); setLoading(true);
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [view, dirty]);
  useEffect(() => {
    if (info && view !== "guide" && (isLocal ? !["memories", "shared", "queue", "settings"].includes(view) : ["queue", "shared"].includes(view))) navigate("memories");
  }, [info?.mode, view]);
  useEffect(() => {
    if (authResolved && isLocal && view === "queue" && !user) {
      location.hash = "memories"; setLoginTarget("queue"); setAccountLogin(true);
    }
  }, [authResolved, isLocal, view, user?.id]);
  useEffect(() => { if (notice) { const timer = setTimeout(() => setNotice(""), 3200); return () => clearTimeout(timer); } }, [notice]);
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
        } else {
          try {
            const result = await api("/api/local/team/me");
            if (!cancelled) setUser(result.user);
          } catch { /* Local private data remains available when the team is offline. */ }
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
    const controller = new AbortController();
    activeRequest.current = controller;
    const load = (path: string) => api(path, undefined, undefined, undefined, controller.signal);
    const scope = JSON.stringify([info.mode, user?.id, projectId, localProjectId, view, search, filter, memoryType, validity, memoryTab, sort, pageSize, offset]);
    (async () => {
      const initial = loadedScope.current !== scope;
      if (initial) {
        loadedScope.current = "";
        setMemories([]); setTotal(0); setMore(false);
      }
      setLoading(initial); setRefreshing(!initial && !quietRefresh.current); quietRefresh.current = false; setError("");
      try {
        const queryParams = new URLSearchParams({ q: search, state: filter, type: memoryType, validity, tab: memoryTab, sort, limit: pageSize, offset: String(offset) });
        if (isLocal && !sharedView) {
          const state = await load("/api/local/state");
          if (!cancelled) {
            setLocal(state);
            if (!localStorage.getItem("starmem.locale")) {
              setLocale(state.config.locale);
              localStorage.setItem("starmem.locale", state.config.locale);
            }
          }
          if (view !== "settings") {
            const result = await load(`/api/local/memories?${queryParams}&local_project=${encodeURIComponent(localProjectId)}&private=${view === "memories" ? "1" : "0"}&queue=${view === "queue" ? "1" : "0"}`);
            if (!cancelled) { setLocalProjects(result.projects); setLocalStats(result.stats); setMemories(result.memories); setMore(result.more); setTotal(Number.isFinite(result.total) ? result.total : 0); }
          }
        } else {
          if (!user) { setProjects([]); setMemories([]); setTotal(0); return; }
          const { projects: list } = await load(`${teamPrefix}/projects`);
          if (cancelled) return;
          setProjects(list);
          const active = list.find((p: Project) => p.id === projectId) || list[0];
          if (active && active.id !== projectId) { selectProject(active.id); return; }
          if (view === "members" && user?.role === "admin") {
            const result = await load("/api/users");
            if (!cancelled) setAccounts(result.users);
          }
          if (view === "devices") {
            const result = await load("/api/devices");
            if (!cancelled) setRecords(result.devices);
          } else if (view === "projects") { /* Project rows use the scoped project list. */ }
          else if (active) {
            if (view === "memories" || sharedView) {
              const result = await load(`${teamPrefix}/projects/${active.id}/memories?${queryParams}`);
              if (!cancelled) {
                const total = Number.isFinite(result.total) ? result.total : 0;
                setMemories(result.memories); setTotal(total); setMore(offset + result.memories.length < total);
              }
            } else if (["repositories", "members", "audit", "conflicts", "work", "integrations"].includes(view)) {
              const suffix = view === "repositories" ? "repos" : view;
              const path = view === "conflicts" ? "conflicts" : view === "work" ? "work-items" : view === "integrations" ? "integrations" : suffix;
              const result = await load(`/api/projects/${active.id}/${path}`);
              if (!cancelled) setRecords(result[view === "repositories" ? "repos" : view === "work" ? "work_items" : view]);
            }
          } else { setMemories([]); setRecords([]); }
        }
        if (!cancelled) loadedScope.current = scope;
      } catch (e) {
        if (!cancelled) {
          setError(code(e));
          if (e instanceof ApiError && [401, 403].includes(e.status)) {
            setMemories([]); setRecords([]); setTotal(0);
            if (!isLocal || sharedView) {
              setSelected(null); setAccounts([]); setDialog(null); setConfirmation(null); setIssuedKey("");
              setWorkDetail(null); setCommitRepo(null); setAuditDetail(null); setConflictDetail(null);
              setHandoffOpen(false); setHandoff(""); setDirty(false); setPendingNavigation(null);
            }
          }
          if (e instanceof ApiError && e.status === 401) { setUser(null); setProjects([]); }
        }
      } finally {
        if (!cancelled) { setLoading(false); setRefreshing(false); }
        if (activeRequest.current === controller) activeRequest.current = null;
      }
    })();
    return () => { cancelled = true; controller.abort(); };
  }, [info?.mode, user?.id, projectId, localProjectId, view, search, filter, memoryType, validity, memoryTab, sort, pageSize, offset, revision]);
  useEffect(() => {
    if (!info || !user) return;
    const events = new EventSource(appUrl(`${teamPrefix}/events`));
    const clearShared = () => {
      if (isLocal && !sharedView) return;
      activeRequest.current?.abort();
      setMemories([]); setRecords([]); setAccounts([]); setTotal(0); setMore(false);
      setSelected(null); setDialog(null); setConfirmation(null); setIssuedKey("");
      setWorkDetail(null); setCommitRepo(null); setAuditDetail(null); setConflictDetail(null);
      setHandoffOpen(false); setHandoff(""); setDirty(false); setPendingNavigation(null);
    };
    events.addEventListener("access", event => {
      const access = JSON.parse((event as MessageEvent).data);
      setAccessVersion(n => n + 1);
      if (!access.user) {
        clearShared(); setUser(null); setProjects([]); setProjectId("");
        localStorage.removeItem("starmem.project");
        setLocal((state: any) => state ? { ...state, account: null, sync_connected: false } : state);
        // The local bridge also clears persisted background authorization on 401.
        void api(`${teamPrefix}/me`).catch(() => {});
        return;
      }
      setUser(access.user);
      const allowed = new Set(access.project_ids);
      setProjects(previous => previous.filter(project => allowed.has(project.id)));
      if (projectId && !allowed.has(projectId)) {
        clearShared(); setProjectId(""); localStorage.removeItem("starmem.project");
      }
      changed();
    });
    const unavailable = () => { clearShared(); setProjects([]); setError("connectionFailed"); };
    events.addEventListener("unavailable", unavailable);
    events.onerror = unavailable;
    return () => events.close();
  }, [info?.mode, user?.id, projectId, view]);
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
      if (!document.hidden && timer === undefined) timer = window.setInterval(poll, 30000);
    };
    const onVisibilityChange = () => {
      if (document.hidden) stop();
      else { start(); poll(); }
    };
    start();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => { stop(); document.removeEventListener("visibilitychange", onVisibilityChange); };
  }, [isLocal]);
  useEffect(() => {
    if (!isLocal || view === "settings" || !(processing || local?.processing)) return;
    const timer = window.setInterval(poll, 2000); return () => clearInterval(timer);
  }, [isLocal, view, processing, local?.processing]);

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
      { name: "role", label: t("role"), options: roleOptions, value: "member" }], submit: async data => {
        const result = await api("/api/users", data);
        setCreatedAccount({ id: result.id, name: String(data.name) });
        changed();
      } });
  }
  function editAccount(account: any) {
    setDialog({ title: t("editAccount"), fields: [
      { name: "name", label: t("name"), required: true, maxLength: 80, value: account.name },
      { name: "email", label: t("email"), type: "email", required: true, maxLength: 200, value: account.email },
      ...(account.id !== user?.id ? [{ name: "role", label: t("role"), options: roleOptions, value: account.role }] : []),
    ], submit: data => mutate(`/api/users/${account.id}`, data, "PATCH") });
  }
  function resetPassword(account: any) {
    setDialog({ title: t("resetPassword"), fields: [
      { name: "password", label: t("newPassword"), type: "password", required: true, minLength: 12, maxLength: 128, hint: t("resetPasswordImpact") },
    ], submit: data => mutate(`/api/users/${account.id}`, data, "PATCH") });
  }
  async function addMember() {
    const { users } = await api("/api/users");
    setDialog({ title: t("addMember"), fields: [{ name: "user_id", label: t("member"), required: true,
      options: users.filter((u: any) => !u.disabled).map((u: any) => ({ value: u.id, label: `${u.name} · ${u.email}` })) },
      { name: "role", label: t("role"), options: roleOptions, value: "member" }], submit: data => mutate(`/api/projects/${projectId}/members`, data) });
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
      submit: data => mutate(`/api/local/memories${localProjectId ? `?local_project=${encodeURIComponent(localProjectId)}` : ""}`, { ...data, facts: [], decisions: [], fixes: [], constraints: [], files: [] }) });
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
    setConfirmation({ title: t("confirmRetract"), body: `${memory.title} · ${t("confirmRetractBody")}`,
      action: () => mutate(localMemory ? `/api/local/memories/${memory.id}/retract` : `${teamPrefix}/memories/${memory.id}/retract`, {}) });
  }
  async function openHandoff() {
    setHandoffOpen(true); setHandoffBusy(true); setHandoffError(""); setHandoff("");
    try {
      const result = await api(localMemory ? `/api/local/handoff?q=${encodeURIComponent(search)}&local_project=${encodeURIComponent(localProjectId)}` : `${teamPrefix}/projects/${projectId}/handoff`);
      setHandoff(result.brief);
    } catch (e) { setHandoffError(code(e)); } finally { setHandoffBusy(false); }
  }
  async function saveReview(memory: Memory, review: Record<string, string | null>) {
    await api(localMemory ? `/api/local/memories/${memory.id}/review` : `${teamPrefix}/memories/${memory.id}/review`, review, "PUT");
    changed(); setNotice("saved");
  }
  async function signOut() {
    await api(isLocal ? "/api/local/team/auth/logout" : "/api/auth/logout", {});
    setUser(null); setProjects([]); setRecords([]); setMemories([]); setSelected(null); setTotal(0); setAccountLogin(false);
    if (isLocal) location.hash = "memories";
  }
  const language = <div className="language"><SelectControl label={t("language")} value={locale}
    prefix={<Globe2 size={15} />} options={[{ value: "zh-CN", label: "简体中文" }, { value: "en-US", label: "English" }]}
    onChange={value => void switchLocale(value as Locale)} /></div>;
  const title = isLocal ? view === "memories" ? t("privateMemories") : view === "shared" ? t("sharedMemories") : t(view === "work" ? "workItems" : view) : t(view === "work" ? "workItems" : view);
  const workspaceLabel = t(isLocal ? "localWorkspace" : user?.role === "admin" ? "teamWorkspace" : "userWorkspace");
  const nav = isLocal ? [
    { key: "memories", icon: FileText, label: "privateMemories" }, { key: "shared", icon: Users, label: "sharedMemories" },
    ...(user ? [{ key: "queue", icon: Upload, label: "queue" }] : []), { key: "settings", icon: Settings2, label: "settings" },
  ] : [
    { key: "projects", icon: FolderGit2, label: "projects" }, { key: "memories", icon: FileText, label: "memories" },
    { key: "conflicts", icon: ShieldCheck, label: "conflicts", group: "projectWork" }, { key: "work", icon: Check, label: "workItems" },
    { key: "integrations", icon: Globe2, label: "integrations" },
    ...(user?.role === "admin" || projectAdmin ? [{ key: "repositories", icon: GitBranch, label: "repositories", group: "manage" }, { key: "members", icon: Users, label: "members" }] : []),
    ...(user?.role === "admin" ? [{ key: "devices", icon: KeyRound, label: "devices", group: "teamManagement" }] : []),
    ...(projectAdmin ? [{ key: "audit", icon: ShieldCheck, label: "audit" }, { key: "settings", icon: Settings2, label: "settings" }] : []),
  ];
  const stats = localMemory && view !== "settings" ? localStats : local?.stats || {};
  const localTotal = Object.values(stats).reduce<number>((sum, n) => sum + Number(n), 0);
  const visibleMemories = isLocal && view === "queue" && !filter ? memories.filter(m => ["pending_classification", "approved", "failed_retrying"].includes(m.state)) : memories;
  const filterRows = (row: any) => {
    const matchesQuery = JSON.stringify(row).toLowerCase().includes(listQuery.toLowerCase());
    if (!matchesQuery || !listFilter) return matchesQuery;
    const value = view === "repositories" ? row.proxy_configured ? "configured" : "unconfigured"
      : view === "devices" ? row.revoked_at ? "revoked" : "active"
      : view === "members" ? row.role : view === "work" ? row.kind
      : view === "integrations" ? row.configured ? "configured" : "available"
      : view === "audit" ? row.action : row.status;
    return value === listFilter;
  };
  const displayedRecords = records.filter(filterRows);
  const displayedAccounts = accounts.filter(account => `${account.name} ${account.email}`.toLowerCase().includes(accountQuery.toLowerCase())
    && (!accountFilter || (account.disabled ? "disabled" : "active") === accountFilter));
  const noMatches = <Empty title={t("noMatches")}><button className="secondary" onClick={() => { setListFilter(""); setListQuery(""); }}>{t("clearFilters")}</button></Empty>;
  const listOptions: Record<string, string[]> = { projects: ["admin", "member"], repositories: ["configured", "unconfigured"],
    members: ["admin", "member"], devices: ["active", "revoked"], conflicts: ["open", "confirmed", "resolved", "ignored"],
    work: ["task", "risk"], integrations: ["configured", "available"], audit: [...new Set(records.map(row => row.action))] };

  return <I18n.Provider value={{ locale, t }}>
    <AmbientBackground paused={motionPaused} theme={theme} />
    {view === "guide" ? <Guide locale={locale} brand={<Brand />} language={language} />
    : !info ? <div className="initial"><Brand />{error ? <><p role="alert">{t(error)}</p><button className="secondary" onClick={changed}>{t("retry")}</button></> : <LoaderCircle className="spin" />}</div>
    : !isLocal && !user ? <><div className="login-language">{language}</div><Login setup={!!info.setup_required} tokenRequired={info.setup_token_required !== false} onLogin={() => { setAuthResolved(false); changed(); }} /></>
    : <div className={`app-shell team-shell${isLocal ? " local-shell" : ""} view-${view}${!isLocal && view === "projects" ? " projects-page" : ""}`}>
      <header className="command-deck"><div className="deck-brand"><Brand /><span className="workspace-label">{workspaceLabel}</span></div>
        <TeamNavigation items={nav} view={view} navigate={navigate} local={isLocal} />
        <div className="deck-tools"><button className="icon-button" aria-label={t(motionPaused ? "resumeMotion" : "pauseMotion")} title={t(motionPaused ? "resumeMotion" : "pauseMotion")} aria-pressed={!motionPaused}
          onClick={() => { const paused = !motionPaused; setMotionPaused(paused); localStorage.setItem("starmem.motion", paused ? "paused" : "on"); }}>{motionPaused ? <Play size={16} /> : <Pause size={16} />}</button>
          <IconButton title={t(theme === "dark" ? "lightTheme" : "darkTheme")} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}</IconButton><a className="topbar-help" href="#guide" title={t("guide")}><BookOpen size={16} /><span>{t("guide")}</span></a>{language}
          {user ? <div className="user-line"><span className="avatar">{user.name.slice(0, 1)}</span><div><strong>{user.name}</strong><small>{t(user.role || "member")}</small></div>
            <AsyncAction action={async () => {
              if (dirty) { setPendingNavigation(() => () => { void signOut().catch(e => setError(code(e))); }); return; }
              await signOut();
            }} className="icon-button"><LogOut size={16} /><span className="sr-only">{t("signOut")}</span></AsyncAction></div>
            : isLocal && <button className="secondary" onClick={() => { setLoginTarget("shared"); setAccountLogin(true); }}><LogIn size={16} />{t("loginTeam")}</button>}
          <span className="sidebar-status">{t(isLocal ? "footerLocal" : "footerTeam")}</span></div>
      </header>
      {(isLocal && ["memories", "queue"].includes(view) || !isLocal && view !== "projects" || sharedView) &&
        <div className="scope-bar"><div className="scope-bar-inner"><span className="scope-label">{t(localMemory ? "localScope" : "project")}</span><div className="project-picker">
          {localMemory ? <SelectControl label={t("localProject")} value={localProjectId} prefix={<Laptop size={15} />}
            options={[{ value: "", label: t("allLocalProjects") }, ...localProjects.map(p => ({ value: p.id, label: p.kind === "unassigned" ? t("unassignedProject") : p.name,
              description: p.kind === "directory" ? `${t("directoryProject")}${localProjects.some(other => other.id !== p.id && other.name === p.name) ? `: ${p.repo || p.id}` : ""}` : p.repo }))]} onChange={selectLocalProject} searchable />
            : <SelectControl label={t("project")} value={projectId} prefix={<Users size={15} />}
              options={projects.length ? projects.map(p => ({ value: p.id, label: p.name })) : [{ value: "", label: t("noProject") }]} onChange={selectProject} searchable />}
        </div></div></div>}
      <div className={`destination-rail ${mobileNav ? "mobile-open" : ""}`}><span className="mobile-menu"><IconButton title={t("overview")} onClick={() => setMobileNav(!mobileNav)}><Menu size={20} /></IconButton></span>
        <nav aria-label={t("overview")}>{nav.map(({ key, icon: Icon, label, group }) => <div className="nav-item" key={key}>
          {!isLocal && group && <div className="nav-group">{t(group)}</div>}
          <button className={view === key ? "nav-active" : ""} onClick={() => navigate(key)} aria-current={view === key ? "page" : undefined}>
          <Icon size={17} /><span>{t(label)}</span>{key === "queue" && stats.failed_retrying > 0 && <span className="nav-count">{number(stats.failed_retrying, locale)}</span>}</button></div>)}</nav></div>
      {mobileNav && <button className="nav-scrim" aria-label={t("close")} onClick={() => setMobileNav(false)} />}
      <div className="app-main">
        <main className={`content page-transition${view === "settings" ? " settings-content" : ""}`} key={`${view}-${view === "projects" ? user?.id : localMemory ? localProjectId : projectId}`}><div className="page-heading"><div><div className="topbar-left"><h1>{title}</h1>{!isLocal && view === "projects" ? <span className="project-total">{projects.length}</span> : view !== "settings" && <strong>{localMemory ? localProjectLabel(localProject) : project?.name || t("projects")}</strong>}</div>{!isLocal && view === "projects" ? <p className="page-description">{t("projectIntro")}</p> : (!isLocal || sharedView) && project?.description && <p className="page-description">{project.description}</p>}</div><div className="heading-actions">
          <IconButton title={t("refresh")} onClick={changed} disabled={loading || refreshing}><RefreshCw size={17} className={loading || refreshing ? "spin" : ""} /></IconButton>
          {["memories", "shared", "queue"].includes(view) && (localMemory ? localProject?.repo : projectId) && <button className="secondary" onClick={() => void openHandoff()}><FileText size={16} />{t("handoff")}</button>}
          {isLocal && view === "memories" && <button className="primary" onClick={addNote}><Plus size={16} />{t("addNote")}</button>}
          {isLocal && view === "queue" && <AsyncAction className="primary" action={async () => {
            setProcessing(true); setNotice("");
            try {
              const result = await api("/api/local/process", {});
              const waiting = Number(result.waiting || 0);
              const due = Number(result.due || 0);
              setNotice(result.already_running ? "processRunning" : due > 0 ? "processDone" : waiting > 0 ? "processIdle" : "processClear");
              setNoticeVars({ count: due || waiting, waiting, time: result.next_retry ? formatDate(result.next_retry, locale) : "-" });
              changed();
            } finally { setProcessing(false); }
          }}>{processing || local?.processing ? <LoaderCircle size={16} className="spin" /> : <RefreshCw size={16} />}{t(processing || local?.processing ? "processing" : "process")}</AsyncAction>}
          {!isLocal && view === "projects" && user?.role === "admin" && <button className="primary" onClick={createProject}><Plus size={16} />{t("newProject")}</button>}
          {!isLocal && view === "repositories" && projectAdmin && <button className="primary" onClick={addRepo}><Plus size={16} />{t("addRepo")}</button>}
          {!isLocal && view === "members" && projectAdmin && user?.role === "admin" && <AsyncAction className="primary" action={addMember}><Plus size={16} />{t("addMember")}</AsyncAction>}
          {!isLocal && view === "work" && <button className="primary" onClick={createWorkItem}><Plus size={16} />{t("newWorkItem")}</button>}
          {!isLocal && view === "devices" && <button className="primary" onClick={createDevice}><Plus size={16} />{t("newDevice")}</button>}
        </div></div>
        {error && <PanelError error={error} retry={changed} />}{slow && <div className="waiting-notice" role="status">{t("slowRequest")}<button className="secondary" onClick={changed}>{t("retry")}</button>
          <button className="secondary" onClick={() => activeRequest.current?.abort()}>{t("cancelWaiting")}</button></div>}
        {notice && <div role="status" className="toast"><Check size={16} />{t(notice, noticeVars)}<IconButton title={t("close")} onClick={() => setNotice("")}><X size={15} /></IconButton></div>}
        {sharedView && !user && <Empty title={t("loginTeam")} detail={t("localLoginHint")}><button className="primary" onClick={() => { setLoginTarget("shared"); setAccountLogin(true); }}>{t("signIn")}</button></Empty>}
        {(isLocal ? !!local : !loading) && view === "memories" && !search && (isLocal ? !local?.model_configured || !local?.account : !project || project.repo_count === 0) &&
          <section className="onboarding" aria-label={t("getStarted")}><div className="onboarding-heading"><div><h2>{t(isLocal ? "chooseUsageMode" : "prepareProject")}</h2></div><a href="#guide">{t("readGuide")}<ArrowUpRight size={14} /></a></div>
            {isLocal ? <div className="onboarding-steps onboarding-choice">
              <button onClick={() => navigate("settings")}><Laptop size={17} /><strong>{t("localOnlyPath")}</strong><small>{t("localOnlyPathHint")}</small><ArrowRight size={16} /></button>
              <button onClick={() => user ? navigate("settings") : guard(() => { setLoginTarget("shared"); setAccountLogin(true); })}><Users size={17} /><strong>{t("teamPath")}</strong><small>{t(user ? "teamPathConnectedHint" : "teamPathHint")}</small><ArrowRight size={16} /></button>
            </div> : <div className="onboarding-steps">{[
              { title: "newProject", done: !!project, action: user?.role === "admin" ? createProject : undefined, icon: FolderGit2 },
              { title: "addRepo", done: !!project?.repo_count, action: projectAdmin ? () => navigate("repositories") : undefined, icon: GitBranch },
              { title: "addMember", done: (project?.member_count || 0) > 1, action: projectAdmin ? () => navigate("members") : undefined, icon: Users },
            ].map(({ title, done, action, icon: Icon }, i) => <button key={title} disabled={done || !action} onClick={action}><span className={`onboarding-number ${done ? "done" : ""}`}>{done ? <Check size={16} /> : i + 1}</span><Icon size={17} /><strong>{t(title)}</strong>{!done && <ArrowRight size={16} />}</button>)}</div>}
          </section>}
        {["memories", "shared", "queue"].includes(view) && (!sharedView || !!user) && <>
          {isLocal && view === "queue" && <p className="scope-note">{t("queueScopeHint")}</p>}
          <div className="stats-band">{(localMemory ? [
            ["totalMemories", localTotal, FileText], ["sharedMemories", stats.uploaded || 0, Upload],
            ["pending", (stats.pending_classification || 0) + (stats.approved || 0), ListFilter], ["localOnly", stats.local_only || 0, LockKeyhole],
          ] : [["sharedMemories", project?.memory_count || 0, FileText], ["repoCount", project?.repo_count || 0, GitBranch], ["memberCount", project?.member_count || 0, Users]]).map(([label, value, Icon]: any) => <div className="stat" key={label}><Icon size={16} /><span>{t(label)}</span><strong>{number(value, locale)}</strong></div>)}</div>
          {view !== "queue" && <Tabs active={memoryTab} onChange={value => { setMemoryTab(value); setOffset(0); }} values={[
            { value: "all", label: t("all") }, ...(!localMemory ? [{ value: "recent", label: t("recentUpdates") }, { value: "mine", label: t("myContributions") }] : []),
            { value: "review", label: t("needs_review") }]} />}
          <div className={`memory-layout ${localMemory ? "" : "team-memory-layout"}`}>{localMemory && <details className="context-panel">
            <summary className="context-title"><ShieldCheck size={17} /><h2>{t("localStatus")}</h2>
              <span className="context-summary">{t("teamConnection")}<Status state={local?.account ? "connected" : "disconnected"} /></span>
              <span className="context-summary">{t("model")}<Status state={local?.model_configured ? "configured" : "unconfigured"} /></span><ChevronDown size={16} />
            </summary><div className="context-details">
              <ContextItem label={t("localProject")} value={localProjectLabel(localProject)} />
              {localProject && <ContextItem label={t("repository")} value={localProject.repo || t(localProject.kind === "directory" ? "directoryProject" : "unassignedProject")} />}
              <ContextItem label={t("serviceRepository")} value={local?.context?.repo || t("noRepoContext")} /><ContextItem label={t("serviceBranch")} value={local?.context?.branch || "-"} />
              <div className="context-row"><span>{t("teamConnection")}</span><Status state={local?.account ? "connected" : "disconnected"} /></div>
              <div className="context-row"><span>{t("model")}</span><Status state={local?.model_configured ? "configured" : "unconfigured"} /></div>
              {local?.observer_error && <div className="context-warning">{t(local.observer_error)}</div>}{local?.connection_error && <div className="context-warning">{t(local.connection_error)}</div>}
              <ContextItem label={t("lastProcessed")} value={formatDate(local?.last_processed_at, locale)} />
              <button className="text-button" onClick={() => navigate("settings")}>{t("settings")}<ArrowRight size={15} /></button>
            </div></details>}<section className="records-section">
            <div className="records-toolbar"><div className="list-heading"><FileText size={16} /><h2>{t(view === "queue" ? "pendingMemories" : "allMemories")}</h2><span>{number(total, locale)}</span></div><form className="search" onSubmit={e => { e.preventDefault(); setSearch(q); setOffset(0); }}><Search size={16} />
              <input aria-label={t("search")} placeholder={t("searchPlaceholder")} value={q} onChange={e => setQ(e.target.value)} /><button title={t("searchAction")} aria-label={t("searchAction")}><ArrowRight size={16} /></button></form>
              {view === "queue" ? <SelectControl label={t("status")} value={filter} onChange={value => { setFilter(value); setOffset(0); }} options={[{ value: "", label: t("all") }, ...["pending_classification", "approved", "failed_retrying"].map(value => ({ value, label: t(value) }))]} />
                : <><SelectControl label={t("type")} value={memoryType} options={[{ value: "", label: t("allTypes") }, ...memoryTypes.map(value => ({ value, label: t(value) }))]} onChange={v => { setMemoryType(v); setOffset(0); }} />
                  <SelectControl label={t("validity")} value={validity} options={[{ value: "", label: t("allStates") }, ...["active", "needs_review", "superseded"].map(value => ({ value, label: t(value) }))]} onChange={v => { setValidity(v); setOffset(0); }} /></>}
              <SelectControl label={t("sort")} value={sort} options={["updated", "newest", "oldest"].map(value => ({ value, label: t(value) }))} onChange={value => { setSort(value); setOffset(0); }} />
              </div>
            {local?.processing && view === "queue" && <div className="processing-band" role="status"><LoaderCircle size={17} className="spin" />{t("queueProcessing")}</div>}
            {loading ? <Loading /> : visibleMemories.length ?
              <MemoryRows memories={visibleMemories} open={setSelected} /> : !error && <Empty title={t(view === "queue" ? "noQueue" : "noMemories")} detail={t(view === "queue" ? "noQueueDetail" : "noMemoriesDetail")}>
                <button className="secondary" onClick={() => { setQ(""); setSearch(""); setFilter(""); setMemoryType(""); setValidity(""); setMemoryTab("all"); setOffset(0); }}>{t("clearFilters")}</button></Empty>}
            <div className="pagination"><SelectControl label={t("pageSize")} value={pageSize} options={["10", "20", "50", "100"].map(value => ({ value, label: t("perPage", { count: value }) }))} onChange={value => { setPageSize(value); setOffset(0); }} />
              <span>{total ? `${offset + 1}–${Math.min(total, offset + Number(pageSize))} / ${total}` : "0 / 0"}</span>
              <button className="secondary" disabled={loading || offset === 0} onClick={() => setOffset(n => Math.max(0, n - Number(pageSize)))}><ArrowLeft size={15} />{t("previous")}</button>
              <button className="secondary" disabled={loading || !more} onClick={() => setOffset(n => n + Number(pageSize))}>{t("next")}<ArrowRight size={15} /></button></div>
          </section></div>
        </>}
        {!isLocal && !["projects", "memories", "settings", "guide"].includes(view) && <div className="records-toolbar management-toolbar"><div className="search"><Search size={16} /><input aria-label={t("searchList")} placeholder={t("searchList")} value={listQuery} onChange={e => setListQuery(e.target.value)} /></div>
          <SelectControl label={t("listFilter")} value={listFilter} options={[{ value: "", label: t("all") }, ...(listOptions[view] || []).map(value => ({ value, label: t(value) }))]} onChange={setListFilter} /></div>}
        {!isLocal && loading && view !== "memories" && <Loading />}
        {!isLocal && !loading && !error && !["memories", "settings", "projects", "members"].includes(view) && records.length > 0 && !displayedRecords.length &&
          noMatches}
        {!isLocal && user && !loading && !error && view === "projects" && <ProjectDirectory projects={projects} userId={user.id}
          open={(id, next = "memories") => { selectProject(id); navigate(next); }} />}
        {!isLocal && !loading && !error && view === "repositories" && (displayedRecords.length ? <div className="table-scroll"><table><thead><tr><th>{t("repository")}</th><th>{t("project")}</th><th>{t("proxy")}</th><th /></tr></thead><tbody>
          {displayedRecords.map(r => <tr key={r.repo}><td><span className="cell-with-icon"><GitBranch size={17} /><code>{r.repo}</code></span></td><td>{project?.name}</td><td><Status state={r.proxy_configured ? "configured" : "unconfigured"} /></td><td>{projectAdmin && <span className="row-actions"><IconButton title={t("editRepoProxy")} onClick={() => editRepoProxy(r)}><Pencil size={16} /></IconButton><IconButton title={t("remove")} onClick={() => setConfirmation({ title: t("confirmRemove"), body: `${r.repo} · ${t("removeRepoImpact")}`, action: () => mutate(`/api/projects/${projectId}/repos`, { repo: r.repo }, "DELETE") })}><Trash2 size={16} /></IconButton></span>}</td></tr>)}</tbody></table></div> : !records.length && <Empty title={t("noRepos")} detail={t("noReposDetail")}>{projectAdmin && <button className="primary" onClick={addRepo}><Plus size={16} />{t("addRepo")}</button>}</Empty>)}
        {!isLocal && !loading && !error && view === "members" && <>
          {displayedRecords.length ? <div className="table-scroll"><table><thead><tr><th>{t("member")}</th><th>{t("email")}</th><th>{t("role")}</th><th>{t("createdAt")}</th><th /></tr></thead><tbody>
            {displayedRecords.map(r => <tr key={r.id}><td><span className="cell-with-icon"><span className="avatar">{r.name.slice(0, 1)}</span><strong>{r.name}</strong></span></td><td>{r.email}</td><td>{t(r.role)}</td><td>{formatDate(r.joined_at, locale)}</td><td>{projectAdmin && r.id !== user?.id && <IconButton title={t("remove")} onClick={() => setConfirmation({ title: t("confirmRemove"), body: `${r.name} · ${t("removeMemberImpact")}`, action: () => mutate(`/api/projects/${projectId}/members/${r.id}`, undefined, "DELETE") })}><Trash2 size={16} /></IconButton>}</td></tr>)}
          </tbody></table></div> : records.length ? noMatches : <Empty title={t("noMembers")} />}
          {user?.role === "admin" && <section className="accounts-section"><div className="section-heading"><h2>{t("account")}</h2><button className="secondary" onClick={createAccount}><Plus size={15} />{t("createAccount")}</button></div>
            <div className="records-toolbar management-toolbar"><div className="search"><Search size={16} /><input aria-label={t("searchAccounts")} placeholder={t("searchAccounts")} value={accountQuery} onChange={e => setAccountQuery(e.target.value)} /></div>
              <SelectControl label={t("accountStatus")} value={accountFilter} options={[{ value: "", label: t("all") }, ...["active", "disabled"].map(value => ({ value, label: t(value) }))]} onChange={setAccountFilter} /></div>
            {displayedAccounts.length ? <div className="table-scroll"><table><thead><tr><th>{t("name")}</th><th>{t("email")}</th><th>{t("role")}</th><th>{t("status")}</th><th /></tr></thead><tbody>{displayedAccounts.map(r => <tr key={r.id}><td>{r.name}</td><td>{r.email}</td><td>{t(r.role)}</td><td><Status state={r.disabled ? "disabled" : "active"} /></td><td><span className="row-actions">
              <IconButton title={t("editAccount")} onClick={() => editAccount(r)}><Pencil size={16} /></IconButton>
              <IconButton title={t("resetPassword")} onClick={() => resetPassword(r)}><KeyRound size={16} /></IconButton>
              {r.id !== user.id && <><button className="text-button" onClick={() => setConfirmation({ title: t(r.disabled ? "enable" : "confirmDisable"), body: `${r.name} · ${t(r.disabled ? "enableAccountImpact" : "disableAccountImpact")}`, action: () => mutate(`/api/users/${r.id}`, { disabled: !r.disabled }, "PATCH") })}>{t(r.disabled ? "enable" : "disable")}</button>
                <IconButton title={t("deleteAccount")} onClick={() => setConfirmation({ title: t("confirmDeleteAccount"), body: `${r.name} · ${t("deleteAccountImpact")}`, action: () => mutate(`/api/users/${r.id}`, undefined, "DELETE") })}><Trash2 size={16} /></IconButton></>}
            </span></td></tr>)}</tbody></table></div>
              : <Empty title={t("noMatches")}><button className="secondary" onClick={() => { setAccountQuery(""); setAccountFilter(""); }}>{t("clearFilters")}</button></Empty>}</section>}
        </>}
        {!isLocal && !loading && !error && view === "devices" && (records.length ? <div className="table-scroll"><table><thead><tr><th>{t("device")}</th><th>{t("member")}</th><th>{t("deviceKey")}</th><th>{t("status")}</th><th>{t("createdAt")}</th><th /></tr></thead><tbody>
          {displayedRecords.map(r => <tr key={r.id}><td><span className="cell-with-icon"><Laptop size={18} /><strong>{r.name}</strong></span></td><td>{r.user_name}</td><td><code>****{r.key_suffix}</code></td><td><Status state={r.revoked_at ? "revoked" : "active"} /></td><td>{formatDate(r.created_at, locale)}</td><td>{!r.revoked_at && <IconButton title={t("revoke")} onClick={() => setConfirmation({ title: t("confirmRevoke"), body: `${r.name} · ${t("confirmRevokeBody")}`, action: () => mutate(`/api/devices/${r.id}/revoke`, {}) })}><Trash2 size={16} /></IconButton>}</td></tr>)}</tbody></table></div> : <Empty title={t("noDevices")} detail={t("noDevicesDetail")} />)}
        {!isLocal && !loading && !error && view === "audit" && (records.length ? <div className="table-scroll"><table><thead><tr><th>{t("action")}</th><th>{t("actor")}</th><th>{t("target")}</th><th>{t("reason")}</th><th>{t("time")}</th></tr></thead><tbody>{displayedRecords.map(r => <tr key={r.id}><td><button className="text-button" onClick={() => setAuditDetail(r)}>{t(r.action)}</button></td><td>{r.actor_name}</td><td><code className="truncate-id">{r.target_id}</code></td><td>{t(r.reason)}</td><td>{formatDate(r.created_at, locale)}</td></tr>)}</tbody></table></div> : <Empty title={t("noAudit")} />)}
        {!isLocal && !loading && !error && view === "conflicts" && (records.length ? <div className="table-scroll"><table><thead><tr><th>{t("status")}</th><th>{t("memory")}</th><th>{t("conflictReason")}</th><th>{t("time")}</th><th /></tr></thead><tbody>{displayedRecords.map(r => <tr key={r.id}><td><Status state={r.status} /></td><td><button className="text-button" onClick={() => setConflictDetail(r)}>{r.memory_a.title}</button><br /><button className="text-button" onClick={() => setSelected(r.memory_b)}>{r.memory_b.title}</button></td><td>{r.reason}</td><td>{formatDate(r.created_at, locale)}</td><td><button className="secondary" onClick={() => setConflictDetail(r)}>{t("compare")}</button></td></tr>)}</tbody></table></div> : <Empty title={t("noConflicts")} detail={t("noConflictsDetail")} />)}
        {!isLocal && !loading && !error && view === "work" && (records.length ? <div className="table-scroll"><table><thead><tr><th>{t("kind")}</th><th>{t("title")}</th><th>{t("status")}</th><th>{t("priority")}</th><th>{t("owner")}</th><th>{t("dueDate")}</th><th /></tr></thead><tbody>{displayedRecords.map(r => <tr key={r.id}><td>{t(r.kind)}</td><td><button className="text-button" onClick={() => setWorkDetail(r)}>{r.title}</button><small>{r.description}</small></td><td>{t(r.status)}</td><td>{t(r.priority)}</td><td>{r.owner || "-"}</td><td>{r.due_date || "-"}</td><td>{projectAdmin && <IconButton title={t("remove")} onClick={() => setConfirmation({ title: t("confirmRemove"), body: `${r.title} · ${t("removeWorkImpact")}`, action: () => mutate(`/api/work-items/${r.id}`, undefined, "DELETE") })}><Trash2 size={16} /></IconButton>}</td></tr>)}</tbody></table></div> : <Empty title={t("noWorkItems")} detail={t("noWorkItemsDetail")} />)}
        {!isLocal && !loading && !error && view === "integrations" && (records.length ? <div className="table-scroll"><table><thead><tr><th>{t("repository")}</th><th>{t("provider")}</th><th>{t("status")}</th><th>{t("link")}</th></tr></thead><tbody>{displayedRecords.map(r => <tr key={r.repo}><td><code>{r.repo}</code></td><td>{r.provider}</td><td><Status state={r.configured ? "configured" : "available"} /></td><td><button className="secondary" onClick={() => setCommitRepo(r)}>{t("lookupCommit")}</button>{r.url && <a href={r.url} target="_blank" rel="noreferrer" aria-label={t("sources")}><ArrowUpRight size={15} /></a>}</td></tr>)}</tbody></table></div> : <Empty title={t("noIntegrations")} detail={t("noIntegrationsDetail")} />)}
        {view === "settings" && (isLocal ? <LocalSettings key={local?.config?.team_url} state={local} changed={changed} dirty={setDirty}
          login={() => guard(() => { setLoginTarget("settings"); setAccountLogin(true); })} />
          : project && (projectAdmin ? <ProjectSettings key={project.id} project={project} changed={changed} dirty={setDirty} /> : <Empty title={t("forbidden")} />))}
      </main><footer className="page-footer"><span>StarMem</span><span>{t(isLocal ? "footerLocal" : "footerTeam")}</span></footer></div>
    </div>}
    <DialogPresence>{dialog
      ? <FormDialog key="form" dialog={dialog} close={() => setDialog(null)} />
      : createdAccount && <FormDialog key="assign-account" dialog={{
        title: t("assignNewAccount", { name: createdAccount.name }),
        fields: [
          { name: "project_id", label: t("project"), value: projectId, required: true, hint: t("assignAccountHint"), options: projects.map(p => ({ value: p.id, label: p.name })) },
          { name: "role", label: t("role"), options: roleOptions, value: "member" },
        ],
        submit: async data => {
          await api(`/api/projects/${String(data.project_id)}/members`, { user_id: createdAccount.id, role: data.role });
          setCreatedAccount(null);
          changed();
        },
      }} close={() => setCreatedAccount(null)} />}</DialogPresence>
    <DialogPresence>{confirmation && <ConfirmDialog value={confirmation} close={() => setConfirmation(null)} changed={changed} />}</DialogPresence>
    <DialogPresence>{selected && <Detail key={`${localMemory}-${selected.id}`} memory={selected} isLocal={localMemory} teamPrefix={teamPrefix} open={setSelected} close={() => setSelected(null)} canRetract={localMemory ? selected.state === "uploaded" : projectAdmin || selected.user_id === user?.id}
      signedIn={!!user} accessVersion={accessVersion} changed={changed}
      login={() => { setSelected(null); setLoginTarget("memories"); setAccountLogin(true); }}
      shared={projectId => { setSelected(null); setProjectId(projectId); localStorage.setItem("starmem.project", projectId); location.hash = "shared"; changed(); }}
      canReview={selected.state !== "retracted" && (!localMemory || selected.state !== "uploaded") && (localMemory || projectAdmin || selected.user_id === user?.id)} saveReview={review => saveReview(selected, review)} retract={() => askRetract(selected)}
      retry={localMemory && selected.state === "failed_retrying" ? async () => {
        await mutate(`/api/local/memories/${selected.id}/retry`, {}); setSelected(null);
      } : undefined} />}</DialogPresence>
    <DialogPresence>{issuedKey && <Modal title={t("keyIssued")} close={() => setIssuedKey("")}><div className="form-body"><p>{t("keyOnce")}</p><CopyContent value={issuedKey} secret /></div><footer><button className="primary" onClick={() => setIssuedKey("")}>{t("close")}</button></footer></Modal>}</DialogPresence>
    <DialogPresence>{handoffOpen && <Modal title={t("handoff")} close={() => setHandoffOpen(false)}><div className="form-body">{handoffBusy ? <Loading compact />
      : handoffError ? <PanelError error={handoffError} retry={() => void openHandoff()} /> : <CopyContent value={handoff} />}</div></Modal>}</DialogPresence>
    <DialogPresence>{accountLogin && <Modal title={t("loginTeam")} busy={panelBusy} close={() => setAccountLogin(false)}><LocalAccountLogin busyChanged={setPanelBusy} url={local?.config?.team_url || "https://starmem.example.com/starmem/"}
      done={value => { setUser(value); setAccountLogin(false); setProjects([]); setMemories([]); location.hash = loginTarget; changed(); }} /></Modal>}</DialogPresence>
    <DialogPresence>{workDetail && <Modal drawer busy={panelBusy} title={t("workItems")} close={() => guard(() => { setWorkDetail(null); setDirty(false); })}><WorkDetail busyChanged={setPanelBusy} item={workDetail} changed={changed} dirty={setDirty} /></Modal>}</DialogPresence>
    <DialogPresence>{commitRepo && <Modal title={t("lookupCommit")} busy={panelBusy} close={() => setCommitRepo(null)}><CommitLookup busyChanged={setPanelBusy} repo={commitRepo.repo} projectId={projectId} /></Modal>}</DialogPresence>
    <DialogPresence>{auditDetail && <Modal drawer title={t("audit")} close={() => setAuditDetail(null)}><dl className="detail-meta form-body">{["action", "actor_name", "target_id", "reason", "created_at"].map(key =>
      <div key={key}><dt>{t(({ actor_name: "actor", target_id: "target", created_at: "time" } as Record<string, string>)[key] || key)}</dt><dd>{key === "created_at" ? formatDate(auditDetail[key], locale) : ["action", "reason"].includes(key) ? t(auditDetail[key]) : auditDetail[key]}</dd></div>)}</dl></Modal>}</DialogPresence>
    <DialogPresence>{conflictDetail && <Modal drawer title={t("compare")} close={() => setConflictDetail(null)}><div className="form-body"><Status state={conflictDetail.status} /><p>{conflictDetail.reason}</p>
      {[conflictDetail.memory_a, conflictDetail.memory_b].map(memory => <section className="conflict-side" key={memory.id}><h3>{memory.title}</h3><p>{memory.summary}</p>
        <button className="text-button" onClick={() => { setConflictDetail(null); setSelected(memory); }}>{t("details")}<ArrowRight size={15} /></button></section>)}
      {projectAdmin && <AsyncAction className="primary" action={async () => { await mutate(`/api/conflicts/${conflictDetail.id}`, { status: "resolved" }, "PATCH"); setConflictDetail(null); }}>{t("resolve")}</AsyncAction>}</div></Modal>}</DialogPresence>
    <DialogPresence>{pendingNavigation && <DiscardPrompt keep={() => setPendingNavigation(null)} discard={() => { const action = pendingNavigation; setPendingNavigation(null); setDirty(false); action(); }} />}</DialogPresence>
  </I18n.Provider>;
}
function ContextItem({ label, value }: { label: string; value: string }) {
  return <div className="context-item"><span>{label}</span><strong>{value}</strong></div>;
}
createRoot(document.getElementById("root")!).render(<App />);
