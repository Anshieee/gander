import { type Address, type FileOffset, fileOffset } from "../../shared/index.ts";

export interface Permissions { read: boolean; write: boolean; execute: boolean }

export interface AddressRange { address: Address; size: bigint }

/** A range of addresses and where its bytes come from. */
export interface Mapping {
  address: Address;
  size: bigint;
  /** The bytes in the file. The rest of the mapping is zeros. */
  source: { offset: FileOffset; size: bigint } | null;
  permissions: Permissions;
}

/** Where the byte at an address is in the file, and how many bytes follow it in the same mapping. */
export function findInFile(mappings: readonly Mapping[], at: Address): { offset: FileOffset; available: bigint } | null {
  for (const { address, source } of mappings) {
    if (source && at >= address && at < address + source.size) {
      return { offset: fileOffset(source.offset + (at - address)), available: source.size - (at - address) };
    }
  }
  return null;
}
