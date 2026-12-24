import { useKeyboard, useTerminalDimensions } from "@opentui/react";
import { useEffect, useSyncExternalStore } from "react";
import { pressKey } from "./keys.ts";
import { layOut } from "./model/layout.ts";
import type { Project } from "./model/project.ts";
import { Omnibox } from "./omnibox/Omnibox.tsx";
import { RunPanel } from "./run/RunPanel.tsx";
import { StackPanel } from "./stacks/StackPanel.tsx";
import { theme } from "./theme.ts";
import { DataView } from "./view/DataView.tsx";
import { FunctionList } from "./view/FunctionList.tsx";
import { Listing } from "./view/Listing.tsx";
import { StatusBar } from "./view/StatusBar.tsx";
import { TextInput } from "./view/TextInput.tsx";
import { UseList } from "./view/UseList.tsx";
import { ValueView } from "./view/ValueView.tsx";

export function App({ project }: { project: Project }) {
  useSyncExternalStore(project.subscribe, project.getVersion);
  const { active: workspace, stacks, libraries } = project;
  const { width, height } = useTerminalDimensions();
  const { file, functionsShown, usesShown, omniboxOpen, editor, runner } = workspace;
  useKeyboard((key) => {
    const { active } = project; // it can be another one before the next draw
    if (!active.omniboxOpen && !active.editor.question && !active.runner.question && !stacks.question && !libraries.question) pressKey(key, active);
  });
  const message = file.kind === "opening" ? "Opening..." : file.kind === "failed" ? file.problem : file.start ? null : "This file has nothing in memory that gander can show.";
  const Main = { code: Listing, value: ValueView, data: DataView }[workspace.current?.kind ?? "code"];
  const layout = layOut(width, { functionsShown, usesShown, sideShown: runner.view !== null || stacks.shown !== null });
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
            {stacks.shown && !runner.view ? <StackPanel stacks={stacks} width={layout.side} height={height - 1} /> : null}
          </>
        ) : <text fg={theme.muted} padding={1}>{message}</text>}
      </box>
      <StatusBar workspace={workspace} />
      {omniboxOpen ? <Omnibox workspace={workspace} width={width} height={height} /> : null}
      {editor.question ? <TextInput question={editor.question} onAnswer={(text) => void editor.answer(text)} onClose={() => editor.close()} width={width} height={height} /> : null}
      {runner.question ? <TextInput question={runner.question} onAnswer={(text) => void runner.answer(text)} onClose={() => runner.closeQuestion()} width={width} height={height} /> : null}
      {libraries.question ? <TextInput key={libraries.question.title} question={libraries.question} onAnswer={(text) => void libraries.answer(text)} onClose={() => libraries.closeQuestion()} width={width} height={height} /> : null}
      {stacks.question ? <TextInput question={stacks.question} onAnswer={(text) => void stacks.openLog(text)} onClose={() => stacks.closeQuestion()} width={width} height={height} /> : null}
    </box>
  );
}
