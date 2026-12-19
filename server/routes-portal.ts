// Портал кандидата и нового сотрудника: доступ по персональной ссылке, только к своим данным.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { SURVEY_QUESTIONS } from "./ai-ops.ts";
import { db, HttpError, idOf, J, notify, one, parse, settings, sha } from "./core.ts";
import { CLOSED_STAGES, moveStage } from "./services.ts";
import { finishAttempt, scoreInterview, submitSurvey, type Question } from "./routes-assess.ts";

const limit = { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } };
async function tokenRow(req: FastifyRequest) {
  return one(db, "SELECT * FROM portal_tokens WHERE token_hash=$1 AND expires_at>now()", [sha((req.params as any).token)], "Ссылка недействительна или устарела");
}
async function candidate(req: FastifyRequest, needConsent = true) {
  const t = await tokenRow(req);
  if (!t.application_id) throw new HttpError(404, "Ссылка недействительна или устарела");
  const a = await one(db, `SELECT a.id, a.stage, a.candidate_id, v.title, v.recruiter_id, c.full_name, c.consent_status, c.language FROM applications a JOIN vacancies v ON v.id=a.vacancy_id JOIN candidates c ON c.id=a.candidate_id WHERE a.id=$1`, [t.application_id]);
  if (needConsent && a.consent_status !== "granted") throw new HttpError(403, "Сначала дайте согласие на обработку персональных данных");
  if (needConsent && CLOSED_STAGES.includes(a.stage)) throw new HttpError(409, "Отбор по этой вакансии для вас завершён");
  return a;
}
async function employee(req: FastifyRequest) {
  const t = await tokenRow(req);
  return one(db, "SELECT e.*, p.title position_title FROM employees e JOIN positions p ON p.id=e.position_id WHERE e.id=$1", [t.employee_id ?? 0], "Ссылка недействительна или устарела");
}
const shown = (q: Question) => ({ id: q.id, type: q.type, text: q.text, options: q.options }); // без верных ответов и источников

export function portalRoutes(app: FastifyInstance) {
  app.get("/api/portal/:token", limit, async (req) => {
    const t = await tokenRow(req);
    if (t.employee_id) {
      const e = await employee(req);
      const items = await db.query("SELECT id,kind,title,due_date,done_at FROM onboarding_items WHERE employee_id=$1 ORDER BY due_date,id", [e.id]);
      const surveys = await db.query("SELECT id,day,due_date,submitted_at,due_date<=current_date+3 available FROM surveys WHERE employee_id=$1 AND respondent='employee' ORDER BY day", [e.id]);
      return { kind: "employee", name: e.full_name, position: e.position_title, start_date: e.start_date, probation_end: e.probation_end, status: e.status, items, surveys, questions: SURVEY_QUESTIONS };
    }
    const a = await candidate(req, false);
    if (a.consent_status !== "granted" || CLOSED_STAGES.includes(a.stage)) return { kind: "candidate", name: a.full_name, vacancy: a.title, consent: a.consent_status, language: a.language, closed: CLOSED_STAGES.includes(a.stage), tests: [], interview: null };
    const tests = await db.query(`SELECT s.id, t.title, t.time_limit_min, t.max_attempts, jsonb_array_length(t.questions) count,
        (SELECT count(*)::int FROM test_attempts x WHERE x.assignment_id=s.id) used, (SELECT x.id FROM test_attempts x WHERE x.assignment_id=s.id AND x.status='started' AND x.deadline>now()) active
      FROM test_assignments s JOIN tests t ON t.id=s.test_id WHERE s.application_id=$1 ORDER BY s.id`, [a.id]);
    const [i] = await db.query("SELECT * FROM ai_interviews WHERE application_id=$1", [a.id]);
    return {
      kind: "candidate", name: a.full_name, vacancy: a.title, consent: a.consent_status, language: a.language, closed: false, tests,
      interview: i ? { status: i.status, total: i.questions.length, answered: i.answers.length, question: i.status === "finished" ? null : i.questions[i.answers.length]?.text ?? null } : null,
    };
  });
  app.post("/api/portal/:token/consent", limit, async (req) => {
    const a = await candidate(req, false), { grant } = parse(z.object({ grant: z.boolean() }), req.body), s = await settings();
    await db.query(grant ? "UPDATE candidates SET consent_status='granted', consent_at=now(), consent_expires_at=now()+make_interval(months=>$2::int) WHERE id=$1" : "UPDATE candidates SET consent_status='withdrawn' WHERE id=$1 AND $2::int>0", [a.candidate_id, s.consent_months]);
    await db.query("INSERT INTO candidate_history(candidate_id,event) VALUES ($1,$2)", [a.candidate_id, grant ? "consent_granted" : "consent_withdrawn"]);
    if (!grant) {
      await db.query("DELETE FROM talent_pool WHERE candidate_id=$1", [a.candidate_id]);
      const directors = await db.query("SELECT id FROM users WHERE role='hr_director' AND active");
      await notify(db, [a.recruiter_id, ...directors.map((d) => d.id)], { type: "consent", title: `Кандидат отозвал согласие на обработку ПДн: ${a.full_name}`, link: `/candidates/${a.candidate_id}` });
    }
    return { ok: true };
  });
  app.post("/api/portal/:token/language", limit, async (req) => {
    const a = await candidate(req, false), b = parse(z.object({ language: z.enum(["ru", "kk"]) }), req.body);
    await db.query("UPDATE candidates SET language=$2 WHERE id=$1", [a.candidate_id, b.language]);
    return { ok: true };
  });

  // ---------- Тест ----------
  app.post("/api/portal/:token/tests/:id/start", limit, async (req) => {
    const a = await candidate(req);
    const expired = await db.query("SELECT id FROM test_attempts WHERE assignment_id=$1 AND status='started' AND deadline<=now()", [idOf(req)]);
    const result = await db.tx(async (q) => {
      const s = await one(q, "SELECT s.id, t.questions, t.time_limit_min, t.max_attempts FROM test_assignments s JOIN tests t ON t.id=s.test_id WHERE s.id=$1 AND s.application_id=$2 FOR UPDATE OF s", [idOf(req), a.id], "Тест не найден");
      const attempts = await q.query("SELECT * FROM test_attempts WHERE assignment_id=$1 ORDER BY id", [s.id]);
      const active = attempts.find((x) => x.status === "started" && new Date(x.deadline) > new Date());
      if (active) return active;
      if (attempts.length >= s.max_attempts) return null;
      return (await q.query("INSERT INTO test_attempts(assignment_id,questions,deadline) VALUES ($1,$2,now()+make_interval(mins=>$3::int)) RETURNING *", [s.id, J(s.questions), s.time_limit_min]))[0];
    });
    for (const x of expired) await finishAttempt(x.id);
    if (!result) throw new HttpError(409, "Попытки закончились");
    return { id: result.id, deadline: result.deadline, answers: result.answers, questions: result.questions.map(shown) };
  });
  const Answers = z.object({ answers: z.record(z.string(), z.union([z.string().max(10000), z.number().int()])) });
  const save = async (req: FastifyRequest) => {
    const a = await candidate(req), b = parse(Answers, req.body);
    return one(db, `UPDATE test_attempts t SET answers=$3 FROM test_assignments s WHERE t.id=$1 AND s.id=t.assignment_id AND s.application_id=$2 AND t.status='started' AND t.deadline+interval '15 seconds'>now() RETURNING t.id`, [idOf(req), a.id, J(b.answers)], "Время вышло или попытка завершена");
  };
  app.put("/api/portal/:token/attempts/:id", limit, async (req) => { await save(req); return { ok: true }; });
  app.post("/api/portal/:token/attempts/:id/finish", limit, async (req) => { await finishAttempt((await save(req)).id); return { ok: true }; });

  // ---------- AI-собеседование ----------
  app.post("/api/portal/:token/interview", limit, async (req) => {
    const a = await candidate(req), b = parse(z.object({ index: z.number().int().min(0), answer: z.string().trim().min(1, "введите ответ").max(10000) }), req.body);
    const done = await db.tx(async (q) => {
      const i = await one(q, "SELECT * FROM ai_interviews WHERE application_id=$1 FOR UPDATE", [a.id], "Собеседование не назначено");
      if (i.status === "finished" || b.index !== i.answers.length) throw new HttpError(409, "Ответ на этот вопрос уже получен. Обновите страницу");
      const answers = [...i.answers, b.answer], finished = answers.length === i.questions.length;
      await q.query("UPDATE ai_interviews SET answers=$2, status=$3, finished_at=CASE WHEN $4::boolean THEN now() END WHERE id=$1", [i.id, J(answers), finished ? "finished" : "in_progress", finished]);
      if (finished && ["new", "screening", "testing"].includes(a.stage)) await moveStage(q, a.id, "ai_interview", null);
      return finished;
    });
    if (done) {
      await scoreInterview(a.id, null).catch(() => {}); // ответы сохранены, HR может повторить анализ
      await notify(db, [a.recruiter_id], { type: "interview_done", title: `AI-собеседование завершено: ${a.full_name}`, link: `/applications/${a.id}` });
    }
    return { finished: done };
  });

  // ---------- Новый сотрудник ----------
  app.put("/api/portal/:token/items/:id", limit, async (req) => {
    const e = await employee(req), b = parse(z.object({ done: z.boolean() }), req.body);
    if (["passed", "failed"].includes(e.status)) throw new HttpError(409, "Испытательный срок завершён");
    await one(db, "UPDATE onboarding_items SET done_at=CASE WHEN $3::boolean THEN COALESCE(done_at,now()) END WHERE id=$1 AND employee_id=$2 AND kind<>'checkpoint' RETURNING id", [idOf(req), e.id, b.done]);
    return { ok: true };
  });
  app.post("/api/portal/:token/surveys/:id", limit, async (req) => {
    const e = await employee(req);
    await submitSurvey(e.id, idOf(req), "employee", req.body, null);
    return { ok: true };
  });
}
