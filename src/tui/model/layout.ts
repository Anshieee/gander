/** What the panel at the right has. "frame": the places of the stack of the function. */
export type RightPanel = "uses" | "frame";
/** "main": the code or the data, in the centre. "memory": the one of the code that runs, below it. */
export type Panel = "functions" | "main" | "memory" | RightPanel;

/** The columns of each panel. 0: it is hidden. `uses`: the panel at the right. */
export interface Layout { functions: number; main: number; uses: number; side: number }

export const FUNCTIONS_WIDTH = 32;
const USES_WIDTH = 40;
export const SIDE_WIDTH = 50;
/** From this width, the uses leave enough room for the code. */
const WIDTH_FOR_USES = 150;

/** `usesShown` is null until the user shows or hides them. A function that runs, or a crash, takes their place. */
export function layOut(width: number, { functionsShown, usesShown, sideShown }: { functionsShown: boolean; usesShown: boolean | null; sideShown: boolean }): Layout {
  if (sideShown) {
    const functions = functionsShown && width >= WIDTH_FOR_USES ? FUNCTIONS_WIDTH : 0;
    return { functions, uses: 0, side: SIDE_WIDTH, main: width - functions - SIDE_WIDTH };
  }
  const functions = functionsShown ? FUNCTIONS_WIDTH : 0;
  const uses = usesShown ?? width >= WIDTH_FOR_USES ? USES_WIDTH : 0;
  return { functions, uses, side: 0, main: width - functions - uses };
}
