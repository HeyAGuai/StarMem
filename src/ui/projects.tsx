import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, ChevronRight, FolderGit2, MoreHorizontal, Search } from "lucide-react";
import { useI18n } from "./context.tsx";
import { SelectControl } from "./controls.tsx";

export type Project = { id: string; name: string; description: string; member_role: string; policy_prompt: string; policy_version: number; memory_count: number; repo_count: number; member_count: number; created_at: number; updated_at: number };

function historyKey(userId: string) { return `starmem.recentProjects.${userId}`; }
function readRecent(userId: string): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(historyKey(userId)) || "[]");
    return Array.isArray(ids) ? ids.filter(id => typeof id === "string") : [];
  } catch { return []; }
}
export function rememberProject(userId: string, projectId: string) {
  localStorage.setItem(historyKey(userId), JSON.stringify([projectId, ...readRecent(userId).filter(id => id !== projectId)].slice(0, 3)));
}

export function ProjectDirectory({ projects, userId, open }: {
  projects: Project[]; userId: string; open: (id: string, view?: string) => void;
}) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState(""), [managed, setManaged] = useState(false);
  const [sort, setSort] = useState("updated"), [pageSize, setPageSize] = useState("8"), [page, setPage] = useState(1);
  const [menu, setMenu] = useState("");
  useEffect(() => {
    if (!menu) return;
    const dismiss = (event: PointerEvent) => { if (!(event.target as Element).closest(".project-row-menu")) setMenu(""); };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        (event.target as Element).closest(".project-row-menu")?.querySelector<HTMLButtonElement>(".project-menu-trigger")?.focus();
        setMenu("");
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", escape); };
  }, [menu]);
  const recentIds = readRecent(userId);
  const recent = [...projects].sort((a, b) => {
    const aIndex = recentIds.indexOf(a.id), bIndex = recentIds.indexOf(b.id);
    return (aIndex < 0 ? 3 : aIndex) - (bIndex < 0 ? 3 : bIndex) || Number(b.updated_at) - Number(a.updated_at);
  }).slice(0, 3);
  const filtered = projects.filter(p => (!managed || p.member_role === "admin") &&
    `${p.name} ${p.description}`.toLocaleLowerCase(locale).includes(query.trim().toLocaleLowerCase(locale)))
    .sort((a, b) => sort === "name" ? a.name.localeCompare(b.name, locale)
      : Number(sort === "newest" ? b.created_at : b.updated_at) - Number(sort === "newest" ? a.created_at : a.updated_at) || a.name.localeCompare(b.name, locale));
  const size = Number(pageSize), pages = Math.max(1, Math.ceil(filtered.length / size)), current = Math.min(page, pages);
  const start = (current - 1) * size, visible = filtered.slice(start, start + size);
  const firstPage = Math.max(1, Math.min(current - 2, pages - 4));
  const pageNumbers = Array.from({ length: Math.min(5, pages) }, (_, index) => firstPage + index);
  const count = (n: number) => new Intl.NumberFormat(locale, { notation: n >= 10000 ? "compact" : "standard" }).format(n);
  const date = (value: number) => value ? new Intl.DateTimeFormat(locale, { year: "numeric", month: "2-digit", day: "2-digit" }).format(Number(value)) : "-";
  return <div className="project-directory">
    {recent.length > 0 && <section className="recent-projects" aria-labelledby="recent-projects-title">
      <h2 id="recent-projects-title">{t("recentProjects")}</h2>
      <div className="project-card-grid">{recent.map((project, index) => <article className="project-card" key={project.id}>
        <div className="project-card-heading"><span className={`project-mark mark-${index}`}><FolderGit2 size={22} /></span>
          <div><button className="project-name" title={project.name} onClick={() => open(project.id)}>{project.name}</button>
            <p title={project.description}>{project.description || t("noProjectDescription")}</p></div></div>
        <dl className="project-card-stats">{[["sharedMemories", project.memory_count], ["repoCount", project.repo_count], ["memberCount", project.member_count]].map(([key, value]) =>
          <div key={key}><dd>{count(Number(value))}</dd><dt>{t(String(key))}</dt></div>)}</dl>
        <footer><span className={`project-role ${project.member_role === "admin" ? "role-admin" : ""}`}>{t(project.member_role)}</span>
          <button onClick={() => open(project.id)}>{t("memories")}<ArrowRight size={14} /></button></footer>
      </article>)}</div>
    </section>}
    <section className="all-projects" aria-label={t("allProjects")}>
      <div className="project-directory-toolbar">
        <div className="project-directory-tabs" role="group" aria-label={t("listFilter")}>
          <button aria-pressed={!managed} onClick={() => { setManaged(false); setPage(1); setMenu(""); }}>{t("allProjects")}<span>{projects.length}</span></button>
          <button aria-pressed={managed} onClick={() => { setManaged(true); setPage(1); setMenu(""); }}>{t("managedProjects")}</button>
        </div>
        <div className="search"><Search size={15} /><input aria-label={t("searchProjects")} placeholder={t("searchProjects")} value={query}
          onChange={e => { setQuery(e.target.value); setPage(1); setMenu(""); }} /></div>
        <SelectControl label={t("sort")} value={sort} options={[{ value: "updated", label: t("updated") }, { value: "newest", label: t("newest") }, { value: "name", label: t("byName") }]}
          onChange={value => { setSort(value); setPage(1); setMenu(""); }} />
      </div>
      {visible.length ? <div className="project-table-wrap"><table className="project-table">
        <colgroup><col /><col className="project-memory-column" /><col className="project-date-column" /><col className="project-actions-column" /></colgroup>
        <thead className="sr-only"><tr><th>{t("project")}</th><th>{t("sharedMemories")}</th><th>{t("updated")}</th><th>{t("projectActions")}</th></tr></thead>
        <tbody>{visible.map(project => <tr key={project.id}>
          <td><div className="project-row-title"><span className="project-mark"><FolderGit2 size={16} /></span>
            <button onClick={() => open(project.id)} title={`${project.name}${project.description ? ` · ${project.description}` : ""}`}><strong>{project.name}</strong><small>{project.description}</small></button></div></td>
          <td><span className="project-row-count">{count(project.memory_count)} <small>{t("memoriesUnit")}</small></span></td>
          <td><time dateTime={new Date(Number(project.updated_at)).toISOString()}>{date(project.updated_at)}</time></td>
          <td><div className="project-row-actions">
            <div className="project-row-menu">
              <button className="icon-button project-menu-trigger" aria-label={t("projectActionsFor", { name: project.name })} title={t("projectActions")}
                aria-expanded={menu === project.id} aria-controls={`project-actions-${project.id}`} onClick={() => setMenu(menu === project.id ? "" : project.id)}><MoreHorizontal size={17} /></button>
              <div className="project-action-menu" id={`project-actions-${project.id}`} hidden={menu !== project.id}>
                {["memories", ...(project.member_role === "admin" ? ["repositories", "members", "settings"] : [])].map(view =>
                  <button key={view} onClick={() => { setMenu(""); open(project.id, view); }}>{t(view)}<ChevronRight size={14} /></button>)}
              </div>
            </div>
            <button className="icon-button" aria-label={t("openProject", { name: project.name })} title={t("viewAll")} onClick={() => open(project.id)}><ArrowRight size={16} /></button>
          </div></td>
        </tr>)}</tbody>
      </table></div> : <div className="project-directory-empty"><FolderGit2 size={25} /><h3>{t(projects.length ? "noMatches" : "noProject")}</h3>
        <p>{t(projects.length ? "noMatchingProjects" : "noAssignedProjectDetail")}</p>
        {(query || managed) && <button className="secondary" onClick={() => { setQuery(""); setManaged(false); setPage(1); }}>{t("clearFilters")}</button>}</div>}
      <footer className="project-directory-pagination">
        <span role="status">{t("projectPageRange", { from: filtered.length ? start + 1 : 0, to: Math.min(start + size, filtered.length), total: filtered.length })}</span>
        <SelectControl label={t("pageSize")} value={pageSize} options={["8", "16", "24"].map(value => ({ value, label: t("projectsPerPage", { count: value }) }))}
          onChange={value => { setPageSize(value); setPage(1); setMenu(""); }} />
        <nav aria-label={t("projectPagination")}>
          <button className="icon-button" aria-label={t("previous")} disabled={current === 1} onClick={() => { setPage(current - 1); setMenu(""); }}><ArrowLeft size={15} /></button>
          {firstPage > 1 && <><button onClick={() => setPage(1)}>1</button><span>…</span></>}
          {pageNumbers.map(value => <button key={value} aria-label={t("projectPage", { page: value })} aria-current={value === current ? "page" : undefined} onClick={() => { setPage(value); setMenu(""); }}>{value}</button>)}
          {firstPage + pageNumbers.length - 1 < pages && <><span>…</span><button onClick={() => setPage(pages)}>{pages}</button></>}
          <button className="icon-button" aria-label={t("next")} disabled={current === pages} onClick={() => { setPage(current + 1); setMenu(""); }}><ArrowRight size={15} /></button>
        </nav>
      </footer>
    </section>
  </div>;
}
