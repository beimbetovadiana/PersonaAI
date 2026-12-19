// Ядро: конфигурация, БД, ошибки, аудит, уведомления, настройки.
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyRequest } from "fastify";
import type { z } from "zod";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
try { process.loadEnvFile(path.join(ROOT, ".env")); } catch { /* .env необязателен */ }

export const config = {
  host: process.env.HOST ?? "127.0.0.1",
  port: Number(process.env.PORT ?? 3100),
  databaseUrl: process.env.DATABASE_URL ?? "",
  dataDir: path.resolve(ROOT, process.env.DATA_DIR ?? "data"),
  publicUrl: (process.env.PUBLIC_URL ?? `http://localhost:${process.env.PORT ?? 3100}`).replace(/\/$/, ""),
  secureCookie: process.env.PUBLIC_URL?.startsWith("https://") ?? false,
};

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

/** Ответ на ожидаемую ошибку; null — ошибка внутренняя. */
export function errorResponse(err: any): { status: number; body: object } | null {
  if (err instanceof HttpError) return { status: err.status, body: { error: err.message, ...((err as any).duplicates ? { duplicates: (err as any).duplicates } : {}) } };
  if (err?.code === "23505") return { status: 409, body: { error: "Такая запись уже существует" } };
  if (err?.code === "23503") return { status: 400, body: { error: "Указана несуществующая связанная запись" } };
  return null;
}

// ---------- БД: PGlite (встроенный PostgreSQL) или внешний PostgreSQL ----------
export interface Q { query<T = any>(sql: string, params?: unknown[]): Promise<T[]> }
export interface Db extends Q { tx<T>(fn: (q: Q) => Promise<T>): Promise<T>; close(): Promise<void> }

export let db: Db;
const DATE_OID = 1082; // date отдаём строкой YYYY-MM-DD, без сдвига часового пояса

export async function openDb(opts: { memory?: boolean } = {}): Promise<Db> {
  if (config.databaseUrl && !opts.memory) {
    const { default: pg } = await import("pg");
    pg.types.setTypeParser(DATE_OID, (v: string) => v);
    const pool = new pg.Pool({ connectionString: config.databaseUrl });
    const wrap = (c: { query: (s: string, p?: any[]) => Promise<{ rows: any[] }> }): Q => ({ query: async (s, p) => (await c.query(s, p as any[])).rows });
    db = {
      ...wrap(pool),
      async tx(fn) {
        const c = await pool.connect();
        try { await c.query("BEGIN"); const r = await fn(wrap(c)); await c.query("COMMIT"); return r; }
        catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
      },
      close: () => pool.end(),
    };
    await pool.query(readFileSync(path.join(ROOT, "server/schema.sql"), "utf8"));
    return db;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { vector } = await import("@electric-sql/pglite-pgvector");
  if (!opts.memory) mkdirSync(config.dataDir, { recursive: true });
  const lite = new PGlite({ dataDir: opts.memory ? "memory://" : path.join(config.dataDir, "pg"), extensions: { vector }, parsers: { [DATE_OID]: (v: string) => v } });
  const wrap = (c: { query: (s: string, p?: any[]) => Promise<{ rows: any[] }> }): Q => ({ query: async (s, p) => (await c.query(s, p as any[])).rows });
  await lite.exec(readFileSync(path.join(ROOT, "server/schema.sql"), "utf8"));
  db = { ...wrap(lite as any), tx: (fn) => lite.transaction((t) => fn(wrap(t as any))) as any, close: () => lite.close() };
  return db;
}

export const J = (v: unknown) => JSON.stringify(v);
export async function one<T = any>(q: Q, sql: string, params: unknown[] = [], notFound = "Запись не найдена"): Promise<T> {
  const [row] = await q.query<T>(sql, params);
  if (!row) throw new HttpError(404, notFound);
  return row;
}

// ---------- Криптография ----------
export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");
export function hashPassword(p: string) { const salt = randomBytes(16).toString("hex"); return `${salt}:${scryptSync(p, salt, 64).toString("hex")}`; }
export function checkPassword(p: string, stored: string) {
  const [salt, hash] = stored.split(":");
  return timingSafeEqual(Buffer.from(hash, "hex"), scryptSync(p, salt, 64));
}

// ---------- Запросы ----------
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) throw new HttpError(400, r.error.issues.map((i) => `${i.path.join(".") || "запрос"}: ${i.message}`).join("; "));
  return r.data;
}
export function idOf(req: FastifyRequest, name = "id") {
  const n = Number((req.params as Record<string, string>)[name]);
  if (!Number.isInteger(n) || n <= 0 || n > 2147483647) throw new HttpError(400, "Некорректный идентификатор");
  return n;
}

// ---------- Настройки ----------
export const DEFAULT_SETTINGS = {
  ai_external_allowed: false,               // D10: передача данных внешнему AI запрещена, пока не разрешит администратор
  requisition_route: ["senior_manager", "hr"], // D2
  hire_route: ["hr_director"],
  consent_months: 12,
  divergence_threshold: 2,
  sla_hours: { review: 48, evaluation: 24, approval: 48 },
  escalation_hours: 24,
  minutes_saved: { resume_screening: 10, test_grading: 15, interview_evaluation: 40, job_description_analysis: 60, job_description_generation: 90, test_generation: 60, summary_report: 30 },
  hire_checklist: ["Удостоверение личности", "Документ об образовании", "Справка о пенсионных отчислениях", "Медицинская справка", "Трудовой договор подписан", "Рабочее место и доступы подготовлены"],
};
export type Settings = typeof DEFAULT_SETTINGS;
export async function settings(q: Q = db): Promise<Settings> {
  const rows = await q.query("SELECT key, value FROM settings");
  return { ...DEFAULT_SETTINGS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) } as Settings;
}

// ---------- Аудит, уведомления, исходящая очередь ----------
export const audit = (q: Q, userId: number | null, action: string, entity: string, entityId: number | null, data?: unknown) =>
  q.query("INSERT INTO audit_log(user_id,action,entity,entity_id,data) VALUES ($1,$2,$3,$4,$5)", [userId, action, entity, entityId, data === undefined ? null : J(data)]);

export async function notify(q: Q, userIds: (number | null | undefined)[], n: { type: string; title: string; link?: string; dedupe?: string }) {
  for (const uid of new Set(userIds.filter((x): x is number => !!x))) {
    const [row] = await q.query(
      "INSERT INTO notifications(user_id,type,title,link,dedupe) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (user_id,dedupe) DO NOTHING RETURNING id",
      [uid, n.type, n.title, n.link ?? null, n.dedupe ?? null]);
    if (!row) continue;
    const [u] = await q.query("SELECT email FROM users WHERE id=$1 AND active", [uid]);
    if (u) await email(q, u.email, n.title, `${n.title}\n\n${n.link ? config.publicUrl + n.link : ""}`);
  }
}
export const email = (q: Q, to: string, subject: string, text: string) =>
  q.query("INSERT INTO outbox(channel,recipient,subject,payload) VALUES ('email',$1,$2,$3)", [to, subject, J({ text })]);
export const integrate = (q: Q, channel: "hris" | "lms", subject: string, payload: unknown) =>
  q.query("INSERT INTO outbox(channel,subject,payload) VALUES ($1,$2,$3)", [channel, subject, J(payload)]);
