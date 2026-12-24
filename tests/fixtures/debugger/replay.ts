// bun replay.ts <recording> <log>: answers as the gdbserver of the recording did, and keeps what it was asked.
import { Bodies, Keys, rawPacket, runs, type Stage } from "./recording.ts";

const [recording, log] = process.argv.slice(2) as [string, string];
const stages: Stage[] = await Bun.file(recording).json();
const asked: string[] = [];
const questions = new Bodies();
const keys = new Keys();
const answer = (body: string) => process.stdout.write(rawPacket(body));
let stage = stages.shift()!;
let isRunning = false;
let stops = 0;
console.error("Process ./program created"); // gdbserver writes to the same place as the program

const stop = async () => {
  if (++stops === 2) process.stderr.write("ready\n"); // as the program does after its entry point
  if (stage.next!.answer === "W7f") console.error("./program: error while loading shared libraries: libc.so.6: cannot open shared object file"); // as the loader does
  isRunning = false;
  if (stage.next!.answer === null) await end();
  answer(stage.next!.answer!);
  stage = stages.shift()!;
};
const end = async (code = 0) => {
  await Bun.write(log, asked.join("\n"));
  process.exit(code);
};
const fail = (problem: string) => {
  console.error(problem);
  return end(1);
};

for await (const bytes of process.stdin) {
  for (const question of questions.read(bytes)) {
    asked.push(question);
    const key = keys.of(question);
    if (question === "\x03") {
      if (isRunning) await stop();
    } else if (isRunning) {
      await fail(`the program runs, and gdbserver cannot answer ${question}`);
    } else if (runs(question)) {
      if (question !== stage.next?.asked) await fail(`the recording has ${stage.next?.asked} and not ${question}`);
      isRunning = true;
      if (!stage.next!.interrupted) await stop();
    } else if (question === "k") {
      await end();
    } else {
      const known = stage.answers[key] ?? (question.startsWith("qqemu.") ? "" : undefined); // gdbserver gives nothing for what it does not know
      if (known === undefined) await fail(`the recording has no answer for ${question}`);
      answer(known!);
    }
  }
}
await end();
