import { MouseButton } from "@opentui/core";
import { useState } from "react";

interface LinkProps { text: string; color: string; onFollow: () => void }

/** Text that a click follows. It is underlined under the mouse. */
export function Link({ text, color, onFollow }: LinkProps) {
  const [hover, setHover] = useState(false);
  return (
    <text
      fg={color} wrapMode="none" flexShrink={0}
      onMouseOver={() => setHover(true)} onMouseOut={() => setHover(false)}
      onMouseDown={(event) => {
        if (event.button !== MouseButton.LEFT) return;
        event.stopPropagation(); // the row would select itself
        onFollow();
      }}
    >
      {hover ? <u>{text}</u> : text}
    </text>
  );
}
