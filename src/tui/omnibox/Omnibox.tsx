import { useKeyboard } from "@opentui/react";
import { useRef, useState } from "react";
import { keyName } from "../keys.ts";
import type { Workspace } from "../model/workspace.ts";
import { theme } from "../theme.ts";
import { Row } from "../view/Row.tsx";
import { findResults, type Result, type Results } from "./results.ts";

const MAX_WIDTH = 90;
/** The border, the input and the line below the results. */
const FRAME_ROWS = 4;
const NOTHING: Results = { items: [], more: 0 };

/** The one input that finds places and runs actions. */
export function Omnibox({ workspace, width, height }: { workspace: Workspace; width: number; height: number }) {
  const [text, setText] = useState("");
  const [results, setResults] = useState(NOTHING);
  const [selected, setSelected] = useState(0);
  // The results of the last text, which can arrive after the user presses Enter.
  const latest = useRef(Promise.resolve(NOTHING));

  const type = (next: string) => {
    setText(next);
    const search = findResults(next, workspace.engine);
    latest.current = search;
    void search.then((found) => {
      if (latest.current !== search) return;
      setResults(found);
      setSelected(0);
    });
  };

  const close = () => workspace.update({ omniboxOpen: false });
  const choose = (result: Result | undefined) => {
    if (!result) return;
    close();
    result.choose(workspace);
  };
  const top = Math.max(0, Math.floor(height / 6));
  const rows = Math.max(1, Math.min(12, height - top - FRAME_ROWS - 1));
  const first = Math.max(0, selected - rows + 1);

  useKeyboard((key) => {
    const { items } = results;
    switch (keyName(key)) {
      case "escape": case "ctrl+c": case "ctrl+o": close(); break;
      case "up": setSelected(Math.max(0, selected - 1)); break;
      case "down": setSelected(Math.min(items.length - 1, selected + 1)); break;
      case "return": {
        const shown = results;
        void latest.current.then((found) => choose(found.items[found === shown ? selected : 0]));
        break;
      }
      default: return;
    }
    key.preventDefault(); // the input has keys of its own
  });

  const below = note(text, results);
  const boxWidth = Math.min(MAX_WIDTH, width - 4);
  return (
    <box position="absolute" top={0} left={0} width={width} height={height} zIndex={1} onMouseDown={close}>
      <box
        position="absolute" top={top} left={Math.floor((width - boxWidth) / 2)} width={boxWidth}
        border borderColor={theme.border} backgroundColor={theme.overlay} flexDirection="column"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <input
          focused value={text} onInput={type} placeholder="a name, an address, : for comments, or > for actions"
          backgroundColor={theme.overlay} focusedBackgroundColor={theme.overlay} textColor={theme.bright} placeholderColor={theme.dim}
        />
        {results.items.slice(first, first + rows).map((result, i) => (
          <Row key={result.key} selection={first + i === selected ? "active" : "none"} onClick={() => choose(result)}>
            <box flexGrow={1} flexShrink={1} overflow="hidden"><Label label={result.label} positions={result.positions} /></box>
            <text fg={theme.dim} wrapMode="none" flexShrink={0} paddingLeft={2}>{result.detail}</text>
          </Row>
        ))}
        {below ? <text fg={theme.dim} wrapMode="none">{below}</text> : null}
      </box>
    </box>
  );
}

function note(text: string, { items, more }: Results): string | null {
  if (more > 0) return `and ${more.toLocaleString("en-US")} more`;
  return text !== "" && items.length === 0 ? "nothing found" : null;
}

function Label({ label, positions }: Pick<Result, "label" | "positions">) {
  const matched = new Set(positions);
  return (
    <text fg={theme.text} wrapMode="none" truncate>
      {Array.from(label, (character, i) => (matched.has(i) ? <b key={i} fg={theme.accent}>{character}</b> : character))}
    </text>
  );
}
