import { useState } from "react";
import type { Workspace } from "../model/workspace.ts";
import { FindBox, type OmniboxStart } from "./FindBox.tsx";
import { findResults } from "./results.ts";

/** The one input that finds places and files, and runs actions. */
export function Omnibox({ workspace, start, width, height }: { workspace: Workspace; start: OmniboxStart; width: number; height: number }) {
  const { own } = workspace.project;
  const [files] = useState(() => own?.files ?? []);
  const close = () => workspace.update({ omnibox: null });
  return (
    <FindBox
      start={start} placeholder={`a name, an address, : for comments, ${own ? "@ for files, " : ""}or > for actions`}
      find={(text) => findResults(text, workspace, files)}
      onChoose={(result) => { close(); result.choose(); }} onClose={close} width={width} height={height}
    />
  );
}
