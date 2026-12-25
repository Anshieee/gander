import type { Address, FileOffset } from "../../shared/index.ts";

/** A named range that the file describes. It does not decide what is at an address. */
export interface Section {
  name: string;
  size: bigint;
  /** null: the section is not in memory when the program runs, or only as a part of each thread. */
  address: Address | null;
  /** null: the section has no bytes in the file, such as .bss. */
  offset: FileOffset | null;
  /** The file says that the section has instructions. */
  hasCode: boolean;
}
