// Доменные операции, общие для нескольких маршрутов.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { embed, runAI, chunk } from "./ai.ts";
import { assessRisk, matchPositions, type Chunk, type Comp } from "./ai-ops.ts";
import { ancestors, leadersOf, type User } from "./access.ts";
import { audit, config, db, HttpError, integrate, J, newToken, notify, one, settings, sha, type Q } from "./core.ts";

// ---------- Этапы отклика ----------
export const STAGES = ["new", "screening", "testing", "ai_interview", "interview", "decision", "offer", "hired"] as const;
export const CLOSED_STAGES = ["hired", "rejected", "reserve", "withdrawn"];
export const MANUAL_STAGES = ["screening", "testing", "ai_interview", "interview", "rejected", "reserve", "withdrawn"];

export async function moveStage(q: Q, appId: number, stage: string, userId: number | null, comment?: string) {
  const app = await one(q, "SELECT id, stage FROM applications WHERE id=$1 FOR UPDATE", [appId]);
  if (app.stage === stage) return;
  await q.query("UPDATE stage_history SET left_at=now() WHERE application_id=$1 AND left_at IS NULL", [appId]);
  await q.query("INSERT INTO stage_history(application_id,stage,user_id,comment) VALUES ($1,$2,$3,$4)", [appId, stage, userId, comment ?? null]);
  await q.query("UPDATE applications SET stage=$2, stage_since=now() WHERE id=$1", [appId, stage]);
}
export async function createApplication(q: Q, candidateId: number, vacancyId: number, source: string, userId: number | null) {
  const [dup] = await q.query("SELECT id FROM applications WHERE candidate_id=$1 AND vacancy_id=$2", [candidateId, vacancyId]);
  if (dup) return { id: dup.id as number, created: false };
  const [a] = await q.query("INSERT INTO applications(candidate_id,vacancy_id,source) VALUES ($1,$2,$3) RETURNING id", [candidateId, vacancyId, source]);
  await q.query("INSERT INTO stage_history(application_id,stage,user_id) VALUES ($1,'new',$2)", [a.id, userId]);
  return { id: a.id as number, created: true };
}

// ---------- Согласования ----------
const ROLE_SETS: Record<string, string[]> = { hr: ["hr_director", "recruiter"], hr_director: ["hr_director"], senior_manager: ["senior_manager"], manager: ["manager", "senior_manager"] };
/** Кто может согласовать шаг: нужная роль, узел заявки в зоне пользователя, не автор. */
export async function approversFor(q: Q, a: { role: string; org_unit_id: number; created_by: number }): Promise<number[]> {
  const up = await ancestors(q, a.org_unit_id);
  const rows = await q.query("SELECT id FROM users WHERE active AND id<>$1 AND role = ANY($2::text[]) AND (role='hr_director' OR org_unit_id = ANY($3::int[]))", [a.created_by, ROLE_SETS[a.role] ?? [], up]);
  return rows.map((r) => r.id);
}
export async function startApproval(q: Q, entity: "requisition" | "decision", entityId: number, route: string[], orgId: number, createdBy: number, title: string) {
  await q.query("DELETE FROM approvals WHERE entity=$1 AND entity_id=$2", [entity, entityId]);
  for (const [i, role] of route.entries())
    await q.query("INSERT INTO approvals(entity,entity_id,step,role,org_unit_id,created_by) VALUES ($1,$2,$3,$4,$5,$6)", [entity, entityId, i + 1, role, orgId, createdBy]);
  const next = await activateNext(q, entity, entityId, title);
  const [any] = await q.query("SELECT 1 x FROM approvals WHERE entity=$1 AND entity_id=$2 AND status='pending'", [entity, entityId]);
  if (next === "done" && !any) throw new HttpError(409, "Не найден ни один согласующий. Проверьте маршрут и роли пользователей");
}
async function activateNext(q: Q, entity: string, entityId: number, title: string): Promise<"pending" | "done"> {
  const steps = await q.query("SELECT * FROM approvals WHERE entity=$1 AND entity_id=$2 AND status='waiting' ORDER BY step", [entity, entityId]);
  for (const s of steps) {
    const who = await approversFor(q, s);
    if (!who.length) { await q.query("UPDATE approvals SET status='skipped', comment='Нет пользователя с подходящей ролью', decided_at=now() WHERE id=$1", [s.id]); continue; }
    await q.query("UPDATE approvals SET status='pending', pending_since=now() WHERE id=$1", [s.id]);
    await notify(q, who, { type: "approval", title: `Ожидает согласования: ${title}`, link: "/approvals" });
    return "pending";
  }
  return "done";
}
export async function decideApproval(q: Q, user: User, id: number, approve: boolean, comment: string) {
  const a = await one(q, "SELECT * FROM approvals WHERE id=$1 FOR UPDATE", [id]);
  if (a.status !== "pending") throw new HttpError(409, "Этот шаг уже обработан");
  if (!(await approversFor(q, a)).includes(user.id)) throw new HttpError(403, "Вы не можете согласовать этот шаг");
  await q.query("UPDATE approvals SET status=$2, comment=$3, decided_by=$4, decided_at=now() WHERE id=$1", [id, approve ? "approved" : "rejected", comment, user.id]);
  await audit(q, user.id, approve ? "approve" : "reject", a.entity, a.entity_id, { step: a.step, comment });
  const title = a.entity === "requisition"
    ? (await one(q, "SELECT p.title FROM requisitions r JOIN positions p ON p.id=r.position_id WHERE r.id=$1", [a.entity_id])).title
    : (await one(q, "SELECT c.full_name||' — '||v.title title FROM decisions d JOIN applications x ON x.id=d.application_id JOIN candidates c ON c.id=x.candidate_id JOIN vacancies v ON v.id=x.vacancy_id WHERE d.id=$1", [a.entity_id])).title;
  if (approve && (await activateNext(q, a.entity, a.entity_id, title)) === "pending") return;
  if (a.entity === "requisition") await finishRequisition(q, a, approve, user, title); else await finishDecision(q, a, approve, user, title);
}
async function finishRequisition(q: Q, a: any, ok: boolean, user: User, title: string) {
  const r = await one(q, "UPDATE requisitions SET status=$2, approved_at=CASE WHEN $2='approved' THEN now() END WHERE id=$1 RETURNING *", [a.entity_id, ok ? "approved" : "rejected"]);
  await notify(q, [r.created_by], { type: "requisition", title: `Заявка «${title}» ${ok ? "утверждена" : "отклонена"}`, link: "/requisitions" });
  if (ok) await createVacancy(q, r, user.id);
}
export async function createVacancy(q: Q, r: { id: number | null; position_id: number; org_unit_id: number; requirements: string; headcount: number }, userId: number) {
  const p = await one(q, "SELECT * FROM positions WHERE id=$1", [r.position_id]);
  const [jd] = await q.query("SELECT analysis, content FROM job_descriptions WHERE position_id=$1 AND status='approved' ORDER BY id DESC LIMIT 1", [p.id]);
  const requirements = [r.requirements, ...(jd?.analysis?.requirements ?? [])].filter(Boolean).join("\n");
  const [v] = await q.query(`INSERT INTO vacancies(requisition_id,position_id,org_unit_id,title,description,requirements,profile,interview_questions,headcount,recruiter_id,approved_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now()) RETURNING *`,
    [r.id, p.id, r.org_unit_id, p.title, (jd?.analysis?.duties ?? []).join("\n"), requirements, J(p.profile), J(jd?.analysis?.questions ?? []), r.headcount,
      (await q.query("SELECT id FROM users WHERE id=$1 AND role='recruiter'", [userId]))[0]?.id ?? null]);
  await q.query("INSERT INTO vacancy_history(vacancy_id,status,user_id,comment) VALUES ($1,'approved',$2,'Создана из утверждённой заявки')", [v.id, userId]);
  return v;
}
async function finishDecision(q: Q, a: any, ok: boolean, user: User, title: string) {
  const d = await one(q, "UPDATE decisions SET status=$2 WHERE id=$1 RETURNING *", [a.entity_id, ok ? "approved" : "rejected"]);
  await notify(q, [d.user_id], { type: "decision", title: `Решение о найме ${ok ? "согласовано" : "отклонено"}: ${title}`, link: `/applications/${d.application_id}` });
  if (!ok) return;
  const s = await settings(q);
  await q.query("INSERT INTO offers(application_id,checklist) VALUES ($1,$2) ON CONFLICT (application_id) DO UPDATE SET status='draft', sent_at=NULL, decided_at=NULL", [d.application_id, J(s.hire_checklist.map((t) => ({ title: t, done: false })))]);
  await moveStage(q, d.application_id, "offer", user.id, "Решение о найме согласовано");
}

// ---------- Компетенции ----------
export async function competenciesOf(q: Q, profile: { competency_id: number; weight: number }[]): Promise<Comp[]> {
  if (!profile.length) return [];
  const rows = await q.query("SELECT id,name,description,indicators FROM competencies WHERE id = ANY($1::int[])", [profile.map((p) => p.competency_id)]);
  return profile.flatMap((p) => { const c = rows.find((r) => r.id === p.competency_id); return c ? [{ ...c, weight: p.weight }] : []; });
}
export function checkProfile(profile: { competency_id: number; weight: number }[]) {
  if (new Set(profile.map((p) => p.competency_id)).size !== profile.length) throw new HttpError(400, "Компетенции в профиле повторяются");
  const sum = profile.reduce((s, p) => s + p.weight, 0);
  if (profile.length && Math.round(sum) !== 100) throw new HttpError(400, `Сумма весов должна быть 100, сейчас ${sum}`);
}

// ---------- База знаний ----------
/** Документ доступен, если он общий или принадлежит узлу на пути к подразделению. HR видит документы с пометкой «только HR». */
export async function searchKnowledge(q: Q, text: string, orgId: number | null, hrOnly: boolean, limit = 6): Promise<(Chunk & { document_id: number; score: number })[]> {
  const path = orgId ? await ancestors(q, orgId) : null;
  const rows = await q.query(`SELECT d.id document_id, d.title document, c.text, 1-(c.embedding <=> $1::vector) score FROM doc_chunks c JOIN documents d ON d.id=c.document_id
    WHERE (d.org_unit_id IS NULL OR $2::int[] IS NULL OR d.org_unit_id = ANY($2::int[])) AND ($3::boolean OR NOT d.hr_only) ORDER BY c.embedding <=> $1::vector LIMIT $4`, [embed(text), path, hrOnly, limit]);
  return rows.filter((r) => r.score > 0.05);
}
export async function indexDocument(q: Q, id: number, content: string) {
  await q.query("DELETE FROM doc_chunks WHERE document_id=$1", [id]);
  for (const [i, t] of chunk(content).entries()) await q.query("INSERT INTO doc_chunks(document_id,idx,text,embedding) VALUES ($1,$2,$3,$4::vector)", [id, i, t, embed(t)]);
}

// ---------- Файлы: шифруются AES-256-GCM ----------
let key: Buffer | undefined;
function fileKey(): Buffer {
  if (key) return key;
  if (process.env.FILE_KEY) {
    key = Buffer.from(process.env.FILE_KEY, "hex");
    if (key.length !== 32) throw new Error("FILE_KEY должен содержать 64 шестнадцатеричных символа");
    return key;
  }
  const p = path.join(config.dataDir, "file.key");
  mkdirSync(config.dataDir, { recursive: true });
  if (!existsSync(p)) writeFileSync(p, randomBytes(32).toString("hex"), { flag: "wx" });
  return (key = Buffer.from(readFileSync(p, "utf8"), "hex"));
}
export async function saveFile(q: Q, f: { name: string; mime: string; buf: Buffer }, userId: number | null): Promise<number> {
  const storage = `${newToken()}.bin`, iv = randomBytes(12), c = createCipheriv("aes-256-gcm", fileKey(), iv);
  const enc = Buffer.concat([c.update(f.buf), c.final()]);
  mkdirSync(path.join(config.dataDir, "files"), { recursive: true });
  writeFileSync(path.join(config.dataDir, "files", storage), Buffer.concat([iv, c.getAuthTag(), enc]));
  return (await q.query("INSERT INTO files(name,mime,size,storage_key,created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id", [f.name, f.mime, f.buf.length, storage, userId]))[0].id;
}
export function readStored(storage: string): Buffer {
  const b = readFileSync(path.join(config.dataDir, "files", storage));
  const d = createDecipheriv("aes-256-gcm", fileKey(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}
/** UTF-8, UTF-16 с BOM или Windows-1251: старый Блокнот сохраняет в двух последних. */
function decodeText(buf: Buffer): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder("utf-16le").decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder("utf-16be").decode(buf);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { return new TextDecoder("windows-1251").decode(buf); }
}
export async function extractText(name: string, buf: Buffer): Promise<string> {
  const ext = path.extname(name).toLowerCase();
  let text: string;
  try {
    if (ext === ".docx") { const m = await import("mammoth"); text = (await (m.default ?? m).extractRawText({ buffer: buf })).value; }
    else if (ext === ".pdf") { const { extractText: ex, getDocumentProxy } = await import("unpdf"); text = (await ex(await getDocumentProxy(new Uint8Array(buf)), { mergePages: true })).text; }
    else if (ext === ".txt" || ext === ".md") text = decodeText(buf);
    else throw new HttpError(415, "Поддерживаются файлы DOCX, PDF, TXT и MD");
  } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(422, "Не удалось прочитать файл: он повреждён или защищён"); }
  if (!text.trim()) throw new HttpError(422, "В файле нет текста. Возможно, это скан без распознавания");
  return text.replace(/\u0000/g, "").trim();
}

// ---------- Ссылки портала ----------
export async function portalLink(q: Q, ref: { application_id?: number; employee_id?: number }, days: number) {
  const token = newToken();
  await q.query("INSERT INTO portal_tokens(token_hash,application_id,employee_id,expires_at) VALUES ($1,$2,$3,now()+make_interval(days=>$4::int))", [sha(token), ref.application_id ?? null, ref.employee_id ?? null, days]);
  return `${config.publicUrl}/portal/${token}`;
}

// ---------- Персональные данные ----------
/** Необратимое обезличивание: аналитика сохраняется, личные данные и содержимое ответов удаляются. */
export async function anonymize(candidateId: number, userId: number) {
  const files = await db.tx(async (q) => {
    const ids = [candidateId, ...(await q.query("SELECT id FROM candidates WHERE merged_into=$1", [candidateId])).map((r) => r.id)];
    const files = await q.query("SELECT f.id, f.storage_key FROM files f JOIN candidates c ON c.resume_file_id=f.id WHERE c.id = ANY($1::int[])", [ids]);
    const apps = (await q.query("SELECT id FROM applications WHERE candidate_id = ANY($1::int[])", [ids])).map((r) => r.id);
    await q.query(`UPDATE candidates SET full_name='Обезличен #'||id, phone=NULL, email=NULL, birth_date=NULL, resume_text='', resume_file_id=NULL, external_id=NULL,
      consent_status='withdrawn', anonymized_at=now() WHERE id = ANY($1::int[])`, [ids]);
    await q.query("DELETE FROM files WHERE id = ANY($1::int[])", [files.map((f) => f.id)]);
    await q.query("DELETE FROM talent_pool WHERE candidate_id = ANY($1::int[])", [ids]);
    await q.query("DELETE FROM candidate_history WHERE candidate_id = ANY($1::int[])", [ids]);
    await q.query("DELETE FROM portal_tokens WHERE application_id = ANY($1::int[])", [apps]);
    await q.query("DELETE FROM comments WHERE application_id = ANY($1::int[])", [apps]);
    await q.query("UPDATE applications SET screening=NULL, report=NULL, pool_suggestion=NULL WHERE id = ANY($1::int[])", [apps]);
    await q.query("UPDATE ai_interviews SET answers='[]', result=NULL WHERE application_id = ANY($1::int[])", [apps]);
    await q.query("UPDATE test_attempts SET answers='{}', grades='{}' WHERE assignment_id IN (SELECT id FROM test_assignments WHERE application_id = ANY($1::int[]))", [apps]);
    await q.query("UPDATE evaluations SET comment='' WHERE application_id = ANY($1::int[])", [apps]);
    await q.query("UPDATE ai_log SET input='[удалено]', output=NULL WHERE (entity='application' AND entity_id = ANY($1::int[])) OR (entity='candidate' AND entity_id = ANY($2::int[]))", [apps, ids]);
    await q.query("UPDATE notifications SET title='Запись обезличена' WHERE link = ANY($1::text[])", [[...apps.map((a) => `/applications/${a}`), ...ids.map((i) => `/candidates/${i}`)]]);
    await audit(q, userId, "anonymize", "candidate", candidateId);
    return files;
  });
  for (const f of files) await rm(path.join(config.dataDir, "files", f.storage_key), { force: true });
}

// ---------- Подбор по компетенциям ----------
/** Средние оценки компетенций кандидата по всем его интервью (шкала 1–5). */
export async function candidateScores(q: Q, candidateId: number) {
  const rows = await q.query(`SELECT (s->>'competency_id')::int competency_id, c.name, avg((s->>'score')::numeric)::float score FROM evaluations e JOIN applications a ON a.id=e.application_id,
    jsonb_array_elements(e.scores) s JOIN competencies c ON c.id=(s->>'competency_id')::int WHERE a.candidate_id=$1 GROUP BY 1,2`, [candidateId]);
  return rows as { competency_id: number; name: string; score: number }[];
}
export async function suggestPool(candidateId: number, excludePosition: number, ctx: { userId: number; applicationId: number; name: string; consent: string }) {
  const scores = await candidateScores(db, candidateId);
  const positions = await db.query("SELECT id,title,profile FROM positions WHERE id<>$1 AND jsonb_array_length(profile)>0", [excludePosition]);
  if (!scores.length || !positions.length) return { matches: [], meta: null };
  const { result, meta } = await runAI(matchPositions, { scores, positions: positions as any }, { userId: ctx.userId, entity: "application", entityId: ctx.applicationId, names: [ctx.name], personal: { consent: ctx.consent } });
  return { matches: result.matches.flatMap((m) => { const p = positions.find((x) => x.id === m.position_id); return p ? [{ ...m, title: p.title as string }] : []; }), meta };
}

// ---------- Адаптация ----------
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export async function startOnboarding(q: Q, applicationId: number, startDate: string, mentorId: number | null, userId: number) {
  const a = await one(q, "SELECT a.*, c.full_name, c.email, v.org_unit_id, v.position_id, v.recruiter_id FROM applications a JOIN candidates c ON c.id=a.candidate_id JOIN vacancies v ON v.id=a.vacancy_id WHERE a.id=$1", [applicationId]);
  const manager = (await leadersOf(q, a.org_unit_id))[0] ?? null;
  const [e] = await q.query(`INSERT INTO employees(candidate_id,application_id,full_name,email,org_unit_id,position_id,manager_id,mentor_id,recruiter_id,start_date,probation_end)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`, [a.candidate_id, a.id, a.full_name, a.email, a.org_unit_id, a.position_id, manager, mentorId, a.recruiter_id ?? userId, startDate, addDays(startDate, 90)]);
  const [tpl] = await q.query(`SELECT * FROM onboarding_templates WHERE (position_id=$1 OR position_id IS NULL) AND (org_unit_id IS NULL OR org_unit_id = ANY($2::int[]))
    ORDER BY (position_id IS NOT NULL) DESC, (org_unit_id IS NOT NULL) DESC, id LIMIT 1`, [a.position_id, await ancestors(q, a.org_unit_id)]);
  const items: { kind: string; title: string; day: number }[] = [...(tpl?.items ?? []), ...[30, 60, 90].map((d) => ({ kind: "checkpoint", title: `Контрольная точка: ${d} дней`, day: d }))];
  for (const i of items) await q.query("INSERT INTO onboarding_items(employee_id,kind,title,due_date) VALUES ($1,$2,$3,$4)", [e.id, i.kind, i.title, addDays(startDate, i.day)]);
  for (const day of [14, 30, 60, 85]) for (const who of ["employee", "manager"]) await q.query("INSERT INTO surveys(employee_id,day,respondent,due_date) VALUES ($1,$2,$3,$4)", [e.id, day, who, addDays(startDate, day)]);
  await integrate(q, "hris", `Новый сотрудник: ${e.full_name}`, { employee_id: e.id, full_name: e.full_name, org_unit_id: e.org_unit_id, position_id: e.position_id, start_date: e.start_date });
  const trainings = items.filter((i) => i.kind === "training").map((i) => i.title);
  if (trainings.length) await integrate(q, "lms", `Назначить обучение: ${e.full_name}`, { employee_id: e.id, trainings });
  await notify(q, [manager, mentorId, a.recruiter_id], { type: "onboarding", title: `Начинается адаптация: ${e.full_name}`, link: `/onboarding/${e.id}` });
  return e;
}
export async function refreshRisk(employeeId: number, userId: number | null) {
  const e = await one(db, "SELECT e.*, c.consent_status FROM employees e LEFT JOIN candidates c ON c.id=e.candidate_id WHERE e.id=$1", [employeeId]);
  const surveys = await db.query("SELECT * FROM surveys WHERE employee_id=$1 ORDER BY day", [employeeId]);
  const overdue = await db.query("SELECT title FROM onboarding_items WHERE employee_id=$1 AND done_at IS NULL AND due_date<current_date", [employeeId]);
  const { result, meta } = await runAI(assessRisk, {
    surveys: surveys.filter((s) => s.answers).map((s) => ({ day: s.day, respondent: s.respondent, answers: s.answers, comment: s.comment ?? "" })),
    overdue: overdue.map((o) => o.title), missed: surveys.filter((s) => !s.answers && s.due_date < new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10)).map((s) => `день ${s.day}, ${s.respondent === "employee" ? "сотрудник" : "руководитель"}`),
  }, { userId, entity: "employee", entityId: employeeId, names: [e.full_name], personal: { consent: e.consent_status ?? "none" } });
  await db.query("UPDATE employees SET risk=$2 WHERE id=$1", [employeeId, J({ ...result, meta })]);
  if (result.level !== "low" && e.risk?.level !== result.level) {
    const directors = result.level === "high" ? (await db.query("SELECT id FROM users WHERE role='hr_director' AND active")).map((r) => r.id) : [];
    await notify(db, [e.recruiter_id, ...directors], { type: "risk", title: `${result.level === "high" ? "Высокий" : "Средний"} риск адаптации: ${e.full_name}`, link: `/onboarding/${e.id}` });
  }
  return result;
}
