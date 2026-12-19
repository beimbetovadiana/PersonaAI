const norm = (p: string) => {
  const out: string[] = [];
  for (const s of p.split("/")) { if (s === "..") out.pop(); else if (s && s !== ".") out.push(s); }
  return `/${out.join("/")}`;
};
const join = (...p: string[]) => norm(p.join("/"));
const resolve = (...p: string[]) => norm(p.reduce((a, b) => (b.startsWith("/") ? b : `${a}/${b}`), ""));
const dirname = (p: string) => norm(`${p}/..`);
const extname = (p: string) => /.\.[^./]*$/.exec(p)?.[0].slice(1) ?? "";
export default { join, resolve, dirname, extname };
export const fileURLToPath = (_url: string) => "/server/core.ts";
