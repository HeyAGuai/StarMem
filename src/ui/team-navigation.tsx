import { useEffect, useRef, useState } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { useI18n } from "./context.tsx";

type Destination = { key: string; icon: LucideIcon; label: string };

export function TeamNavigation({ items, view, navigate, local = false }: { items: Destination[]; view: string; navigate: (view: string) => void; local?: boolean }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState("");
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const dismiss = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setExpanded(""); };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  useEffect(() => setExpanded(""), [view]);
  const destination = (item: Destination) => <button key={item.key} className={view === item.key ? "nav-active" : ""}
    aria-current={view === item.key ? "page" : undefined} onClick={() => { setExpanded(""); navigate(item.key); }}>{t(item.label)}</button>;
  return <nav className="team-navigation" aria-label={t("overview")} ref={ref} onKeyDown={event => {
    if (event.key === "Escape") { setExpanded(""); (ref.current?.querySelector(`[data-group="${expanded}"]`) as HTMLButtonElement)?.focus(); }
  }}>
    {items.filter(item => local || ["projects", "memories"].includes(item.key)).map(destination)}
    {!local && [{ key: "collaborationNav", destinations: ["conflicts", "work", "integrations"] },
      { key: "managementNav", destinations: ["repositories", "members", "devices", "audit", "settings"] }].map(group => {
      const children = items.filter(item => group.destinations.includes(item.key));
      return children.length > 0 && <div className="team-nav-group" key={group.key}>
        <button data-group={group.key} aria-expanded={expanded === group.key} aria-controls={`team-nav-${group.key}`}
          className={group.destinations.includes(view) ? "nav-active" : ""} onClick={() => setExpanded(expanded === group.key ? "" : group.key)}>{t(group.key)}<ChevronDown size={13} /></button>
        <div className="team-nav-popup" id={`team-nav-${group.key}`} hidden={expanded !== group.key}>{children.map(item =>
          <button key={item.key} aria-current={view === item.key ? "page" : undefined} onClick={() => { setExpanded(""); navigate(item.key); }}><item.icon size={16} />{t(item.label)}</button>)}</div>
      </div>;
    })}
  </nav>;
}
