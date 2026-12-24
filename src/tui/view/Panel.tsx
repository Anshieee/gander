import { type ReactNode, useEffect } from "react";
import type { Address } from "../../shared/index.ts";
import type { ScrollList } from "../model/scrollList.ts";
import { theme } from "../theme.ts";

interface PanelProps {
  title: ReactNode;
  list: Pick<ScrollList<{ address: Address }>, "page" | "visible" | "firstVisible" | "resize" | "scroll">;
  /** In rows, with the title. */
  height: number;
  width: number;
  background: string;
  children: ReactNode;
}

const LINES_PER_WHEEL_STEP = 3;

/** A list with a title, and the place of the screen in the list. */
export function Panel({ title, list, height, width, background, children }: PanelProps) {
  useEffect(() => list.resize(height - 1), [list, height]);
  const { page, firstVisible, visible } = list;
  return (
    <box
      width={width} height={height} overflow="hidden" flexDirection="column" backgroundColor={background}
      onMouseScroll={({ scroll }) => {
        if (scroll?.direction === "up") list.scroll(-LINES_PER_WHEEL_STEP);
        if (scroll?.direction === "down") list.scroll(LINES_PER_WHEEL_STEP);
      }}
    >
      <box height={1} flexShrink={0} flexDirection="row" justifyContent="space-between" backgroundColor={theme.bar} paddingX={1}>
        {title}
        {page && visible.length > 0 ? <text fg={theme.dim} wrapMode="none" flexShrink={0}>{` ${firstVisible + visible.length}/${page.total}`}</text> : null}
      </box>
      {children}
    </box>
  );
}
