import { MouseButton } from "@opentui/core";
import { type ReactNode, useState } from "react";
import { theme } from "../theme.ts";

interface RowProps {
  selection: "none" | "active" | "elsewhere";
  onClick: () => void;
  children: ReactNode;
  /** For a list that scrolls to its rows. */
  id?: string;
}

/** One line that the mouse can select. */
export function Row({ selection, onClick, children, id }: RowProps) {
  const [hover, setHover] = useState(false);
  const background = { none: hover ? theme.hover : undefined, active: theme.selected, elsewhere: theme.selectedElsewhere }[selection];
  return (
    <box
      id={id} height={1} flexShrink={0} flexDirection="row" overflow="hidden" backgroundColor={background ?? "transparent"}
      onMouseOver={() => setHover(true)} onMouseOut={() => setHover(false)}
      onMouseDown={({ button }) => { if (button === MouseButton.LEFT) onClick(); }}
    >
      {children}
    </box>
  );
}
