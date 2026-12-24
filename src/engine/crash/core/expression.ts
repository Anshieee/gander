export interface Machine {
  registers: readonly (bigint | null)[];
  /** The 8 bytes at an address. null: they are not known. */
  load(at: bigint): bigint | null;
}

const unsigned = (value: bigint) => BigInt.asUintN(64, value);
const signed = (value: bigint) => BigInt.asIntN(64, value);

const BINARY: Record<number, (a: bigint, b: bigint) => bigint> = {
  0x1a: (a, b) => a & b, 0x1c: (a, b) => a - b, 0x1e: (a, b) => a * b, 0x21: (a, b) => a | b, 0x22: (a, b) => a + b,
  0x24: (a, b) => (b < 64n ? a << b : 0n), 0x25: (a, b) => (b < 64n ? a >> b : 0n), 0x27: (a, b) => a ^ b,
  0x29: (a, b) => BigInt(signed(a) === signed(b)), 0x2a: (a, b) => BigInt(signed(a) >= signed(b)), 0x2b: (a, b) => BigInt(signed(a) > signed(b)),
  0x2c: (a, b) => BigInt(signed(a) <= signed(b)), 0x2d: (a, b) => BigInt(signed(a) < signed(b)), 0x2e: (a, b) => BigInt(signed(a) !== signed(b)),
};

/** Computes an expression of DWARF, with the operations that assemblers and libc use to describe the stack. null: it cannot. */
export function evaluate(expression: Uint8Array, { registers, load }: Machine, start: readonly bigint[] = []): bigint | null {
  const stack = [...start];
  const view = new DataView(expression.buffer, expression.byteOffset, expression.byteLength);
  let at = 0;
  const leb = (isSigned: boolean) => {
    let value = 0n;
    for (let shift = 0n; at < expression.length; shift += 7n) {
      const byte = expression[at++]!;
      value |= BigInt(byte & 0x7f) << shift;
      if (byte < 0x80) return isSigned ? BigInt.asIntN(Number(shift) + 7, value) : value;
    }
    return 0n;
  };
  while (at < expression.length) {
    const code = expression[at++]!;
    let value: bigint | null | undefined;
    if (code >= 0x30 && code <= 0x4f) value = BigInt(code - 0x30);
    else if (code >= 0x70 && code <= 0x8f) {
      const offset = leb(true);
      const register = registers[code - 0x70];
      value = register == null ? null : register + offset;
    } else if (Object.hasOwn(BINARY, code)) {
      const b = stack.pop();
      const a = stack.pop();
      value = a === undefined || b === undefined ? null : BINARY[code]!(a, b);
    } else if (code === 0x06) {
      const from = stack.pop();
      value = from === undefined ? null : load(from);
    } else if (code === 0x08 && at < expression.length) value = BigInt(view.getUint8(at++));
    else if (code === 0x09 && at < expression.length) value = BigInt(view.getInt8(at++));
    else if (code === 0x10) value = leb(false);
    else if (code === 0x11) value = leb(true);
    else if (code === 0x12) value = stack.at(-1);
    else if (code === 0x23) {
      const base = stack.pop();
      const offset = leb(false);
      value = base === undefined ? null : base + offset;
    }
    if (value == null) return null;
    stack.push(unsigned(value));
  }
  return stack.at(-1) ?? null;
}
