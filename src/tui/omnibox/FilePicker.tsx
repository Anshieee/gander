import { useTerminalDimensions } from "@opentui/react";
import { useState } from "react";
import type { OwnProject } from "../model/ownProject.ts";
import { theme } from "../theme.ts";
import { FindBox } from "./FindBox.tsx";
import { findFiles } from "./results.ts";

/** The files of a project, when the user did not say which one to read. */
export function FilePicker({ own, onChoose, onClose }: { own: OwnProject; onChoose: (path: string) => void; onClose: () => void }) {
  const { width, height } = useTerminalDimensions();
  const [start] = useState({ text: "" });
  const [files] = useState(() => own.files);
  return (
    <box width={width} height={height} backgroundColor={theme.background}>
      <text fg={theme.muted} paddingX={1} wrapMode="none">{`Project ${own.folder}`}</text>
      <FindBox
        start={start} placeholder="a file of the project" find={async (text) => findFiles(text, own.folder, files, onChoose)}
        onChoose={(result) => result.choose()} onClose={onClose} width={width} height={height}
      />
    </box>
  );
}
