import { dirname, join } from "node:path/posix";
import type { SourceFile } from "./sourceFiles.ts";

/** The other layers that each layer may import. A layer is a folder in src/. */
const ALLOWED = {
  app: ["tui", "engine", "loaders", "decoder", "debugger", "emulator", "shared"],
  tui: ["engine", "loaders", "decoder", "debugger", "emulator", "shared"],
  engine: ["loaders", "decoder", "debugger", "emulator", "shared"],
  loaders: ["shared"],
  decoder: ["shared"],
  debugger: ["shared"],
  emulator: ["shared"],
  shared: [],
} as const satisfies Record<string, readonly string[]>;

type Layer = keyof typeof ALLOWED;

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](\.[^"']*)["']/g;

function layerOf(path: string): Layer | null {
  const [root, folder, ...rest] = path.split("/");
  return root === "src" && folder && rest.length > 0 && Object.hasOwn(ALLOWED, folder) ? (folder as Layer) : null;
}

export function findLayerProblems(files: readonly SourceFile[]): string[] {
  return files.flatMap(({ path, text }) => {
    const from = layerOf(path);
    if (!from) return [`${path} is not in the folder of a layer`];

    return [...text.matchAll(IMPORT)].flatMap(([, spec]) => {
      const target = join(dirname(path), spec!);
      const to = layerOf(target);
      const allowed: readonly string[] = ALLOWED[from];
      return to && (to === from || allowed.includes(to)) ? [] : [`${path} imports ${target}`];
    });
  });
}
