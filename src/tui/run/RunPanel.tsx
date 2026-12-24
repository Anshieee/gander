import { useState } from "react";
import type { LiveValue, RunCall, RunThread } from "../../engine/index.ts";
import { theme } from "../theme.ts";
import { Row } from "../view/Row.tsx";
import type { Runner } from "./runner.ts";

const LABEL_WIDTH = 7;
const OUTPUT_LINES = 5;
const MAX_CALLS = 10;
/** Of the other threads, before the user asks for all. */
const MAX_THREADS = 5;

/** The code that runs: why it stopped, its calls, its registers and its stack. */
export function RunPanel({ runner, width, height }: { runner: Runner; width: number; height: number }) {
  const { view, isRunning } = runner;
  const { kind, stopped, isBad, result, steps, registers, stack, threads, calls, output } = view!;
  const active = threads.length > 1 ? threads.find(({ isActive }) => isActive) : undefined;
  return (
    <box width={width} height={height} overflow="hidden" flexDirection="column" backgroundColor={theme.sidebar}>
      <box height={1} flexShrink={0} flexDirection="row" justifyContent="space-between" backgroundColor={theme.bar} paddingX={1}>
        <text fg={theme.muted} wrapMode="none">{kind === "emulator" ? "Emulator" : "Process"}</text>
        {steps === null ? null : <text fg={theme.dim} wrapMode="none">{`${steps.toLocaleString("en-US")} instructions`}</text>}
      </box>
      <text fg={isRunning ? theme.accent : isBad ? theme.problem : theme.text} flexShrink={0} wrapMode="word" paddingX={1}>{isRunning ? "it runs" : stopped}</text>
      {result === null ? null : <text fg={theme.bright} flexShrink={0} wrapMode="none" paddingX={1}>{`result ${result}`}</text>}
      <scrollbox flexGrow={1}>
        {output === "" ? null : <Output text={output} />}
        {calls.length === 0 ? null : <Calls title={active ? `Calls of ${active.name}` : "Calls"} calls={calls} onOpen={(index) => runner.openCall(index)} />}
        {active ? <Threads threads={threads.filter((thread) => thread !== active)} onOpen={(id) => void runner.openThread(id)} /> : null}
        <Values title="Registers" values={registers} onOpen={(value) => void runner.memory.follow(value)} />
        <Values title="Stack" values={stack} onOpen={(value) => void runner.memory.follow(value)} />
      </scrollbox>
    </box>
  );
}

/** The functions that did not return yet. A click goes to one, or asks for the file of its library. */
function Calls({ title, calls, onOpen }: { title: string; calls: readonly RunCall[]; onOpen: (index: number) => void }) {
  return (
    <box flexDirection="column" flexShrink={0} paddingTop={1}>
      <text fg={theme.dim} wrapMode="none" truncate paddingX={1}>{title}</text>
      {calls.slice(0, MAX_CALLS).map(({ at, where }, index) => (
        <Row key={index} selection="none" onClick={() => onOpen(index)}>
          <text fg={at === null ? theme.dim : theme.text} wrapMode="none" truncate paddingX={1}>{where}</text>
        </Row>
      ))}
      {calls.length > MAX_CALLS ? <text fg={theme.dim} wrapMode="none" paddingX={1}>{`and ${calls.length - MAX_CALLS} more`}</text> : null}
    </box>
  );
}

/** The threads whose calls are not on the screen. A click shows those of one, and the next steps are of it. */
function Threads({ threads, onOpen }: { threads: readonly RunThread[]; onOpen: (id: string) => void }) {
  const [isAll, setAll] = useState(false);
  const shown = isAll ? threads : threads.slice(0, MAX_THREADS);
  return (
    <box flexDirection="column" flexShrink={0} paddingTop={1}>
      <text fg={theme.dim} wrapMode="none" paddingX={1}>Other threads</text>
      {shown.map(({ id, name }) => (
        <Row key={id} selection="none" onClick={() => onOpen(id)}>
          <text fg={theme.text} wrapMode="none" truncate paddingX={1}>{name}</text>
        </Row>
      ))}
      {shown.length === threads.length ? null : (
        <Row selection="none" onClick={() => setAll(true)}>
          <text fg={theme.dim} wrapMode="none" paddingX={1}>{`show ${threads.length - shown.length} more`}</text>
        </Row>
      )}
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

/** A click goes to what a value points to. */
function Values({ title, values, onOpen }: { title: string; values: readonly LiveValue[]; onOpen: (value: string) => void }) {
  return (
    <box flexDirection="column" flexShrink={0} paddingTop={1}>
      <text fg={theme.dim} wrapMode="none" paddingX={1}>{title}</text>
      {values.map(({ label, value, meaning, changed }) => (
        <Row key={label} selection="none" onClick={() => { if (value.startsWith("0x")) onOpen(value); }}>
          <text fg={theme.muted} wrapMode="none" flexShrink={0} paddingLeft={1}>{label.padEnd(LABEL_WIDTH)}</text>
          <text fg={changed ? theme.accent : theme.text} wrapMode="none" flexShrink={0}>{value}</text>
          {meaning === null ? null : <text fg={theme.data} wrapMode="none" truncate paddingLeft={1}>{meaning}</text>}
        </Row>
      ))}
    </box>
  );
}
