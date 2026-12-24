/** Does one thing after the other. A target cannot answer while the program runs, and gdbserver loses a question that arrives then. */
export class Turns {
  private last: Promise<unknown> = Promise.resolve();

  add<T>(work: () => Promise<T>): Promise<T> {
    const result = this.last.then(work);
    this.last = result.catch(() => {}); // the one who asked has the error
    return result;
  }
}
