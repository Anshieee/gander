import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("the screen opens from any folder", async () => {
  let text = "";
  const isOpen = Promise.withResolvers<void>();
  const gander = Bun.spawn(["bun", join(import.meta.dir, "main.ts"), join(import.meta.dir, "../../tests/fixtures/elf/hello")], {
    cwd: tmpdir(),
    env: { ...process.env, NODE_ENV: undefined, TERM: "xterm-256color" },
    terminal: { cols: 100, rows: 20, data(_, bytes) {
      text += Buffer.from(bytes).toString("latin1");
      if (/sub_1001660|ERROR/.test(text)) isOpen.resolve();
    } },
  });
  await Promise.race([isOpen.promise, gander.exited]);
  gander.kill();
  await gander.exited;
  expect(text).toContain("sub_1001660");
  expect(text).not.toContain("ERROR");
}, 15_000);
