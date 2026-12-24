import type { Region } from "../../debugger/index.ts";
import type { CoreModule } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { MemorySource } from "./pageMemory.ts";
import type { CallState } from "./placeValue.ts";
import type { ProcessPlaces } from "./processPlaces.ts";

/** Where a library is in a process that stopped, and what its variables need. */
export interface SharedStop {
  module: Pick<CoreModule, "start" | "end">;
  /** What to add to an address of the file to have the one of the process. */
  distance: bigint;
  /** The variables that the program gives to its libraries, by their name. A library uses the one of the program when both have it. */
  ofProgram: ReadonlyMap<string, Address>;
  /** The functions that did not return, from the one that runs. */
  calls: readonly CallState[];
}

/** What the engine of a library asks to the one that has the process. Each open file has an engine of its own. */
export interface ShareQuestions {
  /** null: the process does not have the file. */
  stop(path: string): Promise<SharedStop | null>;
  /** Apart from `stop`, because a debugger needs a few trips to get them. */
  regions(): Promise<readonly Region[]>;
  /** null: the process does not have all the bytes. */
  bytes(at: Address, size: number): Promise<Uint8Array | null>;
  /** What each address is. */
  texts(at: readonly bigint[]): Promise<string[]>;
}

/** A question as a message. */
export type ShareQuestion = { [K in keyof ShareQuestions]: { about: K; ask: Parameters<ShareQuestions[K]> } }[keyof ShareQuestions];

/** Answers what the engines of the libraries ask about a process that stopped. */
export class SharedRun implements ShareQuestions {
  calls: readonly CallState[] = [];

  constructor(private readonly places: ProcessPlaces, private readonly source: MemorySource, readonly regions: () => Promise<readonly Region[]>) {}

  async stop(path: string): Promise<SharedStop | null> {
    const found = this.places.fileIn(path);
    return found && { ...found, ofProgram: this.places.variablesOfProgram(), calls: this.calls };
  }

  bytes(at: Address, size: number): Promise<Uint8Array | null> {
    return this.source.read(at, size);
  }

  async texts(at: readonly bigint[]): Promise<string[]> {
    return at.map((at) => this.places.textOf(at));
  }
}
