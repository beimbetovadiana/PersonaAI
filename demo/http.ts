// Маленькая замена Fastify: те же маршруты и обработчики, но без сети.
import { errorResponse, HttpError } from "../server/core.ts";

export interface DemoRequest { method: string; url: string; body?: string; form?: [string, string | File][] }
export interface DemoResponse { status: number; headers: Record<string, string>; body: string | Uint8Array }
interface Route { method: string; re: RegExp; keys: string[]; pre?: (req: any, reply: any) => Promise<void>; run: (req: any, reply: any) => unknown }

const SID = "persona-demo-sid", MAX_FILE = 15 * 1024 * 1024;

class Reply {
  code = 200; head: Record<string, string> = {}; payload: any;
  status(n: number) { this.code = n; return this; }
  header(k: string, v: string) { this.head[k] = v; return this; }
  setCookie(_n: string, v: string) { localStorage.setItem(SID, v); return this; }
  clearCookie() { localStorage.removeItem(SID); return this; }
  send(p: unknown) { this.payload = p; return this; }
}

export function createApp() {
  const routes: Route[] = [];
  const add = (method: string) => (url: string, a: any, b?: any) => {
    const keys: string[] = [];
    const re = new RegExp(`^${url.replace(/\./g, "\\.").replace(/:(\w+)/g, (_m, k) => { keys.push(k); return "([^/]+)"; })}$`);
    routes.push({ method, re, keys, pre: b ? a.preHandler : undefined, run: b ?? a });
  };
  async function handle(r: DemoRequest): Promise<DemoResponse> {
    const reply = new Reply(), url = new URL(r.url, "http://demo");
    try {
      // Как в Fastify, маршрут без параметров важнее маршрута с параметрами.
      const route = routes.filter((x) => x.method === r.method && x.re.test(url.pathname)).sort((x, y) => x.keys.length - y.keys.length)[0];
      if (!route) throw new HttpError(404, "Не найдено");
      const m = route.re.exec(url.pathname)!;
      let body: unknown;
      if (r.body) try { body = JSON.parse(r.body); } catch { throw new HttpError(400, "Некорректный запрос"); }
      const sid = localStorage.getItem(SID);
      const req = {
        method: r.method, url: r.url, body, headers: {}, cookies: sid ? { sid } : {}, query: Object.fromEntries(url.searchParams),
        params: Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])),
        async *parts() {
          if (!r.form) throw new HttpError(400, "Некорректный запрос");
          for (const [fieldname, v] of r.form) {
            if (typeof v === "string") { yield { type: "field", fieldname, value: v }; continue; }
            if (v.size > MAX_FILE) throw new HttpError(413, "Файл больше 15 МБ");
            yield { type: "file", fieldname, filename: v.name, mimetype: v.type || "application/octet-stream", toBuffer: async () => Buffer.from(await v.arrayBuffer()) };
          }
        },
      };
      await route.pre?.(req, reply);
      const out = await route.run(req, reply), data = out === reply ? reply.payload : out;
      if (typeof data === "string" || data instanceof Uint8Array) return { status: reply.code, headers: reply.head, body: data };
      return { status: reply.code, headers: { "content-type": "application/json; charset=utf-8", ...reply.head }, body: data === undefined ? "" : JSON.stringify(data) };
    } catch (e) {
      const known = errorResponse(e);
      if (!known) console.error(e);
      return { status: known?.status ?? 500, headers: { "content-type": "application/json" }, body: JSON.stringify(known?.body ?? { error: "Внутренняя ошибка демо-версии" }) };
    }
  }
  return { get: add("GET"), post: add("POST"), put: add("PUT"), delete: add("DELETE"), handle };
}
