import type { Project } from "../project/project.ts";
import type { Folders } from "../storage/folders.ts";
import type { Engine, EngineEvent, Start, Topic, WorkerMessage } from "./protocol.ts";

/** Opens a file in another thread. A bug there goes to `onCrash`. */
export function startEngine(path: string, folders: Folders, project: Project | null, onEvent: (event: EngineEvent) => void, onCrash: (message: string) => void): Engine {
  const worker = new Worker(new URL("./worker.ts", import.meta.url));
  const waiting = new Map<number, (answer: never) => void>();
  let lastId = 0;

  worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
    if (data.kind !== "answer") return onEvent(data);
    waiting.get(data.id)!(data.answer as never);
    waiting.delete(data.id);
  };
  worker.onerror = ({ message }) => onCrash(message);
  worker.postMessage({ path, folders, project } satisfies Start);

  const ask = (topic: Topic) => (...ask: unknown[]) =>
    new Promise<never>((resolve) => {
      waiting.set(++lastId, resolve);
      worker.postMessage({ id: lastId, topic, ask });
    });
  return {
    functions: ask("functions"), listing: ask("listing"), frame: ask("frame"), data: ask("data"), value: ask("value"), uses: ask("uses"), useFrames: ask("useFrames"), nameOf: ask("nameOf"), locate: ask("locate"), findPlace: ask("findPlace"), search: ask("search"), searchComments: ask("searchComments"),
    rename: ask("rename"), comment: ask("comment"), mark: ask("mark"), toggleReturns: ask("toggleReturns"), toggleStart: ask("toggleStart"), targets: ask("targets"), declare: ask("declare"), include: ask("include"), field: ask("field"), link: ask("link"), findModule: ask("findModule"), crash: ask("crash"), routes: ask("routes"), undo: ask("undo"), redo: ask("redo"),
    emulate: ask("emulate"), debug: ask("debug"), isCoreDump: ask("isCoreDump"), openCore: ask("openCore"), look: ask("look"), selectThread: ask("selectThread"), getLibrary: ask("getLibrary"), findInRun: ask("findInRun"), memory: ask("memory"), runValue: ask("runValue"), variables: ask("variables"), libraryValue: ask("libraryValue"), libraryVariables: ask("libraryVariables"), share: ask("share"), shared: ask("shared"), resume: ask("resume"), interrupt: ask("interrupt"), setBreakpoint: ask("setBreakpoint"), stopRun: ask("stopRun"),
    stop: () => worker.terminate(),
  };
}
