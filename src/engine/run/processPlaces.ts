import { basename } from "node:path";
import type { RegisterValues } from "../../debugger/index.ts";
import type { CoreModule, Frame } from "../../loaders/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import type { ModuleFiles } from "../crash/core/moduleFiles.ts";
import { instructionOf } from "../crash/findCrash.ts";
import { offsetText } from "../emulation/describe.ts";
import { describePointer, referenceText } from "../listing/reference.ts";
import type { OpenImage } from "../openImage.ts";
import type { Location } from "../project/linkScope.ts";
import { codePlaceText } from "../uses/describeUse.ts";
import { findAddress } from "./findAddress.ts";
import type { LiveMemory } from "./liveMemory.ts";
import type { Meaning } from "./liveValues.ts";
import type { FoundInRun, RunCall } from "./run.ts";

const FIRST_PAGE = 0x1000n;

/** Knows what each address of a process is in the files of the process. */
export class ProcessPlaces {
  /** `path`: the one of the open file. `modules`: those that the process has now. */
  constructor(private readonly open: OpenImage, private readonly path: string, public files: ModuleFiles, private readonly modules: () => readonly CoreModule[]) {}

  moduleAt(at: bigint): CoreModule | null {
    return this.modules().find(({ start, end }) => at >= start && at < end) ?? null;
  }

  /** Where the process has a place of a file. null: the file is not in its memory. */
  toProcess({ path, address: at }: Location): Address | null {
    const found = this.fileIn(path);
    return found && address(at + found.distance);
  }

  /** The module of a file, and what to add to an address of the file to have the one of the process. */
  fileIn(path: string): { module: CoreModule; distance: bigint } | null {
    for (const module of this.modules()) {
      const file = this.files.locate(module, module.start);
      if (file?.path === path) return { module, distance: module.start - file.address };
    }
    return null;
  }

  /** Where the process has the variables that the program shares with its libraries. The linker copies some from a library to the program. */
  variablesOfProgram(): Map<string, Address> {
    const [program] = this.modules();
    const file = program && this.files.of(program);
    return new Map(file?.sharedVariables.map(({ name, address: at }) => [name, address(at - file.start + program!.start)]));
  }

  toRun(at: Address): Address | null {
    return this.toProcess({ path: this.path, address: at });
  }

  /** The address in the open file. null: it is not there. */
  toFile(at: bigint): Address | null {
    const module = this.moduleAt(at);
    const place = module && this.files.locate(module, at);
    return place?.path === this.path ? place.address : null;
  }

  textOf(value: bigint): string {
    return this.nameOf(value) ?? hex(value);
  }

  /** What a number means when it is an address of a file. */
  nameOf(value: bigint): string | null {
    const module = this.moduleAt(value);
    const place = module && this.files.locate(module, value);
    if (!place) return module && `${basename(module.path)}+${hex(value - module.start)}`;
    if (place.path !== this.path) {
      const symbol = this.files.of(module)!.symbolAt(place.address);
      return symbol ? `${symbol.sourceName}${offsetText(place.address - symbol.address)}` : `${basename(module.path)}+${hex(place.address)}`;
    }
    const start = this.open.functions.partOf(place.address);
    if (start !== null) return `${this.open.names.ofFunction(start)}${offsetText(place.address - start)}`;
    return referenceText(describePointer(this.open, place.address));
  }

  /** The memory at a small number, or at one that already has a name, is not text for the user. */
  meaningOf(value: bigint): Meaning {
    const found = this.nameOf(value);
    const name = found === hex(value) ? null : found; // a place without a name, in a file that did not move
    const at = name === null ? null : this.toFile(value);
    // A place inside of a variable can have text after it, as in `line+0x6 "world"`.
    return { name, text: (name === null || (at !== null && describePointer(this.open, at).kind === "inside")) && value >= FIRST_PAGE };
  }

  /** The name of what starts at an address in the open file. */
  startingAt(at: Address): string | null {
    const place = this.toFile(at);
    return place && this.open.names.at(place);
  }

  callOf({ pc, name, isExact }: Frame): RunCall {
    const place = isExact ? pc! : pc! - 1n; // the call, and not where it returns
    const found = this.moduleAt(place);
    const at = found && this.files.locate(found, place);
    const module = found && { path: found.path, buildId: found.buildId, offset: null };
    if (at?.path !== this.path) return { at, module, where: name ?? (module ? basename(module.path) : hex(pc!)) };
    const start = isExact ? at.address : instructionOf(this.open, address(at.address + 1n), false);
    return { at: { path: this.path, address: start }, module, where: codePlaceText(this.open, start) };
  }

  async find(what: Location | string, registers: RegisterValues, memory: LiveMemory): Promise<FoundInRun> {
    const at = typeof what === "string" ? findAddress(what, registers) : this.toProcess(what);
    const region = at === null ? null : await memory.regionOf(at);
    if (at === null || !region) return { problem: `The process has no memory at ${typeof what === "string" ? what : hex(what.address)}` };
    const module = region.isCode && typeof what === "string" ? this.moduleAt(at) : null;
    if (!module) return { kind: "memory", at: address(at) };
    return { kind: "code", at: this.files.locate(module, at), module: { path: module.path, buildId: module.buildId, offset: null } };
  }
}

/** Says why the code stopped, and where when gander cannot show it. */
export function stoppedText(why: string, { at, module }: RunCall): string {
  return at ? why : `${why}, ${module ? `in ${basename(module.path)}` : "outside of any file"}`;
}
