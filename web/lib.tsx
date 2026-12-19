import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

// ---------- API ----------
export class ApiError extends Error { data: any; status: number; constructor(status: number, data: any) { super(data?.error ?? "Сервер недоступен"); this.status = status; this.data = data; } }
export async function api<T = any>(url: string, method = "GET", body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  let r: Response;
  try { r = await fetch(url, { method, headers: body === undefined || isForm ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : isForm ? body : JSON.stringify(body) }); }
  catch { throw new ApiError(0, { error: "Нет связи с сервером" }); }
  const data = await r.json().catch(() => null);
  if (!r.ok) {
    if (r.status === 401 && !url.startsWith("/api/login")) window.dispatchEvent(new Event("signed-out"));
    throw new ApiError(r.status, data);
  }
  return data;
}
export function useLoad<T = any>(url: string | null) {
  const [data, setData] = useState<T | null>(null), [error, setError] = useState("");
  const current = useRef(url);
  current.current = url;
  const reload = useCallback(async () => {
    if (!url) return;
    try { const d = await api<T>(url); if (current.current === url) { setData(d); setError(""); } } catch (e) { if (current.current === url) setError((e as Error).message); }
  }, [url]);
  useEffect(() => { setData(null); setError(""); void reload(); }, [reload]);
  return { data, error, reload };
}

// ---------- Контекст ----------
export interface Me { id: number; full_name: string; role: string; org_unit_id: number }
export const Session = createContext<{ me: Me; unread: number; ai: { provider: string; model: string }; refresh: () => void }>(null!);
export const useSession = () => useContext(Session);
export const isHr = (r: string) => r === "hr_director" || r === "recruiter";
export const isLead = (r: string) => r === "manager" || r === "senior_manager";

// ---------- Сообщения и действия ----------
let say: (m: { text: string; bad?: boolean } | null) => void = () => {};
export function Toasts() {
  const [m, set] = useState<{ text: string; bad?: boolean } | null>(null);
  useEffect(() => { say = set; }, []);
  useEffect(() => { if (!m) return; const t = setTimeout(() => set(null), m.bad ? 7000 : 3500); return () => clearTimeout(t); }, [m]);
  // Popover поднимает сообщение над открытым модальным окном: z-index там не действует.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = box.current; if (!el) return; if (el.matches(":popover-open")) el.hidePopover(); if (m) el.showPopover(); }, [m]);
  return <div ref={box} popover="manual" role="status" aria-live="polite" className={`toast ${m?.bad ? "bad" : ""}`}>{m?.text}</div>;
}
export const toast = (text: string, bad = false) => say({ text, bad });
/** Кнопка с блокировкой на время запроса и показом ошибки. */
export function Act({ run, done, children, className, confirm, disabled }: { run: () => Promise<unknown>; done?: string; children: ReactNode; className?: string; confirm?: string; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  return <button type="button" className={className} disabled={busy || disabled} onClick={async () => {
    if (confirm && !window.confirm(confirm)) return;
    setBusy(true);
    try { await run(); if (done) toast(done); } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  }}>{busy ? "Выполняется…" : children}</button>;
}

// ---------- Элементы ----------
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className={wide ? "wide" : ""} onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); onClose(); } }}>
    <div className="head"><h2 style={{ margin: 0 }}>{title}</h2><button type="button" onClick={onClose}>Закрыть</button></div>{children}</dialog>;
}
export const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <label className="field">{label}{children}{hint && <span className="hint">{hint}</span>}</label>;
export const Badge = ({ tone = "", children }: { tone?: string; children: ReactNode }) => <span className={`badge ${tone}`}>{children}</span>;
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;
export function State({ error, loading }: { error?: string; loading?: boolean }) { return error ? <div className="note bad">{error}</div> : loading ? <Empty>Загрузка…</Empty> : null; }
export const Head = ({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) => <div className="head"><div><h1>{title}</h1>{sub && <div className="muted">{sub}</div>}</div><div className="row">{children}</div></div>;
export function Tabs({ items, value, onChange }: { items: [string, string][]; value: string; onChange: (v: string) => void }) {
  return <div className="tabs" role="tablist">{items.map(([k, t]) => <button type="button" key={k} role="tab" aria-selected={k === value} className={k === value ? "on" : ""} onClick={() => onChange(k)}>{t}</button>)}</div>;
}
export function Table({ head, children, empty }: { head: (string | [string, "num"])[]; children: ReactNode[]; empty: string }) {
  return children.length ? <div className="scroll"><table><thead><tr>{head.map((h, i) => Array.isArray(h) ? <th key={i} className="num">{h[0]}</th> : <th key={i}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div> : <Empty>{empty}</Empty>;
}
/** Горизонтальные столбцы одной величины; значения подписаны, поэтому таблица не нужна. */
export function Bars({ rows, empty = "Пока нет данных" }: { rows: { name: string; value: number | null; label: string; title?: string }[]; empty?: string }) {
  const max = Math.max(...rows.map((r) => r.value ?? 0), 0);
  if (!max) return <Empty>{empty}</Empty>;
  return <div className="bars">{rows.map((r) => <div className="bar" key={r.name} title={r.title ?? `${r.name}: ${r.label}`}><span>{r.name}</span><div className="track"><div className="fill" style={{ width: `${((r.value ?? 0) / max) * 100}%` }} /></div><span className="val">{r.label}</span></div>)}</div>;
}
export function Score({ name, value, onChange }: { name: string; value?: number; onChange: (n: number) => void }) {
  return <div className="score" role="radiogroup" aria-label={name}>{[1, 2, 3, 4, 5].map((n) => <label key={n}><input type="radio" name={name} checked={value === n} onChange={() => onChange(n)} />{n}</label>)}</div>;
}
export function AiMeta({ meta }: { meta?: { provider: string; model: string; prompt_version: string } }) {
  if (!meta) return null;
  return <div className="small muted">{meta.provider === "local" ? "Локальные правила, без языковой модели" : `Модель ${meta.model}`} · промпт {meta.prompt_version}. Это рекомендация, решение принимает человек.</div>;
}
export function CopyLink({ url, onClose }: { url: string; onClose: () => void }) {
  return <Modal title="Персональная ссылка" onClose={onClose}><p>Ссылка показывается один раз. Передайте её только адресату: она открывает его данные без пароля.</p>
    <div className="form"><input readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Ссылка" /><div className="row"><button className="primary" onClick={() => navigator.clipboard.writeText(url).then(() => toast("Ссылка скопирована"), () => toast("Выделите и скопируйте ссылку вручную", true))}>Скопировать</button><a className="btn" href={url} target="_blank" rel="noreferrer">Открыть</a></div></div></Modal>;
}

// ---------- Профиль компетенций ----------
export type ProfileItem = { competency_id: number; weight: number; rationale?: string };
export function ProfileEditor({ value, onChange }: { value: ProfileItem[]; onChange: (v: ProfileItem[]) => void }) {
  const { data } = useLoad<any[]>("/api/competencies");
  const sum = value.reduce((s, p) => s + p.weight, 0);
  const set = (i: number, p: Partial<ProfileItem>) => onChange(value.map((x, n) => (n === i ? { ...x, ...p } : x)));
  const free = (data ?? []).filter((c) => c.active && !value.some((p) => p.competency_id === c.id));
  return <div className="stack" style={{ gap: 8 }}>
    {value.map((p, i) => <div key={p.competency_id}><div className="row" style={{ flexWrap: "nowrap" }}>
      <span style={{ flex: 1 }}>{data?.find((c) => c.id === p.competency_id)?.name ?? "…"}</span>
      <input type="number" min={1} max={100} style={{ width: 80 }} value={p.weight} aria-label="Вес, %" onChange={(e) => set(i, { weight: Number(e.target.value) })} /><button type="button" onClick={() => onChange(value.filter((_, n) => n !== i))}>Убрать</button></div>
      {p.rationale && <div className="small muted">{p.rationale}</div>}</div>)}
    <div className="row"><select style={{ width: "auto" }} value="" aria-label="Добавить компетенцию" onChange={(e) => e.target.value && onChange([...value, { competency_id: Number(e.target.value), weight: Math.max(5, 100 - sum) }])}><option value="">Добавить компетенцию…</option>{free.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      {value.length > 0 && <Badge tone={sum === 100 ? "good" : "warn"}>Сумма весов: {sum}{sum === 100 ? "" : ", нужно 100"}</Badge>}</div>
  </div>;
}
export function OrgSelect({ value, onChange, empty }: { value: number | null; onChange: (v: number | null) => void; empty?: string }) {
  const { me } = useSession(), { data } = useLoad<any[]>("/api/org-units");
  const rows: [any, number][] = [];
  const walk = (p: number | null, d: number) => (data ?? []).filter((o) => o.parent_id === p).forEach((o) => { rows.push([o, d]); walk(o.id, d + 1); });
  // Руководителю доступны только свой узел и всё, что ниже; сервер проверяет это отдельно.
  const own = isLead(me.role) && (data ?? []).find((o) => o.id === me.org_unit_id);
  if (own) { rows.push([own, 0]); walk(own.id, 1); } else walk(null, 0);
  return <select required={!empty} value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}><option value="">{empty ?? "Выберите подразделение"}</option>{rows.map(([o, d]) => <option key={o.id} value={o.id}>{"\u00a0\u00a0".repeat(d) + o.name}</option>)}</select>;
}

// ---------- Словари и форматирование ----------
export const STAGES: [string, string][] = [["new", "Новый"], ["screening", "Скрининг"], ["testing", "Тестирование"], ["ai_interview", "AI-собеседование"], ["interview", "Собеседование"], ["decision", "Решение"], ["offer", "Оффер"], ["hired", "Принят"]];
export const STAGE: Record<string, string> = { ...Object.fromEntries(STAGES), rejected: "Отказ", reserve: "Резерв", withdrawn: "Выбыл" };
export const SOURCE: Record<string, string> = { hh: "HeadHunter", career_site: "Карьерный сайт", referral: "Рекомендация сотрудника", internal: "Внутренняя база", manual: "Добавлен HR" };
export const ROLE: Record<string, string> = { hr_director: "HR-директор", recruiter: "HR-специалист", manager: "Руководитель подразделения", senior_manager: "Вышестоящий руководитель", mentor: "Наставник", admin: "Администратор" };
export const VACANCY: Record<string, [string, string]> = { draft: ["Черновик", ""], pending: ["На согласовании", "warn"], approved: ["Утверждена", "accent"], in_progress: ["В работе", "good"], paused: ["Приостановлена", "warn"], closed: ["Закрыта", ""] };
export const REQ: Record<string, [string, string]> = { draft: ["Черновик", ""], pending: ["На согласовании", "warn"], approved: ["Утверждена", "good"], rejected: ["Отклонена", "bad"] };
export const OFFER: Record<string, string> = { approval: "Решение на согласовании", draft: "Готовится", sent: "Отправлен", accepted: "Принят", declined: "Отклонён", processing: "Оформление", started: "Вышел на работу" };
export const REC: Record<string, string> = { hire: "Принять", reject: "Отказать", reserve: "В резерв", extra: "Дополнительное интервью" };
export const CONSENT: Record<string, [string, string]> = { none: ["Нет согласия на ПДн", "warn"], granted: ["Согласие на ПДн получено", "good"], withdrawn: ["Согласие отозвано", "bad"] };
export const RISK: Record<string, [string, string]> = { low: ["Низкий риск", "good"], medium: ["Средний риск", "warn"], high: ["Высокий риск", "bad"] };
export const PROBATION: Record<string, [string, string]> = { probation: ["Испытательный срок", "accent"], extended: ["Срок продлён", "warn"], passed: ["Срок пройден", "good"], failed: ["Срок не пройден", "bad"] };
export const Tag = ({ map, k }: { map: Record<string, [string, string]>; k: string }) => <Badge tone={map[k]?.[1]}>{map[k]?.[0] ?? k}</Badge>;
export const stageTone = (s: string) => (s === "hired" ? "good" : s === "rejected" || s === "withdrawn" ? "bad" : s === "reserve" ? "warn" : "accent");
const parseDate = (d: string) => new Date(/^\d{4}-\d\d-\d\d$/.test(d) ? `${d}T00:00:00` : d);
export const fmtDate = (d?: string | null) => (d ? parseDate(d).toLocaleDateString("ru-RU") : "—");
export const fmtTime = (d?: string | null) => (d ? new Date(d).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" }) : "—");
export const daysSince = (d: string) => { const n = Math.floor((Date.now() - +new Date(d)) / 864e5); return n < 1 ? "сегодня" : `${n} дн.`; };
export const formObject = (f: HTMLFormElement) => Object.fromEntries(new FormData(f)) as Record<string, string>;
