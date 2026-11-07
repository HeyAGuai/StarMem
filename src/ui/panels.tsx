import { useEffect, useState } from "react";
import { Check, GitCommitHorizontal, LoaderCircle, LogIn } from "lucide-react";
import { api, errorCode } from "./api.ts";
import { useI18n } from "./context.tsx";
import { Loading, PanelError, PasswordInput, SelectControl, Tabs } from "./controls.tsx";

const date = (value: number, locale: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

export function LocalAccountLogin({ url, done, busyChanged }: { url: string; done: (user: any) => void; busyChanged: (value: boolean) => void }) {
  const { t } = useI18n(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [values, setValues] = useState({ team_url: url, email: "", password: "" });
  return <form onSubmit={async e => {
    e.preventDefault(); setBusy(true); busyChanged(true); setError("");
    try { done((await api("/api/local/team/auth/login", values)).user); }
    catch (e) { setError(errorCode(e)); } finally { setBusy(false); busyChanged(false); }
  }}><fieldset className="form-body" disabled={busy}>
    <label>{t("teamUrl")}<input type="url" required value={values.team_url} onChange={e => setValues({ ...values, team_url: e.target.value })} /></label>
    <label>{t("email")}<input type="email" required autoComplete="username" value={values.email} onChange={e => setValues({ ...values, email: e.target.value })} /></label>
    <label>{t("password")}<PasswordInput required aria-label={t("password")} autoComplete="current-password" value={values.password} onChange={e => setValues({ ...values, password: e.target.value })} /></label>
    <p className="field-hint">{t("localLoginHint")}</p>{error && <div className="error" role="alert">{t(error)}</div>}
  </fieldset><footer><button className="primary" disabled={busy} aria-busy={busy}>{busy ? <LoaderCircle size={16} className="spin" /> : <LogIn size={16} />}{t("signIn")}</button></footer></form>;
}

export function WorkDetail({ item, changed, dirty, busyChanged }: { item: any; changed: () => void; dirty: (value: boolean) => void; busyChanged: (value: boolean) => void }) {
  const { t } = useI18n(), [values, setValues] = useState({ title: item.title, description: item.description, status: item.status,
    priority: item.priority, owner: item.owner, due_date: item.due_date, source_url: item.source_url });
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [saved, setSaved] = useState(false);
  const update = (key: keyof typeof values, value: string) => { setValues({ ...values, [key]: value }); dirty(true); setSaved(false); };
  return <form onSubmit={async e => {
    e.preventDefault(); setBusy(true); busyChanged(true); setError("");
    try { await api(`/api/work-items/${item.id}`, values, "PATCH"); dirty(false); setSaved(true); changed(); }
    catch (e) { setError(errorCode(e)); } finally { setBusy(false); busyChanged(false); }
  }}><fieldset className="form-body panel-enter" disabled={busy}>
    <span className={`type type-${item.kind}`}>{t(item.kind)}</span>
    <label>{t("title")}<input value={values.title} required maxLength={100} onChange={e => update("title", e.target.value)} /></label>
    <label>{t("description")}<textarea value={values.description} maxLength={4000} onChange={e => update("description", e.target.value)} /></label>
    <div className="form-grid"><label>{t("status")}<SelectControl label={t("status")} value={values.status} disabled={busy}
      options={["open", "in_progress", "done", "wont_do"].map(value => ({ value, label: t(value) }))} onChange={v => update("status", v)} /></label>
    <label>{t("priority")}<SelectControl label={t("priority")} value={values.priority} disabled={busy}
      options={["low", "medium", "high", "critical"].map(value => ({ value, label: t(value) }))} onChange={v => update("priority", v)} /></label></div>
    <div className="form-grid"><label>{t("owner")}<input value={values.owner} maxLength={120} onChange={e => update("owner", e.target.value)} /></label>
      <label>{t("dueDate")}<input type="date" value={values.due_date} onChange={e => update("due_date", e.target.value)} /></label></div>
    <label>{t("link")}<input type="url" value={values.source_url} maxLength={1000} onChange={e => update("source_url", e.target.value)} /></label>
    {item.repo && <p><strong>{t("repository")}</strong> {item.repo}</p>}
    {error && <div role="alert" className="error">{t(error)}</div>}{saved && <p role="status" className="accent">{t("saved")}</p>}
  </fieldset><footer><button className="primary" disabled={busy} aria-busy={busy}>{busy ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}{t("save")}</button></footer></form>;
}

export function CommitLookup({ repo, projectId, busyChanged }: { repo: string; projectId: string; busyChanged: (value: boolean) => void }) {
  const { t } = useI18n(), [commit, setCommit] = useState(""), [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [result, setResult] = useState<any>(null);
  return <form onSubmit={async e => {
    e.preventDefault(); setBusy(true); busyChanged(true); setError(""); setResult(null);
    try { setResult(await api(`/api/projects/${projectId}/integrations/commit`, { repo, commit: commit.trim() })); }
    catch (e) { setError(errorCode(e)); } finally { setBusy(false); busyChanged(false); }
  }}><fieldset disabled={busy} className="form-body"><code>{repo}</code><label>{t("commit")}<input required maxLength={128}
    value={commit} onChange={e => setCommit(e.target.value)} autoComplete="off" /></label>
    {error && <div className="error" role="alert">{t(error)}</div>}
    {result && <section className="lookup-result panel-enter"><h3>{result.title || result.commit}</h3><p>{result.author}</p>
      {/^https?:\/\//.test(result.source_url) && <a href={result.source_url} target="_blank" rel="noreferrer">{t("sources")}</a>}</section>}
  </fieldset><footer><button className="primary" disabled={busy} aria-busy={busy}>{busy ? <LoaderCircle className="spin" size={16} /> : <GitCommitHorizontal size={16} />}{t("lookupCommit")}</button></footer></form>;
}

export function ProjectSettings({ project, changed, dirty }: { project: any; changed: () => void; dirty: (value: boolean) => void }) {
  const { t } = useI18n(), [tab, setTab] = useState("basic"), [values, setValues] = useState({
    name: project.name, description: project.description, policy_prompt: project.policy_prompt,
  }), [busy, setBusy] = useState(false), [error, setError] = useState(""), [saved, setSaved] = useState(false);
  const update = (key: keyof typeof values, value: string) => { setValues({ ...values, [key]: value }); dirty(true); setSaved(false); };
  return <><Tabs values={[{ value: "basic", label: t("basicInfo") }, { value: "policy", label: t("policy") }]} active={tab} onChange={setTab} />
    <form className="settings-form" onSubmit={async e => {
      e.preventDefault(); setBusy(true); setError(""); setSaved(false);
      try { await api(`/api/projects/${project.id}`, values, "PATCH"); dirty(false); changed(); setSaved(true); }
      catch (e) { setError(errorCode(e)); } finally { setBusy(false); }
    }}><fieldset disabled={busy} className="settings-section panel-enter" key={tab}>
      {tab === "basic" ? <><h2>{t("project")}</h2><label>{t("name")}<input required maxLength={100} value={values.name} onChange={e => update("name", e.target.value)} /></label>
        <label>{t("description")}<textarea value={values.description} maxLength={1000} rows={4} onChange={e => update("description", e.target.value)} /></label></>
        : <><div className="section-heading"><h2>{t("policy")}</h2><span>{t("policyVersion")} {project.policy_version}</span></div>
          <label>{t("policy")}<textarea value={values.policy_prompt} maxLength={4000} rows={8} onChange={e => update("policy_prompt", e.target.value)} /></label></>}
      {error && <div className="error" role="alert">{t(error)}</div>}
    </fieldset><div className="settings-actions"><button className="primary" disabled={busy} aria-busy={busy}>{busy ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}{t("save")}</button>
      {saved && <span role="status" className="accent">{t("saved")}</span>}</div></form></>;
}

export function UsagePanel() {
  const { t, locale } = useI18n(), [days, setDays] = useState("30"), [purpose, setPurpose] = useState("");
  const [offset, setOffset] = useState(0), [data, setData] = useState<any>(null), [error, setError] = useState("");
  const [busy, setBusy] = useState(true), [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true; setBusy(true); setError("");
    api(`/api/local/usage?days=${days}&purpose=${purpose}&offset=${offset}`).then(result => { if (active) setData(result); })
      .catch(error => { if (active) setError(errorCode(error)); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [days, purpose, offset, revision]);
  const format = (value: any) => value == null ? t("usageNotReturned") : new Intl.NumberFormat(locale).format(value);
  return <div className="usage-panel"><div className="records-toolbar"><SelectControl label={t("usagePeriod")} value={days}
    options={[{ value: "1", label: t("today") }, { value: "7", label: t("last7Days") }, { value: "30", label: t("last30Days") }]}
    onChange={v => { setDays(v); setOffset(0); }} />
    <SelectControl label={t("type")} value={purpose} options={[{ value: "", label: t("all") }, { value: "observation", label: t("summaryGeneration") },
      { value: "classification", label: t("sharingDecision") }]} onChange={v => { setPurpose(v); setOffset(0); }} /></div>
    {error ? <PanelError error={error} retry={() => setRevision(n => n + 1)} /> : busy ? <Loading /> : data && <>
      <div className="stats-band">{["input_tokens", "cached_tokens", "uncached_tokens", "output_tokens"].map((key, i) =>
        <div className="stat" key={key}><span>{t(["inputTokens", "cachedTokens", "uncachedTokens", "outputTokens"][i])}</span><strong>{format(data.summary[key])}</strong>
          {data.summary.requests > data.summary[["input_reported", "cached_reported", "uncached_reported", "output_reported"][i]] && <small>{t("partialUsage")}</small>}</div>)}</div>
      <h2>{t("requestDetails")}</h2><div className="table-scroll"><table><thead><tr>{["time", "type", "model", "inputTokens", "cachedTokens", "uncachedTokens", "outputTokens"].map(key => <th key={key}>{t(key)}</th>)}</tr></thead>
        <tbody>{data.requests.map((row: any) => <tr key={row.id}><td>{date(row.recorded_at, locale)}</td><td>{t(row.purpose === "observation" ? "summaryGeneration" : "sharingDecision")}</td><td>{row.model || "-"}</td>
          {["input_tokens", "cached_tokens", "uncached_tokens", "output_tokens"].map(key => <td key={key}>{format(row[key])}</td>)}</tr>)}</tbody></table></div>
      {!data.requests.length && <p className="empty">{t("noModelRequest")}</p>}
      <div className="pagination"><button className="secondary" disabled={!offset} onClick={() => setOffset(n => Math.max(0, n - 20))}>{t("previous")}</button><span>{t("count", { count: data.total })}</span>
        <button className="secondary" disabled={!data.more} onClick={() => setOffset(n => n + 20)}>{t("next")}</button></div>
      <h2>{t("dailyUsage")}</h2><div className="table-scroll"><table><thead><tr>{["day", "type", "requests", "inputTokens", "cachedTokens", "outputTokens"].map(key => <th key={key}>{t(key)}</th>)}</tr></thead>
        <tbody>{data.daily.map((row: any) => <tr key={`${row.day}-${row.purpose}`}><td>{row.day}</td><td>{t(row.purpose === "observation" ? "summaryGeneration" : "sharingDecision")}</td><td>{format(row.requests)}</td>
          {["input_tokens", "cached_tokens", "output_tokens"].map(key => <td key={key}>{format(row[key])}{row.requests > row[{ input_tokens: "input_reported", cached_tokens: "cached_reported", output_tokens: "output_reported" }[key]!]
            && row[key] != null && <small>{t("partialUsage")}</small>}</td>)}</tr>)}</tbody></table></div>
    </>}
  </div>;
}
