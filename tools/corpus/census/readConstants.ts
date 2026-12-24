import { join } from "node:path";

/** For each family, such as PT, the names of its values. The values are decimal text. */
export type Constants = Record<string, Record<string, string>>;

const FAMILIES = ["ELFOSABI", "ET", "PT", "SHT", "SHF", "DT", "DF_1", "DF", "R_X86_64", "STT", "STB", "STV", "SHN", "NT", "GNU_PROPERTY", "ELFCOMPRESS"];
/** Values for other processors, and names for the limits of a range. */
const OTHERS = /^(SHT|SHF|PT|DT|SHN|STT|STB|STV|NT|GNU_PROPERTY)_(ARM|AARCH64|MIPS|MIPS16|PPC|PPC64|S390|SPARC|SPARCV9|PARISC|HP|ALPHA|IA_64|RISCV|HEXAGON|AMDGPU|CSKY|NIOS2|ARC|MSP430|LOONGARCH|LARCH|386|HIOS|HIPROC|LOOS|LOPROC|LOUSER|HIUSER|LORESERVE|HIRESERVE|M32R|AMD_|VMCOREDD|C6000|XCORE|FDO|MEMTAG|BPF|CHERI)|^[A-Z0-9_]*[A-Z]_NUM$|_(LO|HI|RNGLO|RNGHI|MASKOS|MASKPROC|SHNUM|EXTRANUM|LOSUNW|HISUNW|LORESERVE|HIRESERVE)$/;

export async function writeConstants(glibcHeader: string, llvmFolder: string): Promise<void> {
  const constants = { elf: await readConstants(glibcHeader, llvmFolder), dwarf: await readDwarfNames(llvmFolder) };
  await Bun.write(join(import.meta.dir, "constants.json"), `${JSON.stringify(constants, null, 1)}\n`);
}

/** Reads the constants of ELF from the headers of glibc and LLVM. */
async function readConstants(glibcHeader: string, llvmFolder: string): Promise<Constants> {
  const found: Constants = {};
  const add = (name: string, value: string) => {
    const family = FAMILIES.find((family) => name.startsWith(`${family}_`));
    if (!family || OTHERS.test(name)) return;
    const number = value.includes("<<") ? 1n << BigInt(value.split("<<")[1]!.replace(/[^0-9]/g, "")) : BigInt(value);
    (found[family] ??= {})[number.toString()] ??= name;
  };
  const VALUE = String.raw`(0x[0-9a-fA-F]+|\d+|\(?1U?L? *<< *\d+\)?)`;
  for (const [, name, value] of (await Bun.file(glibcHeader).text()).matchAll(new RegExp(String.raw`^#\s*define\s+(\w+)\s+${VALUE}`, "gm"))) add(name!, value!);
  for (const [, name, value] of (await Bun.file(join(llvmFolder, "ELF.h")).text()).matchAll(new RegExp(String.raw`^\s*(\w+)\s*=\s*${VALUE}U?`, "gm"))) add(name!, value!);
  for (const [, name, value] of (await Bun.file(join(llvmFolder, "DynamicTags.def")).text()).matchAll(/^\s*DYNAMIC_TAG\((\w+), (\w+)\)/gm)) add(`DT_${name}`, value!);
  for (const [, name, value] of (await Bun.file(join(llvmFolder, "ELFRelocs/x86_64.def")).text()).matchAll(/^ELF_RELOC\((\w+),\s*(\w+)\)/gm)) add(name!, value!);
  return found;
}

/** Reads the names in the list of LLVM: tags, attributes, forms, operations and others. */
async function readDwarfNames(llvmFolder: string): Promise<string[]> {
  const text = await Bun.file(join(llvmFolder, "Dwarf.def")).text();
  const names: string[] = [];
  for (const [, macro, name] of text.matchAll(/^HANDLE_DW_(\w+)\(\s*\w+,\s*(\w+)/gm)) {
    if (/^(TAG|AT|FORM|OP|ATE|LANG|LNS|LNE|LNCT|UT|RLE|LLE|CC|END|VIRTUALITY|DEFAULTED|IDX)$/.test(macro!)) names.push(`DW_${macro}_${name}`);
    if (/^CFA(_PRED)?$/.test(macro!)) names.push(`DW_CFA_${name}`);
  }
  return [...new Set(names)].filter((name) => !/_(APPLE|BORLAND|HP|SUN|AARCH64|HI_PROC|MIPS_|PGI|UPC|lo_user|hi_user)/.test(name));
}
