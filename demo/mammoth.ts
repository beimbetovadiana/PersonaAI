// Браузерная сборка принимает arrayBuffer, серверный код передаёт buffer.
import * as lib from "../node_modules/mammoth/lib/index.js";

const m: any = (lib as any).default ?? lib;
export default { extractRawText: ({ buffer }: { buffer: Uint8Array }) => m.extractRawText({ arrayBuffer: new Uint8Array(buffer).buffer }) };
