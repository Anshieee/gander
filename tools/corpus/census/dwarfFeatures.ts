const LIMIT = 24 * 1024 * 1024;

/** What a file uses of DWARF, such as `DW_FORM_strx1`, from what llvm-dwarfdump prints. Of a large file it reads the first part. */
export async function findDwarfFeatures(path: string, names: ReadonlySet<string>, llvm: string): Promise<Set<string>> {
  const found = new Set<string>();
  for (const sections of [["--debug-info", "--debug-line", "--debug-loc", "--debug-loclists", "--debug-rnglists", "--debug-names", "--debug-abbrev"], ["--eh-frame"]]) {
    const run = Bun.spawn([`${llvm}/llvm-dwarfdump`, "--verbose", ...sections, path], { stdout: "pipe", stderr: "ignore" });
    const decoder = new TextDecoder("latin1");
    let read = 0, rest = "";
    for await (const chunk of run.stdout) {
      const all = rest + decoder.decode(chunk);
      const end = all.lastIndexOf("\n") + 1;
      const text = all.slice(0, end).replaceAll(/"[^"\n]*"/g, ""); // names inside strings do not count
      rest = all.slice(end);
      for (const [name] of text.matchAll(/\bDW_[A-Za-z]+_\w+/g)) if (names.has(name)) found.add(name);
      for (const [, version] of text.matchAll(/ version = 0x000(\d), (?:unit_type|abbr)/g)) found.add(`shape: DWARF ${version}`);
      for (const [, version] of text.matchAll(/^ +version: (\d)$/gm)) found.add(`shape: line table ${version}`);
      if (/format = DWARF64/.test(text)) found.add("shape: 64-bit DWARF");
      read += chunk.length;
      if (read > LIMIT) break;
    }
    run.kill();
    await run.exited;
  }
  return found;
}
