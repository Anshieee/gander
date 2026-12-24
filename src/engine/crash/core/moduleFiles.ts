import { CallFrames, type CoreModule, type Image, type ImageSymbol, loadImage, type Module } from "../../../loaders/index.ts";
import { type Address, address } from "../../../shared/index.ts";
import type { Location } from "../../project/linkScope.ts";

/** The file of a module, with what the calls in it need. */
export class ModuleFile {
  private constructor(readonly path: string, readonly frames: CallFrames, private readonly image: Image, readonly start: Address) {}

  /** null: gander cannot read the file. */
  static async read(path: string): Promise<ModuleFile | null> {
    const bytes = await Bun.file(path).bytes();
    const loaded = loadImage(bytes);
    const first = loaded.kind === "loaded" ? loaded.image.mappings[0] : undefined;
    return loaded.kind === "loaded" && first ? new ModuleFile(path, CallFrames.read(bytes), loaded.image, first.address) : null;
  }

  /** The symbol of the function that has an address of the file. */
  symbolAt(at: bigint): ImageSymbol | null {
    return this.image.symbols.find(({ kind, address, size }) => kind !== "data" && at >= address && at < address + size) ?? null;
  }
}

/** Finds the file of a module, or gives null when it is not there. */
export type FindFile = (module: Module) => Promise<string | null>;

/** The files of the modules of a process. It reads each one only once. */
export class ModuleFiles {
  private readonly files = new Map<string, Promise<ModuleFile | null>>();
  private readonly known = new Map<CoreModule, ModuleFile | null>();

  constructor(private readonly findFile: FindFile) {}

  /** Looks for the files of all the modules, because only the rules of one say which one is next in a stack. */
  async load(modules: readonly CoreModule[]): Promise<void> {
    await Promise.all(modules.map(async (module) => {
      const key = `${module.path} ${module.buildId}`;
      if (!this.files.has(key)) this.files.set(key, this.read(module));
      this.known.set(module, await this.files.get(key)!);
    }));
  }

  /** null: it is not there, or `load` did not look for it. */
  of(module: CoreModule): ModuleFile | null {
    return this.known.get(module) ?? null;
  }

  /** The place in the file of an address in the memory of the process. */
  locate(module: CoreModule, at: bigint): Location | null {
    const file = this.of(module);
    return file && { path: file.path, address: address(at - module.start + file.start) };
  }

  private async read({ path, buildId }: CoreModule): Promise<ModuleFile | null> {
    const found = await this.findFile({ path, buildId, offset: null });
    return found === null ? null : ModuleFile.read(found);
  }
}
