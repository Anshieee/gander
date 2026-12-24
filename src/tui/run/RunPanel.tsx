import type { LiveValue } from "../../engine/index.ts";
import type { Workspace } from "../model/workspace.ts";
import { theme } from "../theme.ts";

const LABEL_WIDTH = 7;
const OUTPUT_LINES = 5;

/** The code that runs: why it stopped, its registers and its stack. */
export function RunPanel({ workspace: { runner: { view, isRunning } }, width, height }: { workspace: Workspace; width: number; height: number }) {
  const { kind, stopped, isBad, result, steps, registers, stack, output } = view!;
  return (
    <box width={width} height={height} overflow="hidden" flexDirection="column" backgroundColor={theme.sidebar}>
      <box height={1} flexShrink={0} flexDirection="row" justifyContent="space-between" backgroundColor={theme.bar} paddingX={1}>
        <text fg={theme.muted} wrapMode="none">{kind === "emulator" ? "Emulator" : "Process"}</text>
        {steps === null ? null : <text fg={theme.dim} wrapMode="none">{`${steps.toLocaleString("en-US")} instructions`}</text>}
      </box>
      <text fg={isRunning ? theme.accent : isBad ? theme.problem : theme.text} flexShrink={0} wrapMode="word" paddingX={1}>{isRunning ? "it runs" : stopped}</text>
      {result === null ? null : <text fg={theme.bright} flexShrink={0} wrapMode="none" paddingX={1}>{`result ${result}`}</text>}
      {output === "" ? null : <Output text={output} />}
      <Values title="Registers" values={registers} />
      <Values title="Stack" values={stack} />
    </box>
  );
}

/** The last lines that the program wrote. */
function Output({ text }: { text: string }) {
  return (
    <box flexDirection="column" flexShrink={0} paddingTop={1}>
      <text fg={theme.dim} wrapMode="none" paddingX={1}>Output</text>
      <text fg={theme.text} wrapMode="none" paddingX={1}>{text.trimEnd().split("\n").slice(-OUTPUT_LINES).join("\n")}</text>
    </box>
  );
}

function Values({ title, values }: { title: string; values: readonly LiveValue[] }) {
  return (
    <box flexDirection="column" flexShrink={0} paddingTop={1}>
      <text fg={theme.dim} wrapMode="none" paddingX={1}>{title}</text>
      {values.map(({ label, value, meaning, changed }) => (
        <box key={label} height={1} flexDirection="row" overflow="hidden" paddingX={1}>
          <text fg={theme.muted} wrapMode="none" flexShrink={0}>{label.padEnd(LABEL_WIDTH)}</text>
          <text fg={changed ? theme.accent : theme.text} wrapMode="none" flexShrink={0}>{value}</text>
          {meaning === null ? null : <text fg={theme.data} wrapMode="none" truncate paddingLeft={1}>{meaning}</text>}
        </box>
      ))}
    </box>
  );
}
