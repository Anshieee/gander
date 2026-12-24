import type { Target } from "../../debugger/index.ts";
import { type Address, address } from "../../shared/index.ts";

/** A function of libc used memory that it cannot, as the real one would. */
export class BadAccess extends Error {
  constructor(readonly how: "read" | "write", readonly address: Address) { super(); }
}

const PAGE = 0x1000;
/** The largest range that a function uses at once. More is a wrong size, and it stops at the first bad address. */
const MAX_PART = 2 ** 20;

/** The memory of the program, for what is as if it were its own code. */
export class ProgramMemory {
  constructor(private readonly target: Target, private readonly isReadOnly: (at: Address) => boolean) {}

  async read(at: bigint, size: bigint): Promise<Uint8Array> {
    const parts: Uint8Array[] = [];
    for (const [start, count] of partsOf(at, size)) parts.push((await this.target.read(start, count)) ?? (await this.fail("read", start, count)));
    return Buffer.concat(parts);
  }

  async write(at: bigint, bytes: Uint8Array): Promise<void> {
    let done = 0;
    for (const [start, count] of partsOf(at, BigInt(bytes.length))) {
      if ((await this.target.read(start, count)) === null) await this.fail("write", start, count);
      if (this.isReadOnly(start)) throw new BadAccess("write", start);
      await this.target.write(start, bytes.subarray(done, done + count));
      done += count;
    }
  }

  /** The text at an address without its zero. `limit`: how many bytes to look at. */
  async readText(at: bigint, limit = 2n ** 64n): Promise<Uint8Array> {
    const parts: Uint8Array[] = [];
    for (let left = limit; left > 0n;) {
      const count = BigInt(PAGE) - (at % BigInt(PAGE));
      const part = await this.read(at, count < left ? count : left);
      const end = part.indexOf(0);
      if (end >= 0) return Buffer.concat([...parts, part.subarray(0, end)]);
      parts.push(part);
      at += BigInt(part.length);
      left -= BigInt(part.length);
    }
    return Buffer.concat(parts);
  }

  /** Finds the first address of a range that does not exist. */
  private async fail(how: "read" | "write", start: Address, count: number): Promise<never> {
    for (let at = start; at < start + BigInt(count); at = address(at - (at % BigInt(PAGE)) + BigInt(PAGE))) {
      if ((await this.target.read(at, 1)) === null) throw new BadAccess(how, at);
    }
    throw new BadAccess(how, start);
  }
}

export function* partsOf(at: bigint, size: bigint): Generator<[Address, number], void> {
  for (let done = 0n; done < size; done += BigInt(MAX_PART)) yield [address(at + done), Number(size - done < BigInt(MAX_PART) ? size - done : BigInt(MAX_PART))];
}
