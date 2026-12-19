import cookie from "@fastify/cookie";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { existsSync } from "node:fs";
import path from "node:path";
import { config, HttpError, ROOT } from "./core.ts";
import { adminRoutes } from "./routes-admin.ts";
import { assessRoutes } from "./routes-assess.ts";
import { insightRoutes } from "./routes-insight.ts";
import { portalRoutes } from "./routes-portal.ts";
import { recruitRoutes } from "./routes-recruit.ts";

export async function buildApp(opts: { logger?: boolean } = {}) {
  // Адреса портала содержат секретный токен, поэтому URL в журнал не пишем.
  const app = Fastify({ logger: opts.logger ? { level: "warn", serializers: { req: (r: any) => ({ method: r.method, route: r.routeOptions?.url }) } } : false, bodyLimit: 2 * 1024 * 1024 });
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: 15 * 1024 * 1024, files: 1, fieldSize: 1024 * 1024 } });
  await app.register(rateLimit, { global: false });

  app.addHook("onRequest", async (req, reply) => {
    reply.headers({ "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer", "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'" });
    if (req.url.startsWith("/api/")) reply.header("cache-control", "no-store");
    // CSRF: изменяющие запросы из браузера принимаем только со своего адреса.
    const origin = req.headers.origin;
    if (origin && !["GET", "HEAD"].includes(req.method) && new URL(origin).host !== req.headers.host && origin !== config.publicUrl) throw new HttpError(403, "Запрос с чужого сайта отклонён");
  });
  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message, ...((err as any).duplicates ? { duplicates: (err as any).duplicates } : {}) });
    if (err.code === "23505") return reply.status(409).send({ error: "Такая запись уже существует" });
    if (err.code === "23503") return reply.status(400).send({ error: "Указана несуществующая связанная запись" });
    if (err.code === "FST_REQ_FILE_TOO_LARGE") return reply.status(413).send({ error: "Файл больше 15 МБ" });
    if (err.statusCode === 429) return reply.status(429).send({ error: "Слишком много запросов, подождите немного" });
    if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ error: "Некорректный запрос" });
    req.log.error(err);
    if (!opts.logger) console.error(err);
    return reply.status(500).send({ error: "Внутренняя ошибка сервера" });
  });

  adminRoutes(app); recruitRoutes(app); assessRoutes(app); portalRoutes(app); insightRoutes(app);
  app.get("/api/health", async () => ({ ok: true }));

  const dist = path.join(ROOT, "dist");
  if (existsSync(dist)) await app.register(fastifyStatic, { root: dist });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith("/api/") || req.method !== "GET" || !existsSync(dist)) return reply.status(404).send({ error: "Не найдено" });
    return reply.sendFile("index.html");
  });
  return app;
}
