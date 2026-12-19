// Серверная часть демо. Базу открывает только одна вкладка, остальные обращаются к ней через BroadcastChannel.
import { openDb } from "../server/core.ts";
import { adminRoutes } from "../server/routes-admin.ts";
import { assessRoutes } from "../server/routes-assess.ts";
import { insightRoutes } from "../server/routes-insight.ts";
import { portalRoutes } from "../server/routes-portal.ts";
import { recruitRoutes } from "../server/routes-recruit.ts";
import { startScheduler } from "../server/scheduler.ts";
import { ensureDemoOwner, seedDemo } from "../server/seed.ts";
import { createApp, type DemoRequest, type DemoResponse } from "./http.ts";
import { FILES_DB, loadFiles } from "./node-fs.ts";
import { DATA_DB } from "./pglite.ts";

const RESET = "persona-demo-reset";
const drop = (name: string) => new Promise<void>((ok, no) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = () => ok(); r.onerror = () => no(r.error); });

async function start() {
  if (localStorage.getItem(RESET)) {
    await Promise.all([drop(`/pglite/${DATA_DB}`), drop(FILES_DB)]);
    localStorage.removeItem(RESET);
  }
  await loadFiles();
  const db = await openDb(), [{ n }] = await db.query("SELECT count(*)::int n FROM users");
  if (n === 0) await seedDemo();
  await ensureDemoOwner();
  const app = createApp(), fastify = app as any;
  adminRoutes(fastify); recruitRoutes(fastify); assessRoutes(fastify); portalRoutes(fastify); insightRoutes(fastify);
  startScheduler(console.error);
  return app;
}

type Message = { t: "request"; id: string; r: DemoRequest } | { t: "response"; id: string; r: DemoResponse } | { t: "ready" | "hello" | "reset" };
const channel = new BroadcastChannel("persona-demo"), tell = (m: Message) => channel.postMessage(m);
const waiting = new Map<string, { r: DemoRequest; ok: (r: DemoResponse) => void }>();
let server: Awaited<ReturnType<typeof start>> | undefined, resolveReady: () => void, rejectReady: (e: unknown) => void;
export const ready = new Promise<void>((ok, no) => { resolveReady = ok; rejectReady = no; });

channel.onmessage = async ({ data: m }: MessageEvent<Message>) => {
  if (m.t === "reset") location.reload();
  else if (m.t === "hello") { if (server) tell({ t: "ready" }); }
  else if (m.t === "ready") { resolveReady(); for (const [id, w] of waiting) tell({ t: "request", id, r: w.r }); }
  else if (m.t === "request") { if (server) tell({ t: "response", id: m.id, r: await server.handle(m.r) }); }
  else if (m.t === "response") { waiting.get(m.id)?.ok(m.r); waiting.delete(m.id); }
};

async function lead() {
  try { server = await start(); } catch (e) { rejectReady(e); return; }
  for (const [id, w] of waiting) { waiting.delete(id); void server.handle(w.r).then(w.ok); }
  resolveReady(); tell({ t: "ready" });
  await new Promise(() => {}); // блокировка держится, пока вкладка открыта
}
if (navigator.locks) void navigator.locks.request("persona-demo", lead); else void lead();
tell({ t: "hello" });

export const request = (r: DemoRequest): Promise<DemoResponse> =>
  server ? server.handle(r) : new Promise((ok) => { const id = crypto.randomUUID(); waiting.set(id, { r, ok }); tell({ t: "request", id, r }); });

/** Удаляет все данные демо в этом браузере: базу чистит первая вкладка, открывшая её после перезагрузки. */
export function reset() {
  localStorage.setItem(RESET, "1");
  tell({ t: "reset" }); location.reload();
}
