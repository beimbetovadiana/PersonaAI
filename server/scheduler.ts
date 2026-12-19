// Фоновые задачи: отправка исходящих, напоминания, SLA с эскалацией, сроки ПДн.
import { leadersOf } from "./access.ts";
import { db, email, notify, settings } from "./core.ts";
import { approversFor, portalLink, refreshRisk } from "./services.ts";
import { finishAttempt } from "./routes-assess.ts";

async function deliver() {
  const rows = await db.query("SELECT * FROM outbox WHERE status='queued' AND attempts<5 ORDER BY id LIMIT 20");
  const hooks: Record<string, string | undefined> = { hris: process.env.HRIS_WEBHOOK_URL, lms: process.env.LMS_WEBHOOK_URL };
  let mail: { sendMail(m: object): Promise<unknown> } | undefined;
  for (const r of rows) {
    const target = r.channel === "email" ? process.env.SMTP_URL : hooks[r.channel];
    if (!target) continue; // канал не настроен: сообщение ждёт в очереди
    try {
      if (r.channel === "email") {
        mail ??= (await import("nodemailer")).default.createTransport(target);
        await mail.sendMail({ from: process.env.SMTP_FROM, to: r.recipient, subject: r.subject, text: r.payload.text });
      } else {
        const res = await fetch(target, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": `persona-${r.id}` }, body: JSON.stringify({ event: r.subject, data: r.payload }), signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      }
      await db.query("UPDATE outbox SET status='sent', sent_at=now(), attempts=attempts+1, error=NULL WHERE id=$1", [r.id]);
    } catch (e) {
      await db.query("UPDATE outbox SET attempts=attempts+1, error=$2, status=CASE WHEN attempts+1>=5 THEN 'failed' ELSE 'queued' END WHERE id=$1", [r.id, String((e as Error).message).slice(0, 500)]);
    }
  }
}

export async function tick() {
  const s = await settings(), esc = s.escalation_hours;
  const directors = (await db.query("SELECT id FROM users WHERE role='hr_director' AND active")).map((r) => r.id);
  const overdue = async (users: (number | null)[], hours: number, sla: number, key: string, title: string, link: string) => {
    if (hours < sla) return;
    const to = users.filter(Boolean);
    await notify(db, to.length ? to : directors, { type: "sla", title, link, dedupe: `sla:${key}` });
    if (hours >= sla + esc) await notify(db, directors, { type: "escalation", title: `Эскалация. ${title}`, link, dedupe: `esc:${key}` });
  };
  const H = (col: string) => `EXTRACT(epoch FROM now()-${col})::float/3600`;

  for (const t of await db.query("SELECT id FROM test_attempts WHERE status='started' AND deadline+interval '30 seconds'<now()")) await finishAttempt(t.id);

  for (const a of await db.query(`SELECT a.id,a.stage,v.recruiter_id,c.full_name,${H("a.stage_since")} h, extract(epoch from a.stage_since)::bigint::text k FROM applications a JOIN vacancies v ON v.id=a.vacancy_id JOIN candidates c ON c.id=a.candidate_id WHERE a.stage IN ('new','screening') AND v.status='in_progress'`))
    await overdue([a.recruiter_id], a.h, s.sla_hours.review, `review:${a.id}:${a.k}`, `Отклик не рассмотрен в срок: ${a.full_name}`, `/applications/${a.id}`);
  for (const a of await db.query(`SELECT a.id,v.recruiter_id,c.full_name,${H("r.at")} h,r.k FROM applications a JOIN vacancies v ON v.id=a.vacancy_id JOIN candidates c ON c.id=a.candidate_id JOIN LATERAL (
      SELECT t.finished_at at,'t'||t.id k FROM test_attempts t JOIN test_assignments x ON x.id=t.assignment_id WHERE x.application_id=a.id AND t.status<>'started' AND a.stage='testing' UNION ALL SELECT i.finished_at,'i'||i.id FROM ai_interviews i WHERE i.application_id=a.id AND i.status='finished' AND a.stage='ai_interview' ORDER BY 1 DESC LIMIT 1) r ON true`))
    await overdue([a.recruiter_id], a.h, s.sla_hours.review, `result:${a.k}`, `Результаты не рассмотрены в срок: ${a.full_name}`, `/applications/${a.id}`);
  for (const e of await db.query(`SELECT e.id,e.application_id,v.org_unit_id,v.recruiter_id,c.full_name,${H("e.ends_at")} h, ARRAY(SELECT side FROM evaluations x WHERE x.application_id=a.id) sides FROM calendar_events e JOIN applications a ON a.id=e.application_id JOIN vacancies v ON v.id=a.vacancy_id JOIN candidates c ON c.id=a.candidate_id WHERE e.kind='interview' AND e.ends_at<now() AND a.stage='interview'`)) {
    if (!e.sides.includes("manager")) await overdue(await leadersOf(db, e.org_unit_id), e.h, s.sla_hours.evaluation, `eval-m:${e.id}`, `Нет оценки руководителя после собеседования: ${e.full_name}`, `/applications/${e.application_id}`);
    if (!e.sides.includes("hr")) await overdue([e.recruiter_id], e.h, s.sla_hours.evaluation, `eval-h:${e.id}`, `Нет оценки HR после собеседования: ${e.full_name}`, `/applications/${e.application_id}`);
  }
  for (const a of await db.query(`SELECT a.*, ${H("a.pending_since")} h FROM approvals a WHERE status='pending'`)) if (a.h >= s.sla_hours.approval)
    await overdue(await approversFor(db, a), a.h, s.sla_hours.approval, `approval:${a.id}`, a.entity === "requisition" ? `Заявка №${a.entity_id} ожидает согласования` : `Решение о найме №${a.entity_id} ожидает согласования`, "/approvals");

  for (const e of await db.query("SELECT * FROM calendar_events WHERE kind='interview' AND starts_at BETWEEN now() AND now()+interval '24 hours'"))
    await notify(db, e.participants, { type: "reminder", title: `Скоро собеседование: ${e.title}`, link: "/calendar", dedupe: `soon:${e.id}:${+new Date(e.starts_at)}` });
  for (const i of await db.query("SELECT i.id,i.title,i.due_date,e.id employee_id,e.full_name,e.manager_id,e.mentor_id,e.recruiter_id FROM onboarding_items i JOIN employees e ON e.id=i.employee_id WHERE i.kind='checkpoint' AND i.done_at IS NULL AND i.due_date<=current_date+3 AND e.status IN ('probation','extended')"))
    await notify(db, [i.manager_id, i.mentor_id, i.recruiter_id], { type: "checkpoint", title: `${i.title} (${i.due_date}): ${i.full_name}`, link: `/onboarding/${i.employee_id}`, dedupe: `cp:${i.id}` });
  for (const v of await db.query("SELECT s.id,s.day,s.respondent,e.id employee_id,e.full_name,e.email,e.manager_id FROM surveys s JOIN employees e ON e.id=s.employee_id WHERE s.submitted_at IS NULL AND s.invited_at IS NULL AND s.due_date<=current_date AND e.status IN ('probation','extended')")) {
    if (v.respondent === "manager") await notify(db, [v.manager_id], { type: "survey", title: `Заполните опрос об адаптации (день ${v.day}): ${v.full_name}`, link: `/onboarding/${v.employee_id}`, dedupe: `survey:${v.id}` });
    else if (v.email) await email(db, v.email, "Опрос об адаптации", `Здравствуйте!\n\nОтветьте, пожалуйста, на короткий опрос: ${await portalLink(db, { employee_id: v.employee_id }, 30)}`);
    await db.query("UPDATE surveys SET invited_at=now() WHERE id=$1", [v.id]);
  }
  // Риск пересчитывается не чаще раза в сутки: учитывает просроченные задачи и пропущенные опросы.
  for (const e of await db.query("SELECT id FROM employees WHERE status IN ('probation','extended') AND (risk IS NULL OR (risk->'meta'->>'at')::timestamptz<now()-interval '1 day') AND start_date<=current_date")) await refreshRisk(e.id, null).catch(() => {});

  await db.query("DELETE FROM talent_pool WHERE expires_at<now()");
  for (const c of await db.query("SELECT c.id,c.full_name FROM candidates c WHERE c.anonymized_at IS NULL AND c.merged_into IS NULL AND c.consent_expires_at<now() AND NOT EXISTS (SELECT 1 FROM employees e WHERE e.candidate_id=c.id)"))
    await notify(db, directors, { type: "consent", title: `Истёк срок согласия на ПДн, обезличьте карточку: ${c.full_name}`, link: `/candidates/${c.id}`, dedupe: `consent:${c.id}` });
  await db.query("DELETE FROM portal_tokens WHERE expires_at<now()");
  await deliver();
}

export function startScheduler(log: (e: unknown) => void) {
  let running = false;
  const run = async () => { if (running) return; running = true; try { await tick(); } catch (e) { log(e); } finally { running = false; } };
  const timer = setInterval(run, 60_000);
  void run();
  return () => clearInterval(timer);
}
