import { scrypt } from "@noble/hashes/scrypt.js";
import { sha256 } from "@noble/hashes/sha2.js";

const bytes = (v: string) => new TextEncoder().encode(v);
export const createHash = (_alg: string) => ({ update: (s: string) => ({ digest: (enc: "hex") => Buffer.from(sha256(bytes(s))).toString(enc) }) });
export const randomBytes = (n: number) => Buffer.from(crypto.getRandomValues(new Uint8Array(n)));
export const scryptSync = (p: string, salt: string, len: number) => Buffer.from(scrypt(bytes(p), bytes(salt), { N: 16384, r: 8, p: 1, dkLen: len }));
export const timingSafeEqual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

// Файлы демо не покидают браузер, а ключ лежал бы рядом с ними, поэтому здесь они не шифруются.
const plain = (..._a: unknown[]) => ({ update: (b: Uint8Array) => Buffer.from(b), final: () => Buffer.alloc(0), getAuthTag: () => Buffer.alloc(16), setAuthTag() {} });
export const createCipheriv = plain, createDecipheriv = plain;
