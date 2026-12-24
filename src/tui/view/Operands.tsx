import { MouseButton } from "@opentui/core";
import type { ReactNode } from "react";
import { type OperandPart, splitOperands } from "../../decoder/index.ts";
import { theme } from "../theme.ts";

interface OperandsProps {
  text: string;
  /** The register to highlight. */
  register: string | null;
  onRegister: (register: string) => void;
  /** What comes after the text. */
  children: ReactNode;
}

/** Registers are the most common part, so they have the plain color. */
const COLORS: Record<OperandPart["kind"], string> = { register: theme.text, number: theme.number, size: theme.dim, other: theme.muted };

/** The operands of an instruction. A click on a register highlights it in all of them. */
export function Operands({ text, register, onRegister, children }: OperandsProps) {
  return (
    <>
      {splitOperands(text).map((part, i) => (
        <text
          key={i} fg={COLORS[part.kind]} wrapMode="none" flexShrink={0}
          bg={part.kind === "register" && part.register === register ? theme.highlight : undefined}
          // The row still selects itself with the same click.
          onMouseDown={part.kind === "register" ? ({ button }) => { if (button === MouseButton.LEFT) onRegister(part.register); } : undefined}
        >
          {part.text}
        </text>
      ))}
      {children}
    </>
  );
}
