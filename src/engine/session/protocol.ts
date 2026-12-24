import type { Diagnostic } from "../../shared/index.ts";
import type { Place } from "./place.ts";
import type { Session } from "./session.ts";

/** What the screen can ask. The names and the arguments are those of `Session`. */
export type Topic = "functions" | "listing" | "data" | "value" | "uses" | "locate" | "search";

/** The engine, seen from the thread of the screen. */
export type Engine = { [T in Topic]: (...ask: Parameters<Session[T]>) => Promise<ReturnType<Session[T]>> } & { stop(): void };

export interface Question { id: number; topic: Topic; ask: unknown[] }

/** How far the discovery of functions is. */
export interface Progress { functions: number; done: boolean }

export type EngineEvent =
  /** `start` is null when the file has nothing in memory. */
  | { kind: "opened"; start: Place | null; diagnostics: readonly Diagnostic[] }
  | { kind: "progress"; progress: Progress }
  /** The file cannot be used. */
  | { kind: "failed"; problem: string };

export type WorkerMessage = EngineEvent | { kind: "answer"; id: number; answer: unknown };
