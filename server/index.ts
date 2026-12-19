import { buildApp } from "./app.ts";
import { config, openDb } from "./core.ts";
import { startScheduler } from "./scheduler.ts";
import { ensureDemoOwner, seedBase, seedDemo } from "./seed.ts";

const db = await openDb();
const [{ n }] = await db.query("SELECT count(*)::int n FROM users");
if (n === 0) {
  if (process.env.SEED_DEMO === "1") { await seedDemo(); console.log("Созданы демо-данные. Учётные записи описаны в server/seed.ts"); }
  else if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) { await seedBase(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD); console.log("Создан администратор"); }
  else { console.error("База пуста. Задайте ADMIN_EMAIL и ADMIN_PASSWORD в .env или SEED_DEMO=1 для демо-данных."); process.exit(1); }
}
const local = ["127.0.0.1", "localhost", "::1"].includes(config.host) && !process.env.PUBLIC_URL;
if (process.env.SEED_DEMO === "1" && local) await ensureDemoOwner();
const app = await buildApp({ logger: true });
await app.listen({ host: config.host, port: config.port });
const stop = startScheduler((e) => app.log.error(e));
console.log(`personaAI: http://localhost:${config.port}`);
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, async () => { stop(); await app.close(); await db.close(); process.exit(0); });
