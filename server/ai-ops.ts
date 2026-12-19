// AI-операции. У каждой есть версия промпта и локальная реализация на прозрачных правилах.
import { z } from "zod";
import { coverage, data, stems, type Op } from "./ai.ts";

export interface Comp { id: number; name: string; description: string; indicators?: string[]; weight?: number }
export interface Chunk { document: string; text: string }
const compList = (c: Comp[]) => c.map((x) => `id=${x.id}; ${x.name}: ${x.description}${x.weight ? `; вес ${x.weight}` : ""}${x.indicators?.length ? `; индикаторы: ${x.indicators.join(", ")}` : ""}`).join("\n");
const op = <I, S extends z.ZodType>(o: Op<I, S>) => o;
const clean = (l: string) => l.replace(/^[\s•\-–—*\d.)]+/, "").trim();

// ---------- Модуль 5 ----------
export const JdAnalysis = z.object({
  duties: z.array(z.string()), requirements: z.array(z.string()), candidate_profile: z.string(),
  profile: z.array(z.object({ competency_id: z.number().int(), weight: z.number(), rationale: z.string() })),
  tests: z.array(z.object({ title: z.string(), kind: z.enum(["professional", "situational", "competency"]), description: z.string() })),
  questions: z.array(z.object({ competency_id: z.number().int(), text: z.string() })),
});
const defaultQuestion = (c: { name: string }) => `Расскажите о конкретной ситуации, в которой проявилась ваша компетенция «${c.name}»: задача, ваши действия, результат.`;
export const analyzeJd = op({
  name: "job_description_analysis", version: "1", schema: JdAnalysis,
  instructions: "Разбери должностную инструкцию: обязанности, требования, профиль кандидата, 3–6 компетенций только из переданного списка с весами в процентах (сумма 100), состав тестирования и 5–8 вопросов для структурированного интервью.",
  prompt: (i: { title: string; text: string; competencies: Comp[] }) => `Должность: ${i.title}\nКомпетенции:\n${compList(i.competencies)}\n${data("должностная инструкция", i.text)}`,
  local: ({ title, text, competencies }) => {
    const lines = text.split(/\n|(?<=[.;])\s+(?=[А-ЯA-Z])/).map(clean).filter((l) => l.length > 3);
    const duties: string[] = [], requirements: string[] = [];
    let mode = "";
    for (const l of lines) {
      const heading = l.length < 70 && !/[.;]$/.test(l);
      if (heading && /обязанност|функци|задачи/i.test(l)) { mode = "d"; continue; }
      if (heading && /требован|квалификац|должен знать|навык/i.test(l)) { mode = "r"; continue; }
      if (heading && /^(права|ответственность|общие положения|условия|взаимо)/i.test(l)) { mode = ""; continue; }
      if (mode === "d") duties.push(l);
      else if (mode === "r" || /(опыт|образовани|знание|владение|умение)/i.test(l)) requirements.push(l);
    }
    const t = stems(text);
    const ranked = competencies.map((c) => {
      const key = new Set(stems(`${c.name} ${c.description} ${(c.indicators ?? []).join(" ")}`));
      return { c, hits: t.filter((s) => key.has(s)).length };
    }).filter((x) => x.hits > 0).sort((a, b) => b.hits - a.hits).slice(0, 5);
    const sum = ranked.reduce((s, x) => s + Math.sqrt(x.hits), 0) || 1;
    const weights = ranked.map((x) => Math.max(5, Math.round((Math.sqrt(x.hits) / sum) * 20) * 5));
    if (weights.length) weights[0] += 100 - weights.reduce((a, b) => a + b, 0);
    return {
      duties: duties.slice(0, 20), requirements: requirements.slice(0, 15),
      candidate_profile: requirements.length ? `Кандидат на должность «${title}»: ${requirements.slice(0, 4).join("; ")}.` : "Раздел с требованиями в документе не найден, заполните профиль вручную.",
      profile: ranked.map((x, i) => ({ competency_id: x.c.id, weight: weights[i], rationale: `Совпадений с описанием компетенции в тексте: ${x.hits}.` })),
      tests: [
        { title: `Профессиональный тест: ${title}`, kind: "professional" as const, description: "Вопросы по обязанностям и внутренним документам." },
        { title: "Ситуационные задачи", kind: "situational" as const, description: duties[0] ? `Кейс по обязанности: ${duties[0]}` : "Кейсы по типовым ситуациям должности." },
      ],
      questions: ranked.map((x) => ({ competency_id: x.c.id, text: defaultQuestion(x.c) })),
    };
  },
});

// ---------- Модуль 6 ----------
export const generateJd = op({
  name: "job_description_generation", version: "1",
  schema: z.object({ content: z.string(), profile: z.array(z.object({ competency_id: z.number().int(), weight: z.number(), rationale: z.string() })) }),
  instructions: "Составь проект должностной инструкции с разделами: 1. Общие положения; 2. Должностные обязанности; 3. Требования к квалификации; 4. Права; 5. Ответственность. Учитывай корпоративные документы. Предложи профиль из 3–6 компетенций списка, сумма весов 100.",
  prompt: (i: { title: string; duties: string; competencies: Comp[]; context: Chunk[] }) =>
    `Должность: ${i.title}\nОбязанности:\n${i.duties}\nКомпетенции:\n${compList(i.competencies)}\n${i.context.map((c) => data(c.document, c.text)).join("\n")}`,
  local: ({ title, duties, competencies, context }) => {
    const list = duties.split(/[\n;]+/).map(clean).filter(Boolean);
    const a = analyzeJd.local({ title, text: `Обязанности\n${list.join("\n")}`, competencies });
    return {
      content: `ДОЛЖНОСТНАЯ ИНСТРУКЦИЯ\n${title}\n\n1. Общие положения\n1.1. Настоящая инструкция определяет обязанности, права и ответственность должности «${title}».\n1.2. Работник подчиняется руководителю подразделения.\n\n2. Должностные обязанности\n${list.map((d, i) => `2.${i + 1}. ${d[0].toUpperCase()}${d.slice(1).replace(/[.;]$/, "")}.`).join("\n")}\n\n3. Требования к квалификации\n3.1. [Заполните: образование, опыт, профессиональные знания.]\n\n4. Права\n4.1. Запрашивать информацию и ресурсы, необходимые для выполнения обязанностей.\n4.2. Вносить предложения по улучшению работы.\n\n5. Ответственность\n5.1. За неисполнение обязанностей, предусмотренных настоящей инструкцией, в пределах действующего законодательства.${context.length ? `\n\nСвязанные внутренние документы: ${[...new Set(context.map((c) => c.document))].join("; ")}.` : ""}`,
      profile: a.profile,
    };
  },
});

// ---------- AI-скрининг резюме ----------
export const screenResume = op({
  name: "resume_screening", version: "1",
  schema: z.object({ score: z.number().min(0).max(100).nullable(), matched: z.array(z.string()), missing: z.array(z.string()), rationale: z.string() }),
  instructions: "Сопоставь резюме с требованиями вакансии. score — 0–100, степень подтверждения требований фактами резюме. matched — подтверждённые требования с фактом, missing — неподтверждённые. score=null, если требований или резюме нет.",
  prompt: (i: { title: string; requirements: string; resume: string; competencies: Comp[] }) => `Вакансия: ${i.title}\nТребования:\n${i.requirements}\nКомпетенции:\n${compList(i.competencies)}\n${data("резюме", i.resume)}`,
  local: ({ requirements, resume }) => {
    const reqs = requirements.split(/[\n;]+/).map(clean).filter((r) => stems(r).length > 0);
    if (!reqs.length || !resume.trim()) return { score: null, matched: [], missing: reqs, rationale: !reqs.length ? "У вакансии не заполнены требования." : "В карточке нет текста резюме." };
    const set = new Set(stems(resume));
    const matched = reqs.filter((r) => coverage(r, set) >= 0.5);
    const missing = reqs.filter((r) => !matched.includes(r));
    return { score: Math.round((matched.length / reqs.length) * 100), matched, missing, rationale: `По ключевым словам в резюме найдены ${matched.length} из ${reqs.length} требований. Смысл формулировок не анализировался — проверьте неподтверждённые пункты.` };
  },
});

// ---------- Модуль 8 ----------
export const QuestionDraft = z.object({
  type: z.enum(["single", "open", "case"]), competency_id: z.number().int().nullable(), text: z.string(),
  options: z.array(z.string()), correct: z.number().int().nullable(), source: z.string().nullable(),
});
export const generateTest = op({
  name: "test_generation", version: "1", schema: z.object({ questions: z.array(QuestionDraft) }),
  instructions: "Составь 8–12 вопросов теста: single (4 варианта, correct — индекс верного с нуля), open и case (options=[], correct=null). Привязывай к компетенциям по id. В вопросах по внутренним документам указывай source — точное название документа; иначе source=null. Верный ответ single должен однозначно следовать из источника или общепринятых знаний профессии.",
  prompt: (i: { title: string; description: string; competencies: Comp[]; context: Chunk[] }) => `Вакансия: ${i.title}\n${i.description}\nКомпетенции:\n${compList(i.competencies)}\n${i.context.map((c) => data(c.document, c.text)).join("\n")}`,
  local: ({ title, competencies, context }) => ({
    questions: [
      ...context.slice(0, 5).map((c) => {
        const first = c.text.split(/\n|(?<=[.!?])\s/).map((s) => s.trim()).find((s) => s.length > 20) ?? c.text.slice(0, 120);
        return { type: "open" as const, competency_id: competencies.find((x) => /профессион/i.test(x.name))?.id ?? null, text: `Как вы будете действовать на должности «${title}», соблюдая требование: «${first.slice(0, 220)}»? Опишите порядок шагов.`, options: [], correct: null, source: c.document };
      }),
      ...competencies.map((c) => ({ type: "case" as const, competency_id: c.id, text: `Ситуация на должности «${title}», где требуется «${c.name}» (${c.description.toLowerCase()}): сроки сжаты, а данных не хватает. Что вы сделаете в первую очередь и почему?`, options: [], correct: null, source: null })),
    ],
  }),
});
export const gradeAnswers = op({
  name: "test_grading", version: "1",
  schema: z.object({ grades: z.array(z.object({ question_id: z.string(), score: z.number().min(0).max(100).nullable(), rationale: z.string() })) }),
  instructions: "Оцени открытые ответы по шкале 0–100: полнота, корректность, применимость. Для каждого ответа дай краткое обоснование. Пустой ответ — 0.",
  prompt: (i: { items: { question_id: string; question: string; answer: string }[] }) => i.items.map((x) => `question_id=${x.question_id}\nВопрос: ${x.question}\n${data("ответ кандидата", x.answer)}`).join("\n\n"),
  local: ({ items }) => ({ grades: items.map((x) => x.answer.trim()
    ? { question_id: x.question_id, score: null, rationale: "Локальный режим не оценивает открытые ответы. Поставьте балл вручную." }
    : { question_id: x.question_id, score: 0, rationale: "Ответ не дан." }) }),
});

// ---------- Модуль 9 ----------
export const InterviewResult = z.object({
  scores: z.array(z.object({ competency_id: z.number().int(), score: z.number().min(1).max(5).nullable(), rationale: z.string() })),
  observations: z.array(z.string()), red_flags: z.array(z.string()), next_questions: z.array(z.string()),
  recommendation: z.enum(["advance", "clarify", "decline"]), rationale: z.string(),
});
export const evaluateInterview = op({
  name: "interview_evaluation", version: "1", schema: InterviewResult,
  instructions: "Оцени предварительное текстовое интервью по компетенциям (1–5, null — если ответ не даёт оснований). Красный флаг — только конкретный факт или противоречие из ответа, не стиль речи и не ошибки языка. Предложи вопросы для основного собеседования. recommendation: advance / clarify / decline.",
  prompt: (i: { title: string; competencies: Comp[]; qa: { competency_id: number; question: string; answer: string }[] }) => `Вакансия: ${i.title}\nКомпетенции:\n${compList(i.competencies)}\n${i.qa.map((x) => `competency_id=${x.competency_id}\nВопрос: ${x.question}\n${data("ответ кандидата", x.answer)}`).join("\n\n")}`,
  local: ({ competencies, qa }) => {
    const weak = qa.filter((x) => x.answer.trim().split(/\s+/).length < 15);
    const name = (id: number) => competencies.find((c) => c.id === id)?.name ?? "без компетенции";
    return {
      scores: competencies.map((c) => ({ competency_id: c.id, score: null, rationale: "Локальный режим не оценивает смысл ответов. Прочитайте стенограмму." })),
      observations: [`Получены ответы на ${qa.filter((x) => x.answer.trim()).length} из ${qa.length} вопросов.`, ...weak.map((x) => `Краткий ответ или нет ответа: «${name(x.competency_id)}».`)],
      red_flags: [], next_questions: weak.map((x) => `Уточните подробнее: ${x.question}`),
      recommendation: "clarify" as const, rationale: "Автоматическая оценка смысла недоступна без LLM, нужен просмотр HR.",
    };
  },
});

// ---------- Модуль 10: факты считает код, AI пишет выводы ----------
export interface CompareRow { competency_id: number; name: string; weight: number; hr: number | null; manager: number | null; diff: number | null; test: number | null; interview: number | null; status: "confirmed" | "check" | "diverge" }
export const summarize = op({
  name: "summary_report", version: "1", schema: z.object({ summary: z.string(), recommendation: z.enum(["hire", "reject", "reserve", "extra"]), rationale: z.string(), open_questions: z.array(z.string()) }),
  instructions: "Подготовь сводный отчёт для решения о найме. Опирайся только на таблицу и комментарии. Явно назови совпадения, расхождения и то, что осталось без ответа.",
  prompt: (i: { title: string; rows: CompareRow[]; hr: { comment: string; recommendation: string }; manager: { comment: string; recommendation: string }; unanswered: string[]; weighted: number }) =>
    `Вакансия: ${i.title}\nВзвешенный балл интервью (1–5): ${i.weighted}\nТаблица:\n${i.rows.map((r) => JSON.stringify(r)).join("\n")}\n${data("комментарий HR", `${i.hr.recommendation}: ${i.hr.comment}`)}\n${data("комментарий руководителя", `${i.manager.recommendation}: ${i.manager.comment}`)}\nБез ответа: ${i.unanswered.join("; ") || "нет"}`,
  local: ({ rows, hr, manager, unanswered, weighted }) => {
    const by = (s: string) => rows.filter((r) => r.status === s).map((r) => r.name);
    const diverge = by("diverge"), check = by("check");
    const recommendation = hr.recommendation !== manager.recommendation || diverge.length ? "extra" : (hr.recommendation as "hire" | "reject" | "reserve" | "extra");
    return {
      summary: `Средневзвешенная оценка — ${weighted} из 5. Подтверждены: ${by("confirmed").join(", ") || "нет"}. Требуют проверки: ${check.join(", ") || "нет"}. Оценки расходятся: ${diverge.join(", ") || "нет"}.`,
      recommendation, rationale: recommendation === "extra" ? "Мнения HR и руководителя расходятся, сначала обсудите расхождения." : "HR и руководитель дали одинаковую рекомендацию, существенных расхождений нет.",
      open_questions: [...unanswered, ...diverge.map((n) => `Обсудить расхождение: ${n}`), ...check.map((n) => `Дополнительно проверить: ${n}`)],
    };
  },
});

// ---------- Модуль 12: соответствие другим должностям ----------
export const matchPositions = op({
  name: "talent_matching", version: "1", schema: z.object({ matches: z.array(z.object({ position_id: z.number().int(), score: z.number().min(0).max(100), rationale: z.string() })) }),
  instructions: "Определи, каким из должностей соответствуют подтверждённые компетенции кандидата. Верни только должности с score от 60, с обоснованием.",
  prompt: (i: { scores: { competency_id: number; name: string; score: number }[]; positions: { id: number; title: string; profile: { competency_id: number; weight: number }[] }[] }) => `Оценки компетенций (1–5): ${JSON.stringify(i.scores)}\nДолжности: ${JSON.stringify(i.positions)}`,
  local: ({ scores, positions }) => ({
    matches: positions.flatMap((p) => {
      const known = p.profile.filter((x) => scores.some((s) => s.competency_id === x.competency_id));
      const total = p.profile.reduce((s, x) => s + x.weight, 0), kw = known.reduce((s, x) => s + x.weight, 0);
      if (!total || kw / total < 0.5) return [];
      const score = Math.round(known.reduce((s, x) => s + x.weight * scores.find((y) => y.competency_id === x.competency_id)!.score, 0) / kw * 20);
      return score >= 60 ? [{ position_id: p.id, score, rationale: `Оценено ${Math.round((kw / total) * 100)}% профиля должности, взвешенный балл ${(score / 20).toFixed(1)} из 5.` }] : [];
    }).sort((a, b) => b.score - a.score).slice(0, 5),
  }),
});

// ---------- Модуль 13: риски адаптации ----------
export const SURVEY_QUESTIONS = [
  { id: "clarity", text: "Насколько понятны обязанности?", hint: "1 — непонятны, 5 — полностью понятны" },
  { id: "training", text: "Достаточно ли обучения?", hint: "1 — совсем не хватает, 5 — достаточно" },
  { id: "ease", text: "Насколько легко справляться с работой?", hint: "1 — много сложностей, 5 — сложностей нет" },
  { id: "tasks", text: "Выполняются ли поставленные задачи?", hint: "1 — не выполняются, 5 — выполняются в срок" },
];
export const assessRisk = op({
  name: "onboarding_risk", version: "1", schema: z.object({ level: z.enum(["low", "medium", "high"]), signals: z.array(z.string()), actions: z.array(z.string()) }),
  instructions: "Оцени риск неуспешной адаптации по опросам и выполнению плана. signals — конкретные факты, actions — что сделать HR и руководителю.",
  prompt: (i: { surveys: { day: number; respondent: string; answers: Record<string, number>; comment: string }[]; overdue: string[]; missed: string[] }) =>
    `Опросы (1–5):\n${i.surveys.map((s) => `день ${s.day}, ${s.respondent}: ${JSON.stringify(s.answers)} ${data("комментарий", s.comment)}`).join("\n")}\nПросрочено: ${i.overdue.join("; ") || "нет"}\nНе заполнены опросы: ${i.missed.join("; ") || "нет"}`,
  local: ({ surveys, overdue, missed }) => {
    const who = (r: string) => (r === "employee" ? "сотрудник" : "руководитель");
    const low = surveys.flatMap((s) => SURVEY_QUESTIONS.filter((q) => (s.answers[q.id] ?? 5) <= 2).map((q) => `День ${s.day}, ${who(s.respondent)}: «${q.text}» — ${s.answers[q.id]} из 5`));
    const points = low.length * 2 + Math.min(3, overdue.length) + missed.length;
    return {
      level: points >= 4 ? "high" as const : points >= 2 ? "medium" as const : "low" as const,
      signals: [...low, ...overdue.map((x) => `Просрочено: ${x}`), ...missed.map((x) => `Не заполнен опрос: ${x}`)],
      actions: points >= 2 ? ["Провести встречу HR, руководителя и сотрудника", ...(low.some((l) => l.includes("обязанности")) ? ["Уточнить обязанности и ожидания на испытательный срок"] : []), ...(low.some((l) => l.includes("обучения")) ? ["Назначить дополнительное обучение или наставника"] : [])] : [],
    };
  },
});
