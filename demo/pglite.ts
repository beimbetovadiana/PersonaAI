import { PGlite as Base } from "../node_modules/@electric-sql/pglite/dist/index.js";

export const DATA_DB = "persona-demo";
export class PGlite extends Base {
  constructor(o: any) { super({ ...o, dataDir: `idb://${DATA_DB}`, relaxedDurability: true }); }
}
