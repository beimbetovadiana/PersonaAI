// Дашборд, аналитика, календарь, уведомления.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { auth, employeeVisible, getApplication, isHr, scope, STAFF, vacancyVisible, type User } from "./access.ts";
import { audit, db, email, HttpError, idOf, notify, one, parse, settings } from "./core.ts";
import { CLOSED_STAGES, STAGES } from "./services.ts";

export const STAGE_NAMES: Record<string, string> = { new: "Новый", screening: "Скрининг", testing: "Тестирование", ai_interview: "AI-собеседование", interview: "Собеседование", decision: "Решение", offer: "Оффер", hired: "Принят", rejected: "Отказ", reserve: "Резерв", withdrawn: "Выбыл" };
const SOURCES: Record<string, string> = { hh: "HeadHunter", career_site: "Карьерный сайт", referral: "Рекомендация", internal: "Внутренняя база", manual: "Добавлен HR" };
const DAY = 864e5;
const mean = (a: number[]) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
const Filters = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional(), org: z.coerce.number().int().optional(), position: z.coerce.number().int().optional(), source: z.string().optional(), recruiter: z.coerce.number().int().optional() });

export async function analytics(user: User, f: z.infer<typeof Filters>) {
  const s = await scope(db, user), conf = await settings();
  const p = [s, user.id, f.org ?? null, f.position ?? null, f.recruiter ?? null];
  const vf = `${vacancyVisible(1, 2)} AND ($3::int IS NULL OR v.org_unit_id IN (WITH RECURSIVE t AS (SELECT id FROM org_units WHERE id=$3 UNION SELECT o.id FROM org_units o JOIN t ON o.parent_id=t.id) SELECT id FROM t)) AND ($4::int IS NULL OR v.position_id=$4) AND ($5::int IS NULL OR v.recruiter_id=$5)`;
  const period = (col: string) => `($6::date IS NULL OR ${col}>=$6::date) AND ($7::date IS NULL OR ${col}<$7::date+1)`;
  const pp = [...p, f.from ?? null, f.to ?? null];
  const apps = await db.query(`SELECT a.id,a.stage,a.source,a.vacancy_id,v.title,o.name org_name,u.full_name recruiter FROM applications a JOIN vacancies v ON v.id=a.vacancy_id JOIN org_units o ON o.id=v.org_unit_id LEFT JOIN users u ON u.id=v.recruiter_id WHERE ${vf} AND ${period("a.created_at")} AND ($8::text IS NULL OR a.source=$8)`, [...pp, f.source || null]);
  const ids = apps.map((a) => a.id);
  const hist = await db.query("SELECT application_id,stage,entered_at,left_at FROM stage_history WHERE application_id=ANY($1::int[]) ORDER BY id", [ids]);
  const vacancies = await db.query(`SELECT v.id,v.title,v.status,v.close_reason,v.opened_at,v.closed_at,v.times_opened,o.name org_name FROM vacancies v JOIN org_units o ON o.id=v.org_unit_id WHERE ${vf} AND ${period("v.created_at")}`, pp);
  const hires = await db.query(`SELECT v.approved_at, f.decided_at FROM offers f JOIN applications a ON a.id=f.application_id JOIN vacancies v ON v.id=a.vacancy_id WHERE ${vf} AND ${period("f.decided_at")} AND f.status IN ('accepted','processing','started')`, pp);
  const probation = await db.query(`SELECT e.status FROM employees e JOIN applications a ON a.id=e.application_id JOIN vacancies v ON v.id=a.vacancy_id WHERE ${vf} AND e.status IN ('passed','failed') AND ${period("e.outcome_at")}`, pp);
  const approvals = await db.query("SELECT a.pending_since,a.decided_at FROM approvals a WHERE decided_by IS NOT NULL AND ($1::int[] IS NULL OR a.org_unit_id=ANY($1::int[])) AND ($2::date IS NULL OR a.decided_at>=$2::date) AND ($3::date IS NULL OR a.decided_at<$3::date+1)", [s, f.from ?? null, f.to ?? null]);
  const evals = await db.query("SELECT e.submitted_at,h.entered_at FROM evaluations e JOIN LATERAL (SELECT entered_at FROM stage_history WHERE application_id=e.application_id AND stage='interview' ORDER BY id DESC LIMIT 1) h ON true WHERE e.application_id=ANY($1::int[])", [ids]);

  const byApp = Map.groupBy(hist, (h) => h.application_id as number);
  const rank = (st: string) => STAGES.indexOf(st as any);
  const reached = apps.map((a) => Math.max(0, ...(byApp.get(a.id) ?? []).map((h) => rank(h.stage))));
  const funnel = STAGES.map((st, i) => {
    const count = reached.filter((r) => r >= i).length, prev = i ? reached.filter((r) => r >= i - 1).length : count;
    // Этап, на котором отклик остановился: последний активный перед отказом, резервом или выбытием.
    const dropped = apps.filter((a, n) => ["rejected", "withdrawn", "reserve"].includes(a.stage) && reached[n] === i).length;
    return { stage: st, name: STAGE_NAMES[st], count, conversion: pct(count, prev), dropped };
  });
  const dur = (h: any) => (new Date(h.left_at ?? Date.now()).getTime() - new Date(h.entered_at).getTime()) / DAY;
  const active = STAGES.filter((x) => x !== "hired");
  const stageTime = active.map((st) => { const d = hist.filter((h) => h.stage === st).map(dur); return { stage: st, name: STAGE_NAMES[st], days: mean(d), count: d.length }; });
  const group = (key: (a: any) => string | null) => [...Map.groupBy(apps, (a) => key(a) ?? "Не назначен")].map(([name, list]) => {
    const hs = list.flatMap((a) => (byApp.get(a.id) ?? []).filter((h) => active.includes(h.stage)));
    const worst = active.map((st) => ({ st, d: mean(hs.filter((h) => h.stage === st).map(dur)) ?? 0 })).sort((a, b) => b.d - a.d)[0];
    return { name, applications: list.length, avg_days: mean(hs.map(dur)), slowest: worst?.d ? STAGE_NAMES[worst.st] : null, slowest_days: worst?.d ?? null };
  }).sort((a, b) => (b.avg_days ?? 0) - (a.avg_days ?? 0));
  const sources = [...Map.groupBy(apps.map((a, i) => ({ ...a, r: reached[i] })), (a) => a.source as string)].map(([src, l]) => ({
    source: src, name: SOURCES[src] ?? src, total: l.length, suitable: l.filter((a) => a.r >= rank("interview")).length, hired: l.filter((a) => a.stage === "hired").length, suitable_pct: pct(l.filter((a) => a.r >= rank("interview")).length, l.length),
  })).sort((a, b) => b.total - a.total);
  const hard = vacancies.map((v) => ({ id: v.id, title: v.title, org_name: v.org_name, status: v.status, times_opened: v.times_opened, candidates: apps.filter((a) => a.vacancy_id === v.id).length,
    days: v.opened_at ? Math.round((new Date(v.closed_at ?? Date.now()).getTime() - new Date(v.opened_at).getTime()) / DAY) : null })).sort((a, b) => (b.days ?? -1) - (a.days ?? -1));
  const closed = vacancies.filter((v) => v.close_reason === "hired");
  const inTime = [...approvals.map((a) => +new Date(a.decided_at) - +new Date(a.pending_since) <= conf.sla_hours.approval * 36e5), ...evals.map((e) => +new Date(e.submitted_at) - +new Date(e.entered_at) <= conf.sla_hours.evaluation * 36e5)];
  // Локальный режим не оценивает открытые ответы и интервью, поэтому эти операции время не экономят.
  const ops = await db.query(`SELECT operation, count(*)::int n FROM ai_log WHERE error IS NULL AND at>=date_trunc('month',now()) AND NOT (provider='local' AND operation IN ('test_grading','interview_evaluation')) GROUP BY 1`);
  const minutes = conf.minutes_saved as Record<string, number>;
  return {
    kpi: {
      time_to_hire: mean(hires.map((h) => (+new Date(h.decided_at) - +new Date(h.approved_at)) / DAY)), hires: hires.length, applications: apps.length,
      candidates_per_close: mean(closed.map((v) => apps.filter((a) => a.vacancy_id === v.id).length)), closed: closed.length,
      probation_pass: pct(probation.filter((e) => e.status === "passed").length, probation.length), sla: pct(inTime.filter(Boolean).length, inTime.length),
      hours_saved: user.role === "hr_director" ? Math.round(ops.reduce((x, o) => x + o.n * (minutes[o.operation] ?? 0), 0) / 6) / 10 : null,
    },
    funnel, stage_time: stageTime, sources, hard_vacancies: hard, delays: { org: group((a) => a.org_name), recruiter: group((a) => a.recruiter) },
  };
}

export function insightRoutes(app: FastifyInstance) {
  app.get("/api/dashboard", auth(...STAFF, "mentor"), async (req) => {
    const u = req.user, s = await scope(db, u), p = [s, u.id], vis = vacancyVisible(1, 2);
    const [vacancies, apps, attempts, interviews, evals, offers, employees] = await Promise.all([
      db.query(`SELECT v.id,v.title,o.name org_name,v.opened_at,(SELECT count(*)::int FROM applications a WHERE a.vacancy_id=v.id AND a.stage<>ALL($3::text[])) active FROM vacancies v JOIN org_units o ON o.id=v.org_unit_id WHERE v.status='in_progress' AND ${vis} ORDER BY v.opened_at LIMIT 50`, [...p, CLOSED_STAGES]),
      db.query(`SELECT a.id,a.stage,a.stage_since,a.created_at,c.full_name,v.title FROM applications a JOIN vacancies v ON v.id=a.vacancy_id JOIN candidates c ON c.id=a.candidate_id WHERE a.stage<>ALL($3::text[]) AND ${vis} ORDER BY a.stage_since`, [...p, CLOSED_STAGES]),
      db.query(`SELECT a.id,c.full_name,v.title,t.status,t.total::float,t.passed FROM test_attempts t JOIN test_assignments x ON x.id=t.assignment_id JOIN applications a ON a.id=x.application_id JOIN vacancies v ON v.id=a.vacancy_id JOIN candidates c ON c.id=a.candidate_id WHERE t.status<>'started' AND a.stage<>ALL($3::text[]) AND ${vis} ORDER BY t.finished_at DESC LIMIT 6`, [...p, CLOSED_STAGES]),
      db.query(`SELECT a.id,c.full_name,v.title,i.result->>'recommendation' recommendation FROM ai_interviews i JOIN applications a ON a.id=i.application_id JOIN vacancies v ON v.id=a.vacancy_id JOIN candidates c ON c.id=a.candidate_id WHERE i.status='finished' AND a.stage<>ALL($3::text[]) AND ${vis} ORDER BY i.finished_at DESC LIMIT 6`, [...p, CLOSED_STAGES]),
      db.query(`SELECT a.id,c.full_name,v.title,bool_or(e.side='hr') hr,bool_or(e.side='manager') manager FROM applications a JOIN vacancies v ON v.id=a.vacancy_id JOIN candidates c ON c.id=a.candidate_id LEFT JOIN evaluations e ON e.application_id=a.id WHERE a.stage IN ('interview','decision') AND ${vis} GROUP BY 1,2,3 ORDER BY 1 DESC LIMIT 8`, p),
      db.query(`SELECT a.id,c.full_name,v.title,COALESCE(o.status,'approval') status,o.start_date,(SELECT count(*)::int FROM jsonb_array_elements(o.checklist) x WHERE (x->>'done')::boolean) done,jsonb_array_length(o.checklist) total FROM applications a JOIN vacancies v ON v.id=a.vacancy_id JOIN candidates c ON c.id=a.candidate_id LEFT JOIN offers o ON o.application_id=a.id
        WHERE (a.stage='offer' OR (a.stage='decision' AND EXISTS (SELECT 1 FROM decisions d WHERE d.application_id=a.id AND d.status='pending'))) AND ${vis} ORDER BY a.id DESC LIMIT 8`, p),
      db.query(`SELECT e.id,e.full_name,e.start_date,e.probation_end,e.status,${u.role === "mentor" ? "NULL" : "e.risk->>'level'"} risk_level,p.title position_title,(SELECT count(*)::int FROM onboarding_items i WHERE i.employee_id=e.id) total,(SELECT count(*)::int FROM onboarding_items i WHERE i.employee_id=e.id AND done_at IS NOT NULL) done FROM employees e JOIN positions p ON p.id=e.position_id WHERE e.status IN ('probation','extended') AND ${employeeVisible(1, 2)} ORDER BY e.start_date DESC LIMIT 8`, p),
    ]);
    const count = (st: string[]) => apps.filter((a) => st.includes(a.stage)).length;
    const a = u.role === "mentor" ? null : await analytics(u, {});
    return {
      recruiting: { vacancies, new: count(["new", "screening"]), testing: count(["testing", "ai_interview"]), interview: count(["interview"]), waiting: apps.filter((x) => ["new", "screening"].includes(x.stage)).slice(0, 6) },
      assessment: { attempts, interviews, evaluations: evals }, hiring: offers, onboarding: employees,
      analytics: a && { kpi: a.kpi, sources: a.sources.slice(0, 4), stage_time: a.stage_time },
    };
  });

  app.get("/api/analytics", auth(...STAFF), async (req) => analytics(req.user, parse(Filters, clean(req.query))));
  app.get("/api/analytics.xlsx", auth(...STAFF), async (req, reply) => {
    const a = await analytics(req.user, parse(Filters, clean(req.query)));
    const { default: write } = await import("write-excel-file/node");
    const head = (...t: string[]) => t.map((value) => ({ value, fontWeight: "bold" as const }));
    const cell = (v: string | number | null) => (v === null ? null : { value: v });
    const sheet = (name: string, h: string[], rows: (string | number | null)[][]) => ({ sheet: name, data: [head(...h), ...rows.map((r) => r.map(cell))] });
    const k = a.kpi;
    const buf = await write([
      sheet("Показатели", ["Показатель", "Значение"], [["Time-to-hire, дней", k.time_to_hire], ["Нанято", k.hires], ["Откликов", k.applications], ["Кандидатов на закрытую вакансию", k.candidates_per_close], ["Прошли испытательный срок, %", k.probation_pass], ["Действия в срок, %", k.sla], ["Экономия времени HR за месяц, ч (оценка)", k.hours_saved]]),
      sheet("Воронка", ["Этап", "Дошли", "Конверсия, %", "Остановились"], a.funnel.map((r) => [r.name, r.count, r.conversion, r.dropped])),
      sheet("Время на этапах", ["Этап", "Средняя длительность, дней", "Наблюдений"], a.stage_time.map((r) => [r.name, r.days, r.count])),
      sheet("Источники", ["Источник", "Кандидатов", "Дошли до собеседования", "Доля, %", "Нанято"], a.sources.map((r) => [r.name, r.total, r.suitable, r.suitable_pct, r.hired])),
      sheet("Вакансии", ["Вакансия", "Подразделение", "Дней в работе", "Кандидатов", "Открывалась раз"], a.hard_vacancies.map((r) => [r.title, r.org_name, r.days, r.candidates, r.times_opened])),
      sheet("Задержки", ["Разрез", "Название", "Откликов", "Среднее на этапе, дней", "Самый долгий этап", "Дней"], [...a.delays.org.map((r) => ["Подразделение", r.name, r.applications, r.avg_days, r.slowest, r.slowest_days]), ...a.delays.recruiter.map((r) => ["Рекрутер", r.name, r.applications, r.avg_days, r.slowest, r.slowest_days])]),
    ] as any).toBuffer();
    await audit(db, req.user.id, "export", "analytics", null);
    return reply.header("content-type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").header("content-disposition", 'attachment; filename="analytics.xlsx"').send(buf);
  });

  // ---------- Уведомления ----------
  app.get("/api/notifications", auth(), async (req) => db.query("SELECT id,type,title,link,read_at,at FROM notifications WHERE user_id=$1 ORDER BY id DESC LIMIT 100", [req.user.id]));
  app.post("/api/notifications/read", auth(), async (req) => { await db.query("UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL", [req.user.id]); return { ok: true }; });

  // ---------- Календарь ----------
  const iso = z.iso.datetime({ offset: true });
  app.get("/api/calendar", auth(...STAFF, "mentor"), async (req) => {
    const b = parse(z.object({ from: iso, to: iso }), req.query), u = req.user, s = await scope(db, u);
    const events = await db.query(`SELECT e.*, c.full_name candidate, (SELECT json_agg(x.full_name) FROM users x WHERE x.id=ANY(e.participants)) names FROM calendar_events e LEFT JOIN applications a ON a.id=e.application_id LEFT JOIN vacancies v ON v.id=a.vacancy_id LEFT JOIN candidates c ON c.id=a.candidate_id
      WHERE e.starts_at<$4 AND e.ends_at>$3 AND ($2::int=ANY(e.participants) OR e.created_by=$2 OR (v.id IS NOT NULL AND ${vacancyVisible(1, 2)})) ORDER BY e.starts_at`, [s, u.id, b.from, b.to]);
    const checkpoints = await db.query(`SELECT i.id,i.title,i.due_date,e.id employee_id,e.full_name FROM onboarding_items i JOIN employees e ON e.id=i.employee_id WHERE i.kind='checkpoint' AND i.done_at IS NULL AND e.status IN ('probation','extended') AND i.due_date BETWEEN $3::timestamptz::date AND $4::timestamptz::date AND ${employeeVisible(1, 2)} ORDER BY i.due_date`, [s, u.id, b.from, b.to]);
    return { events, checkpoints };
  });
  const busy = (ids: number[], from: Date, to: Date, except = 0) => db.query("SELECT starts_at,ends_at,participants FROM calendar_events WHERE participants && $1::int[] AND starts_at<$3 AND ends_at>$2 AND id<>$4", [ids, from.toISOString(), to.toISOString(), except]);
  app.post("/api/calendar/slots", auth(...STAFF), async (req) => {
    const b = parse(z.object({ participants: z.array(z.number().int()).min(1), minutes: z.number().int().min(15).max(240).default(60) }), req.body);
    const from = new Date(), to = new Date(Date.now() + 14 * DAY), taken = await busy(b.participants, from, to), out: { starts_at: string; ends_at: string }[] = [];
    for (let d = 1; d <= 14 && out.length < 8; d++) {
      const day = new Date(); day.setDate(day.getDate() + d); day.setHours(0, 0, 0, 0);
      if ([0, 6].includes(day.getDay())) continue;
      let perDay = 0;
      for (let m = 9 * 60; m + b.minutes <= 18 * 60 && perDay < 3; m += 60) {
        if (m < 14 * 60 && m + b.minutes > 13 * 60) continue; // обед
        const st = new Date(+day + m * 6e4), en = new Date(+st + b.minutes * 6e4);
        if (taken.some((t) => new Date(t.starts_at) < en && new Date(t.ends_at) > st)) continue;
        out.push({ starts_at: st.toISOString(), ends_at: en.toISOString() }); perDay++;
      }
    }
    return out.slice(0, 8);
  });
  const Event = z.object({ title: z.string().trim().min(2), kind: z.enum(["interview", "meeting", "task"]), starts_at: iso, ends_at: iso, application_id: z.number().int().nullish(), participants: z.array(z.number().int()), location: z.string().default("") }).refine((e) => new Date(e.ends_at) > new Date(e.starts_at), "окончание должно быть позже начала");
  app.post("/api/calendar", auth(...STAFF), async (req) => {
    const b = parse(Event, req.body), a = b.application_id ? await getApplication(db, req.user, b.application_id) : null;
    const participants = [...new Set(b.participants)];
    if (b.kind !== "task" && (await busy(participants, new Date(b.starts_at), new Date(b.ends_at))).length) throw new HttpError(409, "У одного из участников это время занято");
    return db.tx(async (q) => {
      const [e] = await q.query("INSERT INTO calendar_events(title,kind,starts_at,ends_at,application_id,participants,location,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *", [b.title, b.kind, b.starts_at, b.ends_at, a?.id ?? null, participants, b.location, req.user.id]);
      const when = new Date(b.starts_at).toLocaleString("ru-RU", { dateStyle: "long", timeStyle: "short" });
      await notify(q, participants.filter((x) => x !== req.user.id), { type: "calendar", title: `${b.title}: ${when}`, link: "/calendar" });
      if (a?.email && b.kind === "interview") await email(q, a.email, `Приглашение на собеседование: ${a.vacancy_title}`, `Здравствуйте!\n\nПриглашаем вас на собеседование ${when}.\nМесто: ${b.location || "сообщит рекрутер"}.`);
      return e;
    });
  });
  app.delete("/api/calendar/:id", auth(...STAFF), async (req) => {
    const e = await one(db, "SELECT * FROM calendar_events WHERE id=$1", [idOf(req)]);
    const allowed = e.created_by === req.user.id || (isHr(req.user) && e.application_id && (await getApplication(db, req.user, e.application_id)));
    if (!allowed) throw new HttpError(403, "Отменить встречу может её автор или HR вакансии");
    await db.query("DELETE FROM calendar_events WHERE id=$1", [e.id]);
    await notify(db, e.participants.filter((x: number) => x !== req.user.id), { type: "calendar", title: `Встреча отменена: ${e.title}`, link: "/calendar" });
    return { ok: true };
  });
  app.get("/api/calendar/:id/ics", auth(...STAFF, "mentor"), async (req, reply) => {
    const e = await one(db, "SELECT * FROM calendar_events WHERE id=$1 AND ($2::int=ANY(participants) OR created_by=$2)", [idOf(req), req.user.id]);
    const t = (d: string) => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, ""), esc = (x: string) => x.replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n");
    return reply.header("content-type", "text/calendar; charset=utf-8").header("content-disposition", `attachment; filename="event-${e.id}.ics"`)
      .send(["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//personaAI//RU", "BEGIN:VEVENT", `UID:event-${e.id}@persona-ai`, `DTSTAMP:${t(new Date().toISOString())}`, `DTSTART:${t(e.starts_at)}`, `DTEND:${t(e.ends_at)}`, `SUMMARY:${esc(e.title)}`, `LOCATION:${esc(e.location)}`, "END:VEVENT", "END:VCALENDAR", ""].join("\r\n"));
  });
}
const clean = (q: unknown) => Object.fromEntries(Object.entries(q as object).filter(([, v]) => v !== ""));
