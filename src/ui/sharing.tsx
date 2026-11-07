import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, CircleCheck, LogIn, ShieldCheck, Upload } from "lucide-react";
import { api, errorCode } from "./api.ts";
import { useI18n } from "./context.tsx";
import { Loading, PanelError, SelectControl, useUnloadGuard } from "./controls.tsx";
import { memoryTypes, type MemoryContent } from "../shared/types.ts";

type Project = { id: string; name: string; repos: string[] };
type Preview = { content: MemoryContent; project: { id: string; name: string }; repo: string;
  policy_version: number; redacted: boolean; pending: boolean; created_at: number; agent: string };
const lists = ["facts", "decisions", "fixes", "constraints", "files"] as const;
const contentOf = (memory: MemoryContent): MemoryContent => ({ title: memory.title, type: memory.type, summary: memory.summary,
  facts: memory.facts, decisions: memory.decisions, fixes: memory.fixes, constraints: memory.constraints, files: memory.files });

export function ManualShare({ memory, signedIn, accessVersion, login, close, done, changed, dirtyChanged, busyChanged }: {
  memory: MemoryContent & { id: string; repo?: string }; signedIn: boolean; accessVersion: number; login: () => void;
  close: () => void; done: (projectId: string) => void; changed: () => void; dirtyChanged: (value: boolean) => void; busyChanged: (value: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const [projects, setProjects] = useState<Project[]>([]), [projectId, setProjectId] = useState(""), [repo, setRepo] = useState("");
  const [content, setContent] = useState(() => contentOf(memory));
  const [preview, setPreview] = useState<Preview | null>(null), [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [revision, setRevision] = useState(0), [dirty, setDirty] = useState(false);
  useUnloadGuard(dirty);
  useEffect(() => { dirtyChanged(dirty); }, [dirty]);
  useEffect(() => { busyChanged(busy); }, [busy]);
  useEffect(() => {
    if (!signedIn) { setLoading(false); setPreview(null); setProjects([]); return; }
    const controller = new AbortController();
    setLoading(true);
    api("/api/local/team/share-options", undefined, undefined, undefined, controller.signal).then(value => {
      const list: Project[] = value.projects;
      setProjects(list);
      setError(current => current === "forbidden" && !list.length ? current : "");
      if (!projectId) {
        const initial = list.find(p => p.repos.includes(memory.repo || "")) || list.find(p => p.repos.length);
        if (initial) { setProjectId(initial.id); setRepo(initial.repos.includes(memory.repo || "") ? memory.repo! : initial.repos[0]); }
      } else if (!list.some(p => p.id === projectId && p.repos.includes(repo))) {
        setPreview(null); setProjectId(""); setRepo(""); setError("forbidden");
      }
    }).catch(e => { if (!controller.signal.aborted) { setProjects([]); setPreview(null); setError(errorCode(e)); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [signedIn, accessVersion, revision]);
  const project = projects.find(p => p.id === projectId);
  const update = <K extends keyof MemoryContent>(key: K, value: MemoryContent[K]) => {
    setContent(current => ({ ...current, [key]: value })); setDirty(true); setError("");
  };
  async function submit() {
    setBusy(true); setError("");
    try {
      if (!preview) {
        const value = await api(`/api/local/team/memories/${memory.id}/share-preview`, { project_id: projectId, repo, content });
        setPreview(value);
      } else {
        const result = await api(`/api/local/team/memories/${memory.id}/share`, { project_id: preview.project.id, repo: preview.repo,
          content: preview.content, policy_version: preview.policy_version, confirmed: true });
        if (result.state === "retracted") { setError("retracted"); setPreview(null); return; }
        setDirty(false); setSuccess(true); changed();
      }
    } catch (e) {
      const code = errorCode(e); setError(code);
      if (["forbidden", "unauthorized", "invalid_policy"].includes(code)) { setPreview(null); setRevision(n => n + 1); }
    } finally { setBusy(false); }
  }
  if (!signedIn) return <div className="form-body share-login"><LogIn size={26} /><p>{t("manualShareLogin")}</p>
    <button className="primary" onClick={login}><LogIn size={16} />{t("loginTeam")}</button></div>;
  if (success && preview) return <><div className="form-body share-success panel-enter" role="status">
    <CircleCheck size={38} /><h3>{t("shareComplete")}</h3><p>{preview.content.title}</p>
    <span>{preview.project.name}</span><code>{preview.repo}</code><p className="field-hint">{t("shareSourcePreserved")}</p>
  </div><footer><button className="primary" onClick={() => done(preview.project.id)}><ArrowRight size={16} />{t("viewShared")}</button></footer></>;
  return <form onSubmit={e => { e.preventDefault(); void submit(); }}>
    <div className="form-body share-body">
      <ol className="share-steps" aria-label={t("manualShare")}>{["shareEdit", "sharePreview", "shareComplete"].map((key, i) =>
        <li key={key} aria-current={i === (preview ? 1 : 0) ? "step" : undefined} data-complete={preview && i === 0}>
          <span>{preview && i === 0 ? <Check size={13} /> : i + 1}</span>{t(key)}</li>)}</ol>
      {loading ? <Loading compact /> : <>
        {error && <PanelError error={error} retry={() => setRevision(n => n + 1)} />}
        {!projects.length && !error && <p className="field-hint">{t("noShareProject")}</p>}
        <div key={preview ? "preview" : "edit"} className="panel-enter">
          {preview ? <>
            <div className="share-notice"><ShieldCheck size={18} /><p>{t(preview.pending ? "sharePendingHint" : "sharePreviewHint")}</p></div>
            {preview.redacted && <p className="field-hint" role="status">{t("shareRedacted")}</p>}
            <dl className="detail-meta share-target"><div><dt>{t("project")}</dt><dd>{preview.project.name}</dd></div>
              <div><dt>{t("repository")}</dt><dd><code>{preview.repo}</code></dd></div>
              <div><dt>{t("createdAt")}</dt><dd>{new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(preview.created_at)}</dd></div>
              <div><dt>{t("agent")}</dt><dd>{t(preview.agent)}</dd></div></dl>
            <article className="share-preview"><h3>{preview.content.title}</h3><p>{preview.content.summary}</p>
              {lists.map(key => preview.content[key].length > 0 && <section key={key}><h4>{t(key)}</h4>
                <ul>{preview.content[key].map((line, i) => <li key={i}>{key === "files" ? <code>{line}</code> : line}</li>)}</ul></section>)}</article>
          </> : <fieldset disabled={busy || !projects.length}>
            <p className="field-hint">{t("manualShareHint")}</p>
            <div className="share-target-fields"><div><label>{t("project")}</label><SelectControl label={t("shareProject")} value={projectId} searchable
              options={projects.map(p => ({ value: p.id, label: p.name }))} onChange={id => { setProjectId(id); setRepo(projects.find(p => p.id === id)?.repos[0] || ""); setDirty(true); }} /></div>
              <div><label>{t("repository")}</label><SelectControl label={t("shareRepo")} value={repo} searchable
                options={(project?.repos || []).map(value => ({ value, label: value }))} onChange={value => { setRepo(value); setDirty(true); }} /></div></div>
            {project && !project.repos.length && <p className="field-hint">{t("shareNeedsRepo")}</p>}
            <label>{t("title")}<input required maxLength={200} value={content.title} onChange={e => update("title", e.target.value)} /></label>
            <div><label>{t("type")}</label><SelectControl label={t("type")} value={content.type}
              options={memoryTypes.map(value => ({ value, label: t(value) }))} onChange={value => update("type", value as MemoryContent["type"])} /></div>
            <label>{t("summary")}<textarea aria-label={t("summary")} required maxLength={6000} rows={6} value={content.summary} onChange={e => update("summary", e.target.value)} /></label>
            <details className="share-extra"><summary>{t("shareStructured")}</summary>{lists.map(key =>
              <label key={key}>{t(key)}<textarea aria-label={t(key)} rows={3} value={content[key].join("\n")} onChange={e => update(key, e.target.value.split("\n"))} /></label>)}</details>
          </fieldset>}
        </div>
      </>}
    </div>
    <footer><button type="button" className="secondary" disabled={busy} onClick={() => {
      if (preview && !preview.pending) setPreview(null); else close();
    }}><ArrowLeft size={16} />{t(preview && !preview.pending ? "shareBack" : "cancel")}</button>
      <button className="primary" disabled={busy || loading || !projectId || !repo || !projects.length} aria-busy={busy}>
        <span className="action-symbol">{busy ? <span className="button-spinner" /> : preview ? <Upload size={16} /> : <ShieldCheck size={16} />}</span>
        {t(busy ? preview ? "shareUploading" : "sharePreparing" : preview ? "shareConfirm" : "sharePreview")}</button></footer>
  </form>;
}
