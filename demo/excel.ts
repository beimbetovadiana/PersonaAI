import write from "write-excel-file/browser";

export default (sheets: any) => ({ toBuffer: async () => new Uint8Array(await (await (write as any)(sheets).toBlob()).arrayBuffer()) });
