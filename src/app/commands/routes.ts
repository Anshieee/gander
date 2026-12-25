import { codePlaceText, findRoutes, type OpenImage, type Route, type Step } from "../../engine/index.ts";
import { hex } from "../../shared/index.ts";
import type { CodeCommand } from "./command.ts";
import { findAddress } from "./findAddress.ts";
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
      const { routes, pointers } = findRoutes(opened, found.address, source);
      const name = opened.names.ofFunction(found.address);
      return [
        ...routes.map(({ from, meeting, toSource, toTarget }: Route) => ({
          source: from.kind === "outside" ? "(outside)" : from.name,
          meeting: opened.names.ofFunction(meeting),
          toSource: from.kind === "outside" ? null : wayText(opened, toSource, from.name),
          toFunction: wayText(opened, toTarget, name),
        })),
        ...pointers.map((at) => ({ source: "(pointer)", meeting: null, toSource: hex(at), toFunction: null })),
      ];
    },
  },
};

/** Such as `main+0x43 > parse+0x68 > put_item`. */
const wayText = (opened: OpenImage, steps: readonly Step[], end: string) =>
  [...steps.map(({ at, isAddress }) => `${codePlaceText(opened, at)}${isAddress ? " (address)" : ""}`), end].join(" > ");
