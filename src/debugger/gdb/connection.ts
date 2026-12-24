import type { Channel } from "../../shared/index.ts";
import { encodePacket, INTERRUPT, PacketReader } from "./packets.ts";

/** The other program is gone, for example because of a bug in it. */
export class ConnectionEnded extends Error {
  constructor() { super("the program that runs the code has ended"); }
}

/** Asks one thing after the other. Each answer is for the oldest question that has none. */
export class Connection {
  private readonly waiting: PromiseWithResolvers<string>[] = [];
  private ended = false;

  constructor(private readonly channel: Channel) {
    const reader = new PacketReader();
    channel.listen(
      (bytes) => { for (const packet of reader.read(bytes)) this.waiting.shift()?.resolve(packet); },
      () => {
        this.ended = true;
        for (const { reject } of this.waiting.splice(0)) reject(new ConnectionEnded());
      },
    );
  }

  ask(text: string, data?: Uint8Array): Promise<string> {
    if (this.ended) return Promise.reject(new ConnectionEnded());
    const answer = Promise.withResolvers<string>();
    this.waiting.push(answer);
    this.channel.send(encodePacket(text, data));
    return answer.promise;
  }

  /** Asks the program that runs to stop. The answer goes to the question that made it run. */
  interrupt(): void {
    this.channel.send(INTERRUPT);
  }

  close(): void {
    this.channel.close();
  }
}

