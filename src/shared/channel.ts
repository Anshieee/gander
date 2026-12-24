/** A connection to another program that sends and gets bytes. */
export interface Channel {
  send(bytes: Uint8Array): void;
  /** Says who gets the bytes that arrive, in order. `onEnd` runs once, when nothing else will arrive. */
  listen(onBytes: (bytes: Uint8Array) => void, onEnd: () => void): void;
  close(): void;
}
