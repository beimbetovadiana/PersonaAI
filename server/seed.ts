// Начальные данные. seedBase — минимум для боевого запуска, seedDemo — вымышленные данные для демонстрации.
import { db, hashPassword, J, type Q } from "./core.ts";
import { createApplication, createVacancy, indexDocument, moveStage, startOnboarding } from "./services.ts";

/** Пароль всех демо-учётных записей. Не используйте демо-данные в боевой среде. */
export const DEMO_PASSWORD = "demo-persona-2026";
export const DEMO_USERS = [
  ["director@demo.test", "Айгуль Сарсенова", "hr_director", 0],
  ["recruiter@demo.test", "Марат Оспанов", "recruiter", 0],
  ["branch@demo.test", "Ольга Ким", "senior_manager", 1],
  ["manager@demo.test", "Данияр Ахметов", "manager", 3],
  ["sales@demo.test", "Ирина Волкова", "manager", 4],
  ["mentor@demo.test", "Сауле Бекова", "mentor", 3],
  ["admin@demo.test", "Павел Юн", "admin", 0],
] as const;

const SCALE = ["1 — не проявляется", "2 — проявляется редко, нужна помощь", "3 — проявляется в типовых ситуациях", "4 — проявляется стабильно", "5 — образец для других"];
const COMPETENCIES: [string, string, string[]][] = [
  ["Коммуникация", "Умение вести диалог", ["Слушает и уточняет", "Ясно излагает мысль", "Договаривается при разногласиях"]],
  ["Ответственность", "Выполнение обязательств", ["Соблюдает сроки", "Предупреждает о рисках заранее", "Доводит задачи до результата"]],
  ["Клиентоориентированность", "Работа с клиентами", ["Выясняет потребность клиента", "Спокойно работает с жалобами", "Следует стандарту обслуживания"]],
  ["Аналитическое мышление", "Анализ информации", ["Проверяет данные и отчёты", "Находит причину проблемы", "Обосновывает выводы"]],
  ["Профессиональные знания", "Знание специальности", ["Знает продукты и регламенты", "Применяет нормы на практике", "Обновляет знания"]],
  ["Управленческие навыки", "Организация работы команды", ["Ставит задачи", "Контролирует исполнение", "Развивает сотрудников"]],
];

async function library(q: Q) {
  for (const [name, d, ind] of COMPETENCIES) {
    const [c] = await q.query("INSERT INTO competencies(name,description,indicators,scale) VALUES ($1,$2,$3,$4) RETURNING id", [name, d, J(ind), J(SCALE)]);
    await q.query("INSERT INTO competency_versions(competency_id,version,data) VALUES ($1,1,$2)", [c.id, J({ name, description: d, indicators: ind, scale: SCALE, active: true })]);
  }
  await q.query("INSERT INTO onboarding_templates(name,items) VALUES ('Базовый план адаптации',$1)", [J([
    { kind: "task", title: "Знакомство с командой и рабочим местом", day: 1 }, { kind: "task", title: "Встреча с руководителем: цели испытательного срока", day: 3 },
    { kind: "training", title: "Вводный инструктаж и охрана труда", day: 3 }, { kind: "training", title: "Информационная безопасность", day: 7 },
    { kind: "task", title: "Изучить регламенты подразделения", day: 14 }, { kind: "task", title: "Выполнить первую самостоятельную задачу", day: 30 }, { kind: "task", title: "Подвести итоги с руководителем", day: 85 },
  ])]);
}
/** Простой вход владельца в демо-режиме. Пароль слабый: только для своего компьютера и браузерного демо. */
export async function ensureDemoOwner() {
  await db.query("INSERT INTO users(email,password_hash,full_name,role,org_unit_id) SELECT 'login',$1,'Владелец','hr_director',id FROM org_units WHERE parent_id IS NULL ORDER BY id LIMIT 1 ON CONFLICT (email) DO NOTHING", [hashPassword("123456")]);
}
export async function seedBase(email: string, password: string) {
  if (password.length < 10) throw new Error("ADMIN_PASSWORD должен быть не короче 10 символов");
  await db.tx(async (q) => {
    const [o] = await q.query("INSERT INTO org_units(name,type) VALUES ('Центральный аппарат','hq') RETURNING id");
    await q.query("INSERT INTO users(email,password_hash,full_name,role,org_unit_id) VALUES (lower($1),$2,'Администратор','admin',$3)", [email, hashPassword(password), o.id]);
    await library(q);
  });
}

export async function seedDemo() {
  await db.tx(async (q) => {
    const org = async (name: string, type: string, parent: number | null) => (await q.query("INSERT INTO org_units(name,type,parent_id) VALUES ($1,$2,$3) RETURNING id", [name, type, parent]))[0].id as number;
    const hq = await org("Центральный аппарат", "hq", null), alm = await org("Алматинский филиал", "branch", hq), reg = await org("Алматинская область", "region", alm);
    const service = await org("Отдел обслуживания клиентов", "department", reg), sales = await org("Отдел продаж", "department", alm), ast = await org("Астанинский филиал", "branch", hq);
    await org("Отдел логистики", "department", ast);
    const units = [hq, alm, reg, service, sales];
    const hash = hashPassword(DEMO_PASSWORD), uid: Record<string, number> = {};
    for (const [email, name, role, u] of DEMO_USERS) uid[role === "manager" && u === 4 ? "sales" : role] = (await q.query("INSERT INTO users(email,password_hash,full_name,role,org_unit_id) VALUES ($1,$2,$3,$4,$5) RETURNING id", [email, hash, name, role, units[u]]))[0].id;
    await library(q);

    const pos = async (title: string, unit: number, w: [number, number][]) => (await q.query("INSERT INTO positions(title,org_unit_id,profile) VALUES ($1,$2,$3) RETURNING id", [title, unit, J(w.map(([competency_id, weight]) => ({ competency_id, weight })))]))[0].id as number;
    const pService = await pos("Специалист по обслуживанию клиентов", service, [[1, 30], [3, 40], [2, 20], [5, 10]]);
    const pSales = await pos("Менеджер по продажам", sales, [[1, 35], [3, 30], [2, 20], [4, 15]]);
    const pAnalyst = await pos("Бизнес-аналитик", hq, [[4, 50], [1, 20], [5, 30]]);

    const doc = async (title: string, category: string, unit: number | null, text: string) => { const [d] = await q.query("INSERT INTO documents(title,category,org_unit_id,content,created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id", [title, category, unit, text, uid.recruiter]); await indexDocument(q, d.id, text); };
    await doc("Стандарт обслуживания клиентов", "Стандарт обслуживания", null, "Сотрудник приветствует клиента в течение 30 секунд и называет своё имя.\nЖалоба клиента регистрируется в день обращения, ответ направляется в течение трёх рабочих дней.\nЕсли вопрос нельзя решить сразу, сотрудник сообщает клиенту срок ответа и контролирует его.\nЗапрещено передавать данные клиента третьим лицам без проверки полномочий.");
    await doc("Регламент работы отдела продаж", "Регламент", sales, "Менеджер по продажам фиксирует каждый контакт с клиентом в CRM в день контакта.\nКоммерческое предложение отправляется в течение одного рабочего дня после выявления потребности.\nСкидка свыше 10% согласуется с руководителем отдела продаж.");

    const vac = async (position: number, unit: number, req: string, heads: number, days: number) => {
      const [r] = await q.query("INSERT INTO requisitions(org_unit_id,position_id,headcount,justification,requirements,status,created_by,created_at,approved_at) VALUES ($1,$2,$3,'Рост нагрузки на подразделение',$4,'approved',$5,now()-make_interval(days=>$6::int+3),now()-make_interval(days=>$6::int)) RETURNING *", [unit, position, heads, req, unit === sales ? uid.sales : uid.manager, days]);
      const v = await createVacancy(q, r, uid.recruiter);
      const comps = await q.query("SELECT id,name FROM competencies WHERE id=ANY($1::int[]) ORDER BY id", [v.profile.map((p: any) => p.competency_id)]);
      await q.query("UPDATE vacancies SET status='in_progress',published=true,recruiter_id=$2,times_opened=1,opened_at=now()-make_interval(days=>$3::int),approved_at=now()-make_interval(days=>$3::int),created_at=now()-make_interval(days=>$3::int),interview_questions=$4,description=$5 WHERE id=$1",
        [v.id, uid.recruiter, days, J(comps.map((c) => ({ competency_id: c.id, text: `Расскажите о ситуации, в которой проявилась ваша компетенция «${c.name}»: задача, действия, результат.` }))), "Работа в команде, официальное оформление, обучение на старте."]);
      await q.query("INSERT INTO vacancy_history(vacancy_id,status,user_id) VALUES ($1,'in_progress',$2)", [v.id, uid.recruiter]);
      return v.id as number;
    };
    const v1 = await vac(pService, service, "Опыт обслуживания клиентов от 1 года\nГрамотная речь\nУверенное владение компьютером\nРабота с жалобами клиентов", 3, 40);
    const v2 = await vac(pSales, sales, "Опыт продаж от 2 лет\nВедение CRM\nПроведение переговоров\nПодготовка коммерческих предложений", 1, 25);
    await q.query("INSERT INTO requisitions(org_unit_id,position_id,headcount,justification,requirements,status,created_by) VALUES ($1,$2,1,'Нужен анализ процессов продаж','SQL, опыт описания процессов','draft',$3)", [sales, pAnalyst, uid.sales]);

    const questions = [
      { id: "q1", type: "single", competency_id: 3, text: "В какой срок регистрируется жалоба клиента?", options: ["В день обращения", "В течение трёх дней", "В течение недели", "По желанию клиента"], correct: 0, source: "Стандарт обслуживания клиентов" },
      { id: "q2", type: "single", competency_id: 5, text: "Что делать, если вопрос клиента нельзя решить сразу?", options: ["Попросить перезвонить", "Сообщить срок ответа и контролировать его", "Закрыть обращение", "Передать коллеге без комментариев"], correct: 1, source: "Стандарт обслуживания клиентов" },
      { id: "q3", type: "case", competency_id: 1, text: "Клиент повышает голос и требует немедленного решения. Опишите ваши действия по шагам.", options: [], correct: null, source: null },
    ];
    const [test] = await q.query("INSERT INTO tests(vacancy_id,title,time_limit_min,max_attempts,status,questions,created_by) VALUES ($1,'Стандарты обслуживания',20,1,'approved',$2,$3) RETURNING id", [v1, J(questions), uid.recruiter]);

    // Кандидаты: [имя, источник, вакансия, дней назад, путь по этапам, итоги]
    const people: [string, string, number, number, string[], string][] = [
      ["Алия Нурланова", "hh", v1, 38, ["screening", "testing", "interview", "decision", "offer", "hired"], "Два года работала в колл-центре: обслуживание клиентов, обработка жалоб. Уверенно владею компьютером, грамотная речь."],
      ["Тимур Жаксылыков", "referral", v1, 30, ["screening", "testing", "interview"], "Опыт обслуживания клиентов три года, администратор сервисного центра. Компьютер, отчёты, работа с жалобами."],
      ["Екатерина Павлова", "career_site", v1, 14, ["screening", "testing"], "Администратор гостиницы, обслуживание гостей, грамотная речь, работа на компьютере."],
      ["Руслан Ибраев", "hh", v1, 3, [], "Продавец-консультант, один год. Помощь покупателям."],
      ["Наталья Ли", "hh", v1, 20, ["screening", "rejected"], "Курьер, водитель категории B."],
      ["Асель Туякова", "hh", v2, 22, ["screening", "testing", "ai_interview", "interview", "decision"], "Менеджер по продажам B2B, четыре года. Ведение CRM, переговоры, коммерческие предложения."],
      ["Виктор Самойлов", "manual", v2, 10, ["screening"], "Торговый представитель, два года. Продажи, переговоры с точками."],
      ["Жанна Кенжебекова", "career_site", v2, 1, [], "Менеджер по работе с клиентами, ведение CRM."],
    ];
    const ev = async (app: number, side: string, user: number, scores: [number, number][], rec: string, comment: string) => q.query("INSERT INTO evaluations(application_id,evaluator_id,side,scores,comment,recommendation) VALUES ($1,$2,$3,$4,$5,$6)", [app, user, side, J(scores.map(([competency_id, score]) => ({ competency_id, score, comment: "" }))), comment, rec]);
    for (const [i, [name, source, v, ago, path, resume]] of people.entries()) {
      const [c] = await q.query(`INSERT INTO candidates(full_name,phone,email,source,resume_text,consent_status,consent_at,consent_expires_at,created_by,created_at) VALUES ($1,$2,$3,$4,$5,'granted',now(),now()+interval '12 months',$6,now()-make_interval(days=>$7::int)) RETURNING id`,
        [name, `7700000010${i}`, `candidate${i + 1}@demo.test`, source, resume, uid.recruiter, ago]);
      const a = await createApplication(q, c.id, v, source, uid.recruiter);
      for (const st of path) await moveStage(q, a.id, st, uid.recruiter, st === "rejected" ? "Нет опыта работы с клиентами" : undefined);
      // Равномерно распределяем этапы по прошедшим дням, чтобы аналитика показывала правдоподобные сроки.
      const rows = await q.query("SELECT id FROM stage_history WHERE application_id=$1 ORDER BY id", [a.id]), step = ago / (rows.length + 0.5);
      for (const [k, r] of rows.entries()) await q.query("UPDATE stage_history SET entered_at=now()-make_interval(secs=>$2::float8*86400), left_at=CASE WHEN $3::boolean THEN NULL ELSE now()-make_interval(secs=>$4::float8*86400) END WHERE id=$1", [r.id, ago - step * k, k === rows.length - 1, ago - step * (k + 1)]);
      await q.query("UPDATE applications a SET created_at=now()-make_interval(days=>$2::int), stage_since=(SELECT max(entered_at) FROM stage_history WHERE application_id=a.id) WHERE id=$1", [a.id, ago]);
      const rateAt = "UPDATE evaluations SET submitted_at=(SELECT max(entered_at)+interval '20 hours' FROM stage_history WHERE application_id=$1 AND stage='interview') WHERE application_id=$1";
      if (path.includes("testing") && v === v1) {
        const [s] = await q.query("INSERT INTO test_assignments(test_id,application_id) VALUES ($1,$2) RETURNING id", [test.id, a.id]);
        if (path.includes("interview")) await q.query("INSERT INTO test_attempts(assignment_id,questions,status,answers,grades,by_competency,total,passed,deadline,finished_at,reviewed_at) VALUES ($1,$2,'done',$3,$4,$5,$6,true,now(),now()-interval '9 days',now()-interval '9 days')",
          [s.id, J(questions), J({ q1: 0, q2: 1, q3: "Выслушаю, повторю суть вопроса, назову срок решения и зарегистрирую обращение." }), J({ q1: { score: 100, rationale: "Автопроверка", by: "auto" }, q2: { score: 100, rationale: "Автопроверка", by: "auto" }, q3: { score: 80, rationale: "Нет шага с контролем результата", by: "hr" } }), J({ 3: 100, 5: 100, 1: 80 }), 93.3]);
      }
      if (name.startsWith("Алия")) {
        await ev(a.id, "hr", uid.recruiter, [[1, 5], [3, 4], [2, 4], [5, 4]], "hire", "Спокойно ведёт диалог, знает порядок работы с жалобами."); await ev(a.id, "manager", uid.manager, [[1, 4], [3, 5], [2, 4], [5, 4]], "hire", "Подходит команде."); await q.query(rateAt, [a.id]);
        await q.query("INSERT INTO decisions(application_id,decision,reason,status,user_id) VALUES ($1,'hire','Обе оценки положительные','approved',$2)", [a.id, uid.recruiter]);
        const start = new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10);
        await q.query("INSERT INTO offers(application_id,status,salary,start_date,sent_at,decided_at) VALUES ($1,'started','По штатному расписанию',$2,now()-interval '24 days',now()-interval '22 days')", [a.id, start]);
        const e = await startOnboarding(q, a.id, start, uid.mentor, uid.recruiter);
        await q.query("UPDATE onboarding_items SET done_at=now()-interval '10 days' WHERE employee_id=$1 AND due_date<current_date-8", [e.id]);
        await q.query("UPDATE surveys SET answers=$2,comment='Не хватает практики по сложным обращениям',submitted_at=now() WHERE employee_id=$1 AND day=14 AND respondent='employee'", [e.id, J({ clarity: 4, training: 2, ease: 3, tasks: 4 })]);
      }
      if (name.startsWith("Асель")) {
        await ev(a.id, "hr", uid.recruiter, [[1, 5], [3, 4], [2, 4], [4, 4]], "hire", "Сильные переговорные навыки, примеры с цифрами."); await ev(a.id, "manager", uid.sales, [[1, 4], [3, 4], [2, 4], [4, 2]], "extra", "Не раскрыла, как анализирует воронку."); await q.query(rateAt, [a.id]);
      }
    }
  });
}
