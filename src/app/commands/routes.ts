import { codePlaceText, findRoutes, type OpenImage, type Route, type Step, throughText } from "../../engine/index.ts";
import { hex } from "../../shared/index.ts";
import type { CodeCommand } from "./command.ts";
import { findAddress } from "./findAddress.ts";
import { Item } from "../output.ts";
import { findFunctionByText } from "./findFunction.ts";

export const routeCommands: Record<string, CodeCommand> = {
  routes: {
    needs: "code",
    summary: "The calls that connect a function with what reads data from outside, such as recv, or with another function",
    args: "<function> [source]",
    run: (opened, [text, sourceText]) => {
      const found = findFunctionByText(opened, text!);
      if ("problem" in found) return found;
      const source = sourceText === undefined ? null : findAddress(opened, sourceText);
      if (source !== null && typeof source === "object") return source;
      const { routes, pointers, uncalled } = findRoutes(opened, found.address, source);
      const name = opened.names.ofFunction(found.address);
      return [
        ...routes.map(({ from, meeting, toSource, toTarget }: Route) => ({
          source: from.kind === "outside" ? "(outside)" : from.name,
          meeting: opened.names.ofFunction(meeting),
          toSource: from.kind === "outside" ? null : wayItem(opened, toSource, from.name),
          toFunction: wayItem(opened, toTarget, name),
        })),
        ...pointers.map((at) => ({ source: "(pointer)", meeting: null, toSource: hex(at), toFunction: null })),
        ...uncalled.map(({ start, toTarget }) => ({ source: "(no caller)", meeting: opened.names.ofFunction(start), toSource: null, toFunction: wayItem(opened, toTarget, name) })),
      ];
    },
  },
};

/** Such as `main+0x43 > parse+0x68 > put_item`. */
function wayItem(opened: OpenImage, steps: readonly Step[], end: string): Item {
  const places = steps.map((step) => {
    const { at, isAddress, through } = step;
    const where = codePlaceText(opened, at);
    const note = isAddress ? "address" : throughText(step);
    return new Item({ where, address: hex(at), isAddress, table: through?.table == null ? null : hex(through.table), atFirst: through?.atFirst ?? false }, note ? `${where} (${note})` : where);
  });
  return new Item([...places.map((place) => place.toJSON()), { where: end }], [...places, end].join(" > "));
}
