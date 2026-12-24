import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { type Connected, runCommand } from "../connect.ts";
import { splitProcesses } from "./processes.ts";
import type { RecordedFile } from "./recorded.ts";

/** Who talks with a program through the network, which has only that program. `serve`: it answers each connection to the port with the file. `send`: it connects to the port and sends the file. */
export interface Peer { kind: "serve" | "send"; port: number; file: string }

/** A program of Linux for x86-64 to run in QEMU, on any computer. */
export interface QemuProgram {
  /** An absolute path. */
  path: string;
  /** The words that come after the program, as in a shell. */
  words: string;
  /** The file that the program reads from stdin. null: it is empty. */
  input: string | null;
  /** What its environment has besides the usual, such as `QUERY_STRING=a=1`. */
  variables: readonly string[];
  peers: readonly Peer[];
  /** The loader that the program names. null: a static program. */
  loader: string | null;
  /** A folder with the files of a system, such as the root of a firmware image, for its libraries. null: those of Debian. */
  system: string | null;
  /** Gets the code that ran, when all ended. null: nobody wants it, and the program is a bit faster. */
  record: ((files: RecordedFile[]) => void) | null;
}

const DEBIAN = "/usr/x86_64-linux-gnu";
const DEBIAN_LOADER = "/lib64/ld-linux-x86-64.so.2";
/** Folders that the container has for itself. Those of the user with the same name go to another place. */
const OWN_FOLDERS = /^\/(?:bin|dev|etc|input|lib\w*|peer\d+|proc|run|sbin|sys|system|tmp$|usr|var$)(?:\/|$)/;
const SCRIPT = join(import.meta.dir, "start.sh");

export const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/**
 * Starts a program in QEMU, stopped at its first instruction. It runs in a container without network that can only read
 * the folder of the program and the current one, and it is not a safe place for malware. `say`: gets what takes long.
 */
export async function startQemu({ path, words, input, variables, peers, loader, system, record }: QemuProgram, say: (text: string) => void): Promise<Connected | { problem: string }> {
  if (system === null && loader !== null && loader !== DEBIAN_LOADER) return { problem: `the program needs ${loader}. Give the folder of its system with --libraries, such as the root of a firmware image` };
  const container = Bun.which("docker") ?? Bun.which("podman");
  if (container === null) {
    if (record !== null) return { problem: "to record what the program runs, gander needs Docker or Podman" };
    if (process.platform !== "linux" || !Bun.which("qemu-x86_64") || !Bun.which("socat")) return { problem: "QEMU needs Docker or Podman. On Linux, qemu-user and socat are enough" };
    return start(`sh ${[SCRIPT, system ?? DEBIAN, input ?? "/dev/null", linesOf(peers), path, path, String(variables.length), ...variables].map(quote).join(" ")} ${words}`);
  }
  const image = await prepareImage(container, say);
  if (typeof image !== "string") return image;
  const { options, command } = inContainer({ path, input, peers, system }, process.cwd());
  return splitProcesses(start(`${[container, "run", "--rm", "-i", "--network=none", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--pids-limit=512", `--user=${process.getuid!()}:${process.getgid!()}`, "--tmpfs=/tmp:exec", "--sysctl=net.ipv4.ip_unprivileged_port_start=0", ...(record === null ? [] : ["--env=GANDER_RECORD=1"]), ...options, image, ...command, String(variables.length), ...variables].map(quote).join(" ")} ${words}`), record);
}

/** What the container has of this computer, and the words for `start.sh`. `current`: the folder of the user, so the program finds the files that its arguments name. */
export function inContainer({ path, input, peers, system }: Pick<QemuProgram, "path" | "input" | "peers" | "system">, current: string): { options: string[]; command: string[] } {
  const real = realpathSync(path); // a link can go to another folder
  const folder = dirname(real);
  // The whole disk, or all that the user has, is too much for a program that nobody knows.
  const work = [dirname(homedir()), homedir(), "/"].includes(current) ? folder : current;
  const options = [...new Set([folder, work])].map((each) => mount(each, placeOf(each)));
  if (input !== null) options.push(mount(realpathSync(input), "/input"));
  for (const [index, { file }] of peers.entries()) options.push(mount(realpathSync(file), `/peer${index}`));
  if (system !== null) options.push(mount(realpathSync(system), "/system"));
  options.push(`--workdir=${placeOf(work)}`);
  return { options, command: [system === null ? DEBIAN : "/system", input === null ? "/dev/null" : "/input", linesOf(peers.map((peer, index) => ({ ...peer, file: `/peer${index}` }))), path, join(placeOf(folder), basename(real))] };
}

const linesOf = (peers: readonly Peer[]) => peers.map(({ kind, port, file }) => `${kind} ${port} ${file}`).join("\n");

const placeOf = (folder: string) => (OWN_FOLDERS.test(folder) ? `/host${folder}` : folder);

/** Each part is a field of CSV, because a name can have commas and quotes. */
const mount = (from: string, to: string) => `--mount=${["type=bind", `source=${from}`, `target=${to}`, "readonly"].map((part) => (/[",]/.test(part) ? `"${part.replaceAll('"', '""')}"` : part)).join(",")}`;

function start(command: string): Connected {
  const { process, ...connected } = runCommand(command);
  return { ...connected, interrupt: () => process.kill("SIGINT") };
}

/** Another one when a file of it changes. */
export async function imageName(): Promise<string> {
  const hash = new Bun.CryptoHasher("sha256");
  for (const file of ["Dockerfile", "oneThread.c", "lastTurn.c", "linksInRoot.c", "children.c", "descriptors.c", "startProgram.c", "readMemory.c", "recordBlocks.c", "relay.c", "start.sh"]) hash.update(await Bun.file(join(import.meta.dir, file)).bytes());
  return `gander-qemu:${hash.digest("hex").slice(0, 12)}`;
}

/** Builds the image the first time, and again when its files change. */
async function prepareImage(container: string, say: (text: string) => void): Promise<string | { problem: string }> {
  const image = await imageName();
  if ((await Bun.$`${container} image inspect ${image}`.quiet().nothrow()).exitCode === 0) return image;
  say("Building the image with QEMU. This happens only once, and takes a minute or two");
  const built = await Bun.$`${container} build -t ${image} ${import.meta.dir}`.quiet().nothrow();
  return built.exitCode === 0 ? image : { problem: `${container} cannot build the image with QEMU: ${built.stderr.toString().trim().split("\n").slice(-3).join(" ")}` };
}
