import type { MemoryFunctionKind } from "../../debugger/index.ts";

/** What a function of C reads and writes, and how many bytes each letter has. */
export interface MemoryUse { kind: MemoryFunctionKind; width: 1 | 4 }

const NAMES: Record<MemoryFunctionKind, string> = {
  copy: "memcpy memmove mempcpy __mempcpy __memcpy_chk __memmove_chk __mempcpy_chk",
  set: "memset __memset_chk",
  compare: "memcmp bcmp __memcmpeq",
  find: "memchr",
  findLast: "memrchr __memrchr",
  findAlways: "rawmemchr __rawmemchr",
  text: "strlen strrchr rindex",
  textLimit: "strnlen __strnlen",
  textFind: "strchr index strchrnul __strchrnul",
  textSearch: "strstr strcasestr __strcasestr",
  textSpan: "strspn",
  textSpanNot: "strcspn strpbrk",
  textCompare: "strcmp",
  textCompareLimit: "strncmp",
  textCompareCase: "strcasecmp __strcasecmp strcasecmp_l __strcasecmp_l",
  textCompareCaseLimit: "strncasecmp __strncasecmp strncasecmp_l __strncasecmp_l",
  textCopy: "strcpy stpcpy __stpcpy __strcpy_chk __stpcpy_chk",
  textCopyLimit: "strncpy stpncpy __stpncpy __strncpy_chk __stpncpy_chk",
  textAdd: "strcat __strcat_chk",
  textAddLimit: "strncat __strncat_chk",
};
const WIDE_NAMES: Partial<Record<MemoryFunctionKind, string>> = {
  copy: "wmemcpy wmemmove wmempcpy __wmemcpy_chk __wmemmove_chk", set: "wmemset __wmemset_chk", compare: "wmemcmp", find: "wmemchr",
  text: "wcslen wcsrchr", textLimit: "wcsnlen __wcsnlen", textFind: "wcschr wcschrnul", textCompare: "wcscmp", textCompareLimit: "wcsncmp",
  textCopy: "wcscpy wcpcpy", textCopyLimit: "wcsncpy wcpncpy", textAdd: "wcscat", textAddLimit: "wcsncat",
};

const usesOf = (names: Partial<Record<MemoryFunctionKind, string>>, width: 1 | 4) =>
  Object.entries(names).flatMap(([kind, list]) => list.split(" ").map((name): [string, MemoryUse] => [name, { kind: kind as MemoryFunctionKind, width }]));

/**
 * The functions of C that use memory of the program. The fast ones read more than they need, up to the end of a page, so only the arguments say if a call is good.
 * Those that are not here, such as `strdup`, call these or read no more than they need.
 */
export const MEMORY_FUNCTIONS: ReadonlyMap<string, MemoryUse> = new Map([...usesOf(NAMES, 1), ...usesOf(WIDE_NAMES, 4)]);
