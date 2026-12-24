import type { ScrollBoxRenderable } from "@opentui/core";
import { useEffect, useRef } from "react";
import type { Workspace } from "../model/workspace.ts";
import { theme } from "../theme.ts";
import { Row } from "../view/Row.tsx";

const INDEX_WIDTH = 4;

const idOf = (place: number) => `crash-frame-${place}`;

/** The stacks of a crash log. A click goes to the code of a call. */
export function CrashPanel({ workspace: { crashes }, width, height }: { workspace: Workspace; width: number; height: number }) {
  const list = useRef<ScrollBoxRenderable>(null);
  useEffect(() => list.current?.scrollChildIntoView(idOf(crashes.selected)), [crashes.selected]);
  let next = 0;
  return (
    <box width={width} height={height} overflow="hidden" flexDirection="column" backgroundColor={theme.sidebar}>
      <box height={1} flexShrink={0} backgroundColor={theme.bar} paddingX={1}><text fg={theme.muted} wrapMode="none">Crash</text></box>
      <scrollbox ref={list} flexGrow={1}>
        {crashes.stacks!.map(({ title, frames }, i) => (
          <box key={i} flexDirection="column" flexShrink={0} paddingBottom={1}>
            {title === "" ? null : <text fg={i === 0 ? theme.problem : theme.muted} wrapMode="word" paddingX={1}>{title}</text>}
            {frames.map(({ index, at, where, module }) => {
              const place = next++;
              return (
                <Row key={place} id={idOf(place)} selection={place === crashes.selected ? "active" : "none"} onClick={() => crashes.select(place)}>
                  <text fg={theme.dim} wrapMode="none" flexShrink={0} paddingLeft={1}>{String(index).padEnd(INDEX_WIDTH)}</text>
                  <text fg={at === null ? theme.dim : theme.text} wrapMode="none" truncate paddingRight={1}>{where ?? module ?? "(not known)"}</text>
                </Row>
              );
            })}
          </box>
        ))}
      </scrollbox>
    </box>
  );
}
