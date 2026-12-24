import type { Address, Channel } from "../shared/index.ts";
import { Connection } from "./gdb/connection.ts";
import { readRegisterPlaces, type RegisterPlace } from "./gdb/registers.ts";
import { parseStop, type Stop } from "./stop.ts";

const MAX_WRITE = 2 ** 20;

/** The bytes of each register by its name, such as `rax`. The least significant byte is the first. */
export type RegisterValues = ReadonlyMap<string, Uint8Array>;

/** What the program can do with a range of memory. */
interface Access { read: boolean; write: boolean; execute: boolean }

/** Something that runs and can be controlled. All its addresses are those that the program sees. */
export class Target {
  private constructor(private readonly connection: Connection, private readonly places: readonly RegisterPlace[]) {}

  static async connect(channel: Channel): Promise<Target> {
    const connection = new Connection(channel);
    await connection.ask("QStartNoAckMode");
    await connection.ask("qSupported:swbreak+;hwbreak+;qXfer:features:read+");
    return new Target(connection, await readRegisterPlaces(connection));
  }

  async registers(): Promise<RegisterValues> {
    const bytes = Uint8Array.fromHex(await this.connection.ask("g"));
    return new Map(this.places.map(({ name, offset, size }) => [name, bytes.subarray(offset, offset + size)]));
  }

  /** `name` is one of `registers`. false: the target does not change it. */
  async setRegister(name: string, value: Uint8Array): Promise<boolean> {
    const { number } = this.places.find((place) => place.name === name)!;
    return (await this.connection.ask(`P${number.toString(16)}=${value.toHex()}`)) === "OK";
  }

  /** null: some of the memory does not exist. */
  async read(at: Address, size: number): Promise<Uint8Array | null> {
    const answer = await this.connection.ask(`m${at.toString(16)},${size.toString(16)}`);
    return answer.length === 2 * size ? Uint8Array.fromHex(answer) : null;
  }

  /** false: the target does not change some of the memory. */
  async write(at: Address, bytes: Uint8Array): Promise<boolean> {
    const answers: Promise<string>[] = [];
    for (let start = 0; start < bytes.length; start += MAX_WRITE) {
      const part = bytes.subarray(start, start + MAX_WRITE);
      answers.push(this.connection.ask(`X${(at + BigInt(start)).toString(16)},${part.length.toString(16)}:`, part));
    }
    return (await Promise.all(answers)).every((answer) => answer === "OK");
  }

  /** Adds memory with zeros. Only our emulator can. false: there is something at the address already. */
  async map(at: Address, size: bigint, { read, write, execute }: Access): Promise<boolean> {
    const letters = `${read ? "r" : ""}${write ? "w" : ""}${execute ? "x" : ""}`;
    return (await this.connection.ask(`QGander.map:${at.toString(16)},${size.toString(16)},${letters}`)) === "OK";
  }

  /** Takes away memory that `map` added, in whole pages. */
  async unmap(at: Address, size: bigint): Promise<void> {
    await this.connection.ask(`QGander.unmap:${at.toString(16)},${size.toString(16)}`);
  }

  async setBreakpoint(at: Address, isOn: boolean): Promise<void> {
    await this.connection.ask(`${isOn ? "Z" : "z"}0,${at.toString(16)},1`);
  }

  /** Runs until something stops it. */
  run(): Promise<Stop> {
    return this.resume("c");
  }

  step(): Promise<Stop> {
    return this.resume("s");
  }

  stepBack(): Promise<Stop> {
    return this.resume("bs");
  }

  /** Stops what `run` started. Its promise says where. */
  interrupt(): void {
    this.connection.interrupt();
  }

  close(): void {
    this.connection.close();
  }

  private async resume(how: string): Promise<Stop> {
    return parseStop(await this.connection.ask(how));
  }
}
