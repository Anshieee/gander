import { LinkScope } from "../project/linkScope.ts";

/** Has the libraries that a file uses. */
export class Links {
  /** The last scope, because it has to read all the libraries. */
  private last: { key: string; scope: Promise<LinkScope | { problem: string }> } | null = null;

  constructor(private readonly path: string) {}

  /** The libraries of a program. `places`: the files and folders where they can be. */
  scope(program: string, places: readonly string[]): Promise<LinkScope | { problem: string }> {
    const key = JSON.stringify([program, places]);
    if (this.last?.key !== key) this.last = { key, scope: this.open(program, places) };
    return this.last.scope;
  }

  /** A library that the program does not name, such as one that it opens while it runs, looks for its own ones. */
  private async open(program: string, places: readonly string[]): Promise<LinkScope | { problem: string }> {
    const scope = await LinkScope.open(program, places);
    const isPart = "problem" in scope || scope.libraries.some((library) => library.kind === "found" && library.path === this.path);
    return isPart ? scope : LinkScope.open(this.path, places);
  }
}
