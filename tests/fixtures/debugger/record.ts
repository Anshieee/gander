// bun record.ts <recording> <log> <command>: runs a gdbserver, and keeps what it answers.
import { Bodies, Keys, runs, type Stage } from "./recording.ts";

const [recording, log, command] = process.argv.slice(2) as [string, string, string];
const server = Bun.spawn(["/bin/sh", "-c", command], { stdin: "pipe", stdout: "pipe", stderr: "inherit" });
const stages: Stage[] = [{ answers: {}, next: null }];
const waiting: string[] = [];
const asked: string[] = [];
let interrupted = false;

const questions = new Bodies();
const answers = new Bodies();
const keys = new Keys();
const reading = (async () => {
  for await (const bytes of server.stdout) {
    for (const answer of answers.read(bytes)) {
      const question = waiting.shift()!;
      const key = keys.of(question);
      const stage = stages.at(-1)!;
      if (!runs(question)) {
        stage.answers[key] = answer;
        continue;
      }
      stage.next = { asked: question, answer, interrupted };
      interrupted = false;
      stages.push({ answers: {}, next: null });
    }
    process.stdout.write(bytes);
  }
  if (waiting.length === 0 || !runs(waiting[0]!)) return;
  stages.at(-1)!.next = { asked: waiting[0]!, answer: null, interrupted };
  await end();
})();
for await (const bytes of process.stdin) {
  for (const question of questions.read(bytes)) {
    asked.push(question);
    if (question === "\x03") interrupted = true;
    else waiting.push(question);
  }
  server.stdin.write(bytes);
  server.stdin.flush();
}
server.stdin.end();
await Promise.race([reading, Bun.sleep(3000)]); // it does not always end with its input
await end();

async function end(): Promise<never> {
  await Bun.write(recording, `${JSON.stringify(stages, null, 1)}\n`);
  await Bun.write(log, asked.join("\n"));
  process.exit();
}
