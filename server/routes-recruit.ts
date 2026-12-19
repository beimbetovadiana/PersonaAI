// Заявки, согласования, вакансии, реестр кандидатов, отклики.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { runAI } from "./ai.ts";
import { screenResume } from "./ai-ops.ts";
import { assertOrg, auth, candidateVisible, getApplication, getCandidate, getVacancy, HR, isHr, scope, STAFF, vacancyVisible, type User } from "./access.ts";
import { audit, db, email, HttpError, idOf, J, notify, one, parse, settings, type Q } from "./core.ts";
import { fetchHhResponses } from "./hh.ts";
import { anonymize, approversFor, checkProfile, CLOSED_STAGES, competenciesOf, createApplication, createVacancy, decideApproval, extractText, MANUAL_STAGES, moveStage, portalLink, saveFile, startApproval } from "./services.ts";
import { Profile, upload } from "./routes-admin.ts";

const date = z.iso.date("ожидается дата ГГГГ-ММ-ДД");
export const normPhone = (p?: string | null) => { const d = (p ?? "").replace(/\D/g, ""); return d ? (d.length === 11 && d[0] === "8" ? `7${d.slice(1)}` : d.length === 10 ? `7${d}` : d) : null; };
export const normEmail = (e?: string | null) => e?.trim().toLowerCase() || null;

/** FR-3.2: совпадение по телефону, email либо по паре ФИО + дата рождения. */
export async function findDuplicates(q: Q, c: { full_name: string; phone: string | null; email: string | null; birth_date: string | null }, excludeId = 0) {
  return q.query(`SELECT id,full_name,phone,email,birth_date,source FROM candidates WHERE merged_into IS NULL AND anonymized_at IS NULL AND id<>$5
    AND (($1::text IS NOT NULL AND phone=$1) OR ($2::text IS NOT NULL AND email=$2) OR ($4::date IS NOT NULL AND birth_date=$4::date AND lower(full_name)=lower($3)))`,
    [c.phone, c.email, c.full_name, c.birth_date, excludeId]);
}
const CandidateBody = z.object({
  full_name: z.string().trim().min(2), phone: z.string().nullish().transform(normPhone), email: z.string().nullish().transform(normEmail).pipe(z.email("некорректный email").nullable()),
  birth_date: date.nullish().transform((v) => v ?? null), source: z.enum(["hh", "career_site", "referral", "internal", "manual"]).default("manual"), resume_text: z.string().default(""),
});

export function recruitRoutes(app: FastifyInstance) {
  // ---------- Заявки на подбор ----------
  app.get("/api/requisitions", auth(...STAFF), async (req) => {
    const rows = await db.query(`SELECT r.*, o.name org_name, p.title position_title, u.full_name author, v.id vacancy_id FROM requisitions r JOIN org_units o ON o.id=r.org_unit_id JOIN positions p ON p.id=r.position_id
      JOIN users u ON u.id=r.created_by LEFT JOIN vacancies v ON v.requisition_id=r.id WHERE ($1::int[] IS NULL OR r.org_unit_id=ANY($1::int[]) OR r.created_by=$2) ORDER BY r.id DESC`, [await scope(db, req.user), req.user.id]);
    const steps = await db.query("SELECT a.*, u.full_name decided_name FROM approvals a LEFT JOIN users u ON u.id=a.decided_by WHERE entity='requisition' AND entity_id=ANY($1::int[]) ORDER BY step", [rows.map((r) => r.id)]);
    return rows.map((r) => ({ ...r, approvals: steps.filter((s) => s.entity_id === r.id) }));
  });
  const Req = z.object({ org_unit_id: z.number().int(), position_id: z.number().int(), headcount: z.number().int().min(1).max(500), justification: z.string().trim().min(3, "укажите обоснование"), requirements: z.string().default(""), desired_date: date.nullish(), submit: z.boolean().default(true) });
  const submit = async (q: Q, u: User, r: any) => {
    const p = await one(q, "SELECT title FROM positions WHERE id=$1", [r.position_id]);
    await q.query("UPDATE requisitions SET status='pending' WHERE id=$1", [r.id]);
    await startApproval(q, "requisition", r.id, (await settings(q)).requisition_route, r.org_unit_id, u.id, p.title);
  };
  app.post("/api/requisitions", auth(...STAFF), async (req) => {
    const b = parse(Req, req.body);
    await assertOrg(db, req.user, b.org_unit_id);
    return db.tx(async (q) => {
      const [r] = await q.query("INSERT INTO requisitions(org_unit_id,position_id,headcount,justification,requirements,desired_date,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *",
        [b.org_unit_id, b.position_id, b.headcount, b.justification, b.requirements, b.desired_date ?? null, req.user.id]);
      await audit(q, req.user.id, "create", "requisition", r.id);
      if (b.submit) await submit(q, req.user, r);
      return r;
    });
  });
  app.put("/api/requisitions/:id", auth(...STAFF), async (req) => {
    const id = idOf(req), b = parse(Req, req.body);
    await assertOrg(db, req.user, b.org_unit_id);
    return db.tx(async (q) => {
      const r = await one(q, "UPDATE requisitions SET org_unit_id=$3,position_id=$4,headcount=$5,justification=$6,requirements=$7,desired_date=$8,status='draft' WHERE id=$1 AND created_by=$2 AND status IN ('draft','rejected') RETURNING *",
        [id, req.user.id, b.org_unit_id, b.position_id, b.headcount, b.justification, b.requirements, b.desired_date ?? null], "Черновик не найден или заявка уже на согласовании");
      if (b.submit) await submit(q, req.user, r);
      return r;
    });
  });

  // ---------- Согласования ----------
  app.get("/api/approvals", auth(...STAFF), async (req) => {
    const rows = await db.query(`SELECT a.*, o.name org_name, u.full_name author,
        COALESCE(p.title, c.full_name||' — '||v.title) title, r.justification, r.headcount, d.reason, d.application_id
      FROM approvals a JOIN org_units o ON o.id=a.org_unit_id JOIN users u ON u.id=a.created_by
      LEFT JOIN requisitions r ON a.entity='requisition' AND r.id=a.entity_id LEFT JOIN positions p ON p.id=r.position_id
      LEFT JOIN decisions d ON a.entity='decision' AND d.id=a.entity_id LEFT JOIN applications x ON x.id=d.application_id LEFT JOIN candidates c ON c.id=x.candidate_id LEFT JOIN vacancies v ON v.id=x.vacancy_id
      WHERE a.status='pending' ORDER BY a.pending_since`);
    const out = [];
    for (const a of rows) if ((await approversFor(db, a)).includes(req.user.id)) out.push(a);
    return out;
  });
  app.post("/api/approvals/:id", auth(...STAFF), async (req) => {
    const b = parse(z.object({ approve: z.boolean(), comment: z.string().default("") }), req.body);
    if (!b.approve && !b.comment.trim()) throw new HttpError(400, "При отклонении укажите причину");
    await db.tx((q) => decideApproval(q, req.user, idOf(req), b.approve, b.comment));
    return { ok: true };
  });

  // ---------- Вакансии ----------
  app.get("/api/vacancies", auth(...STAFF), async (req) =>
    db.query(`SELECT v.id,v.title,v.status,v.headcount,v.published,v.org_unit_id,v.opened_at,v.closed_at,v.close_reason,v.created_at,v.recruiter_id,o.name org_name,u.full_name recruiter_name,
        (SELECT count(*)::int FROM applications a WHERE a.vacancy_id=v.id) applications, (SELECT count(*)::int FROM applications a WHERE a.vacancy_id=v.id AND a.stage='hired') hired
      FROM vacancies v JOIN org_units o ON o.id=v.org_unit_id LEFT JOIN users u ON u.id=v.recruiter_id WHERE ${vacancyVisible(1, 2)} ORDER BY (v.status='closed'), v.id DESC`, [await scope(db, req.user), req.user.id]));
  // Альтернатива D2: HR создаёт вакансию напрямую, без заявки.
  app.post("/api/vacancies", auth(...HR), async (req) => {
    const b = parse(z.object({ position_id: z.number().int(), org_unit_id: z.number().int(), headcount: z.number().int().min(1).default(1), requirements: z.string().default("") }), req.body);
    await assertOrg(db, req.user, b.org_unit_id);
    return db.tx((q) => createVacancy(q, { id: null, ...b }, req.user.id));
  });
  app.get("/api/vacancies/:id", auth(...STAFF), async (req) => {
    const v = await getVacancy(db, req.user, idOf(req));
    const [history, applications, tests] = await Promise.all([
      db.query("SELECT h.*, u.full_name FROM vacancy_history h LEFT JOIN users u ON u.id=h.user_id WHERE vacancy_id=$1 ORDER BY h.id DESC", [v.id]),
      db.query(`SELECT a.id,a.stage,a.stage_since,a.source,a.created_at,a.screening->'score' screening_score,c.id candidate_id,c.full_name,c.consent_status,
        (SELECT t.total::float FROM test_attempts t JOIN test_assignments s ON s.id=t.assignment_id WHERE s.application_id=a.id AND t.status='done' ORDER BY t.id DESC LIMIT 1) test_total
        FROM applications a JOIN candidates c ON c.id=a.candidate_id WHERE a.vacancy_id=$1 ORDER BY a.id DESC`, [v.id]),
      isHr(req.user) ? db.query("SELECT * FROM tests WHERE vacancy_id=$1 ORDER BY id DESC", [v.id]) : [],
    ]);
    return { ...v, history, applications, tests, competencies: await competenciesOf(db, v.profile) };
  });
  app.put("/api/vacancies/:id", auth(...HR), async (req) => {
    const v = await getVacancy(db, req.user, idOf(req));
    const b = parse(z.object({
      title: z.string().trim().min(2), description: z.string(), requirements: z.string(), profile: Profile, pass_score: z.number().int().min(0).max(100), headcount: z.number().int().min(1), recruiter_id: z.number().int().nullable(),
      published: z.boolean(), hh_vacancy_id: z.string().nullable(), interview_questions: z.array(z.object({ competency_id: z.number().int(), text: z.string().min(3) })),
    }), req.body);
    checkProfile(b.profile);
    await db.query("UPDATE vacancies SET title=$2,description=$3,requirements=$4,profile=$5,pass_score=$6,headcount=$7,recruiter_id=$8,published=$9,hh_vacancy_id=$10,interview_questions=$11 WHERE id=$1",
      [v.id, b.title, b.description, b.requirements, J(b.profile), b.pass_score, b.headcount, b.recruiter_id, b.published, b.hh_vacancy_id || null, J(b.interview_questions)]);
    await audit(db, req.user.id, "update", "vacancy", v.id);
    return { ok: true };
  });
  const NEXT: Record<string, string[]> = { draft: ["approved"], pending: [], approved: ["in_progress", "closed"], in_progress: ["paused", "closed"], paused: ["in_progress", "closed"], closed: ["in_progress"] };
  app.post("/api/vacancies/:id/status", auth(...HR), async (req) => {
    const v = await getVacancy(db, req.user, idOf(req));
    const b = parse(z.object({ status: z.enum(["approved", "in_progress", "paused", "closed"]), reason: z.enum(["hired", "cancelled", "frozen"]).optional(), comment: z.string().default("") }), req.body);
    if (!NEXT[v.status].includes(b.status)) throw new HttpError(409, "Такой переход статуса недоступен");
    if (b.status === "closed" && !b.reason) throw new HttpError(400, "Укажите причину закрытия");
    if (b.status === "in_progress" && !v.profile.length) throw new HttpError(409, "Сначала задайте профиль компетенций");
    const opening = b.status === "in_progress" && v.status !== "paused";
    await db.tx(async (q) => {
      await q.query(`UPDATE vacancies SET status=$2, close_reason=$3, closed_at=CASE WHEN $2='closed' THEN now() END, opened_at=CASE WHEN $4::boolean THEN now() ELSE opened_at END,
        times_opened=times_opened+CASE WHEN $4::boolean THEN 1 ELSE 0 END, published=CASE WHEN $2='in_progress' THEN published ELSE false END, recruiter_id=COALESCE(recruiter_id,$5) WHERE id=$1`,
        [v.id, b.status, b.status === "closed" ? b.reason : null, opening, req.user.role === "recruiter" ? req.user.id : null]);
      await q.query("INSERT INTO vacancy_history(vacancy_id,status,comment,user_id) VALUES ($1,$2,$3,$4)", [v.id, b.status, [b.reason && { hired: "Наём", cancelled: "Отмена", frozen: "Заморозка" }[b.reason], b.comment].filter(Boolean).join(". "), req.user.id]);
    });
    return { ok: true };
  });
  app.post("/api/vacancies/:id/import-hh", auth(...HR), async (req) => {
    const v = await getVacancy(db, req.user, idOf(req));
    if (!v.hh_vacancy_id) throw new HttpError(409, "У вакансии не указан идентификатор на HeadHunter");
    let created = 0, known = 0;
    for (const r of await fetchHhResponses(v.hh_vacancy_id)) {
      const c = { ...r, phone: normPhone(r.phone), email: normEmail(r.email) };
      await db.tx(async (q) => {
        const [ext] = await q.query("SELECT COALESCE(merged_into,id) id FROM candidates WHERE external_id=$1", [c.external_id]);
        const found = ext ?? (await findDuplicates(q, c))[0];
        const id = found?.id ?? (await q.query("INSERT INTO candidates(full_name,phone,email,birth_date,source,resume_text,external_id,created_by) VALUES ($1,$2,$3,$4,'hh',$5,$6,$7) RETURNING id", [c.full_name, c.phone, c.email, c.birth_date, c.resume_text, c.external_id, req.user.id]))[0].id;
        (await createApplication(q, id, v.id, "hh", req.user.id)).created ? created++ : known++;
      });
    }
    return { created, known };
  });

  // ---------- Реестр кандидатов ----------
  app.get("/api/candidates", auth(...STAFF), async (req) => {
    const f = parse(z.object({ q: z.string().default(""), source: z.string().default("") }), req.query);
    return db.query(`SELECT c.id,c.full_name,c.phone,c.email,c.source,c.consent_status,c.consent_expires_at,c.created_at,
        (SELECT json_agg(json_build_object('id',a.id,'stage',a.stage,'title',v.title)) FROM applications a JOIN vacancies v ON v.id=a.vacancy_id WHERE a.candidate_id=c.id AND ${vacancyVisible(1, 2)}) applications
      FROM candidates c WHERE c.merged_into IS NULL AND ${candidateVisible(1, 2, 3)} AND ($4='' OR c.full_name ILIKE '%'||$4||'%' OR c.email ILIKE '%'||$4||'%' OR c.phone LIKE '%'||$4||'%' OR c.resume_text ILIKE '%'||$4||'%') AND ($5='' OR c.source=$5)
      ORDER BY c.id DESC LIMIT 300`, [await scope(db, req.user), req.user.id, req.user.role === "recruiter", f.q.trim(), f.source]);
  });
  app.post("/api/candidates", auth(...HR), async (req) => {
    const multipart = req.isMultipart();
    const { fields, file } = multipart ? await upload(req) : { fields: req.body as Record<string, any>, file: undefined };
    const raw = multipart ? Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== "")) : fields;
    const b = parse(CandidateBody.extend({ vacancy_id: z.coerce.number().int().optional(), force: z.coerce.string().optional() }), raw);
    const vacancy = b.vacancy_id ? await getVacancy(db, req.user, b.vacancy_id) : null;
    const dups = await findDuplicates(db, b);
    if (dups.length && b.force !== "true") {
      const visible = [];
      for (const d of dups) try { await getCandidate(db, req.user, d.id); visible.push({ id: d.id, full_name: d.full_name }); } catch { /* вне зоны видимости */ }
      throw Object.assign(new HttpError(409, visible.length ? "Похожий кандидат уже есть в реестре" : "Такой кандидат есть в реестре, но вне вашей зоны. Обратитесь к HR-директору"), { duplicates: visible });
    }
    const text = file ? await extractText(file.name, file.buf) : b.resume_text;
    return db.tx(async (q) => {
      const fileId = file ? await saveFile(q, file, req.user.id) : null;
      const [c] = await q.query("INSERT INTO candidates(full_name,phone,email,birth_date,source,resume_text,resume_file_id,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [b.full_name, b.phone, b.email, b.birth_date, b.source, text, fileId, req.user.id]);
      await q.query("INSERT INTO candidate_history(candidate_id,event,user_id) VALUES ($1,'created',$2)", [c.id, req.user.id]);
      const application = vacancy ? await createApplication(q, c.id, vacancy.id, b.source, req.user.id) : null;
      await audit(q, req.user.id, "create", "candidate", c.id);
      return { id: c.id, application_id: application?.id ?? null };
    });
  });
  app.get("/api/candidates/:id", auth(...STAFF), async (req) => {
    const c = await getCandidate(db, req.user, idOf(req));
    const s = await scope(db, req.user);
    const applications = await db.query(`SELECT a.id,a.stage,a.source,a.created_at,a.stage_since,v.title,v.id vacancy_id,o.name org_name FROM applications a JOIN vacancies v ON v.id=a.vacancy_id JOIN org_units o ON o.id=v.org_unit_id WHERE a.candidate_id=$1 AND ${vacancyVisible(2, 3)} ORDER BY a.id DESC`, [c.id, s, req.user.id]);
    const history = await db.query("SELECT h.id,h.event,h.at,u.full_name FROM candidate_history h LEFT JOIN users u ON u.id=h.user_id WHERE candidate_id=$1 ORDER BY h.id DESC", [c.id]);
    const duplicates = isHr(req.user) ? (await findDuplicates(db, c, c.id)).map((d) => ({ id: d.id, full_name: d.full_name, source: d.source })) : [];
    const [pool] = await db.query("SELECT * FROM talent_pool WHERE candidate_id=$1", [c.id]);
    await audit(db, req.user.id, "view", "candidate", c.id);
    return { ...c, applications, history, duplicates, pool: pool ?? null };
  });
  app.put("/api/candidates/:id", auth(...HR), async (req) => {
    const c = await getCandidate(db, req.user, idOf(req)), b = parse(CandidateBody, req.body);
    if (c.anonymized_at) throw new HttpError(409, "Карточка обезличена");
    await db.query("UPDATE candidates SET full_name=$2,phone=$3,email=$4,birth_date=$5,source=$6,resume_text=$7 WHERE id=$1", [c.id, b.full_name, b.phone, b.email, b.birth_date, b.source, b.resume_text]);
    await db.query("INSERT INTO candidate_history(candidate_id,event,user_id) VALUES ($1,'updated',$2)", [c.id, req.user.id]);
    return { ok: true };
  });
  app.post("/api/candidates/:id/merge", auth(...HR), async (req) => {
    const { duplicate_id } = parse(z.object({ duplicate_id: z.number().int() }), req.body);
    const main = await getCandidate(db, req.user, idOf(req)), dup = await getCandidate(db, req.user, duplicate_id);
    if (main.id === dup.id) throw new HttpError(400, "Нельзя слить карточку саму с собой");
    await db.tx(async (q) => {
      const [clash] = await q.query("SELECT v.title FROM applications a JOIN applications b ON a.vacancy_id=b.vacancy_id JOIN vacancies v ON v.id=a.vacancy_id WHERE a.candidate_id=$1 AND b.candidate_id=$2", [main.id, dup.id]);
      if (clash) throw new HttpError(409, `Обе карточки участвуют в вакансии «${clash.title}». Сначала закройте один из откликов решением HR-директора`);
      await q.query("INSERT INTO candidate_history(candidate_id,event,data,user_id) VALUES ($1,'merged',$2,$3)", [main.id, J({ from: dup }), req.user.id]);
      await q.query("UPDATE applications SET candidate_id=$1 WHERE candidate_id=$2", [main.id, dup.id]);
      await q.query("UPDATE employees SET candidate_id=$1 WHERE candidate_id=$2", [main.id, dup.id]);
      await q.query("DELETE FROM talent_pool WHERE candidate_id=$2 AND EXISTS (SELECT 1 FROM talent_pool WHERE candidate_id=$1)", [main.id, dup.id]);
      await q.query("UPDATE talent_pool SET candidate_id=$1 WHERE candidate_id=$2", [main.id, dup.id]);
      await q.query(`UPDATE candidates SET phone=COALESCE(phone,$2), email=COALESCE(email,$3), birth_date=COALESCE(birth_date,$4), resume_text=CASE WHEN resume_text='' THEN $5 ELSE resume_text END, resume_file_id=COALESCE(resume_file_id,$6) WHERE id=$1`,
        [main.id, dup.phone, dup.email, dup.birth_date, dup.resume_text, dup.resume_file_id]);
      await q.query("UPDATE candidates SET merged_into=$1 WHERE id=$2 OR merged_into=$2", [main.id, dup.id]);
      await audit(q, req.user.id, "merge", "candidate", main.id, { duplicate_id: dup.id });
    });
    return { ok: true };
  });
  app.post("/api/candidates/:id/anonymize", auth("hr_director"), async (req) => {
    const c = await getCandidate(db, req.user, idOf(req));
    if ((await db.query("SELECT 1 FROM employees WHERE candidate_id=$1", [c.id])).length) throw new HttpError(409, "Кандидат стал сотрудником: его данные обрабатываются в рамках трудовых отношений");
    await anonymize(c.id, req.user.id);
    return { ok: true };
  });
  app.post("/api/candidates/:id/applications", auth(...HR), async (req) => {
    const c = await getCandidate(db, req.user, idOf(req)), v = await getVacancy(db, req.user, parse(z.object({ vacancy_id: z.number().int() }), req.body).vacancy_id);
    const a = await db.tx((q) => createApplication(q, c.id, v.id, c.source, req.user.id));
    if (!a.created) throw new HttpError(409, "Кандидат уже участвует в этой вакансии");
    return a;
  });

  // ---------- Отклик ----------
  app.get("/api/applications/:id", auth(...STAFF), async (req) => {
    const a = await getApplication(db, req.user, idOf(req)), u = req.user;
    const [stages, comments, assignments, interview, evaluations, decisions, offer, events] = await Promise.all([
      db.query("SELECT h.*, u.full_name FROM stage_history h LEFT JOIN users u ON u.id=h.user_id WHERE application_id=$1 ORDER BY h.id", [a.id]),
      db.query("SELECT c.*, u.full_name FROM comments c JOIN users u ON u.id=c.user_id WHERE application_id=$1 ORDER BY c.id DESC", [a.id]),
      db.query(`SELECT s.id, s.assigned_at, t.title, t.max_attempts, (SELECT json_agg(x ORDER BY x.id) FROM test_attempts x WHERE x.assignment_id=s.id) attempts FROM test_assignments s JOIN tests t ON t.id=s.test_id WHERE s.application_id=$1 ORDER BY s.id`, [a.id]),
      db.query("SELECT * FROM ai_interviews WHERE application_id=$1", [a.id]),
      db.query("SELECT e.*, u.full_name evaluator FROM evaluations e JOIN users u ON u.id=e.evaluator_id WHERE application_id=$1", [a.id]),
      db.query("SELECT d.*, u.full_name FROM decisions d JOIN users u ON u.id=d.user_id WHERE application_id=$1 ORDER BY d.id DESC", [a.id]),
      db.query("SELECT * FROM offers WHERE application_id=$1", [a.id]),
      db.query("SELECT * FROM calendar_events WHERE application_id=$1 ORDER BY starts_at", [a.id]),
    ]);
    // FR-10.2: чужая оценка скрыта, пока не отправлена своя или не готовы обе.
    const open = evaluations.length === 2 || evaluations.some((e) => e.evaluator_id === u.id);
    const [employee] = await db.query("SELECT id FROM employees WHERE application_id=$1", [a.id]);
    return {
      ...a, stages, comments, tests: assignments, interview: interview[0] ?? null, decisions, offer: offer[0] ?? null, events, employee_id: employee?.id ?? null,
      evaluations: open ? evaluations : evaluations.map((e) => ({ side: e.side, hidden: true, submitted_at: e.submitted_at })),
      competencies: await competenciesOf(db, a.profile), my_side: isHr(u) ? "hr" : "manager",
    };
  });
  app.post("/api/applications/:id/stage", auth(...HR), async (req) => {
    const a = await getApplication(db, req.user, idOf(req));
    const b = parse(z.object({ stage: z.enum(MANUAL_STAGES as [string, ...string[]]), comment: z.string().default("") }), req.body);
    if (["hired", "offer"].includes(a.stage)) throw new HttpError(409, "Отклик на этапе оформления: используйте раздел «Решение и оффер»");
    if (["rejected", "withdrawn"].includes(b.stage) && !b.comment.trim()) throw new HttpError(400, "Укажите причину");
    await db.tx(async (q) => { await moveStage(q, a.id, b.stage, req.user.id, b.comment); await audit(q, req.user.id, "stage", "application", a.id, b); });
    return { ok: true };
  });
  app.post("/api/applications/:id/comments", auth(...STAFF), async (req) => {
    const a = await getApplication(db, req.user, idOf(req)), b = parse(z.object({ text: z.string().trim().min(1) }), req.body);
    await db.query("INSERT INTO comments(application_id,user_id,text) VALUES ($1,$2,$3)", [a.id, req.user.id, b.text]);
    return { ok: true };
  });
  app.post("/api/applications/:id/screen", auth(...HR), async (req) => {
    const a = await getApplication(db, req.user, idOf(req));
    const { result, meta } = await runAI(screenResume, { title: a.vacancy_title, requirements: a.requirements, resume: a.resume_text, competencies: await competenciesOf(db, a.profile) },
      { userId: req.user.id, entity: "application", entityId: a.id, names: [a.full_name], personal: { consent: a.consent_status } });
    await db.tx(async (q) => {
      await q.query("UPDATE applications SET screening=$2 WHERE id=$1", [a.id, J({ ...result, meta })]);
      if (a.stage === "new") await moveStage(q, a.id, "screening", req.user.id, "AI-скрининг резюме");
    });
    return result;
  });
  app.post("/api/applications/:id/portal-link", auth(...HR), async (req) => {
    const a = await getApplication(db, req.user, idOf(req));
    if (CLOSED_STAGES.includes(a.stage)) throw new HttpError(409, "Отклик закрыт");
    const url = await portalLink(db, { application_id: a.id }, 14);
    if (a.email) await email(db, a.email, `Вакансия «${a.vacancy_title}»: следующий шаг`, `Здравствуйте!\n\nЛичная страница кандидата: ${url}\nСсылка действует 14 дней, не передавайте её другим.`);
    await audit(db, req.user.id, "portal_link", "application", a.id);
    return { url };
  });

  // ---------- Карьерный сайт ----------
  app.get("/api/public/vacancies", async () => db.query("SELECT v.id,v.title,v.description,v.requirements,o.name org_name FROM vacancies v JOIN org_units o ON o.id=v.org_unit_id WHERE v.published AND v.status='in_progress' ORDER BY v.id DESC"));
  app.post("/api/public/vacancies/:id/apply", { config: { rateLimit: { max: 10, timeWindow: "10 minutes" } } }, async (req) => {
    const v = await one(db, "SELECT * FROM vacancies WHERE id=$1 AND published AND status='in_progress'", [idOf(req)], "Вакансия закрыта");
    const { fields, file } = await upload(req);
    if (fields.consent !== "true") throw new HttpError(400, "Нужно согласие на обработку персональных данных");
    const b = parse(CandidateBody.omit({ source: true }), Object.fromEntries(Object.entries(fields).filter(([, x]) => x !== "")));
    if (!b.phone && !b.email) throw new HttpError(400, "Укажите телефон или email");
    const text = file ? await extractText(file.name, file.buf) : b.resume_text, s = await settings();
    await db.tx(async (q) => {
      // Неавторизованный отклик не меняет существующую карточку: создаём отдельную, HR сольёт дубликат вручную.
      const fileId = file ? await saveFile(q, file, null) : null;
      const [c] = await q.query(`INSERT INTO candidates(full_name,phone,email,birth_date,source,resume_text,resume_file_id,consent_status,consent_at,consent_expires_at) VALUES ($1,$2,$3,$4,'career_site',$5,$6,'granted',now(),now()+make_interval(months=>$7::int)) RETURNING id`,
        [b.full_name, b.phone, b.email, b.birth_date, text, fileId, s.consent_months]);
      const a = await createApplication(q, c.id, v.id, "career_site", null);
      await notify(q, [v.recruiter_id], { type: "application", title: `Новый отклик: ${b.full_name} — ${v.title}`, link: `/applications/${a.id}` });
    });
    return { ok: true };
  });
}
