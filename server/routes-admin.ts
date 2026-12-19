// Вход, оргструктура, пользователи, компетенции, должности, инструкции, база знаний, настройки, журналы.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { aiStatus, runAI } from "./ai.ts";
import { analyzeJd, generateJd, JdAnalysis } from "./ai-ops.ts";
import { ancestors, auth, HR, isHr, loadUser, scope, STAFF, subtree } from "./access.ts";
import { audit, checkPassword, config, db, DEFAULT_SETTINGS, hashPassword, HttpError, idOf, J, newToken, one, parse, settings, sha } from "./core.ts";
import { checkProfile, extractText, indexDocument, readStored, saveFile, searchKnowledge } from "./services.ts";

export const Profile = z.array(z.object({ competency_id: z.number().int(), weight: z.number().positive().max(100) }));
const DUMMY = hashPassword("dummy");

/** Читает multipart: один файл (до 15 МБ) и текстовые поля. */
export async function upload(req: FastifyRequest) {
  const fields: Record<string, string> = {};
  let file: { name: string; mime: string; buf: Buffer } | undefined;
  for await (const p of req.parts()) {
    if (p.type === "file") file = { name: p.filename, mime: p.mimetype, buf: await p.toBuffer() };
    else fields[p.fieldname] = String(p.value);
  }
  return { fields, file };
}

export function adminRoutes(app: FastifyInstance) {
  // ---------- Вход ----------
  app.post("/api/login", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const b = parse(z.object({ email: z.string(), password: z.string() }), req.body);
    const [u] = await db.query("SELECT * FROM users WHERE lower(email)=lower($1) AND active", [b.email.trim()]);
    if (!checkPassword(b.password, u?.password_hash ?? DUMMY) || !u) throw new HttpError(401, "Неверный логин или пароль");
    const token = newToken();
    await db.query("DELETE FROM sessions WHERE expires_at<now()");
    await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '12 hours')", [sha(token), u.id]);
    await audit(db, u.id, "login", "user", u.id);
    reply.setCookie("sid", token, { httpOnly: true, sameSite: "lax", secure: config.secureCookie, path: "/", maxAge: 43200 });
    return { ok: true };
  });
  app.post("/api/logout", async (req, reply) => {
    if (req.cookies.sid) await db.query("DELETE FROM sessions WHERE token_hash=$1", [sha(req.cookies.sid)]);
    reply.clearCookie("sid", { path: "/" });
    return { ok: true };
  });
  app.get("/api/me", async (req) => {
    const u = await loadUser(req);
    if (!u) return { user: null };
    const [{ n }] = await db.query("SELECT count(*)::int n FROM notifications WHERE user_id=$1 AND read_at IS NULL", [u.id]);
    return { user: u, unread: n, ai: await aiStatus() };
  });
  app.post("/api/me/password", auth(), async (req) => {
    const b = parse(z.object({ current: z.string(), next: z.string().min(10, "не короче 10 символов") }), req.body);
    const u = await one(db, "SELECT password_hash FROM users WHERE id=$1", [req.user.id]);
    if (!checkPassword(b.current, u.password_hash)) throw new HttpError(400, "Текущий пароль неверен");
    await db.query("UPDATE users SET password_hash=$2 WHERE id=$1", [req.user.id, hashPassword(b.next)]);
    await db.query("DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2", [req.user.id, sha(req.cookies.sid!)]);
    return { ok: true };
  });

  // ---------- Оргструктура ----------
  app.get("/api/org-units", auth(), async () => db.query("SELECT * FROM org_units ORDER BY id"));
  const Org = z.object({ name: z.string().trim().min(1), type: z.enum(["hq", "branch", "region", "department"]), parent_id: z.number().int().nullable() });
  app.post("/api/org-units", auth("admin", "hr_director"), async (req) => {
    const b = parse(Org, req.body);
    const [r] = await db.query("INSERT INTO org_units(name,type,parent_id) VALUES ($1,$2,$3) RETURNING *", [b.name, b.type, b.parent_id]);
    await audit(db, req.user.id, "create", "org_unit", r.id, b);
    return r;
  });
  app.put("/api/org-units/:id", auth("admin", "hr_director"), async (req) => {
    const id = idOf(req), b = parse(Org, req.body);
    if (b.parent_id && (await subtree(db, id)).includes(b.parent_id)) throw new HttpError(400, "Нельзя подчинить узел самому себе или своему подразделению");
    const r = await one(db, "UPDATE org_units SET name=$2,type=$3,parent_id=$4 WHERE id=$1 RETURNING *", [id, b.name, b.type, b.parent_id]);
    await audit(db, req.user.id, "update", "org_unit", id, b);
    return r;
  });

  // ---------- Пользователи ----------
  app.get("/api/users", auth("admin", "hr_director"), async () => db.query("SELECT u.id,u.email,u.full_name,u.role,u.org_unit_id,u.active,o.name org_name FROM users u JOIN org_units o ON o.id=u.org_unit_id ORDER BY u.id"));
  app.get("/api/users/options", auth(...STAFF), async () => db.query("SELECT id,full_name,role,org_unit_id FROM users WHERE active AND role<>'admin' ORDER BY full_name"));
  const UserBody = z.object({ email: z.email("некорректный адрес"), full_name: z.string().trim().min(2), role: z.enum(["hr_director", "recruiter", "manager", "senior_manager", "mentor", "admin"]), org_unit_id: z.number().int(), active: z.boolean().default(true), password: z.string().min(10, "не короче 10 символов").optional() });
  app.post("/api/users", auth("admin"), async (req) => {
    const b = parse(UserBody, req.body);
    if (!b.password) throw new HttpError(400, "Укажите временный пароль");
    const [r] = await db.query("INSERT INTO users(email,full_name,role,org_unit_id,password_hash) VALUES (lower($1),$2,$3,$4,$5) RETURNING id", [b.email, b.full_name, b.role, b.org_unit_id, hashPassword(b.password)]);
    await audit(db, req.user.id, "create", "user", r.id, { role: b.role, org_unit_id: b.org_unit_id });
    return r;
  });
  app.put("/api/users/:id", auth("admin"), async (req) => {
    const id = idOf(req), b = parse(UserBody, req.body);
    if (id === req.user.id && (!b.active || b.role !== "admin")) throw new HttpError(400, "Нельзя отключить себя или снять с себя роль администратора");
    await one(db, "UPDATE users SET email=lower($2),full_name=$3,role=$4,org_unit_id=$5,active=$6,password_hash=COALESCE($7,password_hash) WHERE id=$1 RETURNING id", [id, b.email, b.full_name, b.role, b.org_unit_id, b.active, b.password ? hashPassword(b.password) : null]);
    if (!b.active || b.password) await db.query("DELETE FROM sessions WHERE user_id=$1", [id]);
    await audit(db, req.user.id, "update", "user", id, { role: b.role, org_unit_id: b.org_unit_id, active: b.active });
    return { ok: true };
  });

  // ---------- Компетенции: каждая правка создаёт версию ----------
  app.get("/api/competencies", auth(), async () => db.query("SELECT * FROM competencies ORDER BY id"));
  const Comp = z.object({ name: z.string().trim().min(2), description: z.string(), indicators: z.array(z.string()), scale: z.array(z.string()), active: z.boolean().default(true) });
  app.post("/api/competencies", auth("admin", ...HR), async (req) => {
    const b = parse(Comp, req.body);
    return db.tx(async (q) => {
      const [c] = await q.query("INSERT INTO competencies(name,description,indicators,scale) VALUES ($1,$2,$3,$4) RETURNING *", [b.name, b.description, J(b.indicators), J(b.scale)]);
      await q.query("INSERT INTO competency_versions VALUES ($1,1,$2,$3)", [c.id, J(b), req.user.id]);
      return c;
    });
  });
  app.put("/api/competencies/:id", auth("admin", ...HR), async (req) => {
    const id = idOf(req), b = parse(Comp, req.body);
    return db.tx(async (q) => {
      const c = await one(q, "UPDATE competencies SET name=$2,description=$3,indicators=$4,scale=$5,active=$6,version=version+1 WHERE id=$1 RETURNING *", [id, b.name, b.description, J(b.indicators), J(b.scale), b.active]);
      await q.query("INSERT INTO competency_versions VALUES ($1,$2,$3,$4)", [id, c.version, J(b), req.user.id]);
      return c;
    });
  });
  app.get("/api/competencies/:id/versions", auth("admin", ...HR), async (req) =>
    db.query("SELECT v.version,v.data,v.changed_at,u.full_name FROM competency_versions v LEFT JOIN users u ON u.id=v.changed_by WHERE competency_id=$1 ORDER BY version DESC", [idOf(req)]));

  // ---------- Должности и инструкции ----------
  app.get("/api/positions", auth(), async () => db.query(`SELECT p.*, o.name org_name, (SELECT count(*)::int FROM vacancies v WHERE v.position_id=p.id) vacancies FROM positions p LEFT JOIN org_units o ON o.id=p.org_unit_id ORDER BY p.title`));
  const Pos = z.object({ title: z.string().trim().min(2), org_unit_id: z.number().int().nullable(), profile: Profile });
  app.post("/api/positions", auth("admin", ...HR), async (req) => {
    const b = parse(Pos, req.body); checkProfile(b.profile);
    const [p] = await db.query("INSERT INTO positions(title,org_unit_id,profile) VALUES ($1,$2,$3) RETURNING *", [b.title, b.org_unit_id, J(b.profile)]);
    await audit(db, req.user.id, "create", "position", p.id, b);
    return p;
  });
  app.put("/api/positions/:id", auth("admin", ...HR), async (req) => {
    const id = idOf(req), b = parse(Pos, req.body); checkProfile(b.profile);
    const p = await one(db, "UPDATE positions SET title=$2,org_unit_id=$3,profile=$4 WHERE id=$1 RETURNING *", [id, b.title, b.org_unit_id, J(b.profile)]);
    await audit(db, req.user.id, "update", "position", id, b);
    return p;
  });
  app.get("/api/job-descriptions", auth(...HR), async () => db.query("SELECT j.*, p.title position_title FROM job_descriptions j JOIN positions p ON p.id=j.position_id ORDER BY j.id DESC"));
  const library = () => db.query("SELECT id,name,description,indicators FROM competencies WHERE active ORDER BY id");
  app.post("/api/job-descriptions/upload", auth(...HR), async (req) => {
    const { fields, file } = await upload(req);
    if (!file) throw new HttpError(400, "Приложите файл");
    const pos = await one(db, "SELECT * FROM positions WHERE id=$1", [Number(fields.position_id) || 0], "Выберите должность");
    const text = await extractText(file.name, file.buf);
    const { result, meta } = await runAI(analyzeJd, { title: pos.title, text, competencies: await library() as any }, { userId: req.user.id, entity: "position", entityId: pos.id });
    const fileId = await saveFile(db, file, req.user.id);
    const [j] = await db.query("INSERT INTO job_descriptions(position_id,title,kind,content,analysis,file_id,created_by) VALUES ($1,$2,'uploaded',$3,$4,$5,$6) RETURNING *", [pos.id, file.name, text, J({ ...result, meta }), fileId, req.user.id]);
    return j;
  });
  app.post("/api/job-descriptions/generate", auth(...HR), async (req) => {
    const b = parse(z.object({ position_id: z.number().int(), duties: z.string().trim().min(10, "опишите основные обязанности") }), req.body);
    const pos = await one(db, "SELECT * FROM positions WHERE id=$1", [b.position_id]);
    const comps = await library() as any;
    const context = await searchKnowledge(db, `должностная инструкция шаблон ${pos.title} ${b.duties}`, pos.org_unit_id, true, 4);
    const ctx = { userId: req.user.id, entity: "position", entityId: pos.id };
    const gen = await runAI(generateJd, { title: pos.title, duties: b.duties, competencies: comps, context }, ctx);
    const an = await runAI(analyzeJd, { title: pos.title, text: gen.result.content, competencies: comps }, ctx);
    const [j] = await db.query("INSERT INTO job_descriptions(position_id,title,kind,content,analysis,created_by) VALUES ($1,$2,'generated',$3,$4,$5) RETURNING *",
      [pos.id, `Проект: ${pos.title}`, gen.result.content, J({ ...an.result, profile: gen.result.profile, meta: gen.meta, sources: [...new Set(context.map((c) => c.document))] }), req.user.id]);
    return j;
  });
  app.put("/api/job-descriptions/:id", auth(...HR), async (req) => {
    const id = idOf(req), b = parse(z.object({ content: z.string().min(1), analysis: JdAnalysis.loose(), approve: z.boolean() }), req.body);
    checkProfile(b.analysis.profile);
    if (b.approve && /\[Заполните/.test(b.content + b.analysis.requirements.join())) throw new HttpError(400, "Замените пометки «[Заполните: …]» в тексте и требованиях, затем утвердите");
    return db.tx(async (q) => {
      const cur = await one(q, "SELECT status FROM job_descriptions WHERE id=$1 FOR UPDATE", [id]);
      if (cur.status === "approved") throw new HttpError(409, "Утверждённую инструкцию нельзя изменить. Загрузите новую редакцию");
      const j = await one(q, "UPDATE job_descriptions SET content=$2, analysis=$3, status=$4, approved_by=$5 WHERE id=$1 RETURNING *", [id, b.content, J(b.analysis), b.approve ? "approved" : "draft", b.approve ? req.user.id : null]);
      if (b.approve) {
        await q.query("UPDATE positions SET profile=$2 WHERE id=$1", [j.position_id, J(b.analysis.profile.map(({ competency_id, weight }) => ({ competency_id, weight })))]);
        await audit(q, req.user.id, "approve", "job_description", id);
      }
      return j;
    });
  });

  // ---------- База знаний ----------
  app.get("/api/documents", auth(...STAFF), async (req) => {
    const u = req.user, s = await scope(db, u);
    const visible = s && [...new Set([...s, ...(await ancestors(db, u.org_unit_id))])];
    return db.query(`SELECT d.id,d.title,d.category,d.org_unit_id,d.hr_only,d.created_at,d.file_id,o.name org_name,length(d.content) size,(SELECT count(*)::int FROM doc_chunks c WHERE c.document_id=d.id) chunks
      FROM documents d LEFT JOIN org_units o ON o.id=d.org_unit_id WHERE ($1::int[] IS NULL OR d.org_unit_id IS NULL OR d.org_unit_id=ANY($1::int[])) AND ($2::boolean OR NOT d.hr_only) ORDER BY d.id DESC`, [visible, isHr(u)]);
  });
  app.post("/api/documents", auth(...HR), async (req) => {
    const { fields, file } = await upload(req);
    const b = parse(z.object({ title: z.string().trim().min(2), category: z.string().min(1), org_unit_id: z.coerce.number().int().optional(), hr_only: z.string().optional(), text: z.string().optional() }), { ...fields, org_unit_id: fields.org_unit_id || undefined });
    const content = file ? await extractText(file.name, file.buf) : b.text?.trim();
    if (!content) throw new HttpError(400, "Приложите файл или вставьте текст");
    const fileId = file ? await saveFile(db, file, req.user.id) : null;
    return db.tx(async (q) => {
      const [d] = await q.query("INSERT INTO documents(title,category,org_unit_id,hr_only,content,file_id,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id", [b.title, b.category, b.org_unit_id ?? null, b.hr_only === "true", content, fileId, req.user.id]);
      await indexDocument(q, d.id, content);
      await audit(q, req.user.id, "create", "document", d.id, { title: b.title });
      return d;
    });
  });
  app.delete("/api/documents/:id", auth("hr_director"), async (req) => {
    const d = await one(db, "DELETE FROM documents WHERE id=$1 RETURNING id,title", [idOf(req)]);
    await audit(db, req.user.id, "delete", "document", d.id, { title: d.title });
    return { ok: true };
  });
  app.get("/api/knowledge/search", auth(...STAFF), async (req) => {
    const { q: text } = parse(z.object({ q: z.string().min(2) }), req.query);
    return searchKnowledge(db, text, req.user.role === "hr_director" ? null : req.user.org_unit_id, isHr(req.user));
  });

  // Скачивание: резюме — по видимости кандидата, остальное — только HR.
  app.get("/api/files/:id", auth(...STAFF), async (req, reply) => {
    const id = idOf(req), f = await one(db, "SELECT * FROM files WHERE id=$1", [id]);
    const [c] = await db.query("SELECT id FROM candidates WHERE resume_file_id=$1", [id]);
    if (c) { const { getCandidate } = await import("./access.ts"); await getCandidate(db, req.user, c.id); }
    else if (!isHr(req.user)) throw new HttpError(403, "Недостаточно прав");
    await audit(db, req.user.id, "download", "file", id);
    return reply.header("content-type", "application/octet-stream").header("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`).send(readStored(f.storage_key));
  });

  // ---------- Настройки и журналы ----------
  app.get("/api/settings", auth("admin", "hr_director"), async () => ({ settings: await settings(), ai: await aiStatus(), smtp: !!process.env.SMTP_URL, hh: !!process.env.HH_TOKEN, hris: !!process.env.HRIS_WEBHOOK_URL, lms: !!process.env.LMS_WEBHOOK_URL }));
  const step = z.enum(["manager", "senior_manager", "hr", "hr_director"]), pos = z.number().positive();
  const SettingsBody = z.object({
    ai_external_allowed: z.boolean(), requisition_route: z.array(step).min(1), hire_route: z.array(step).min(1), consent_months: z.number().int().min(1).max(60), divergence_threshold: z.number().int().min(1).max(4),
    sla_hours: z.object({ review: pos, evaluation: pos, approval: pos }), escalation_hours: pos, hire_checklist: z.array(z.string().min(1)), minutes_saved: z.record(z.string(), z.number().min(0)),
  }).partial().strict();
  app.put("/api/settings", auth("admin"), async (req) => {
    const b = parse(SettingsBody, req.body);
    await db.tx(async (q) => {
      for (const [k, v] of Object.entries(b)) if (k in DEFAULT_SETTINGS) await q.query("INSERT INTO settings(key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2", [k, J(v)]);
      await audit(q, req.user.id, "update", "settings", null, b);
    });
    return settings();
  });
  app.get("/api/logs/ai", auth("admin", "hr_director"), async (req) => {
    const rows = await db.query("SELECT l.*, u.full_name FROM ai_log l LEFT JOIN users u ON u.id=l.user_id ORDER BY l.id DESC LIMIT 200");
    // Администратор имеет технический доступ: содержимое запросов о людях ему не показываем.
    return req.user.role === "admin" ? rows.map((r) => ({ ...r, input: null, output: null })) : rows;
  });
  app.get("/api/logs/audit", auth("admin", "hr_director"), async () => db.query("SELECT l.id,l.action,l.entity,l.entity_id,l.at,u.full_name FROM audit_log l LEFT JOIN users u ON u.id=l.user_id ORDER BY l.id DESC LIMIT 300"));
  app.get("/api/logs/outbox", auth("admin", "hr_director"), async () => db.query("SELECT id,channel,recipient,subject,status,attempts,error,created_at,sent_at FROM outbox ORDER BY id DESC LIMIT 200"));
}
