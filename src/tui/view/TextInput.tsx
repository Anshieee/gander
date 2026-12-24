import { useKeyboard } from "@opentui/react";
import { useRef } from "react";
import { keyName } from "../keys.ts";
import { theme } from "../theme.ts";

const MAX_WIDTH = 90;

/** What an input asks. `problem`: why the last answer cannot be used. */
export interface Asked { title: string; text: string; problem: string | null }

interface TextInputProps {
  question: Asked;
  onAnswer: (text: string) => void;
  onClose: () => void;
  width: number;
  height: number;
}

/** An input for one line, over the rest of the screen. */
export function TextInput({ question, onAnswer, onClose, width, height }: TextInputProps) {
  const text = useRef(question.text); // Enter can come before the next draw
  useKeyboard((key) => {
    switch (keyName(key)) {
      case "escape": case "ctrl+c": onClose(); break;
      case "return": onAnswer(text.current); break;
      default: return;
    }
    key.preventDefault(); // the input has keys of its own
  });
  const boxWidth = Math.min(MAX_WIDTH, width - 4);
  return (
    <box position="absolute" top={0} left={0} width={width} height={height} zIndex={1} onMouseDown={onClose}>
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
