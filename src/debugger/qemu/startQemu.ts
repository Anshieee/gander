import { dirname, join } from "node:path";
import { type Connected, runCommand } from "../connect.ts";

/** A program of Linux for x86-64 to run in QEMU, on any computer. */
export interface QemuProgram {
  /** An absolute path. */
  path: string;
  /** The words that come after the program, as in a shell. */
  words: string;
  /** The file that the program reads from stdin. null: it is empty. */
  input: string | null;
  /** The loader that the program names. null: a static program. */
  loader: string | null;
  /** A folder with the files of a system, such as the root of a firmware image, for its libraries. null: those of Debian. */
  system: string | null;
}

const DEBIAN = "/usr/x86_64-linux-gnu";
const DEBIAN_LOADER = "/lib64/ld-linux-x86-64.so.2";
const SCRIPT = join(import.meta.dir, "start.sh");

export const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/**
 * Starts a program in QEMU, stopped at its first instruction. It runs in a container without network that can only read
 * the folder of the program, and it is not a safe place for malware. `say`: gets what takes long.
 */
export async function startQemu({ path, words, input, loader, system }: QemuProgram, say: (text: string) => void): Promise<Connected | { problem: string }> {
  if (system === null && loader !== null && loader !== DEBIAN_LOADER) return { problem: `the program needs ${loader}. Give the folder of its system with --libraries, such as the root of a firmware image` };
  const container = Bun.which("docker") ?? Bun.which("podman");
  if (container === null) {
    if (process.platform !== "linux" || !Bun.which("qemu-x86_64") || !Bun.which("socat")) return { problem: "QEMU needs Docker or Podman. On Linux, qemu-user and socat are enough" };
    return start(`sh ${[SCRIPT, system ?? DEBIAN, input ?? "/dev/null", path].map(quote).join(" ")} ${words}`);
  }
  const image = await prepareImage(container, say);
  if (typeof image !== "string") return image;
  const folder = dirname(path);
  const options = ["--rm", "-i", "--network=none", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--pids-limit=512", `--user=${process.getuid!()}:${process.getgid!()}`, "--tmpfs=/tmp:exec", `--volume=${folder}:${folder}:ro`, `--workdir=${folder}`];
  if (input !== null) options.push(`--volume=${input}:/input:ro`);
  if (system !== null) options.push(`--volume=${system}:/system:ro`);
  return start(`${[container, "run", ...options, image, system === null ? DEBIAN : "/system", input === null ? "/dev/null" : "/input", path].map(quote).join(" ")} ${words}`);
}

function start(command: string): Connected {
  const { process, ...connected } = runCommand(command);
  return { ...connected, interrupt: () => process.kill("SIGINT") };
}

/** Builds the image the first time, and again when its files change. */
async function prepareImage(container: string, say: (text: string) => void): Promise<string | { problem: string }> {
  const hash = new Bun.CryptoHasher("sha256");
  for (const file of ["Dockerfile", "start.sh"]) hash.update(await Bun.file(join(import.meta.dir, file)).bytes());
  const image = `gander-qemu:${hash.digest("hex").slice(0, 12)}`;
  if ((await Bun.$`${container} image inspect ${image}`.quiet().nothrow()).exitCode === 0) return image;
  say("Building the image with QEMU. This happens only once, and downloads it from Debian");
  const built = await Bun.$`${container} build -t ${image} ${import.meta.dir}`.quiet().nothrow();
  return built.exitCode === 0 ? image : { problem: `${container} cannot build the image with QEMU: ${built.stderr.toString().trim().split("\n").slice(-3).join(" ")}` };
}
