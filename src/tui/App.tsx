import { useKeyboard, useTerminalDimensions } from "@opentui/react";
import { useEffect, useSyncExternalStore } from "react";
import { CrashPanel } from "./crash/CrashPanel.tsx";
import { pressKey } from "./keys.ts";
import { layOut } from "./model/layout.ts";
import type { Workspace } from "./model/workspace.ts";
import { Omnibox } from "./omnibox/Omnibox.tsx";
import { RunPanel } from "./run/RunPanel.tsx";
import { theme } from "./theme.ts";
import { DataView } from "./view/DataView.tsx";
import { FunctionList } from "./view/FunctionList.tsx";
import { Listing } from "./view/Listing.tsx";
import { StatusBar } from "./view/StatusBar.tsx";
import { TextInput } from "./view/TextInput.tsx";
import { UseList } from "./view/UseList.tsx";
import { ValueView } from "./view/ValueView.tsx";

export function App({ workspace, name }: { workspace: Workspace; name: string }) {
  useSyncExternalStore(workspace.subscribe, workspace.getVersion);
  const { width, height } = useTerminalDimensions();
  const { file, functionsShown, usesShown, omniboxOpen, editor, runner, crashes } = workspace;
  useKeyboard((key) => {
    if (!workspace.omniboxOpen && !workspace.editor.question && !workspace.runner.question && !workspace.crashes.question) pressKey(key, workspace);
  });
  const message = file.kind === "opening" ? "Opening..." : file.kind === "failed" ? file.problem : file.start ? null : "This file has nothing in memory that gander can show.";
  const Main = { code: Listing, value: ValueView, data: DataView }[workspace.current?.kind ?? "code"];
  const layout = layOut(width, { functionsShown, usesShown, sideShown: runner.view !== null || crashes.stacks !== null });
  useEffect(() => workspace.setLayout(layout), [workspace, layout.main, layout.uses]);
  return (
    <box width={width} height={height} flexDirection="column" backgroundColor={theme.background}>
      <box height={height - 1} flexDirection="row">
        {message === null ? (
          <>
            {layout.functions > 0 ? <FunctionList workspace={workspace} width={layout.functions} height={height - 1} /> : null}
            <Main workspace={workspace} width={layout.main} height={height - 1} />
            {layout.uses > 0 ? <UseList workspace={workspace} width={layout.uses} height={height - 1} /> : null}
            {runner.view ? <RunPanel workspace={workspace} width={layout.side} height={height - 1} /> : null}
            {crashes.stacks && !runner.view ? <CrashPanel workspace={workspace} width={layout.side} height={height - 1} /> : null}
          </>
        ) : <text fg={theme.muted} padding={1}>{message}</text>}
      </box>
      <StatusBar workspace={workspace} name={name} />
      {omniboxOpen ? <Omnibox workspace={workspace} width={width} height={height} /> : null}
      {editor.question ? <TextInput question={editor.question} onAnswer={(text) => void editor.answer(text)} onClose={() => editor.close()} width={width} height={height} /> : null}
      {runner.question ? <TextInput question={runner.question} onAnswer={(text) => void runner.answer(text)} onClose={() => runner.closeQuestion()} width={width} height={height} /> : null}
      {crashes.question ? <TextInput question={crashes.question} onAnswer={(text) => void crashes.answer(text)} onClose={() => crashes.closeQuestion()} width={width} height={height} /> : null}
    </box>
  );
}
