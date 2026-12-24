/** The columns of each panel. 0: it is hidden. */
export interface Layout { functions: number; main: number; uses: number }

export const FUNCTIONS_WIDTH = 32;
const USES_WIDTH = 40;
/** From this width, the uses leave enough room for the code. */
const WIDTH_FOR_USES = 150;

/** `usesShown` is null until the user shows or hides them. */
export function layOut(width: number, { functionsShown, usesShown }: { functionsShown: boolean; usesShown: boolean | null }): Layout {
  const functions = functionsShown ? FUNCTIONS_WIDTH : 0;
  const uses = usesShown ?? width >= WIDTH_FOR_USES ? USES_WIDTH : 0;
  return { functions, uses, main: width - functions - uses };
}
