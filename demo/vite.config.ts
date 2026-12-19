// Демо для GitHub Pages: сервер и база работают в браузере посетителя. Node-модули заменены на браузерные.
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const at = (f: string) => fileURLToPath(new URL(f, import.meta.url));
const exact = (id: string, file: string) => ({ find: new RegExp(`^${id.replace(/[/.]/g, "\\$&")}$`), replacement: at(file) });

export default defineConfig({
  root: at(".."),
  base: "/PersonaAI/",
  define: { "process.env": "globalThis.__demoEnv" },
  plugins: [react(), { name: "demo-entry", transformIndexHtml: { order: "pre", handler: (html) => html.replace("/web/main.tsx", "/demo/main.ts") } }],
  resolve: {
    alias: [
      exact("node:crypto", "./node-crypto.ts"), exact("node:fs", "./node-fs.ts"), exact("node:fs/promises", "./node-fs.ts"),
      exact("node:path", "./node-path.ts"), exact("node:url", "./node-path.ts"),
      exact("@electric-sql/pglite", "./pglite.ts"), exact("mammoth", "./mammoth.ts"), exact("write-excel-file/node", "./excel.ts"),
      exact("react-router-dom", "./router.ts"),
      ...["@anthropic-ai/sdk", "@anthropic-ai/sdk/helpers/beta/zod", "pg", "nodemailer"].map((m) => exact(m, "./unavailable.ts")),
    ],
  },
  build: { outDir: at("../dist-demo"), emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 4000 },
});
