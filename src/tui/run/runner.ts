import type { Resume, RunView } from "../../engine/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Workspace } from "../model/workspace.ts";
import type { Asked } from "../view/TextInput.tsx";

type Question = Asked & ({ kind: "arguments"; start: Address } | { kind: "result" } | { kind: "debug" });

/** The function that runs in the emulator, or the process of the program, as the screen shows it. */
export class Runner {
  question: Question | null = null;
  /** null: nothing runs. */
  view: RunView | null = null;
  /** Where code stops. They stay when it ends, for the next time. */
  readonly breakpoints = new Set<Address>();
  /** The code runs, and `view` is what it was before. */
  isRunning = false;
  /** What the user gave to each function, for the next time. */
  private readonly given = new Map<Address, string>();
  /** How the user got to the program the last time. */
  private server = "";

  constructor(private readonly workspace: Workspace) {}

  /** Something runs, is paused or starts. */
  get isActive(): boolean {
    return this.isRunning || this.view !== null;
  }

  /** Asks for the arguments of the function in the centre, and gets it ready to run. */
  askArguments(): void {
    const { current, listing } = this.workspace;
    if (current?.kind !== "code" || !listing.page || this.isRunning) return;
    const { signature, name } = listing.page;
    this.ask({ kind: "arguments", start: current.function, title: `Emulate ${signature ?? name}`, text: this.given.get(current.function) ?? "", problem: null });
  }

  /** Asks how to get to the gdbserver of the program. */
  askServer(): void {
    if (!this.isRunning) this.askServerAgain(null);
  }

  /** `how`: `host:port`, or a command that talks with gdbserver. */
  async debug(how: string): Promise<void> {
    this.server = how.trim();
    this.view = null;
    this.isRunning = true;
    this.workspace.editor.say("The program starts");
    const view = await this.workspace.engine.debug(this.server, [...this.breakpoints]);
    this.isRunning = false;
    this.workspace.editor.clearMessage();
    if ("problem" in view) this.askServerAgain(view.problem);
    else await this.show(view);
  }

  /** Puts a breakpoint at the selected instruction, or takes it away. */
  async toggleBreakpoint(): Promise<void> {
    const { here, listing, engine, editor } = this.workspace;
    if (here?.kind !== "code" || listing.selected?.kind !== "instruction") return editor.say("Only an instruction can have a breakpoint");
    if (this.isRunning) return editor.say("Stop the program first, with d");
    const isOn = !this.breakpoints.delete(here.at);
    if (isOn) this.breakpoints.add(here.at);
    this.workspace.update({});
    await engine.setBreakpoint(here.at, isOn);
  }

  async answer(text: string): Promise<void> {
    const question = this.question!;
    if (question.kind === "debug") {
      this.question = null;
      return this.debug(text);
    }
    if (question.kind === "result") return this.go({ kind: "giveResult", text }, question);
    this.given.set(question.start, text);
    await this.wait(this.workspace.engine.emulate(question.start, text, [...this.breakpoints]), { ...question, text });
  }

  /** Runs one instruction or more. At an import that gander does not know, only the user can say how to go on. */
  async resume(how: Resume): Promise<void> {
    if (!this.view || this.isRunning) return;
    const { waitsFor, ended } = this.view;
    if (how.kind !== "stepBack" && ended) return;
    if (how.kind !== "stepBack" && waitsFor !== null) return this.ask({ kind: "result", title: `What ${waitsFor} gives back`, text: "0", problem: null });
    await this.go(how, null);
  }

  /** Runs until the selected instruction. */
  async runToRow(): Promise<void> {
    const { here } = this.workspace;
    if (here?.kind === "code") await this.resume({ kind: "runTo", at: here.at });
  }

  /** Stops the code while it runs, or ends it when it does not. */
  stop(): void {
    const { engine } = this.workspace;
    if (this.isRunning) return void engine.interrupt();
    if (!this.view) return;
    void engine.stopRun();
    this.view = null;
    this.workspace.update({});
  }

  closeQuestion(): void {
    this.question = null;
    this.workspace.update({});
  }

  private askServerAgain(problem: string | null): void {
    this.ask({ kind: "debug", title: "Debug with host:port, or with a command such as ssh box gdbserver - ./a.out", text: this.server, problem });
  }

  private ask(question: Question): void {
    this.question = question;
    this.workspace.update({});
  }

  private go(how: Resume, question: Question | null): Promise<void> {
    return this.wait(this.workspace.engine.resume(how), question);
  }

  /** Shows where the function stopped, or asks again when the answer cannot be used. */
  private async wait(answer: Promise<RunView | { problem: string } | null>, question: Question | null): Promise<void> {
    this.isRunning = true;
    this.question = null;
    this.workspace.update({});
    const view = await answer;
    this.isRunning = false;
    if (view === null) {
      const isProcess = this.view?.kind === "process";
      this.view = null;
      return this.workspace.editor.say(isProcess ? "The connection with gdbserver ended" : "The emulator ended because of a bug in it");
    }
    if (!("problem" in view)) return this.show(view);
    if (question) this.ask({ ...question, ...view });
    else this.workspace.editor.say(view.problem);
  }

  private async show(view: RunView): Promise<void> {
    this.view = view;
    if (view.at !== null) await this.workspace.showRunning(view.at);
    this.workspace.update({});
  }
}
