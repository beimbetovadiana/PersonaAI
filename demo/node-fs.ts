// Файлы в памяти с копией в IndexedDB.
import schema from "../server/schema.sql?raw";

export const FILES_DB = "persona-demo-files";
const files = new Map<string, Uint8Array>([["/server/schema.sql", new TextEncoder().encode(schema)]]);
let idb: IDBDatabase | undefined;
const store = (mode: IDBTransactionMode) => idb!.transaction("files", mode).objectStore("files");
const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

export async function loadFiles() {
  const open = indexedDB.open(FILES_DB, 1);
  open.onupgradeneeded = () => open.result.createObjectStore("files");
  idb = await done(open);
  const s = store("readonly"), [keys, values] = await Promise.all([done(s.getAllKeys()), done(s.getAll())]);
  keys.forEach((k, i) => files.set(String(k), values[i]));
}

export const mkdirSync = (..._a: unknown[]) => {};
export const existsSync = (p: string) => files.has(p);
export function readFileSync(p: string, enc?: string): any {
  const f = files.get(p);
  if (!f) throw new Error(`Файл не найден: ${p}`);
  return enc ? new TextDecoder().decode(f) : Buffer.from(f);
}
export function writeFileSync(p: string, data: string | Uint8Array, ..._a: unknown[]) {
  const b = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
  files.set(p, b);
  store("readwrite").put(b, p);
}
export async function rm(p: string, ..._a: unknown[]) { files.delete(p); store("readwrite").delete(p); }
