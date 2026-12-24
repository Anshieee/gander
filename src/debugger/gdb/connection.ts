import type { Channel } from "../../shared/index.ts";
import { CONFIRMATION, encodePacket, INTERRUPT, PacketReader } from "./packets.ts";

/** The other program is gone, for example because of a bug in it. */
export class ConnectionEnded extends Error {
  constructor() { super("the program that runs the code has ended"); }
}

/** Asks one thing after the other. Each answer is for the oldest question that has none. */
export class Connection {
  private readonly waiting: PromiseWithResolvers<string>[] = [];
  private ended = false;
  /** QEMU sends an answer again and again until it is confirmed, and takes the start of a new question as "not confirmed". So each question waits for the answer before it. */
  private needsConfirmation = true;
  private readonly unsent: Uint8Array[] = [];

  constructor(private readonly channel: Channel) {
    const reader = new PacketReader();
    channel.listen(
      (bytes) => { for (const packet of reader.read(bytes)) this.receive(packet); },
      () => {
        this.ended = true;
        for (const { reject } of this.waiting.splice(0)) reject(new ConnectionEnded());
      },
    );
  }

  /** Asks the target to work without confirmations, which makes many questions at the same time possible. Not all of them can. */
  async stopConfirmations(): Promise<void> {
    this.needsConfirmation = (await this.ask("QStartNoAckMode")) !== "OK";
  }

  ask(text: string, data?: Uint8Array): Promise<string> {
    if (this.ended) return Promise.reject(new ConnectionEnded());
    const answer = Promise.withResolvers<string>();
    const packet = encodePacket(text, data);
    if (this.needsConfirmation && this.waiting.length > 0) this.unsent.push(packet);
    else this.channel.send(packet);
    this.waiting.push(answer);
    return answer.promise;
  }

  /** Asks the program that runs to stop. The answer goes to the question that made it run. */
  interrupt(): void {
    this.channel.send(INTERRUPT);
  }

  private receive(packet: string): void {
    if (this.needsConfirmation) this.channel.send(CONFIRMATION);
    this.waiting.shift()?.resolve(packet);
    const next = this.unsent.shift();
    if (next) this.channel.send(next);
  }

  close(): void {
    this.channel.close();
  }
}

