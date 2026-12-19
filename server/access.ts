// RBAC с привязкой к узлам оргструктуры (раздел 3 PRD, FR-1.3).
import type { FastifyReply, FastifyRequest } from "fastify";
import { db, HttpError, one, sha, type Q } from "./core.ts";

export type Role = "hr_director" | "recruiter" | "manager" | "senior_manager" | "mentor" | "admin";
export interface User { id: number; email: string; full_name: string; role: Role; org_unit_id: number }
declare module "fastify" { interface FastifyRequest { user: User } }

export const HR: Role[] = ["hr_director", "recruiter"];
export const LEADS: Role[] = ["manager", "senior_manager"];
export const STAFF: Role[] = [...HR, ...LEADS];
export const isHr = (u: User) => HR.includes(u.role);

export async function loadUser(req: FastifyRequest): Promise<User | null> {
  const token = req.cookies.sid;
  if (!token) return null;
  const [u] = await db.query<User>(
    "SELECT u.id,u.email,u.full_name,u.role,u.org_unit_id FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active", [sha(token)]);
  return u ?? null;
}
/** preHandler: требует вход и, если роли указаны, одну из них. */
export const auth = (...roles: Role[]) => ({
  preHandler: async (req: FastifyRequest, _r: FastifyReply) => {
    const u = await loadUser(req);
    if (!u) throw new HttpError(401, "Требуется вход в систему");
    if (roles.length && !roles.includes(u.role)) throw new HttpError(403, "Недостаточно прав");
    req.user = u;
  },
});

export async function subtree(q: Q, id: number): Promise<number[]> {
  const rows = await q.query("WITH RECURSIVE t AS (SELECT id FROM org_units WHERE id=$1 UNION SELECT o.id FROM org_units o JOIN t ON o.parent_id=t.id) SELECT id FROM t", [id]);
  return rows.map((r) => r.id);
}
export async function ancestors(q: Q, id: number): Promise<number[]> {
  const rows = await q.query("WITH RECURSIVE t AS (SELECT id,parent_id FROM org_units WHERE id=$1 UNION SELECT o.id,o.parent_id FROM org_units o JOIN t ON o.id=t.parent_id) SELECT id FROM t", [id]);
  return rows.map((r) => r.id);
}
/** null — вся компания; [] — нет доступа к кадровым данным (администратор, наставник). */
export async function scope(q: Q, u: User): Promise<number[] | null> {
  if (u.role === "hr_director") return null;
  return STAFF.includes(u.role) ? subtree(q, u.org_unit_id) : [];
}
/** SQL-условие видимости вакансии; alias v. Параметры: $a — scope, $b — id пользователя. */
export const vacancyVisible = (a: number, b: number) => `($${a}::int[] IS NULL OR v.org_unit_id = ANY($${a}::int[]) OR v.recruiter_id = $${b}::int)`;

export async function getVacancy(q: Q, u: User, id: number) {
  return one(q, `SELECT v.*, o.name org_name, p.title position_title, r.full_name recruiter_name FROM vacancies v JOIN org_units o ON o.id=v.org_unit_id
    JOIN positions p ON p.id=v.position_id LEFT JOIN users r ON r.id=v.recruiter_id WHERE v.id=$1 AND ${vacancyVisible(2, 3)}`, [id, await scope(q, u), u.id], "Вакансия не найдена");
}
export async function getApplication(q: Q, u: User, id: number) {
  return one(q, `SELECT a.*, v.title vacancy_title, v.org_unit_id, v.recruiter_id, v.profile, v.requirements, v.pass_score, v.position_id, v.status vacancy_status,
      c.full_name, c.email, c.phone, c.birth_date, c.resume_text, c.resume_file_id, c.consent_status, c.consent_expires_at, c.language, c.source candidate_source, c.anonymized_at
    FROM applications a JOIN vacancies v ON v.id=a.vacancy_id JOIN candidates c ON c.id=a.candidate_id WHERE a.id=$1 AND ${vacancyVisible(2, 3)}`,
    [id, await scope(q, u), u.id], "Отклик не найден");
}
/** Кандидат виден через видимую вакансию; HR также видит кандидатов без откликов. */
export const candidateVisible = (a: number, b: number, hr: number) =>
  `($${a}::int[] IS NULL OR EXISTS (SELECT 1 FROM applications a JOIN vacancies v ON v.id=a.vacancy_id WHERE a.candidate_id=c.id AND ${vacancyVisible(a, b)})
    OR ($${hr}::boolean AND (c.created_by=$${b}::int OR EXISTS (SELECT 1 FROM talent_pool t WHERE t.candidate_id=c.id) OR NOT EXISTS (SELECT 1 FROM applications a WHERE a.candidate_id=c.id))))`;
export async function getCandidate(q: Q, u: User, id: number) {
  return one(q, `SELECT c.* FROM candidates c WHERE c.id=$1 AND c.merged_into IS NULL AND ${candidateVisible(2, 3, 4)}`, [id, await scope(q, u), u.id, u.role === "recruiter"], "Кандидат не найден");
}
export const employeeVisible = (a: number, b: number) => `($${a}::int[] IS NULL OR e.org_unit_id = ANY($${a}::int[]) OR e.mentor_id=$${b}::int OR e.recruiter_id=$${b}::int OR e.manager_id=$${b}::int)`;
export async function getEmployee(q: Q, u: User, id: number) {
  return one(q, `SELECT e.*, o.name org_name, p.title position_title, m.full_name manager_name, mt.full_name mentor_name FROM employees e JOIN org_units o ON o.id=e.org_unit_id
    JOIN positions p ON p.id=e.position_id LEFT JOIN users m ON m.id=e.manager_id LEFT JOIN users mt ON mt.id=e.mentor_id WHERE e.id=$1 AND ${employeeVisible(2, 3)}`, [id, await scope(q, u), u.id], "Сотрудник не найден");
}
/** Проверка, что узел входит в зону пользователя. */
export async function assertOrg(q: Q, u: User, orgId: number) {
  const s = await scope(q, u);
  if (s && !s.includes(orgId)) throw new HttpError(403, "Подразделение вне вашей зоны ответственности");
}
/** Ближайший руководитель подразделения: сначала сам узел, затем вверх по иерархии. */
export async function leadersOf(q: Q, orgId: number): Promise<number[]> {
  for (const id of await ancestors(q, orgId)) {
    const rows = await q.query("SELECT id FROM users WHERE org_unit_id=$1 AND role IN ('manager','senior_manager') AND active ORDER BY role, id", [id]);
    if (rows.length) return rows.map((r) => r.id);
  }
  return [];
}
