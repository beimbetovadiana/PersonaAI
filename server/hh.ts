// Адаптер HeadHunter API. Нужны HH_TOKEN (токен работодателя) и HH_USER_AGENT («Приложение/версия (контакт)»).
// Форма ответов взята из публичной документации api.hh.ru; на реальном кабинете работодателя адаптер не проверялся.
import { HttpError } from "./core.ts";

export interface HhCandidate { external_id: string; full_name: string; phone: string | null; email: string | null; birth_date: string | null; resume_text: string }

async function hh(url: string): Promise<any> {
  const res = await fetch(url.startsWith("https://api.hh.ru/") ? url : `https://api.hh.ru${url}`, {
    headers: { Authorization: `Bearer ${process.env.HH_TOKEN}`, "HH-User-Agent": process.env.HH_USER_AGENT! }, signal: AbortSignal.timeout(20000),
  });
  if (res.status === 401 || res.status === 403) throw new HttpError(502, "HeadHunter отклонил токен или доступ к вакансии");
  if (!res.ok) throw new HttpError(502, `HeadHunter вернул ошибку ${res.status}`);
  return res.json();
}

export function mapResume(r: any): HhCandidate {
  const contact = (type: string) => r.contact?.find((c: any) => c.type?.id === type)?.value;
  const phone = contact("cell") ?? contact("home");
  const text = [
    r.title, r.skills, r.skill_set?.length ? `Навыки: ${r.skill_set.join(", ")}` : "",
    ...(r.experience ?? []).map((e: any) => `${e.start ?? ""} — ${e.end ?? "по настоящее время"}: ${e.position ?? ""}, ${e.company ?? ""}\n${e.description ?? ""}`),
    ...(r.education?.primary ?? []).map((e: any) => `Образование: ${e.name ?? ""}, ${e.result ?? ""}`),
  ].filter(Boolean).join("\n");
  return {
    external_id: `hh:${r.id}`, full_name: [r.last_name, r.first_name, r.middle_name].filter(Boolean).join(" ") || "Имя скрыто",
    phone: typeof phone === "object" ? phone?.formatted ?? null : phone ?? null, email: contact("email") ?? null, birth_date: r.birth_date ?? null, resume_text: text,
  };
}

export async function fetchHhResponses(vacancyId: string): Promise<HhCandidate[]> {
  if (!process.env.HH_TOKEN || !process.env.HH_USER_AGENT) throw new HttpError(409, "Интеграция с HeadHunter не настроена: задайте HH_TOKEN и HH_USER_AGENT в .env");
  const out: HhCandidate[] = [];
  for (let page = 0, pages = 1; page < pages && page < 20; page++) {
    const list = await hh(`/negotiations/response?vacancy_id=${encodeURIComponent(vacancyId)}&per_page=50&page=${page}`);
    pages = list.pages ?? 1;
    for (const item of list.items ?? []) if (item.resume?.id) out.push(mapResume(await hh(`/resumes/${encodeURIComponent(item.resume.id)}`)));
  }
  return out;
}
