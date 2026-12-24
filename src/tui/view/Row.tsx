import { MouseButton } from "@opentui/core";
import { type ReactNode, useState } from "react";
import { theme } from "../theme.ts";

interface RowProps {
  selection: "none" | "active" | "elsewhere";
  onClick: () => void;
  children: ReactNode;
}

/** One line that the mouse can select. */
export function Row({ selection, onClick, children }: RowProps) {
  const [hover, setHover] = useState(false);
  const background = { none: hover ? theme.hover : undefined, active: theme.selected, elsewhere: theme.selectedElsewhere }[selection];
  return (
    <box
      height={1} flexShrink={0} flexDirection="row" overflow="hidden" backgroundColor={background ?? "transparent"}
      onMouseOver={() => setHover(true)} onMouseOut={() => setHover(false)}
      onMouseDown={({ button }) => { if (button === MouseButton.LEFT) onClick(); }}
    >
      {children}
    </box>
  );
}
