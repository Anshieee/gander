import { expect, test } from "bun:test";
import { connectToServer, runCommand } from "./connect.ts";

test("a socket sends all the bytes, also when they do not fit at once", async () => {
  const size = 5_000_000;
  let got = 0;
  const server = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: {
    data(socket, bytes) {
      got += bytes.length;
      if (got === size) socket.end("done");
    },
  } });
  const connected = await connectToServer(`127.0.0.1:${server.port}`);
  if ("problem" in connected) throw new Error(connected.problem);
  const answer = Promise.withResolvers<string>();
  const ended = Promise.withResolvers<void>();
  connected.channel.listen((bytes) => answer.resolve(new TextDecoder().decode(bytes)), ended.resolve);
  connected.channel.send(new Uint8Array(size));
  expect(await answer.promise).toBe("done");
  await ended.promise;
  server.stop();
  expect(await connectToServer(`127.0.0.1:${server.port}`)).toMatchObject({ problem: expect.stringContaining("does not answer") });
});

test("a command that does not end is over soon after goodbye, with all that it started", async () => {
  const { channel, ended } = runCommand("sh -c 'sleep 100 & sleep 100'");
  channel.listen(() => {}, () => {});
  channel.close();
  await ended; // the second sleep has the output open too
}, 10_000);
