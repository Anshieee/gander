import type { VariableRow } from "../../engine/index.ts";
import { theme } from "../theme.ts";
import { Row } from "../view/Row.tsx";
import { ValueText } from "../view/ValueText.tsx";
import type { Runner } from "./runner.ts";

const MARKS = { open: "\u25be", closed: "\u25b8" };

/** The arguments and the local variables of the selected call. A click opens one with parts, and shows the memory of any other. */
export function Variables({ rows, runner }: { rows: readonly VariableRow[]; runner: Runner }) {
  return (
    <box flexDirection="column" flexShrink={0} paddingTop={1}>
      <text fg={theme.dim} wrapMode="none" paddingX={1}>Variables</text>
      {rows.map(({ path, depth, isOpen, text, at, changed }) => (
        <Row
          key={path} selection="none"
          onClick={() => {
            if (isOpen !== null) void runner.variables.toggle(path);
            else if (at !== null) void runner.memory.follow(at);
          }}
        >
          <text fg={theme.accent} wrapMode="none" flexShrink={0} paddingLeft={1 + 2 * depth}>
            {`${isOpen === null ? " " : isOpen ? MARKS.open : MARKS.closed} `}
          </text>
          <ValueText text={text} workspace={runner.variables.file!} isChanged={changed} />
        </Row>
      ))}
    </box>
  );
}
