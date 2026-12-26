import type { Channel } from "../shared/index.ts";

/** How much of the output to keep. */
const MAX_OUTPUT = 4096;
/** How long a command can say nothing after gander leaves it, in milliseconds. */
const MAX_GOODBYE = 3000;

/** The last thing that a command wrote, which is what gdbserver and the program say. */
export interface Output { text: string }

export interface Connected {
  channel: Channel;
  output: Output;
  /** When nothing else will come. */
  ended: Promise<void>;
  /** When what the program did is here, which can be long after the program ended. Only for who asked for it. */
  recorded?: Promise<void>;
  /** Stops the program that runs. null: the server does it when the connection asks. */
  interrupt: (() => void) | null;
  /** Gets a connection for each process that the program makes with `fork`, which waits there. Without it they go on alone. Only the QEMU of gander has them. */
  onFork?: (made: Connected) => void;
}

/**
 * Connects to a gdbserver that waits at `host:port`, or runs a command that talks with it, such as
 * `ssh box gdbserver - ./a.out`.
 */
export async function connectToServer(how: string): Promise<Connected | { problem: string }> {
  const [, host, port] = /^(\S+):(\d{1,5})$/.exec(how) ?? [];
  if (host !== undefined) return connectTo(host.replace(/^\[(.*)\]$/, "$1"), Number(port));
  return runCommand(how);
}

async function connectTo(hostname: string, port: number): Promise<Connected | { problem: string }> {
  let onBytes: (bytes: Uint8Array) => void = () => {};
  let onEnd = () => {};
  const ended = Promise.withResolvers<void>();
  const end = () => { onEnd(); ended.resolve(); };
  let waiting: Uint8Array[] = []; // a socket only takes what fits
  const send = (socket: Bun.Socket) => {
    while (waiting.length > 0) {
      const [first] = waiting;
      const sent = socket.write(first!);
      if (sent < first!.length) {
        waiting[0] = first!.subarray(Math.max(0, sent));
        return;
      }
      waiting = waiting.slice(1);
    }
  };
  try {
    const socket = await Bun.connect({ hostname, port, socket: {
      data: (_, bytes) => onBytes(bytes.slice()), // the socket uses the same memory again
      drain: send,
      close: end,
      error: end,
    } });
    return {
      output: { text: "" },
      ended: ended.promise,
      interrupt: null,
      channel: {
        send(bytes) { waiting.push(bytes); send(socket); },
        listen(bytesListener, endListener) { onBytes = bytesListener; onEnd = endListener; },
        close: () => socket.end(),
      },
    };
  } catch (error) {
    return { problem: `${hostname}:${port} does not answer: ${(error as Error).message}` };
  }
}

/** The command is for the shell of the user, as if they had typed it. */
export function runCommand(command: string): Connected & { process: Bun.Subprocess } {
  // Detached, it cannot ask for a password in the middle of the screen, and it lives until gander says goodbye when the terminal closes.
  const process = Bun.spawn(["/bin/sh", "-c", `exec ${command}`], { stdin: "pipe", stdout: "pipe", stderr: "pipe", detached: true });
  const output: Output = { text: "" };
  const ended = Promise.withResolvers<void>();
  let goodbye: Timer | null = null;
  const reading = (async () => {
    const decoder = new TextDecoder();
    for await (const bytes of process.stderr) output.text = (output.text + decoder.decode(bytes, { stream: true })).slice(-MAX_OUTPUT);
  })();
  return {
    process,
    output,
    ended: ended.promise,
    interrupt: null,
    channel: {
      send(bytes) {
        try {
          process.stdin.write(bytes);
          process.stdin.flush();
        } catch (error) {
          if ((error as { code?: string }).code !== "EPIPE") throw error; // the command ended, and `listen` says so after it has read why
        }
      },
      async listen(onBytes, onEnd) {
        for await (const bytes of process.stdout) {
          goodbye?.refresh();
          onBytes(bytes);
        }
        await reading; // it can say why it ended
        onEnd();
        ended.resolve();
      },
      close() {
        process.stdin.end();
        const timer = (goodbye = setTimeout(() => endGroup(process.pid), MAX_GOODBYE)); // a command that does not end would keep gander alive
        timer.unref();
        ended.promise.then(() => clearTimeout(timer));
      },
    },
  };
}

/** Ends a detached command and all that it started, which can have its output open. */
function endGroup(pid: number): void {
  try {
    globalThis.process.kill(-pid);
  } catch {} // it ended by itself
}
