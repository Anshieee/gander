import { afterAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { inContainer } from "./startQemu.ts";

const folder = await realpath(await mkdtemp(join(tmpdir(), "gander-")));
afterAll(() => rm(folder, { recursive: true }));

test("the container has the folder of the real program and the current one, under any name", async () => {
  const odd = join(folder, 'a,b:"c');
  await mkdir(odd);
  await Bun.write(join(odd, "program"), "");
  await symlink(join(odd, "program"), join(folder, "link"));
  const { options, command } = inContainer({ path: join(folder, "link"), input: null, peers: [], system: null }, folder);
  const quoted = `${folder}/a,b:""c`;
  expect(options).toEqual([`--mount=type=bind,"source=${quoted}","target=${quoted}",readonly`, `--mount=type=bind,source=${folder},target=${folder},readonly`, `--workdir=${folder}`]);
  expect(command.slice(-2)).toEqual([join(folder, "link"), join(odd, "program")]); // its own name, and the file
});

test("the program does not get all the files of the user, and no folder hides those of the container", () => {
  for (const current of ["/", homedir()]) expect(inContainer({ path: process.execPath, input: null, peers: [], system: null }, current).options).toHaveLength(2);
  const { options, command } = inContainer({ path: "/bin/sh", input: null, peers: [], system: null }, "/usr/lib");
  expect(options).toContain("--mount=type=bind,source=/usr/lib,target=/host/usr/lib,readonly");
  expect(options.at(-1)).toBe("--workdir=/host/usr/lib");
  expect(command.at(-1)).toStartWith("/host/");
});

test("the container gets the files of those who talk with the program, and start.sh gets their ports", async () => {
  const file = join(folder, "peer0,1");
  await Bun.write(file, "");
  const { options, command } = inContainer({ path: "/bin/sh", input: null, peers: [{ kind: "serve", port: 80, file }, { kind: "send", port: 8080, file }], system: null }, folder);
  expect(options).toContain(`--mount=type=bind,"source=${file}",target=/peer0,readonly`);
  expect(command.slice(0, 3)).toEqual(["/usr/x86_64-linux-gnu", "/dev/null", "serve 80 /peer0\nsend 8080 /peer1"]);
});
