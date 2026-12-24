import { expect, test } from "bun:test";
import { connectToServer } from "./connect.ts";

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
