import { basename } from "node:path";
import type { Workspace } from "../model/workspace.ts";
import { theme } from "../theme.ts";

const HINTS = "^O go to   n name   ; comment   Enter follow   Esc back   q quit";
const EMULATOR_HINTS = "s step   o over   w out   b back   c continue   t to this row   p breakpoint   d end";
const PROCESS_HINTS = "s step   o over   w out   c continue   t to this row   p breakpoint   d stop or end";

export function StatusBar({ workspace: { path, file, editor: { message }, project: { runner } } }: { workspace: Workspace }) {
  return (
    <box height={1} flexShrink={0} flexDirection="row" justifyContent="space-between" backgroundColor={theme.bar} paddingX={1} overflow="hidden">
      <box flexDirection="row" flexShrink={0}>
        <text fg={theme.bright} wrapMode="none">{basename(path)}</text>
        {file.kind === "open" ? (
          <text fg={theme.muted} wrapMode="none">
            {`  ${file.progress.functions.toLocaleString("en-US")} functions${file.progress.done ? "" : ", looking for more..."}`}
          </text>
        ) : null}
        {file.kind === "open" && file.diagnostics.length > 0 ? <text fg={theme.problem} wrapMode="none">{`  problems in the file: ${file.diagnostics.length}`}</text> : null}
      </box>
      <text fg={message ? theme.accent : theme.dim} wrapMode="none" paddingLeft={3}>{message ?? (runner.view ? (runner.view.kind === "emulator" ? EMULATOR_HINTS : PROCESS_HINTS) : HINTS)}</text>
    </box>
  );
}
