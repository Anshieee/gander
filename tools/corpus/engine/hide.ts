const SYMBOLS = 2, UNWIND_TABLE = 0x6474e550;
const NO_BYTES = 8, PLAIN = 1, NOTHING = 0;

/** The program without its symbols, as `strip` leaves it, and also without .eh_frame when `unwind` is true. The addresses stay the same. */
export function hide(bytes: Uint8Array, unwind: boolean): Uint8Array {
  const result = bytes.slice();
  const view = new DataView(result.buffer);
  const table = (offset: bigint, size: number, count: number) => Array.from({ length: count }, (_, i) => Number(offset) + i * size).filter((at) => at + size <= result.length);
  const sections = table(view.getBigUint64(40, true), 64, view.getUint16(60, true));
  const names = sections[view.getUint16(62, true)];
  const strings = names === undefined ? 0 : Number(view.getBigUint64(names + 24, true));
  const nameOf = (section: number) => {
    const start = strings + view.getUint32(section, true);
    return new TextDecoder().decode(result.subarray(start, result.indexOf(0, start)));
  };
  for (const at of sections) {
    if (view.getUint32(at + 4, true) === SYMBOLS) view.setUint32(at + 4, PLAIN, true);
    if (unwind && nameOf(at) === ".eh_frame") view.setUint32(at + 4, NO_BYTES, true);
  }
  if (!unwind) return result;
  for (const at of table(view.getBigUint64(32, true), 56, view.getUint16(56, true))) if (view.getUint32(at, true) === UNWIND_TABLE) view.setUint32(at, NOTHING, true);
  return result;
}
