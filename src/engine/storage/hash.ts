/** Names the files that gander keeps about a binary. The work is in another thread. */
export const hashOf = async (bytes: Uint8Array<ArrayBuffer>) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).toHex();
