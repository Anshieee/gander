import type { LiveValue, RunCall } from "../../engine/index.ts";
import { theme } from "../theme.ts";
import { Row } from "../view/Row.tsx";
import type { Runner } from "./runner.ts";

const LABEL_WIDTH = 7;
const OUTPUT_LINES = 5;
const MAX_CALLS = 10;

/** The code that runs: why it stopped, its calls, its registers and its stack. */
export function RunPanel({ runner, width, height }: { runner: Runner; width: number; height: number }) {
  const { view, isRunning } = runner;
  const { kind, stopped, isBad, result, steps, registers, stack, calls, output } = view!;
  return (
    <box width={width} height={height} overflow="hidden" flexDirection="column" backgroundColor={theme.sidebar}>
      <box height={1} flexShrink={0} flexDirection="row" justifyContent="space-between" backgroundColor={theme.bar} paddingX={1}>
        <text fg={theme.muted} wrapMode="none">{kind === "emulator" ? "Emulator" : "Process"}</text>
        {steps === null ? null : <text fg={theme.dim} wrapMode="none">{`${steps.toLocaleString("en-US")} instructions`}</text>}
      </box>
      <text fg={isRunning ? theme.accent : isBad ? theme.problem : theme.text} flexShrink={0} wrapMode="word" paddingX={1}>{isRunning ? "it runs" : stopped}</text>
      {result === null ? null : <text fg={theme.bright} flexShrink={0} wrapMode="none" paddingX={1}>{`result ${result}`}</text>}
      {output === "" ? null : <Output text={output} />}
      {calls.length === 0 ? null : <Calls calls={calls} onOpen={(index) => runner.openCall(index)} />}
      <Values title="Registers" values={registers} />
      <Values title="Stack" values={stack} />
    </box>
  );
}

/** The functions that did not return yet. A click goes to one, or asks for the file of its library. */
function Calls({ calls, onOpen }: { calls: readonly RunCall[]; onOpen: (index: number) => void }) {
  const last = calls.at(-1)!;
  return (
    <box flexDirection="column" flexShrink={0} paddingTop={1}>
      <text fg={theme.dim} wrapMode="none" paddingX={1}>Calls</text>
      {calls.slice(0, MAX_CALLS).map(({ at, where }, index) => (
        <Row key={index} selection="none" onClick={() => onOpen(index)}>
          <text fg={at === null ? theme.dim : theme.text} wrapMode="none" truncate paddingX={1}>{where}</text>
        </Row>
      ))}
      {calls.length > MAX_CALLS ? <text fg={theme.dim} wrapMode="none" paddingX={1}>{`and ${calls.length - MAX_CALLS} more`}</text> : null}
      {last.at === null && last.module ? <text fg={theme.dim} wrapMode="none" paddingX={1}>the others need its file</text> : null}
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
