import { useKeyboard } from "@opentui/react";
import { useRef } from "react";
import { keyName } from "../keys.ts";
import { theme } from "../theme.ts";
import type { Editor, Question } from "./editor.ts";

const MAX_WIDTH = 90;

/** The input for a name or a comment. Without text, it takes away the one that is there. */
export function EditInput({ editor, question, width, height }: { editor: Editor; question: Question; width: number; height: number }) {
  const text = useRef(question.text); // Enter can come before the next draw
  useKeyboard((key) => {
    switch (keyName(key)) {
      case "escape": case "ctrl+c": editor.close(); break;
      case "return": void editor.answer(text.current); break;
      default: return;
    }
    key.preventDefault(); // the input has keys of its own
  });
  const boxWidth = Math.min(MAX_WIDTH, width - 4);
  return (
    <box position="absolute" top={0} left={0} width={width} height={height} zIndex={1} onMouseDown={() => editor.close()}>
      <box
        position="absolute" top={Math.floor(height / 6)} left={Math.floor((width - boxWidth) / 2)} width={boxWidth}
        border borderColor={theme.border} title={question.title} backgroundColor={theme.overlay} flexDirection="column"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <input
          focused value={question.text} onInput={(next) => { text.current = next; }}
          backgroundColor={theme.overlay} focusedBackgroundColor={theme.overlay} textColor={theme.bright}
        />
        {question.problem ? <text fg={theme.problem} wrapMode="word">{question.problem}</text> : null}
      </box>
    </box>
  );
}
