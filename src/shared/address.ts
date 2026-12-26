/** A place in the memory of a loaded image. */
export type Address = bigint & { readonly brand: "Address" };

/** A place in a file. */
export type FileOffset = bigint & { readonly brand: "FileOffset" };

export const address = (value: bigint) => value as Address;
export const fileOffset = (value: bigint) => value as FileOffset;

export const hex = (value: bigint) => `0x${value.toString(16)}`;

/** Such as `-0x18`. */
export const signedHex = (value: number | bigint): string => (value < 0 ? `-${hex(BigInt(-value))}` : hex(BigInt(value)));
