import { useKeyboard, useTerminalDimensions } from "@opentui/react";
import { useEffect, useSyncExternalStore } from "react";
import { pressKey } from "./keys.ts";
import type { Workspace } from "./model/workspace.ts";
import { Omnibox } from "./omnibox/Omnibox.tsx";
import { theme } from "./theme.ts";
import { bytesPerRowFor, DataView } from "./view/DataView.tsx";
import { FUNCTIONS_WIDTH, FunctionList } from "./view/FunctionList.tsx";
import { Listing } from "./view/Listing.tsx";
import { StatusBar } from "./view/StatusBar.tsx";

export function App({ workspace, name }: { workspace: Workspace; name: string }) {
  useSyncExternalStore(workspace.subscribe, workspace.getVersion);
  const { width, height } = useTerminalDimensions();
  const { file, functionsShown, omniboxOpen } = workspace;
  useKeyboard((key) => {
    if (!workspace.omniboxOpen) pressKey(key, workspace);
  });
  const message = file.kind === "opening" ? "Opening..." : file.kind === "failed" ? file.problem : file.start ? null : "This file has nothing in memory that gander can show.";
  const Main = workspace.current?.kind === "data" ? DataView : Listing;
  const functionsWidth = message === null && functionsShown ? FUNCTIONS_WIDTH : 0;
  const mainWidth = width - functionsWidth;
  useEffect(() => workspace.setBytesPerRow(bytesPerRowFor(mainWidth)), [workspace, mainWidth]);
  return (
    <box width={width} height={height} flexDirection="column" backgroundColor={theme.background}>
      <box height={height - 1} flexDirection="row">
        {functionsWidth > 0 ? <FunctionList workspace={workspace} height={height - 1} /> : null}
        {message === null ? <Main workspace={workspace} width={mainWidth} height={height - 1} /> : <text fg={theme.muted} padding={1}>{message}</text>}
      </box>
      <StatusBar workspace={workspace} name={name} />
      {omniboxOpen ? <Omnibox workspace={workspace} width={width} height={height} /> : null}
    </box>
  );
}
