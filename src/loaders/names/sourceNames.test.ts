import { expect, test } from "bun:test";
import { withSourceNames } from "./sourceNames.ts";

/** Some of the expected ones come from llvm-cxxfilt and rustfilt, without their parameters. */
const read = (name: string) => withSourceNames([{ name }])[0]!.sourceName;

test("a function of C++ has its class and no parameters, as in debug information", () => {
  expect(read("_ZNK5Shape4areaEv")).toBe("Shape::area");
  expect(read("_Znwm")).toBe("operator new");
  expect(read("_ZNSt6vectorIiSaIiEE9push_backEOi")).toBe("std::vector<int, std::allocator<int>>::push_back");
  expect(read("_Z6largerIiET_S0_S0_")).toBe("larger<int>");
  expect(read("_ZTV5Shape")).toBe("vtable for Shape");
  expect(read("_ZThn16_N6Square4areaEv")).toBe("non-virtual thunk to Square::area()");
});

test("both schemes of Rust are read, without the hash", () => {
  expect(read("_ZN4core3ptr67drop_in_place$LT$alloc..vec..Vec$LT$addr2line..LineSequence$GT$$GT$17heed59bc1ee5f3f46E")).toBe("core::ptr::drop_in_place<alloc::vec::Vec<addr2line::LineSequence>>");
  expect(read("_ZN71_$LT$Test$u20$$u2b$$u20$$u27$static$u20$as$u20$foo..Bar$LT$Test$GT$$GT$3bar17h930b740aa94f1d3aE")).toBe("<Test + 'static as foo::Bar<Test>>::bar");
  expect(read("_RNvNtCs36exNd4r35g_3std5panic14SHOULD_CAPTURE")).toBe("std::panic::SHOULD_CAPTURE");
});

test("a part or a copy of a function does not get the name of the whole one", () => {
  expect(read("_ZN6Square4growEPKS_.cold")).toBe("Square::grow.cold");
  expect(read("_ZN6__tsanL9MapRodataEPcm.constprop.0")).toBe("__tsan::MapRodata.constprop.0");
  expect(read("_ZN3foo3barEv.part.0.isra.1.cold.12")).toBe("foo::bar.part.0.isra.1.cold.12");
  expect(read("_ZNSs7_M_copyEPcPKcm@GLIBCXX_3.4")).toBe("std::string::_M_copy@GLIBCXX_3.4");
});

test("what is not such a name stays as it is", () => {
  for (const name of ["main", "", "_Z", "_ZeroRange", "_Reset", "_ZN", "_ZN5Sha", "_ZN99999999999999999999a17h0123456789abcdefE", "_Z\u00e9", `_Z${"N".repeat(200_000)}`, `_ZN${"1aI".repeat(50_000)}`]) expect(read(name)).toBe(name);
});

test("a name made to break the demangler does not hide the others", () => {
  // Each `a` has two of the one before, so 16 of them stand for 2 MB of text, and 40 for more than any memory.
  const huge = (parts: number) => `_Z1fI1aIiiE${Array.from({ length: parts }, (_, at) => `1aI${`S${(2 * at + 1).toString(36).toUpperCase()}_`.repeat(2)}E`).join("")}EvT_`;
  const deep = `_Z1f${"P".repeat(300_000)}i`;
  expect(withSourceNames(["_Znwm", deep, huge(16), huge(40), "_ZN5Shape4areaEv"].map((name) => ({ name }))).map(({ sourceName }) => sourceName)).toEqual(["operator new", deep, huge(16), huge(40), "Shape::area"]);
});
