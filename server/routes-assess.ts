// Тесты, AI-собеседование, независимые оценки, сводный отчёт, решение, оффер, резерв, адаптация.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { runAI } from "./ai.ts";
import { evaluateInterview, generateTest, gradeAnswers, matchPositions, summarize, SURVEY_QUESTIONS, type CompareRow } from "./ai-ops.ts";
import { auth, employeeVisible, getApplication, getCandidate, getEmployee, getVacancy, HR, isHr, LEADS, leadersOf, scope, STAFF } from "./access.ts";
import { audit, db, email, HttpError, idOf, J, notify, one, parse, settings } from "./core.ts";
import { candidateScores, CLOSED_STAGES, competenciesOf, moveStage, portalLink, refreshRisk, searchKnowledge, startApproval, startOnboarding, suggestPool } from "./services.ts";

const Question = z.object({
  id: z.string().min(1), type: z.enum(["single", "open", "case"]), competency_id: z.number().int().nullable(), text: z.string().trim().min(3),
  options: z.array(z.string().trim().min(1)).default([]), correct: z.number().int().nullable().default(null), source: z.string().nullable().default(null),
}).refine((q) => q.type !== "single" || (q.options.length >= 2 && q.correct !== null && q.correct >= 0 && q.correct < q.options.length), "у закрытого вопроса нужны минимум 2 варианта и верный ответ");
export type Question = z.infer<typeof Question>;
export type Grade = { score: number | null; rationale: string; by: "auto" | "ai" | "hr" };

export function tally(questions: Question[], grades: Record<string, Grade>) {
  const avg = (a: number[]) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null);
  const scored = questions.map((q) => ({ q, s: grades[q.id]?.score ?? null }));
  const by: Record<string, number> = {};
  for (const id of new Set(questions.map((q) => q.competency_id).filter((x) => x !== null))) {
    const v = avg(scored.filter((x) => x.q.competency_id === id && x.s !== null).map((x) => x.s!));
    if (v !== null) by[id!] = v;
  }
  const complete = scored.every((x) => x.s !== null);
  return { complete, total: complete ? avg(scored.map((x) => x.s!)) : null, by };
}
/** Завершает попытку: закрытые вопросы проверяет код, открытые — AI. Незакрытые баллы ждут HR. */
export async function finishAttempt(attemptId: number) {
  const [t] = await db.query("UPDATE test_attempts SET status='needs_review', finished_at=LEAST(now(),deadline) WHERE id=$1 AND status='started' RETURNING *", [attemptId]);
  if (!t) return;
  const a = await one(db, `SELECT a.id, a.vacancy_id, v.pass_score, v.recruiter_id, v.title, c.full_name, c.consent_status FROM test_assignments s JOIN applications a ON a.id=s.application_id JOIN vacancies v ON v.id=a.vacancy_id JOIN candidates c ON c.id=a.candidate_id WHERE s.id=$1`, [t.assignment_id]);
  const grades: Record<string, Grade> = {};
  const open: Question[] = [];
  for (const q of t.questions as Question[]) {
    if (q.type === "single") grades[q.id] = { score: Number(t.answers[q.id] ?? -1) === q.correct ? 100 : 0, rationale: "Автопроверка", by: "auto" };
    else open.push(q);
  }
  if (open.length) try {
    const { result } = await runAI(gradeAnswers, { items: open.map((q) => ({ question_id: q.id, question: q.text, answer: String(t.answers[q.id] ?? "") })) }, { entity: "application", entityId: a.id, names: [a.full_name], personal: { consent: a.consent_status } });
    for (const g of result.grades) if (open.some((q) => q.id === g.question_id)) grades[g.question_id] = { score: g.score, rationale: g.rationale, by: "ai" };
  } catch { /* ошибка записана в журнал AI; ответы оценит HR */ }
  const r = await saveGrades(attemptId, t.questions, grades, a.pass_score, false);
  const title = !r.complete ? `Тест ждёт проверки: ${a.full_name} — ${a.title}` : r.passed ? `Кандидат завершил тест: ${a.full_name}, ${r.total} из 100` : `Кандидат не прошёл тест: ${a.full_name}, ${r.total} из 100`;
  await notify(db, [a.recruiter_id], { type: r.complete && !r.passed ? "test_failed" : "test_done", title, link: `/applications/${a.id}` });
}
async function saveGrades(attemptId: number, questions: Question[], grades: Record<string, Grade>, pass: number, reviewed: boolean) {
  const r = tally(questions, grades), passed = r.total === null ? null : r.total >= pass;
  await db.query("UPDATE test_attempts SET grades=$2, by_competency=$3, total=$4, passed=$5, status=$6, reviewed_at=CASE WHEN $7::boolean THEN now() ELSE reviewed_at END WHERE id=$1", [attemptId, J(grades), J(r.by), r.total, passed, r.complete ? "done" : "needs_review", reviewed]);
  return { ...r, passed };
}
export async function scoreInterview(applicationId: number, userId: number | null) {
  const i = await one(db, "SELECT * FROM ai_interviews WHERE application_id=$1 AND status='finished'", [applicationId], "AI-собеседование ещё не завершено");
  const a = await one(db, "SELECT a.id, v.title, v.profile, c.full_name, c.consent_status FROM applications a JOIN vacancies v ON v.id=a.vacancy_id JOIN candidates c ON c.id=a.candidate_id WHERE a.id=$1", [applicationId]);
  const { result, meta } = await runAI(evaluateInterview, { title: a.title, competencies: await competenciesOf(db, a.profile), qa: i.questions.map((q: any, n: number) => ({ competency_id: q.competency_id, question: q.text, answer: i.answers[n] ?? "" })) },
    { userId, entity: "application", entityId: a.id, names: [a.full_name], personal: { consent: a.consent_status } });
  await db.query("UPDATE ai_interviews SET result=$2 WHERE id=$1", [i.id, J({ ...result, meta })]);
  return result;
}

export function assessRoutes(app: FastifyInstance) {
  // ---------- Тесты ----------
  const TestBody = z.object({ title: z.string().trim().min(2), time_limit_min: z.number().int().min(1).max(480), max_attempts: z.number().int().min(1).max(10), questions: z.array(Question), approve: z.boolean().default(false) });
  app.post("/api/vacancies/:id/tests", auth(...HR), async (req) => {
    const v = await getVacancy(db, req.user, idOf(req));
    return (await db.query("INSERT INTO tests(vacancy_id,title,created_by) VALUES ($1,$2,$3) RETURNING *", [v.id, `Тест: ${v.title}`, req.user.id]))[0];
  });
  app.post("/api/vacancies/:id/tests/generate", auth(...HR), async (req) => {
    const v = await getVacancy(db, req.user, idOf(req)), competencies = await competenciesOf(db, v.profile);
    if (!competencies.length) throw new HttpError(409, "Сначала задайте профиль компетенций вакансии");
    // Вопросы увидит внешний кандидат, поэтому документы «только HR» в генерацию не попадают.
    const context = await searchKnowledge(db, `${v.title}\n${v.description}\n${v.requirements}`, v.org_unit_id, false, 6);
    const { result } = await runAI(generateTest, { title: v.title, description: `${v.description}\n${v.requirements}`, competencies, context }, { userId: req.user.id, entity: "vacancy", entityId: v.id });
    const ids = new Set(competencies.map((c) => c.id));
    const questions = result.questions.map((q, i) => ({ ...q, id: `q${i + 1}`, competency_id: q.competency_id && ids.has(q.competency_id) ? q.competency_id : null }));
    return (await db.query("INSERT INTO tests(vacancy_id,title,questions,ai_generated,created_by) VALUES ($1,$2,$3,true,$4) RETURNING *", [v.id, `AI-черновик: ${v.title}`, J(questions), req.user.id]))[0];
  });
  app.put("/api/tests/:id", auth(...HR), async (req) => {
    const t = await one(db, "SELECT * FROM tests WHERE id=$1", [idOf(req)]);
    await getVacancy(db, req.user, t.vacancy_id);
    const b = parse(TestBody, req.body);
    if (b.approve && !b.questions.length) throw new HttpError(400, "Добавьте хотя бы один вопрос");
    if (new Set(b.questions.map((q) => q.id)).size !== b.questions.length) throw new HttpError(400, "Идентификаторы вопросов повторяются");
    // Начатые попытки хранят свою копию вопросов, поэтому правка теста не меняет прошлые результаты.
    await db.query("UPDATE tests SET title=$2,time_limit_min=$3,max_attempts=$4,questions=$5,status=$6 WHERE id=$1", [t.id, b.title, b.time_limit_min, b.max_attempts, J(b.questions), b.approve ? "approved" : "draft"]);
    return { ok: true };
  });
  app.post("/api/applications/:id/tests", auth(...HR), async (req) => {
    const a = await getApplication(db, req.user, idOf(req)), { test_id } = parse(z.object({ test_id: z.number().int() }), req.body);
    if (CLOSED_STAGES.includes(a.stage)) throw new HttpError(409, "Отклик закрыт");
    const t = await one(db, "SELECT * FROM tests WHERE id=$1 AND vacancy_id=$2", [test_id, a.vacancy_id], "Тест не найден");
    if (t.status !== "approved") throw new HttpError(409, "Тест ещё не утверждён");
    await db.tx(async (q) => {
      await q.query("INSERT INTO test_assignments(test_id,application_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [t.id, a.id]);
      if (["new", "screening"].includes(a.stage)) await moveStage(q, a.id, "testing", req.user.id, `Назначен тест «${t.title}»`);
    });
    return { ok: true };
  });
  app.put("/api/attempts/:id/grades", auth(...HR), async (req) => {
    const t = await one(db, "SELECT t.*, s.application_id FROM test_attempts t JOIN test_assignments s ON s.id=t.assignment_id WHERE t.id=$1", [idOf(req)]);
    const a = await getApplication(db, req.user, t.application_id);
    if (t.status === "started") throw new HttpError(409, "Кандидат ещё проходит тест");
    const { scores } = parse(z.object({ scores: z.record(z.string(), z.number().min(0).max(100)) }), req.body);
    const grades = { ...t.grades } as Record<string, Grade>;
    for (const q of t.questions as Question[]) if (q.type !== "single" && q.id in scores && scores[q.id] !== grades[q.id]?.score) grades[q.id] = { score: scores[q.id], rationale: grades[q.id]?.rationale ?? "", by: "hr" };
    const r = await saveGrades(t.id, t.questions, grades, a.pass_score, true);
    await audit(db, req.user.id, "grade", "test_attempt", t.id, scores);
    return r;
  });

  // ---------- AI-собеседование ----------
  app.post("/api/applications/:id/interview", auth(...HR), async (req) => {
    const a = await getApplication(db, req.user, idOf(req));
    if (CLOSED_STAGES.includes(a.stage)) throw new HttpError(409, "Отклик закрыт");
    const { questions } = parse(z.object({ questions: z.array(z.object({ competency_id: z.number().int(), text: z.string().trim().min(5) })).min(1, "нужен хотя бы один вопрос").max(20) }), req.body);
    await db.tx(async (q) => {
      const [i] = await q.query("INSERT INTO ai_interviews(application_id,questions) VALUES ($1,$2) ON CONFLICT (application_id) DO UPDATE SET questions=$2 WHERE ai_interviews.status='sent' RETURNING id", [a.id, J(questions)]);
      if (!i) throw new HttpError(409, "Кандидат уже начал собеседование");
      if (["new", "screening", "testing"].includes(a.stage)) await moveStage(q, a.id, "ai_interview", req.user.id, "Отправлено AI-собеседование");
    });
    return { ok: true };
  });
  app.post("/api/applications/:id/interview/score", auth(...HR), async (req) => scoreInterview((await getApplication(db, req.user, idOf(req))).id, req.user.id));

  // ---------- Независимые оценки ----------
  app.post("/api/applications/:id/evaluation", auth(...STAFF), async (req) => {
    const a = await getApplication(db, req.user, idOf(req)), side = isHr(req.user) ? "hr" : "manager";
    if (!["interview", "decision"].includes(a.stage)) throw new HttpError(409, "Оценка доступна после перевода кандидата на этап «Собеседование»");
    const b = parse(z.object({ scores: z.array(z.object({ competency_id: z.number().int(), score: z.number().int().min(1).max(5), comment: z.string().default("") })), comment: z.string().default(""), recommendation: z.enum(["hire", "reject", "reserve", "extra"]) }), req.body);
    const need = a.profile.map((p: any) => p.competency_id).sort().join(), got = b.scores.map((s) => s.competency_id).sort().join();
    if (need !== got) throw new HttpError(400, "Оцените каждую компетенцию профиля");
    await db.tx(async (q) => {
      const [e] = await q.query("INSERT INTO evaluations(application_id,evaluator_id,side,scores,comment,recommendation) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id", [a.id, req.user.id, side, J(b.scores), b.comment, b.recommendation]);
      if (!e) throw new HttpError(409, side === "hr" ? "Оценка HR уже отправлена" : "Оценка руководителя уже отправлена");
      await audit(q, req.user.id, "evaluate", "application", a.id, { side });
      const [{ n }] = await q.query("SELECT count(*)::int n FROM evaluations WHERE application_id=$1", [a.id]);
      if (n === 2) { await moveStage(q, a.id, "decision", req.user.id, "Получены обе оценки"); await notify(q, [a.recruiter_id], { type: "evaluation", title: `Обе оценки готовы: ${a.full_name}`, link: `/applications/${a.id}` }); }
      else await notify(q, side === "hr" ? await leadersOf(q, a.org_unit_id) : [a.recruiter_id], { type: "evaluation", title: `Ожидается ваша оценка: ${a.full_name} — ${a.vacancy_title}`, link: `/applications/${a.id}` });
    });
    return { ok: true };
  });
  app.post("/api/applications/:id/report", auth(...HR), async (req) => {
    const a = await getApplication(db, req.user, idOf(req));
    const ev = await db.query("SELECT * FROM evaluations WHERE application_id=$1", [a.id]);
    const hr = ev.find((e) => e.side === "hr"), mg = ev.find((e) => e.side === "manager");
    if (!hr || !mg) throw new HttpError(409, "Отчёт доступен после обеих независимых оценок");
    const comps = await competenciesOf(db, a.profile), s = await settings();
    const [att] = await db.query("SELECT t.* FROM test_attempts t JOIN test_assignments x ON x.id=t.assignment_id WHERE x.application_id=$1 AND t.status<>'started' ORDER BY t.total DESC NULLS LAST LIMIT 1", [a.id]);
    const [int] = await db.query("SELECT * FROM ai_interviews WHERE application_id=$1", [a.id]);
    const sc = (e: any, id: number) => e.scores.find((x: any) => x.competency_id === id)?.score ?? null;
    const rows: CompareRow[] = comps.map((c) => {
      const h = sc(hr, c.id), m = sc(mg, c.id), diff = h !== null && m !== null ? Math.abs(h - m) : null;
      const test = att?.by_competency?.[c.id] ?? null, interview = int?.result?.scores?.find((x: any) => x.competency_id === c.id)?.score ?? null;
      const low = (test !== null && test < a.pass_score) || (interview !== null && interview < 3);
      return { competency_id: c.id, name: c.name, weight: c.weight!, hr: h, manager: m, diff, test, interview, status: diff !== null && diff >= s.divergence_threshold ? "diverge" : diff !== null && (h! + m!) / 2 >= 4 && !low ? "confirmed" : "check" };
    });
    const weighted = Math.round(rows.reduce((x, r) => x + r.weight * (((r.hr ?? 0) + (r.manager ?? 0)) / 2), 0) / (rows.reduce((x, r) => x + r.weight, 0) || 1) * 100) / 100;
    const unanswered = [
      ...(int ? int.questions.filter((_: any, i: number) => !String(int.answers[i] ?? "").trim()).map((q: any) => `AI-собеседование: ${q.text}`) : ["AI-собеседование не проводилось"]),
      ...(att ? att.questions.filter((q: Question) => !String(att.answers[q.id] ?? "").trim()).map((q: Question) => `Тест: ${q.text}`) : ["Тестирование не проводилось"]),
    ];
    const { result, meta } = await runAI(summarize, { title: a.vacancy_title, rows, hr: { comment: hr.comment, recommendation: hr.recommendation }, manager: { comment: mg.comment, recommendation: mg.recommendation }, unanswered, weighted },
      { userId: req.user.id, entity: "application", entityId: a.id, names: [a.full_name], personal: { consent: a.consent_status } });
    const report = { rows, weighted, unanswered, test_total: att?.total ? Number(att.total) : null, ...result, meta };
    await db.query("UPDATE applications SET report=$2 WHERE id=$1", [a.id, J(report)]);
    return report;
  });

  // ---------- Решение ----------
  app.post("/api/applications/:id/decision", auth(...HR), async (req) => {
    const a = await getApplication(db, req.user, idOf(req));
    const b = parse(z.object({ decision: z.enum(["hire", "reject", "reserve", "extra"]), reason: z.string().trim().min(3, "укажите обоснование") }), req.body);
    if (["offer", ...CLOSED_STAGES].includes(a.stage)) throw new HttpError(409, "По этому отклику решение уже принято");
    if ((await db.query("SELECT 1 FROM decisions WHERE application_id=$1 AND status='pending'", [a.id])).length) throw new HttpError(409, "Предыдущее решение ещё на согласовании");
    if (b.decision === "hire" && a.stage !== "decision") throw new HttpError(409, "Для найма нужны независимые оценки HR и руководителя");
    if (b.decision === "reserve" && a.consent_status !== "granted") throw new HttpError(409, "Для кадрового резерва нужно согласие кандидата на обработку ПДн");
    await db.tx(async (q) => {
      const [d] = await q.query("INSERT INTO decisions(application_id,decision,reason,status,user_id) VALUES ($1,$2,$3,$4,$5) RETURNING id", [a.id, b.decision, b.reason, b.decision === "hire" ? "pending" : "approved", req.user.id]);
      await audit(q, req.user.id, "decide", "application", a.id, b);
      if (b.decision === "hire") await startApproval(q, "decision", d.id, (await settings(q)).hire_route, a.org_unit_id, req.user.id, `${a.full_name} — ${a.vacancy_title}`);
      if (b.decision === "reject") await moveStage(q, a.id, "rejected", req.user.id, b.reason);
      if (b.decision === "reserve") { await addToPool(q, a.candidate_id, b.reason, [], req.user.id, a.consent_expires_at); await moveStage(q, a.id, "reserve", req.user.id, b.reason); }
      if (b.decision === "extra") {
        // Повторное интервью оценивается заново; прежние оценки сохраняются в аудите.
        await audit(q, req.user.id, "evaluations_archived", "application", a.id, await q.query("DELETE FROM evaluations WHERE application_id=$1 RETURNING *", [a.id]));
        await q.query("UPDATE applications SET report=NULL WHERE id=$1", [a.id]);
        await moveStage(q, a.id, "interview", req.user.id, `Дополнительное интервью: ${b.reason}`);
      }
    });
    if (b.decision === "reject" || b.decision === "reserve") try {
      const s = await suggestPool(a.candidate_id, a.position_id, { userId: req.user.id, applicationId: a.id, name: a.full_name, consent: a.consent_status });
      await db.query("UPDATE applications SET pool_suggestion=$2 WHERE id=$1", [a.id, J(s)]);
      if (b.decision === "reserve") await db.query("UPDATE talent_pool SET positions=$2 WHERE candidate_id=$1", [a.candidate_id, J(s.matches)]);
    } catch { /* рекомендация необязательна; ошибка в журнале AI */ }
    return { ok: true };
  });
  const addToPool = async (q: typeof db | Parameters<Parameters<typeof db.tx>[0]>[0], candidateId: number, reason: string, positions: unknown[], userId: number, expires: string) =>
    q.query("INSERT INTO talent_pool(candidate_id,reason,positions,added_by,expires_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (candidate_id) DO UPDATE SET reason=$2, positions=$3, expires_at=$5", [candidateId, reason, J(positions), userId, expires]);

  // ---------- Оффер ----------
  app.put("/api/applications/:id/offer", auth(...HR), async (req) => {
    const a = await getApplication(db, req.user, idOf(req));
    const b = parse(z.object({ salary: z.string().nullable(), start_date: z.iso.date().nullable(), checklist: z.array(z.object({ title: z.string().min(1), done: z.boolean() })) }), req.body);
    const o = await one(db, "SELECT * FROM offers WHERE application_id=$1", [a.id], "Оффер не создан");
    if (o.status === "started") throw new HttpError(409, "Сотрудник уже вышел на работу");
    if (o.status !== "draft" && (b.salary ?? "") !== (o.salary ?? "")) throw new HttpError(409, "Условия отправленного оффера изменить нельзя");
    await db.query("UPDATE offers SET salary=$2,start_date=$3,checklist=$4 WHERE id=$1", [o.id, b.salary, b.start_date, J(b.checklist)]);
    return { ok: true };
  });
  const OFFER: Record<string, string[]> = { draft: ["sent"], sent: ["accepted", "declined"], accepted: ["processing"], processing: ["started"] };
  app.post("/api/applications/:id/offer/status", auth(...HR), async (req) => {
    const a = await getApplication(db, req.user, idOf(req));
    const b = parse(z.object({ status: z.enum(["sent", "accepted", "declined", "processing", "started"]), mentor_id: z.number().int().nullish() }), req.body);
    return db.tx(async (q) => {
      const o = await one(q, "SELECT * FROM offers WHERE application_id=$1 FOR UPDATE", [a.id], "Оффер не создан");
      if (!(OFFER[o.status] ?? []).includes(b.status)) throw new HttpError(409, "Такой переход статуса недоступен");
      if (b.status === "sent" && (!o.salary || !o.start_date)) throw new HttpError(400, "Заполните условия и дату выхода");
      if (b.status === "started" && o.checklist.some((c: any) => !c.done)) throw new HttpError(409, "Не все пункты чек-листа оформления выполнены");
      await q.query("UPDATE offers SET status=$2, sent_at=CASE WHEN $2='sent' THEN now() ELSE sent_at END, decided_at=CASE WHEN $2 IN ('accepted','declined') THEN now() ELSE decided_at END WHERE id=$1", [o.id, b.status]);
      await audit(q, req.user.id, "offer", "application", a.id, { status: b.status });
      if (b.status === "sent" && a.email) await email(q, a.email, `Предложение о работе: ${a.vacancy_title}`, `Здравствуйте!\n\nПредлагаем вам должность «${a.vacancy_title}».\nУсловия: ${o.salary}\nДата выхода: ${o.start_date}\n\nОтветьте, пожалуйста, вашему рекрутеру.`);
      if (b.status === "declined") await moveStage(q, a.id, "withdrawn", req.user.id, "Кандидат отклонил оффер");
      if (b.status !== "started") return { ok: true };
      await moveStage(q, a.id, "hired", req.user.id, "Сотрудник вышел на работу");
      await q.query("DELETE FROM talent_pool WHERE candidate_id=$1", [a.candidate_id]);
      const e = await startOnboarding(q, a.id, o.start_date, b.mentor_id ?? null, req.user.id);
      const [closed] = await q.query("UPDATE vacancies v SET status='closed', close_reason='hired', closed_at=now(), published=false WHERE id=$1 AND status<>'closed' AND (SELECT count(*) FROM applications WHERE vacancy_id=v.id AND stage='hired')>=headcount RETURNING id", [a.vacancy_id]);
      if (closed) await q.query("INSERT INTO vacancy_history(vacancy_id,status,comment,user_id) VALUES ($1,'closed','Наём: все места заполнены',$2)", [closed.id, req.user.id]);
      return { ok: true, employee_id: e.id };
    });
  });

  // ---------- Кадровый резерв ----------
  app.get("/api/pool", auth(...HR), async () => db.query("SELECT t.*, c.full_name, c.source, u.full_name added_name FROM talent_pool t JOIN candidates c ON c.id=t.candidate_id LEFT JOIN users u ON u.id=t.added_by WHERE t.expires_at>now() ORDER BY t.id DESC"));
  app.post("/api/pool", auth(...HR), async (req) => {
    const b = parse(z.object({ candidate_id: z.number().int(), reason: z.string().default(""), positions: z.array(z.object({ position_id: z.number().int(), title: z.string(), score: z.number(), rationale: z.string() })).default([]) }), req.body);
    const c = await getCandidate(db, req.user, b.candidate_id);
    if (c.consent_status !== "granted") throw new HttpError(409, "Нужно согласие кандидата на обработку ПДн");
    await addToPool(db, c.id, b.reason, b.positions, req.user.id, c.consent_expires_at);
    return { ok: true };
  });
  app.delete("/api/pool/:id", auth(...HR), async (req) => { await one(db, "DELETE FROM talent_pool WHERE id=$1 RETURNING id", [idOf(req)]); return { ok: true }; });
  app.post("/api/vacancies/:id/pool-matches", auth(...HR), async (req) => {
    const v = await getVacancy(db, req.user, idOf(req));
    const pool = await db.query("SELECT t.candidate_id, c.full_name, c.consent_status FROM talent_pool t JOIN candidates c ON c.id=t.candidate_id WHERE t.expires_at>now() AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.candidate_id=c.id AND a.vacancy_id=$1) LIMIT 50", [v.id]);
    const out = [];
    for (const p of pool) {
      const scores = await candidateScores(db, p.candidate_id);
      if (!scores.length) continue;
      const { result } = await runAI(matchPositions, { scores, positions: [{ id: v.position_id, title: v.title, profile: v.profile }] }, { userId: req.user.id, entity: "candidate", entityId: p.candidate_id, names: [p.full_name], personal: { consent: p.consent_status } });
      if (result.matches[0]) out.push({ candidate_id: p.candidate_id, full_name: p.full_name, ...result.matches[0] });
    }
    return out.sort((a, b) => b.score - a.score);
  });

  // ---------- Адаптация ----------
  const ONB = [...STAFF, "mentor"] as const;
  app.get("/api/employees", auth(...ONB), async (req) => db.query(`SELECT e.id,e.full_name,e.start_date,e.probation_end,e.status,e.risk->>'level' risk_level,o.name org_name,p.title position_title,m.full_name manager_name,
      (SELECT count(*)::int FROM onboarding_items i WHERE i.employee_id=e.id) total,(SELECT count(*)::int FROM onboarding_items i WHERE i.employee_id=e.id AND done_at IS NOT NULL) done,
      (SELECT count(*)::int FROM onboarding_items i WHERE i.employee_id=e.id AND done_at IS NULL AND due_date<current_date) overdue
    FROM employees e JOIN org_units o ON o.id=e.org_unit_id JOIN positions p ON p.id=e.position_id LEFT JOIN users m ON m.id=e.manager_id WHERE ${employeeVisible(1, 2)} ORDER BY (e.status IN ('passed','failed')), e.start_date DESC`, [await scope(db, req.user), req.user.id]));
  app.get("/api/employees/:id", auth(...ONB), async (req) => {
    const e = await getEmployee(db, req.user, idOf(req));
    const [items, surveys] = await Promise.all([db.query("SELECT * FROM onboarding_items WHERE employee_id=$1 ORDER BY due_date,id", [e.id]), db.query("SELECT * FROM surveys WHERE employee_id=$1 ORDER BY day,respondent", [e.id])]);
    const mentor = req.user.role === "mentor";
    return { ...e, risk: mentor ? null : e.risk, items, surveys: mentor ? surveys.map(({ answers, comment, ...s }) => ({ ...s, answers: null })) : surveys, survey_questions: SURVEY_QUESTIONS };
  });
  const open = async (req: any) => { const e = await getEmployee(db, req.user, idOf(req)); if (["passed", "failed"].includes(e.status)) throw new HttpError(409, "Испытательный срок завершён"); return e; };
  app.post("/api/employees/:id/items", auth(...STAFF), async (req) => {
    const e = await open(req), b = parse(z.object({ kind: z.enum(["task", "training"]), title: z.string().trim().min(2), due_date: z.iso.date() }), req.body);
    return (await db.query("INSERT INTO onboarding_items(employee_id,kind,title,due_date) VALUES ($1,$2,$3,$4) RETURNING *", [e.id, b.kind, b.title, b.due_date]))[0];
  });
  app.put("/api/employees/:id/items/:item", auth(...ONB), async (req) => {
    const e = await open(req), b = parse(z.object({ done: z.boolean(), notes: z.string().nullish() }), req.body);
    await one(db, "UPDATE onboarding_items SET done_at=CASE WHEN $3::boolean THEN COALESCE(done_at,now()) END, notes=COALESCE($4,notes) WHERE id=$1 AND employee_id=$2 RETURNING id", [idOf(req, "item"), e.id, b.done, b.notes ?? null]);
    return { ok: true };
  });
  app.put("/api/employees/:id/mentor", auth(...HR), async (req) => {
    const e = await open(req), b = parse(z.object({ mentor_id: z.number().int().nullable() }), req.body);
    await db.query("UPDATE employees SET mentor_id=$2 WHERE id=$1", [e.id, b.mentor_id]);
    await notify(db, [b.mentor_id], { type: "onboarding", title: `Вы назначены наставником: ${e.full_name}`, link: `/onboarding/${e.id}` });
    return { ok: true };
  });
  app.post("/api/employees/:id/surveys/:survey", auth(...LEADS), async (req) => {
    const e = await open(req);
    await submitSurvey(e.id, idOf(req, "survey"), "manager", req.body, req.user.id);
    return { ok: true };
  });
  app.post("/api/employees/:id/risk", auth(...HR), async (req) => refreshRisk((await open(req)).id, req.user.id));
  app.post("/api/employees/:id/portal-link", auth(...HR), async (req) => {
    const e = await open(req), url = await portalLink(db, { employee_id: e.id }, 120);
    if (e.email) await email(db, e.email, "План адаптации", `Здравствуйте!\n\nВаш план адаптации и опросы: ${url}`);
    return { url };
  });
  app.post("/api/employees/:id/outcome", auth(...STAFF), async (req) => {
    const e = await open(req), b = parse(z.object({ status: z.enum(["passed", "extended", "failed"]), reason: z.string().trim().min(5, "нужно обоснование"), probation_end: z.iso.date().optional() }), req.body);
    if (b.status === "extended" && !(b.probation_end && b.probation_end > e.probation_end)) throw new HttpError(400, "Укажите новую дату окончания позже текущей");
    await db.query("UPDATE employees SET status=$2,outcome_reason=$3,outcome_at=now(),probation_end=COALESCE($4,probation_end) WHERE id=$1", [e.id, b.status, b.reason, b.status === "extended" ? b.probation_end : null]);
    await audit(db, req.user.id, "probation_outcome", "employee", e.id, b);
    await notify(db, [e.recruiter_id, e.manager_id].filter((x) => x !== req.user.id), { type: "onboarding", title: `Испытательный срок ${{ passed: "пройден", extended: "продлён", failed: "не пройден" }[b.status]}: ${e.full_name}`, link: `/onboarding/${e.id}` });
    return { ok: true };
  });
  app.get("/api/onboarding-templates", auth(...HR), async () => db.query("SELECT t.*, p.title position_title, o.name org_name FROM onboarding_templates t LEFT JOIN positions p ON p.id=t.position_id LEFT JOIN org_units o ON o.id=t.org_unit_id ORDER BY t.id"));
  app.post("/api/onboarding-templates", auth(...HR), async (req) => {
    const b = parse(z.object({ id: z.number().int().optional(), name: z.string().trim().min(2), position_id: z.number().int().nullable(), org_unit_id: z.number().int().nullable(), items: z.array(z.object({ kind: z.enum(["task", "training"]), title: z.string().min(2), day: z.number().int().min(0).max(90) })) }), req.body);
    const p = [b.name, b.position_id, b.org_unit_id, J(b.items)];
    return b.id ? one(db, "UPDATE onboarding_templates SET name=$1,position_id=$2,org_unit_id=$3,items=$4 WHERE id=$5 RETURNING *", [...p, b.id]) : (await db.query("INSERT INTO onboarding_templates(name,position_id,org_unit_id,items) VALUES ($1,$2,$3,$4) RETURNING *", p))[0];
  });
}

export async function submitSurvey(employeeId: number, surveyId: number, who: "employee" | "manager", body: unknown, userId: number | null) {
  const b = parse(z.object({ answers: z.object(Object.fromEntries(SURVEY_QUESTIONS.map((q) => [q.id, z.number().int().min(1).max(5)]))), comment: z.string().max(4000).default("") }), body);
  await one(db, "UPDATE surveys SET answers=$4, comment=$5, submitted_at=now() WHERE id=$1 AND employee_id=$2 AND respondent=$3 AND submitted_at IS NULL RETURNING id", [surveyId, employeeId, who, J(b.answers), b.comment], "Опрос не найден или уже заполнен");
  // Сбой AI не должен терять ответ: он уже сохранён, риск пересчитает планировщик или HR.
  await refreshRisk(employeeId, userId).catch(() => {});
}
