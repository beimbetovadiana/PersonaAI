import "./env.ts";

const el = (tag: string, text = "", props: Record<string, unknown> = {}) => { const { style = "", ...rest } = props, e = Object.assign(document.createElement(tag), { textContent: text, ...rest }); e.style.cssText = String(style); return e; };
const note = (text: string) => el("p", text, { style: "font:16px system-ui;text-align:center;margin:20vh 20px" });
const root = document.getElementById("root")!;
root.append(note("Готовим демо-версию. Первый запуск может занять до минуты…"));

try {
  const { ready, request, reset } = await import("./backend.ts");
  await ready;
  const network = window.fetch.bind(window);
  const call = async (url: string, init: RequestInit = {}) => {
    const form = init.body instanceof FormData ? [...init.body.entries()] : undefined;
    const r = await request({ method: init.method ?? "GET", url, form, body: typeof init.body === "string" ? init.body : undefined });
    return new Response(r.body as BodyInit, { status: r.status, headers: r.headers });
  };
  window.fetch = (input, init) => (typeof input === "string" && input.startsWith("/api/") ? call(input, init) : network(input, init));

  // Обычные ссылки: файлы отдаём из браузера, страницы открываем через #.
  document.addEventListener("click", async (e) => {
    const a = (e.target as Element).closest?.("a"), href = a?.getAttribute("href");
    if (!href?.startsWith("/")) return;
    e.preventDefault();
    if (!href.startsWith("/api/")) { window.open(`${import.meta.env.BASE_URL}#${href}`, a!.target || "_self"); return; }
    const r = await call(href);
    if (!r.ok) { alert((await r.json()).error); return; }
    const cd = r.headers.get("content-disposition") ?? "", name = /filename\*=UTF-8''([^;]+)/.exec(cd)?.[1] ?? /filename="([^"]+)"/.exec(cd)?.[1] ?? "file";
    const url = URL.createObjectURL(await r.blob());
    el("a", "", { href: url, download: decodeURIComponent(name) }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });

  root.replaceChildren();
  await import("../web/main.tsx");
  const bar = el("div", "Демо: вымышленные данные хранятся только в этом браузере. Вход: login / 123456 ", { style: "padding:8px 14px;font:13px system-ui;text-align:center;background:#fff3cd;color:#4a3b00" });
  bar.append(el("button", "Сбросить", { type: "button", style: "font:inherit;padding:2px 8px;margin-left:6px;background:#fff;color:#4a3b00;border:1px solid #b59b4a;border-radius:6px;cursor:pointer", onclick: () => { if (confirm("Удалить все изменения и вернуть исходные демо-данные?")) reset(); } }));
  document.body.prepend(bar);
} catch (e) {
  console.error(e);
  root.replaceChildren(note("Не удалось запустить демо. Откройте страницу в свежей версии Chrome, Edge, Firefox или Safari, не в режиме инкогнито."));
}
