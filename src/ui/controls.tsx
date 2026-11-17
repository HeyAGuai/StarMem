import { useEffect, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { Check, ChevronDown, Copy, Eye, EyeOff, LoaderCircle, Search, X } from "lucide-react";
import { useI18n } from "./context.tsx";

export function DialogPresence({ children }: { children: ReactNode }) {
  const [retained, setRetained] = useState(children);
  const [presence, setPresence] = useState({ visible: !!children, cycle: 0 });
  const ref = useRef<HTMLDivElement>(null);
  const visible = !!children;
  if (visible !== presence.visible) setPresence({ visible, cycle: presence.cycle + (visible ? 1 : 0) });
  useLayoutEffect(() => {
    if (visible) setRetained(children);
    ref.current?.querySelectorAll("dialog").forEach(dialog => {
      dialog.inert = !visible;
      if (visible) dialog.removeAttribute("aria-hidden");
      else dialog.setAttribute("aria-hidden", "true");
    });
  }, [children, visible]);
  useEffect(() => {
    if (visible || !retained) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setRetained(null); return; }
    const timer = setTimeout(() => setRetained(null), 160);
    return () => clearTimeout(timer);
  }, [visible, retained]);
  if (!children && !retained) return null;
  return <div ref={ref} key={presence.cycle} className={visible ? undefined : "dialog-exit"}>{children || retained}</div>;
}

export function useUnloadGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const before = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [dirty]);
}

export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  return <div className="password-input"><input {...props} type={visible ? "text" : "password"} />
    <button type="button" className="icon-button" aria-label={t(visible ? "hidePassword" : "showPassword")}
      title={t(visible ? "hidePassword" : "showPassword")} aria-pressed={visible} onClick={() => setVisible(!visible)}>
      {visible ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>;
}

export function SelectControl({ label, value, options, onChange, prefix, name, searchable = false, disabled = false }: {
  label: string; value: string; options: { value: string; label: string; description?: string }[]; prefix?: ReactNode;
  onChange: (value: string) => void; name?: string; searchable?: boolean; disabled?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false), [query, setQuery] = useState("");
  const [retained, setRetained] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0, width: 200, maxHeight: 420 });
  const trigger = useRef<HTMLButtonElement>(null), popup = useRef<HTMLDivElement>(null);
  const shown = options.filter(option => `${option.label} ${option.description || ""}`.toLowerCase().includes(query.toLowerCase()));
  useLayoutEffect(() => {
    if (open) { setRetained(true); return; }
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setRetained(false); return; }
    const timer = setTimeout(() => setRetained(false), 120);
    return () => clearTimeout(timer);
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    popup.current?.showPopover();
    const place = () => {
      const rect = trigger.current!.getBoundingClientRect(), height = popup.current!.getBoundingClientRect().height;
      const width = Math.min(innerWidth - 24, Math.max(rect.width, searchable ? 320 : 180));
      const below = innerHeight - rect.bottom - 18, above = rect.top - 18;
      const upwards = height > below && above > below;
      setPosition({ width, left: Math.max(12, Math.min(rect.left, innerWidth - width - 12)),
        maxHeight: Math.min(420, upwards ? above : below),
        top: upwards ? Math.max(12, rect.top - height - 6) : rect.bottom + 6 });
    };
    place();
    const dismiss = (event: MouseEvent) => {
      if (!trigger.current?.contains(event.target as Node) && !popup.current?.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
      if (event.key === "Tab") setOpen(false);
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        if (event.target instanceof HTMLInputElement && ["Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const items = Array.from(popup.current?.querySelectorAll<HTMLButtonElement>("[role=option]") || []);
        let index = items.indexOf(document.activeElement as HTMLButtonElement);
        index = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
          : (index + (event.key === "ArrowUp" ? -1 : 1) + items.length) % items.length;
        items[index]?.focus();
      }
    };
    document.addEventListener("mousedown", dismiss); document.addEventListener("keydown", key, true);
    document.addEventListener("scroll", place, true); window.addEventListener("resize", place);
    const observer = new ResizeObserver(place);
    if (popup.current) observer.observe(popup.current);
    if (searchable) popup.current?.querySelector("input")?.focus();
    else popup.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus();
    return () => {
      document.removeEventListener("mousedown", dismiss); document.removeEventListener("keydown", key, true);
      document.removeEventListener("scroll", place, true); window.removeEventListener("resize", place);
      observer.disconnect();
    };
  }, [open, query, searchable]);
  return <div className="select-control">{name && <input type="hidden" name={name} value={value} disabled={disabled} />}<button type="button" ref={trigger} className="select-trigger" role="combobox"
    aria-label={label} aria-expanded={open} aria-haspopup="listbox" disabled={disabled}
    onClick={() => { setQuery(""); setOpen(!open); }} onKeyDown={e => {
      if (["ArrowDown", "ArrowUp"].includes(e.key)) { e.preventDefault(); setOpen(true); }
    }}>{prefix}<span className="select-value">{options.find(option => option.value === value)?.label || label}</span><ChevronDown size={14} /></button>
    {(open || retained) && <div ref={popup} popover="manual" inert={!open} aria-hidden={!open} className={`select-popup${open ? "" : " select-exit"}`} style={position}>
      {searchable && <div className="select-search"><Search size={15} /><input aria-label={label} placeholder={t("searchList")} value={query} onChange={e => setQuery(e.target.value)} /></div>}
      <div role="listbox" aria-label={label}>{shown.map(option => <button type="button" role="option" key={option.value}
        aria-label={option.label} aria-description={option.description} aria-selected={option.value === value} onClick={() => { onChange(option.value); setOpen(false); trigger.current?.focus(); }}>
        <span className="select-option-copy" title={option.description ? `${option.label}\n${option.description}` : option.label}><span>{option.label}</span>{option.description && <small>{option.description}</small>}</span>{option.value === value && <Check size={15} />}</button>)}
        {!shown.length && <p className="select-empty">{t("noMatches")}</p>}</div>
    </div>}
  </div>;
}

export function Loading({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setReady(true), 150); return () => clearTimeout(timer); }, []);
  return <div className={`loading-surface ${compact ? "compact" : ""}`} data-ready={ready} role="status" aria-live="polite">
    <div className="loading-label"><LoaderCircle size={17} className="spin" />{t("loading")}</div>
    {!compact && <div className="skeleton-list" aria-hidden="true">{[0, 1, 2, 3].map(n => <div className="skeleton-row" key={n}><span /><span /><span /></div>)}</div>}
  </div>;
}

export function CopyContent({ value, secret = false }: { value: string; secret?: boolean }) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false), [copied, setCopied] = useState(false), [error, setError] = useState(false);
  return <div className="copy-content">{secret ? <div className="key-output"><input aria-label={t("deviceKey")} readOnly
    type={visible ? "text" : "password"} value={value} /><button type="button" className="icon-button"
      title={t(visible ? "hidePassword" : "showPassword")} aria-label={t(visible ? "hidePassword" : "showPassword")} onClick={() => setVisible(!visible)}>
      {visible ? <EyeOff size={17} /> : <Eye size={17} />}</button></div> : <pre className="handoff-output" tabIndex={0}>{value}</pre>}
    <button type="button" className="secondary" onClick={async () => {
      setError(false); try { await navigator.clipboard.writeText(value); setCopied(true); } catch { setError(true); }
    }}>{copied ? <Check size={16} /> : <Copy size={16} />}{t(copied ? "copied" : "copy")}</button>
    {error && <div role="alert" className="error">{t("copyFailed")}</div>}
  </div>;
}

export function Tabs({ values, active, onChange, label, idPrefix }: {
  values: { value: string; label: string }[]; active: string; onChange: (value: string) => void; label?: string; idPrefix?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState({ left: 0, width: 0 });
  useLayoutEffect(() => {
    const measure = () => {
      const selected = ref.current?.querySelector<HTMLElement>('[aria-selected="true"]');
      if (selected) setIndicator({ left: selected.offsetLeft, width: selected.offsetWidth });
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [active, values.map(value => value.label).join("|")]);
  return <div ref={ref} className="workspace-tabs" role="tablist" aria-label={label}>{values.map((item, index) => <button key={item.value} type="button" role="tab"
    id={idPrefix ? `${idPrefix}-tab-${item.value}` : undefined} aria-controls={idPrefix ? `${idPrefix}-panel-${item.value}` : undefined}
    aria-selected={active === item.value} tabIndex={active === item.value ? 0 : -1} onClick={() => onChange(item.value)}
    onKeyDown={e => {
      const next = e.key === "ArrowRight" ? (index + 1) % values.length : e.key === "ArrowLeft" ? (index + values.length - 1) % values.length
        : e.key === "Home" ? 0 : e.key === "End" ? values.length - 1 : -1;
      if (next < 0) return;
      e.preventDefault(); onChange(values[next].value);
      e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
    }}>{item.label}</button>)}<span className="tab-indicator" aria-hidden="true" style={{ width: indicator.width, transform: `translateX(${indicator.left}px)` }} /></div>;
}

export function PanelError({ error, retry }: { error: string; retry: () => void }) {
  const { t } = useI18n();
  return <div className="error panel-error" role="alert"><span>{t(error)}</span><button type="button" className="secondary" onClick={retry}>{t("retry")}</button></div>;
}

export function DiscardPrompt({ keep, discard }: { keep: () => void; discard: () => void }) {
  const { t } = useI18n(), ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="modal discard-dialog" onCancel={e => { e.preventDefault(); keep(); }}>
    <header><h2>{t("unsavedTitle")}</h2><button className="icon-button" onClick={keep} aria-label={t("close")}><X size={17} /></button></header>
    <div className="form-body"><p>{t("unsavedBody")}</p></div><footer><button className="secondary" onClick={keep}>{t("keepEditing")}</button>
      <button className="danger" onClick={discard}>{t("discard")}</button></footer>
  </dialog>;
}

export function AsyncAction({ action, children, className = "secondary" }: { action: () => Promise<unknown>; children: ReactNode; className?: string }) {
  const { t } = useI18n(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  return <span className="async-action"><button type="button" className={className} aria-busy={busy} disabled={busy} onClick={async () => {
    setBusy(true); setError(""); try { await action(); } catch (e) { setError((e as { code?: string }).code || "error"); } finally { setBusy(false); }
  }}>{busy && <LoaderCircle className="spin action-loader" size={15} />}<span className="action-content">{children}</span></button>{error && <span className="field-error" role="alert">{t(error)}</span>}</span>;
}
