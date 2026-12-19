import { useState } from "react";
import { Act, api, Field, Modal } from "./lib.tsx";

const TYPE = { single: "Один верный ответ", open: "Открытый вопрос", case: "Ситуационная задача" };
export function TestEditor({ test, competencies, onClose }: { test: any; competencies: any[]; onClose: () => void }) {
  const [t, setT] = useState({ title: test.title, time_limit_min: test.time_limit_min, max_attempts: test.max_attempts }), [qs, setQs] = useState<any[]>(test.questions);
  const set = (i: number, p: object) => setQs(qs.map((q, n) => (n === i ? { ...q, ...p } : q)));
  const save = (approve: boolean) => async () => { await api(`/api/tests/${test.id}`, "PUT", { ...t, questions: qs, approve }); onClose(); };
  return <Modal wide title={test.ai_generated ? "Тест: черновик AI, проверьте каждый вопрос" : "Тест"} onClose={onClose}><div className="form">
    <div className="cols"><Field label="Название"><input value={t.title} onChange={(e) => setT({ ...t, title: e.target.value })} /></Field><Field label="Время, минут"><input type="number" min={1} value={t.time_limit_min} onChange={(e) => setT({ ...t, time_limit_min: Number(e.target.value) })} /></Field><Field label="Попыток"><input type="number" min={1} max={10} value={t.max_attempts} onChange={(e) => setT({ ...t, max_attempts: Number(e.target.value) })} /></Field></div>
    {qs.map((q, i) => <div className="q form" key={q.id}><div className="cols">
      <Field label={`Вопрос ${i + 1}`}><select value={q.type} onChange={(e) => set(i, e.target.value === "single" ? { type: "single", options: q.options.length ? q.options : ["", ""], correct: q.correct ?? 0 } : { type: e.target.value, options: [], correct: null })}>{Object.entries(TYPE).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Field>
      <Field label="Компетенция"><select value={q.competency_id ?? ""} onChange={(e) => set(i, { competency_id: Number(e.target.value) || null })}><option value="">Не указана</option>{competencies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field></div>
      <textarea value={q.text} aria-label="Текст вопроса" onChange={(e) => set(i, { text: e.target.value })} />{q.source && <div className="small muted">Источник: {q.source}</div>}
      {q.type === "single" && <div className="stack" style={{ gap: 6 }}>{q.options.map((o: string, n: number) => <div className="row" style={{ flexWrap: "nowrap" }} key={n}><input type="radio" name={`c-${q.id}`} checked={q.correct === n} aria-label={`Вариант ${n + 1} верный`} onChange={() => set(i, { correct: n })} /><input value={o} aria-label={`Вариант ${n + 1}`} onChange={(e) => set(i, { options: q.options.map((x: string, m: number) => (m === n ? e.target.value : x)) })} />{q.options.length > 2 && <button type="button" onClick={() => set(i, { options: q.options.filter((_: string, m: number) => m !== n), correct: q.correct === n ? 0 : q.correct > n ? q.correct - 1 : q.correct })}>Убрать</button>}</div>)}<div><button type="button" onClick={() => set(i, { options: [...q.options, ""] })}>Добавить вариант</button></div></div>}
      <div><button type="button" onClick={() => setQs(qs.filter((_, n) => n !== i))}>Удалить вопрос</button></div></div>)}
    <div><button type="button" onClick={() => setQs([...qs, { id: crypto.randomUUID?.() ?? `q${Date.now()}`, type: "single", competency_id: competencies[0]?.id ?? null, text: "", options: ["", ""], correct: 0, source: null }])}>Добавить вопрос</button></div>
    <div className="row"><Act className="primary" done="Тест утверждён" run={save(true)}>Утвердить тест</Act><Act done="Черновик сохранён" run={save(false)}>Сохранить как черновик</Act></div></div></Modal>;
}
