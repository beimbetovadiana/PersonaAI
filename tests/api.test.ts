import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";

const dir = mkdtempSync(path.join(tmpdir(), "persona-test-"));
process.env.DATA_DIR = dir;
process.env.AI_PROVIDER = "local";
for (const k of ["SMTP_URL", "HRIS_WEBHOOK_URL", "LMS_WEBHOOK_URL", "HH_TOKEN", "PUBLIC_URL"]) process.env[k] = "";

const core = await import("../server/core.ts");
const { buildApp } = await import("../server/app.ts");
const { seedDemo, DEMO_PASSWORD } = await import("../server/seed.ts");
const { tick } = await import("../server/scheduler.ts");
const { redact } = await import("../server/ai.ts");
const { tally } = await import("../server/routes-assess.ts");
const { mapResume } = await import("../server/hh.ts");

let app: FastifyInstance;
const sid: Record<string, string> = {};
type Res = { status: number; body: any };
async function call(who: string | null, method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> {
  const r = await app.inject({ method: method as any, url, payload: body as any, headers, cookies: who ? { sid: sid[who] } : {} });
  let parsed: any = r.body;
  try { parsed = JSON.parse(r.body); } catch { /* не JSON */ }
  return { status: r.statusCode, body: parsed };
}
async function ok(who: string | null, method: string, url: string, body?: unknown) {
  const r = await call(who, method, url, body);
  assert.equal(r.status, 200, `${method} ${url}: ${JSON.stringify(r.body)}`);
  return r.body;
}
async function fails(status: number, who: string | null, method: string, url: string, body?: unknown) {
  const r = await call(who, method, url, body);
  assert.equal(r.status, status, `${method} ${url}: ${JSON.stringify(r.body)}`);
  return r.body;
}
function form(fields: Record<string, string>, file?: { name: string; text: string }) {
  const b = "----persona", parts = Object.entries(fields).map(([k, v]) => `--${b}\r\ncontent-disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`);
  if (file) parts.push(`--${b}\r\ncontent-disposition: form-data; name="file"; filename="${file.name}"\r\ncontent-type: text/plain\r\n\r\n${file.text}\r\n`);
  return { body: parts.join("") + `--${b}--\r\n`, headers: { "content-type": `multipart/form-data; boundary=${b}` } };
}
const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

before(async () => {
  await core.openDb({ memory: true });
  await seedDemo();
  app = await buildApp();
  for (const who of ["director", "recruiter", "branch", "manager", "sales", "mentor", "admin"]) {
    const r = await app.inject({ method: "POST", url: "/api/login", payload: { email: `${who}@demo.test`, password: DEMO_PASSWORD }, remoteAddress: `10.0.0.${who.length}` });
    assert.equal(r.statusCode, 200, r.body);
    sid[who] = r.cookies.find((c) => c.name === "sid")!.value;
  }
});
after(async () => { await app?.close(); await core.db?.close(); rmSync(dir, { recursive: true, force: true }); });

test("сквозной процесс: заявка → найм → адаптация → итог", async (t) => {
  let vacancy: any, appId = 0, portal = "", employeeId = 0;

  await t.test("заявка проходит согласование и создаёт вакансию", async () => {
    const units = await ok("manager", "GET", "/api/org-units"), positions = await ok("manager", "GET", "/api/positions");
    const org = units.find((o: any) => o.name === "Отдел обслуживания клиентов").id, position = positions.find((p: any) => p.title.startsWith("Специалист")).id;
    const r = await ok("manager", "POST", "/api/requisitions", { org_unit_id: org, position_id: position, headcount: 1, justification: "Замена сотрудника", requirements: "Опыт обслуживания клиентов\nРабота с жалобами" });
    const step1 = (await ok("branch", "GET", "/api/approvals")).find((a: any) => a.entity_id === r.id && a.entity === "requisition");
    assert.ok(step1, "вышестоящий видит заявку");
    assert.equal((await ok("recruiter", "GET", "/api/approvals")).filter((a: any) => a.entity === "requisition").length, 0, "HR ещё не видит заявку");
    await fails(403, "manager", "POST", `/api/approvals/${step1.id}`, { approve: true });
    await ok("branch", "POST", `/api/approvals/${step1.id}`, { approve: true });
    const step2 = (await ok("recruiter", "GET", "/api/approvals")).find((a: any) => a.entity === "requisition");
    await ok("recruiter", "POST", `/api/approvals/${step2.id}`, { approve: true });
    const req = (await ok("manager", "GET", "/api/requisitions")).find((x: any) => x.id === r.id);
    assert.equal(req.status, "approved");
    vacancy = await ok("recruiter", "GET", `/api/vacancies/${req.vacancy_id}`);
    assert.equal(vacancy.status, "approved");
    assert.equal(vacancy.competencies.length, 4);
    await ok("recruiter", "POST", `/api/vacancies/${vacancy.id}/status`, { status: "in_progress" });
    await fails(409, "recruiter", "POST", `/api/vacancies/${vacancy.id}/status`, { status: "approved" });
  });

  await t.test("реестр находит дубликат по телефону в другом формате", async () => {
    const c = await ok("recruiter", "POST", "/api/candidates", { full_name: "Тестов Иван", phone: "+7 (701) 555-00-11", email: "ivan@test.test", vacancy_id: vacancy.id, resume_text: "Опыт обслуживания клиентов 3 года. Возраст: 44\nНациональность: любая" });
    appId = c.application_id;
    const d = await fails(409, "recruiter", "POST", "/api/candidates", { full_name: "Иван Т.", phone: "8 701 555 00 11" });
    assert.equal(d.duplicates[0].id, c.id);
  });

  await t.test("скрининг показывает основания и не передаёт скрытые признаки", async () => {
    const s = await ok("recruiter", "POST", `/api/applications/${appId}/screen`);
    assert.equal(s.score, 50);
    const [log] = await core.db.query("SELECT * FROM ai_log WHERE operation='resume_screening' ORDER BY id DESC LIMIT 1");
    assert.doesNotMatch(log.input, /44|Национальность|Тестов/);
    assert.equal(log.prompt_version, "resume_screening@1");
  });

  await t.test("тест: ответы скрыты от кандидата, открытый вопрос ждёт HR", async () => {
    const test = await ok("recruiter", "POST", `/api/vacancies/${vacancy.id}/tests`);
    const questions = [{ id: "a", type: "single", competency_id: 3, text: "Верный вариант?", options: ["да", "нет"], correct: 0, source: "Регламент" }, { id: "b", type: "open", competency_id: 1, text: "Опишите действия" }];
    const body = { title: "Тест", time_limit_min: 10, max_attempts: 1, questions };
    await ok("recruiter", "PUT", `/api/tests/${test.id}`, body);
    await fails(409, "recruiter", "POST", `/api/applications/${appId}/tests`, { test_id: test.id });
    await ok("recruiter", "PUT", `/api/tests/${test.id}`, { ...body, approve: true });
    await ok("recruiter", "POST", `/api/applications/${appId}/tests`, { test_id: test.id });
    portal = `/api/portal/${(await ok("recruiter", "POST", `/api/applications/${appId}/portal-link`)).url.split("/").pop()}`;
    const [assign] = (await ok("recruiter", "GET", `/api/applications/${appId}`)).tests;
    await fails(403, null, "POST", `${portal}/tests/${assign.id}/start`);
    await ok(null, "POST", `${portal}/consent`, { grant: true });
    const at = await ok(null, "POST", `${portal}/tests/${assign.id}/start`);
    assert.ok(at.questions.every((q: any) => !("correct" in q) && !("source" in q)));
    await ok(null, "POST", `${portal}/attempts/${at.id}/finish`, { answers: { a: 0, b: "Выслушаю клиента" } });
    await fails(409, null, "POST", `${portal}/tests/${assign.id}/start`);
    let attempt = (await ok("recruiter", "GET", `/api/applications/${appId}`)).tests[0].attempts[0];
    assert.equal(attempt.status, "needs_review");
    assert.equal(attempt.total, null);
    await ok("recruiter", "PUT", `/api/attempts/${at.id}/grades`, { scores: { a: 0, b: 60 } });
    attempt = (await ok("recruiter", "GET", `/api/applications/${appId}`)).tests[0].attempts[0];
    assert.equal(Number(attempt.total), 80, "балл закрытого вопроса вручную не меняется");
    assert.equal(attempt.passed, true);
  });

  await t.test("AI-собеседование проходит по одному вопросу", async () => {
    await ok("recruiter", "POST", `/api/applications/${appId}/interview`, { questions: [{ competency_id: 1, text: "Первый вопрос?" }, { competency_id: 3, text: "Второй вопрос?" }] });
    await ok(null, "POST", `${portal}/interview`, { index: 0, answer: "Ответ один" });
    await fails(409, null, "POST", `${portal}/interview`, { index: 0, answer: "Повтор" });
    assert.equal((await ok(null, "POST", `${portal}/interview`, { index: 1, answer: "Ответ два" })).finished, true);
    const i = (await ok("recruiter", "GET", `/api/applications/${appId}`)).interview;
    assert.equal(i.status, "finished");
    assert.ok(i.result.scores.every((s: any) => s.score === null), "локальный режим не придумывает оценки");
  });

  await t.test("оценки независимы, отчёт строится после обеих", async () => {
    const scores = (n: number[]) => vacancy.competencies.map((c: any, i: number) => ({ competency_id: c.id, score: n[i] }));
    await fails(409, "manager", "POST", `/api/applications/${appId}/evaluation`, { scores: scores([4, 4, 4, 4]), recommendation: "hire" });
    await ok("recruiter", "POST", `/api/applications/${appId}/stage`, { stage: "interview" });
    await ok("recruiter", "POST", `/api/applications/${appId}/evaluation`, { scores: scores([5, 4, 4, 5]), comment: "секретный комментарий", recommendation: "hire" });
    const seen = await ok("manager", "GET", `/api/applications/${appId}`);
    assert.doesNotMatch(JSON.stringify(seen), /секретный комментарий/);
    assert.equal(seen.evaluations[0].hidden, true);
    assert.doesNotMatch(JSON.stringify(await ok("director", "GET", `/api/applications/${appId}`)), /секретный комментарий/);
    await fails(409, "recruiter", "POST", `/api/applications/${appId}/report`);
    await fails(409, "recruiter", "POST", `/api/applications/${appId}/decision`, { decision: "hire", reason: "Подходит" });
    await ok("manager", "POST", `/api/applications/${appId}/evaluation`, { scores: scores([5, 4, 1, 4]), recommendation: "hire" });
    await fails(409, "manager", "POST", `/api/applications/${appId}/evaluation`, { scores: scores([1, 1, 1, 1]), recommendation: "reject" });
    assert.match(JSON.stringify(await ok("manager", "GET", `/api/applications/${appId}`)), /секретный комментарий/);
    const r = await ok("recruiter", "POST", `/api/applications/${appId}/report`);
    assert.deepEqual(r.rows.map((x: any) => x.status), ["confirmed", "confirmed", "diverge", "confirmed"]);
    assert.equal(r.recommendation, "extra");
  });

  await t.test("найм согласует HR-директор, выход создаёт план адаптации", async () => {
    await ok("recruiter", "POST", `/api/applications/${appId}/decision`, { decision: "hire", reason: "Расхождение обсудили" });
    assert.equal((await ok("recruiter", "GET", `/api/applications/${appId}`)).offer, null);
    const a = (await ok("director", "GET", "/api/approvals")).find((x: any) => x.entity === "decision");
    await ok("director", "POST", `/api/approvals/${a.id}`, { approve: true });
    const offer = (await ok("recruiter", "GET", `/api/applications/${appId}`)).offer;
    await fails(400, "recruiter", "POST", `/api/applications/${appId}/offer/status`, { status: "sent" });
    const list = offer.checklist.map((c: any) => ({ ...c, done: false }));
    await ok("recruiter", "PUT", `/api/applications/${appId}/offer`, { salary: "300 000", start_date: day(-30), checklist: list });
    for (const s of ["sent", "accepted", "processing"]) await ok("recruiter", "POST", `/api/applications/${appId}/offer/status`, { status: s });
    await fails(409, "recruiter", "POST", `/api/applications/${appId}/offer/status`, { status: "started" });
    await ok("recruiter", "PUT", `/api/applications/${appId}/offer`, { salary: "300 000", start_date: day(-30), checklist: list.map((c: any) => ({ ...c, done: true })) });
    employeeId = (await ok("recruiter", "POST", `/api/applications/${appId}/offer/status`, { status: "started" })).employee_id;
    const e = await ok("manager", "GET", `/api/employees/${employeeId}`);
    assert.equal(e.items.filter((i: any) => i.kind === "checkpoint").length, 3);
    assert.equal(e.surveys.length, 8);
    assert.equal(e.probation_end, day(60));
    const v = await ok("recruiter", "GET", `/api/vacancies/${vacancy.id}`);
    assert.deepEqual([v.status, v.close_reason], ["closed", "hired"]);
    assert.equal((await core.db.query("SELECT 1 FROM outbox WHERE channel='hris' AND payload->>'employee_id'=$1", [String(employeeId)])).length, 1);
  });

  await t.test("плохой опрос поднимает риск и уведомляет HR", async () => {
    const link = `/api/portal/${(await ok("recruiter", "POST", `/api/employees/${employeeId}/portal-link`)).url.split("/").pop()}`;
    const p = await ok(null, "GET", link);
    await ok(null, "POST", `${link}/surveys/${p.surveys[0].id}`, { answers: { clarity: 1, training: 1, ease: 2, tasks: 3 }, comment: "Сложно" });
    await fails(404, null, "POST", `${link}/surveys/${p.surveys[0].id}`, { answers: { clarity: 5, training: 5, ease: 5, tasks: 5 } });
    const e = await ok("recruiter", "GET", `/api/employees/${employeeId}`);
    assert.equal(e.risk.level, "high");
    assert.ok((await ok("director", "GET", "/api/notifications")).some((n: any) => n.type === "risk" && n.link === `/onboarding/${employeeId}`));
    await fails(400, "manager", "POST", `/api/employees/${employeeId}/outcome`, { status: "extended", reason: "Нужно время", probation_end: day(1) });
    await ok("manager", "POST", `/api/employees/${employeeId}/outcome`, { status: "passed", reason: "Задачи выполнены" });
    await fails(409, "manager", "POST", `/api/employees/${employeeId}/outcome`, { status: "failed", reason: "Передумали" });
  });
});

test("доступ ограничен подразделением и ролью", async () => {
  await fails(401, null, "GET", "/api/candidates");
  const all = await ok("director", "GET", "/api/vacancies"), sales = all.find((v: any) => v.title === "Менеджер по продажам");
  assert.ok(!(await ok("manager", "GET", "/api/vacancies")).some((v: any) => v.id === sales.id));
  await fails(404, "manager", "GET", `/api/vacancies/${sales.id}`);
  const foreign = (await ok("director", "GET", `/api/vacancies/${sales.id}`)).applications[0];
  await fails(404, "manager", "GET", `/api/applications/${foreign.id}`);
  await fails(404, "manager", "GET", `/api/candidates/${foreign.candidate_id}`);
  await fails(403, "admin", "GET", "/api/candidates");
  await fails(403, "recruiter", "PUT", "/api/settings", { consent_months: 6 });
  await fails(403, "manager", "POST", "/api/candidates", { full_name: "Кто-то" });
  assert.ok((await ok("admin", "GET", "/api/logs/ai")).every((l: any) => l.input === null), "админ не видит содержимое запросов о людях");
  assert.ok((await ok("branch", "GET", "/api/vacancies")).some((v: any) => v.id === sales.id), "вышестоящий видит нижестоящие узлы");
  assert.equal((await call("director", "POST", "/api/notifications/read", {}, { origin: "https://evil.test" })).status, 403);
});

test("карьерный сайт: согласие обязательно, чужая карточка не меняется", async () => {
  const [v] = await ok(null, "GET", "/api/public/vacancies");
  const no = form({ full_name: "Гость Сайта", phone: "87005550000" });
  assert.equal((await call(null, "POST", `/api/public/vacancies/${v.id}/apply`, no.body, no.headers)).status, 400);
  const known = (await ok("director", "GET", "/api/candidates?q=candidate3@demo.test"))[0];
  const f = form({ full_name: "Подмена Имени", email: "candidate3@demo.test", consent: "true" }, { name: "cv.txt", text: "Резюме кандидата" });
  assert.equal((await call(null, "POST", `/api/public/vacancies/${v.id}/apply`, f.body, f.headers)).status, 200);
  const card = await ok("director", "GET", `/api/candidates/${known.id}`);
  assert.equal(card.full_name, known.full_name);
  assert.equal(card.duplicates.length, 1, "дубликат предложен к слиянию");
  const file = (await core.db.query("SELECT f.* FROM files f JOIN candidates c ON c.resume_file_id=f.id WHERE c.full_name='Подмена Имени'"))[0];
  const dl = await app.inject({ url: `/api/files/${file.id}`, cookies: { sid: sid.director } });
  assert.equal(dl.body, "Резюме кандидата");
  const { readFileSync } = await import("node:fs");
  assert.ok(!readFileSync(path.join(dir, "files", file.storage_key)).includes("Резюме"), "файл на диске зашифрован");
});

test("слияние дубликатов переносит отклики, обезличивание удаляет данные", async () => {
  const a = await ok("recruiter", "POST", "/api/candidates", { full_name: "Первая Карточка", email: "merge@test.test" });
  const b = await ok("recruiter", "POST", "/api/candidates", { full_name: "Вторая Карточка", email: "merge@test.test", phone: "87071112233", force: "true", vacancy_id: (await ok("recruiter", "GET", "/api/vacancies"))[0].id });
  await ok("recruiter", "POST", `/api/candidates/${a.id}/merge`, { duplicate_id: b.id });
  const m = await ok("recruiter", "GET", `/api/candidates/${a.id}`);
  assert.equal(m.applications.length, 1);
  assert.equal(m.phone, "77071112233");
  await fails(404, "recruiter", "GET", `/api/candidates/${b.id}`);
  await fails(403, "recruiter", "POST", `/api/candidates/${a.id}/anonymize`);
  await ok("director", "POST", `/api/candidates/${a.id}/anonymize`);
  const rows = await core.db.query("SELECT * FROM candidates WHERE id=ANY($1::int[])", [[a.id, b.id]]);
  assert.doesNotMatch(JSON.stringify(rows), /Карточка|merge@|7071112233/);
});

test("инструкция: анализ → утверждение обновляет профиль должности", async () => {
  const pos = (await ok("recruiter", "GET", "/api/positions")).find((p: any) => p.title === "Бизнес-аналитик");
  const f = form({ position_id: String(pos.id) }, { name: "jd.txt", text: "Обязанности\n- Анализ данных и отчётов\n- Проверка информации\n- Вести диалог с заказчиком\nТребования\n- Опыт анализа от 2 лет" });
  const r = await call("recruiter", "POST", "/api/job-descriptions/upload", f.body, f.headers);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.analysis.duties.length, 3);
  assert.equal(r.body.analysis.profile.reduce((s: number, p: any) => s + p.weight, 0), 100);
  assert.equal(r.body.status, "draft");
  await ok("recruiter", "PUT", `/api/job-descriptions/${r.body.id}`, { content: r.body.content, analysis: r.body.analysis, approve: true });
  const after = (await ok("recruiter", "GET", "/api/positions")).find((p: any) => p.id === pos.id);
  assert.deepEqual(after.profile.map((p: any) => p.competency_id), r.body.analysis.profile.map((p: any) => p.competency_id));
  const gen = await ok("recruiter", "POST", "/api/job-descriptions/generate", { position_id: pos.id, duties: "готовить отчёты; проверять данные" });
  assert.match(gen.content, /2\.2\. Проверять данные/);
});

test("проект инструкции с пометками «Заполните» нельзя утвердить", async () => {
  const pos = (await ok("recruiter", "GET", "/api/positions"))[0];
  const d = await ok("recruiter", "POST", "/api/job-descriptions/generate", { position_id: pos.id, duties: "готовить отчёты; проверять данные" });
  assert.match(d.content, /\[Заполните/);
  await fails(400, "recruiter", "PUT", `/api/job-descriptions/${d.id}`, { content: d.content, analysis: d.analysis, approve: true });
  await ok("recruiter", "PUT", `/api/job-descriptions/${d.id}`, { content: d.content, analysis: d.analysis, approve: false });
});

test("текст извлекается из PDF, DOCX и TXT в разных кодировках", async () => {
  const { extractText } = await import("../server/services.ts"), { readFileSync } = await import("node:fs");
  const fixture = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url));
  const pdf = await extractText("cv.pdf", fixture("resume.pdf"));
  assert.match(pdf, /Опыт обслуживания клиентов: 3 года/);
  assert.match(pdf, /қазақ тілі/, "вторая страница и казахские буквы");
  const docx = await extractText("cv.docx", fixture("resume.docx"));
  assert.match(docx, /Бекзат Тестов/);
  assert.match(docx, /Администратор салона/, "текст из таблицы");
  assert.equal(await extractText("a.txt", Buffer.from("Опыт, қазақ тілі")), "Опыт, қазақ тілі");
  assert.equal(await extractText("a.txt", Buffer.from([0xce, 0xef, 0xfb, 0xf2])), "Опыт", "Windows-1251");
  assert.equal(await extractText("a.txt", Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Опыт", "utf16le")])), "Опыт", "UTF-16");
  await assert.rejects(extractText("a.pdf", Buffer.from("not a pdf")), /Не удалось прочитать файл/);
});

test("база знаний: поиск учитывает подразделение, тест ссылается на источник", async () => {
  const hit = await ok("director", "GET", `/api/knowledge/search?q=${encodeURIComponent("срок ответа на жалобу клиента")}`);
  assert.equal(hit[0].document, "Стандарт обслуживания клиентов");
  const q = encodeURIComponent("скидка коммерческое предложение CRM");
  assert.ok((await ok("sales", "GET", `/api/knowledge/search?q=${q}`)).some((h: any) => h.document.includes("продаж")));
  assert.ok(!(await ok("manager", "GET", `/api/knowledge/search?q=${q}`)).some((h: any) => h.document.includes("продаж")));
  const v = (await ok("recruiter", "GET", "/api/vacancies")).find((x: any) => x.title === "Менеджер по продажам");
  const t = await ok("recruiter", "POST", `/api/vacancies/${v.id}/tests/generate`);
  assert.equal(t.status, "draft");
  assert.ok(t.questions.some((x: any) => x.source));
});

test("резерв: отказ даёт рекомендацию, новая вакансия находит кандидата", async () => {
  const v = (await ok("recruiter", "GET", "/api/vacancies")).find((x: any) => x.title === "Менеджер по продажам");
  const a = (await ok("recruiter", "GET", `/api/vacancies/${v.id}`)).applications.find((x: any) => x.stage === "decision");
  await ok("recruiter", "POST", `/api/applications/${a.id}/decision`, { decision: "reserve", reason: "Подходит для обслуживания" });
  const entry = (await ok("recruiter", "GET", "/api/pool")).find((p: any) => p.candidate_id === a.candidate_id);
  assert.ok(entry.positions.some((p: any) => p.title.startsWith("Специалист")));
  const target = (await ok("recruiter", "GET", "/api/vacancies")).find((x: any) => x.title.startsWith("Специалист") && x.status === "in_progress");
  assert.ok((await ok("recruiter", "POST", `/api/vacancies/${target.id}/pool-matches`)).some((m: any) => m.candidate_id === a.candidate_id));
});

test("календарь: слоты свободны, пересечение отклоняется", async () => {
  const people = await ok("recruiter", "GET", "/api/users/options"), ids = people.filter((p: any) => ["recruiter", "manager"].includes(p.role)).map((p: any) => p.id);
  const [slot] = await ok("recruiter", "POST", "/api/calendar/slots", { participants: ids, minutes: 60 });
  const ev = { title: "Собеседование", kind: "interview", ...slot, participants: ids };
  const e = await ok("recruiter", "POST", "/api/calendar", ev);
  await fails(409, "recruiter", "POST", "/api/calendar", ev);
  assert.ok(!(await ok("recruiter", "POST", "/api/calendar/slots", { participants: ids, minutes: 60 })).some((s: any) => s.starts_at === slot.starts_at));
  assert.match((await call("manager", "GET", `/api/calendar/${e.id}/ics`)).body, /BEGIN:VEVENT/);
  await fails(403, "manager", "DELETE", `/api/calendar/${e.id}`);
  await ok("recruiter", "DELETE", `/api/calendar/${e.id}`);
});

test("планировщик: SLA уведомляет один раз и эскалирует", async () => {
  await tick(); await tick();
  const rows = await core.db.query("SELECT user_id,dedupe,count(*)::int n FROM notifications WHERE dedupe IS NOT NULL GROUP BY 1,2");
  assert.ok(rows.some((r) => r.dedupe.startsWith("sla:review")));
  assert.ok(rows.some((r) => r.dedupe.startsWith("esc:review")));
  assert.ok(rows.every((r) => r.n === 1));
  assert.ok((await core.db.query("SELECT status FROM outbox")).every((r) => r.status === "queued"), "без настроенного канала письма не помечаются отправленными");
});

test("аналитика, дашборд и Excel", async () => {
  const a = await ok("director", "GET", "/api/analytics");
  assert.ok(a.funnel[0].count >= a.funnel[7].count);
  assert.ok(a.kpi.time_to_hire !== null && a.kpi.hires >= 2);
  assert.equal(a.kpi.probation_pass, 100);
  assert.ok((await ok("director", "GET", "/api/analytics?source=referral")).kpi.applications < a.kpi.applications);
  for (const who of ["director", "recruiter", "manager", "mentor"]) await ok(who, "GET", "/api/dashboard");
  const x = await app.inject({ url: "/api/analytics.xlsx", cookies: { sid: sid.director } });
  assert.equal(x.rawPayload.subarray(0, 2).toString(), "PK");
});

test("обезличивание текста и расчёт баллов", () => {
  const t = redact("Иванов Пётр, мужчина, 35 лет\nПол: мужской\nТел. +7 701 123 45 67, p@x.kz, ИИН 900101300123\nОпыт 5 лет, рекомендация от Иванова", ["Иванов Пётр"]);
  assert.doesNotMatch(t, /Иванов|Пётр|мужч|35|701|p@x|900101/);
  assert.match(t, /Опыт 5 лет/);
  const qs = [{ id: "1", type: "single", competency_id: 1 }, { id: "2", type: "open", competency_id: 1 }] as any;
  assert.deepEqual(tally(qs, { "1": { score: 100, rationale: "", by: "auto" } }), { complete: false, total: null, by: { 1: 100 } });
  assert.equal(mapResume({ id: "x", last_name: "Ким", first_name: "Ли", contact: [{ type: { id: "cell" }, value: { formatted: "+7 701" } }] }).phone, "+7 701");
});
