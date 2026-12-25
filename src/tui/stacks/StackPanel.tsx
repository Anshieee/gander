import type { ScrollBoxRenderable } from "@opentui/core";
import { useEffect, useRef } from "react";
import { theme } from "../theme.ts";
import { Row } from "../view/Row.tsx";
import type { Stacks } from "./stacks.ts";

const INDEX_WIDTH = 4;

const idOf = (place: number) => `frame-${place}`;

/** The calls of a crash, those that lead to a function, or the uses of something in the files of the project. A click goes to the code of one. */
export function StackPanel({ stacks: model, width, height }: { stacks: Stacks; width: number; height: number }) {
  const { title: heading, stacks } = model.shown!;
  const list = useRef<ScrollBoxRenderable>(null);
  useEffect(() => list.current?.scrollChildIntoView(idOf(model.selected)), [model.selected]);
  let next = 0;
  return (
    <box width={width} height={height} overflow="hidden" flexDirection="column" backgroundColor={theme.sidebar}>
      <box height={1} flexShrink={0} backgroundColor={theme.bar} paddingX={1}><text fg={theme.muted} wrapMode="none" truncate>{heading}</text></box>
      <scrollbox ref={list} flexGrow={1}>
        {stacks.map(({ title, frames }, i) => (
          <box key={i} flexDirection="column" flexShrink={0} paddingBottom={1}>
            {title === "" ? null : <text fg={i === 0 ? theme.bright : theme.muted} wrapMode="word" paddingX={1}>{title}</text>}
            {frames.map(({ index, at, where }) => {
              const place = next++;
              return (
                <Row key={place} id={idOf(place)} selection={place === model.selected ? "active" : "none"} onClick={() => model.select(place)}>
                  <text fg={theme.dim} wrapMode="none" flexShrink={0} paddingLeft={1}>{`${index} `.padEnd(INDEX_WIDTH)}</text>
                  <text fg={at === null ? theme.dim : theme.text} wrapMode="none" truncate paddingRight={1}>{where ?? "(not known)"}</text>
                </Row>
              );
            })}
          </box>
        ))}
      </scrollbox>
    </box>
  );
}
