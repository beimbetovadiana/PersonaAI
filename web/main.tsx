import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { Application } from "./application.tsx";
import { api, Field, formObject, isHr, isLead, Modal, ROLE, Session, State, toast, Toasts, type Me } from "./lib.tsx";
import { Admin, Competencies, Knowledge, Positions } from "./pages-admin.tsx";
import { Analytics, Calendar, EmployeePage, Notifications, Onboarding } from "./pages-more.tsx";
import { Approvals, CandidatePage, Candidates, Dashboard, Pool, Requisitions, Vacancies, VacancyPage } from "./pages-recruit.tsx";
import { Careers, Portal } from "./portal.tsx";
import "./style.css";

function Login({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  return <div className="login"><div className="panel"><h1 style={{ marginBottom: 16 }}>personaAI</h1>
    <form className="form" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await api("/api/login", "POST", formObject(e.currentTarget)); onDone(); } catch (x) { setError((x as Error).message); } finally { setBusy(false); } }}>
      <Field label="Логин или email"><input name="email" autoComplete="username" required autoFocus /></Field>
      <Field label="Пароль"><input name="password" type="password" autoComplete="current-password" required /></Field>
      <State error={error} /><button className="primary" disabled={busy}>Войти</button></form></div></div>;
}
function Password({ onClose }: { onClose: () => void }) {
  return <Modal title="Смена пароля" onClose={onClose}><form className="form" onSubmit={async (e) => { e.preventDefault(); try { await api("/api/me/password", "POST", formObject(e.currentTarget)); toast("Пароль изменён"); onClose(); } catch (x) { toast((x as Error).message, true); } }}>
    <Field label="Текущий пароль"><input name="current" type="password" autoComplete="current-password" required /></Field><Field label="Новый пароль" hint="Не короче 10 символов"><input name="next" type="password" autoComplete="new-password" minLength={10} required /></Field><div><button className="primary">Сохранить</button></div></form></Modal>;
}

function Workspace() {
  const [s, setS] = useState<{ user: Me | null; unread: number; ai: any } | null>(null), [error, setError] = useState(""), [open, setOpen] = useState(false), [pwd, setPwd] = useState(false);
  const location = useLocation();
  const refresh = useCallback(() => { api("/api/me").then((d) => { setS(d); setError(""); }).catch((e) => setError(e.message)); }, []);
  useEffect(() => { refresh(); setOpen(false); }, [refresh, location.pathname]);
  useEffect(() => { const t = setInterval(refresh, 60000), out = () => setS({ user: null, unread: 0, ai: null }); window.addEventListener("signed-out", out); return () => { clearInterval(t); window.removeEventListener("signed-out", out); }; }, [refresh]);
  if (error && !s) return <div className="login"><State error={error} /></div>;
  if (!s) return null;
  if (!s.user) return <Login onDone={refresh} />;
  const me = s.user, hr = isHr(me.role), staff = hr || isLead(me.role), admin = me.role === "admin";
  const groups: [string, [string, string, boolean][]][] = [
    ["Подбор", [["/requisitions", "Заявки", staff], ["/approvals", "Согласования", staff], ["/vacancies", "Вакансии", staff], ["/candidates", "Кандидаты", staff], ["/pool", "Кадровый резерв", hr]]],
    ["Сотрудники", [["/onboarding", "Адаптация", !admin], ["/calendar", "Календарь", !admin], ["/analytics", "Аналитика", staff]]],
    ["Справочники", [["/positions", "Должности и инструкции", hr || admin], ["/competencies", "Компетенции", hr || admin], ["/knowledge", "База знаний", staff], ["/admin", "Администрирование", admin || me.role === "hr_director"]]],
  ];
  return <Session.Provider value={{ me, unread: s.unread, ai: s.ai, refresh }}>
    <div className="shell">
      <div className="menu"><Link className="brand" to="/">personaAI</Link><button onClick={() => setOpen(!open)} aria-expanded={open}>Меню</button></div>
      <nav className={`nav ${open ? "open" : ""}`} aria-label="Основное меню">
        <Link className="brand" to="/">personaAI</Link>
        {!admin && <NavLink className="item" to="/" end>Главный экран</NavLink>}
        <NavLink className="item" to="/notifications">Уведомления{s.unread > 0 && <span className="count">{s.unread}</span>}</NavLink>
        {groups.map(([g, items]) => items.some((i) => i[2]) && <div key={g} style={{ display: "contents" }}><div className="group">{g}</div>{items.filter((i) => i[2]).map(([to, t]) => <NavLink key={to} className="item" to={to}>{t}</NavLink>)}</div>)}
        <div className="who"><div>{me.full_name}</div><div style={{ opacity: .75, marginBottom: 8 }}>{ROLE[me.role]}</div>
          <div className="row"><button className="link" onClick={() => setPwd(true)}>Сменить пароль</button><button className="link" onClick={async () => { await api("/api/logout", "POST").catch(() => {}); refresh(); }}>Выйти</button></div></div>
      </nav>
      <main><Routes>
        <Route path="/" element={admin ? <Navigate to="/admin" replace /> : <Dashboard />} />
        <Route path="/notifications" element={<Notifications />} /><Route path="/requisitions" element={<Requisitions />} /><Route path="/approvals" element={<Approvals />} />
        <Route path="/vacancies" element={<Vacancies />} /><Route path="/vacancies/:id" element={<VacancyPage />} /><Route path="/candidates" element={<Candidates />} /><Route path="/candidates/:id" element={<CandidatePage />} />
        <Route path="/applications/:id" element={<Application />} /><Route path="/pool" element={<Pool />} /><Route path="/onboarding" element={<Onboarding />} /><Route path="/onboarding/:id" element={<EmployeePage />} />
        <Route path="/calendar" element={<Calendar />} /><Route path="/analytics" element={<Analytics />} /><Route path="/positions" element={<Positions />} /><Route path="/competencies" element={<Competencies />} /><Route path="/knowledge" element={<Knowledge />} /><Route path="/admin" element={<Admin />} />
        <Route path="*" element={<div><h1>Страница не найдена</h1><p><Link to="/">На главный экран</Link></p></div>} />
      </Routes></main>
    </div>{pwd && <Password onClose={() => setPwd(false)} />}
  </Session.Provider>;
}

createRoot(document.getElementById("root")!).render(<BrowserRouter><Routes><Route path="/portal/:token" element={<Portal />} /><Route path="/careers" element={<Careers />} /><Route path="*" element={<Workspace />} /></Routes><Toasts /></BrowserRouter>);
