import type { EmulationView, Resume } from "../../engine/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Workspace } from "../model/workspace.ts";
import type { Asked } from "../view/TextInput.tsx";

type Question = Asked & ({ kind: "arguments"; start: Address } | { kind: "result" });

/** The function that runs in the emulator, as the screen shows it. */
export class Runner {
  question: Question | null = null;
  /** null: nothing runs. */
  view: EmulationView | null = null;
  /** The function runs, and `view` is what it was before. */
  isRunning = false;
  /** What the user gave to each function, for the next time. */
  private readonly given = new Map<Address, string>();

  constructor(private readonly workspace: Workspace) {}

  /** Asks for the arguments of the function in the centre, and gets it ready to run. */
  askArguments(): void {
    const { current, listing } = this.workspace;
    if (current?.kind !== "code" || !listing.page || this.isRunning) return;
    const { signature, name } = listing.page;
    this.ask({ kind: "arguments", start: current.function, title: `Emulate ${signature ?? name}`, text: this.given.get(current.function) ?? "", problem: null });
  }

  async answer(text: string): Promise<void> {
    const question = this.question!;
    if (question.kind === "result") return this.go({ kind: "giveResult", text }, question);
    this.given.set(question.start, text);
    await this.wait(this.workspace.engine.emulate(question.start, text), { ...question, text });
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

  /** Stops the function while it runs, or takes it away when it does not. */
  stop(): void {
    const { engine } = this.workspace;
    if (this.isRunning) return void engine.interrupt();
    if (!this.view) return;
    void engine.stopEmulation();
    this.view = null;
    this.workspace.update({});
  }

  closeQuestion(): void {
    this.question = null;
    this.workspace.update({});
  }

  private ask(question: Question): void {
    this.question = question;
    this.workspace.update({});
  }

  private go(how: Resume, question: Question | null): Promise<void> {
    return this.wait(this.workspace.engine.resume(how), question);
  }

  /** Shows where the function stopped, or asks again when the answer cannot be used. */
  private async wait(answer: Promise<EmulationView | { problem: string } | null>, question: Question | null): Promise<void> {
    this.isRunning = true;
    this.question = null;
    this.workspace.update({});
    const view = await answer;
    this.isRunning = false;
    if (view === null) {
      this.view = null;
      return this.workspace.editor.say("The emulator ended because of a bug in it");
    }
    if ("problem" in view) return this.ask({ ...question!, ...view });
    this.view = view;
    if (view.at !== null) await this.workspace.showRunning(view.at);
    this.workspace.update({});
  }
}
