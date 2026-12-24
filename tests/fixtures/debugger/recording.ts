/** What a target answers until the program runs again, by the question. The letters of an answer are its bytes. */
export interface Stage {
  answers: Record<string, string>;
  /** What makes the program run, and what the target says when it stops. null: the session ended here. */
  next: { asked: string; answer: string; interrupted: boolean } | null;
}

export const runs = (question: string) => /^(c|s|C..|S..|vCont;.*)$/.test(question);

/** The bodies of the packets, as they come, and "\x03" when one asks to stop. */
export class Bodies {
  private rest = "";

  *read(bytes: Uint8Array): Generator<string, void> {
    this.rest += Buffer.from(bytes).toString("latin1");
    for (;;) {
      const [all, body] = /^[+-]*(?:\$([^#]*)#..|\x03)/s.exec(this.rest) ?? [];
      if (all === undefined) return;
      this.rest = this.rest.slice(all.length);
      yield body ?? "\x03";
    }
  }
}

export const rawPacket = (body: string) => Buffer.from(`$${body}#00`, "latin1");
