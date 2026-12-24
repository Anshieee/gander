import type { Region } from "../../debugger/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import { sharedVariablesOf } from "../crash/core/moduleFiles.ts";
import type { OpenImage } from "../openImage.ts";
import type { ValuePage } from "../session/rows.ts";
import type { ValueQuestion } from "../session/valuePage.ts";
import { type CallQuestion, CallVariables, type VariableRow } from "./callVariables.ts";
import { PageMemory } from "./pageMemory.ts";
import { type FileInRun, runValuePage, type SettledMemory } from "./runValues.ts";
import type { SharedStop, ShareQuestions } from "./shareRun.ts";

/** The variables of the open file, which is a library of a process that another engine has. */
export class LibraryRun implements SettledMemory, FileInRun {
  private readonly variablesOfCalls: CallVariables;
  /** The number of the stop that `now` is about. */
  private last = 0;
  private asking: Promise<void> = Promise.resolve();
  private now: SharedStop | null = null;
  /** The variables that the program has in the place of this file. */
  private moved: readonly { start: Address; end: bigint; distance: bigint }[] = [];
  private pages: PageMemory;
  private regions: Promise<readonly Region[]> | null = null;
  private readonly texts = new Map<bigint, string>();
  private readonly missing = new Set<bigint>();

  constructor(private readonly open: OpenImage, private readonly path: string, private readonly process: ShareQuestions) {
    this.pages = this.newPages();
    this.variablesOfCalls = new CallVariables(open, this, this);
  }

  /** `stop`: a number that is new each time that the process stops. null: the process does not have the file. */
  async value(stop: number, question: ValueQuestion): Promise<ValuePage | null> {
    await this.follow(stop);
    return runValuePage(this.open, this, this, question);
  }

  /** null: the debug information of the file has nothing about the function of the call. */
  async variables(stop: number, question: CallQuestion): Promise<VariableRow[] | null> {
    await this.follow(stop);
    return this.variablesOfCalls.read(question);
  }

  toRun(at: Address): Address | null {
    if (!this.now) return null;
    const moved = this.moved.find(({ start, end }) => at >= start && at < end);
    return address(at + (moved?.distance ?? this.now.distance));
  }

  toFile(at: bigint): Address | null {
    return this.now && at >= this.now.module.start && at < this.now.module.end ? address(at - this.now.distance) : null;
  }

  textOf(at: bigint): string {
    const text = this.texts.get(at);
    if (text === undefined) this.missing.add(at);
    return text ?? hex(at);
  }

  read(at: Address, size: number): Uint8Array {
    return this.pages.read(at, size);
  }

  async settle<T>(make: (regions: readonly Region[]) => T): Promise<T> {
    const regions = await (this.regions ??= this.process.regions());
    for (;;) {
      const made = make(regions);
      const isDone = await Promise.all([this.pages.loadMissing(), this.loadTexts()]);
      if (!isDone.includes(true)) return made;
    }
  }

  private follow(stop: number): Promise<void> {
    if (stop !== this.last) this.asking = this.ask();
    this.last = stop;
    return this.asking;
  }

  private async ask(): Promise<void> {
    this.now = await this.process.stop(this.path);
    this.moved = sharedVariablesOf(this.open.image).flatMap(({ name, address: start, size }) => {
      const at = this.now?.ofProgram.get(name);
      return at === undefined ? [] : [{ start, end: start + size, distance: at - start }];
    });
    this.pages = this.newPages();
    this.regions = null;
    this.texts.clear();
    this.variablesOfCalls.stopped(this.now?.calls ?? []);
  }

  private newPages(): PageMemory {
    return new PageMemory({ read: (at, size) => this.process.bytes(at, size) });
  }

  /** Asks for what `textOf` did not have. false: it had everything. */
  private async loadTexts(): Promise<boolean> {
    const wanted = [...this.missing];
    this.missing.clear();
    if (wanted.length === 0) return false;
    const texts = await this.process.texts(wanted);
    wanted.forEach((at, i) => this.texts.set(at, texts[i]!));
    return true;
  }
}
