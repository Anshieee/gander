// PROTOTYPE. The first bytes of __text of a thin 64-bit Mach-O file.
export interface Code { bytes: Uint8Array; address: bigint; arm64: boolean }

export async function readCode(path: string, limit: number): Promise<Code> {
  const buffer = await Bun.file(path).arrayBuffer();
  const view = new DataView(buffer);
  const u32 = (at: number) => view.getUint32(at, true);
  for (let i = 0, at = 32; i < u32(16); i++, at += u32(at + 4)) {
    if (u32(at) !== 0x19) continue;
    for (let s = 0, sec = at + 72; s < u32(at + 64); s++, sec += 80) {
      if (!Buffer.from(buffer, sec, 7).equals(Buffer.from("__text\0"))) continue;
      const size = Math.min(limit, Number(view.getBigUint64(sec + 40, true)));
      return { bytes: new Uint8Array(buffer.slice(u32(sec + 48), u32(sec + 48) + size)), address: view.getBigUint64(sec + 32, true), arm64: u32(4) === 0x0100000c };
    }
  }
  throw new Error("no __text");
}
