// Загружается первым: глобальные объекты, на которые рассчитывает серверный код.
import { Buffer } from "buffer";

const toString = Buffer.prototype.toString;
Buffer.prototype.toString = function (this: Buffer, enc?: any, ...rest: any[]) {
  if (enc !== "base64url") return toString.call(this, enc, ...rest);
  return toString.call(this, "base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
Object.assign(globalThis, {
  Buffer,
  // Адреса вида /#/portal/…: GitHub Pages не умеет отдавать одну страницу по разным путям.
  __demoEnv: { SEED_DEMO: "1", PUBLIC_URL: `${location.origin}${import.meta.env.BASE_URL}#` },
});
