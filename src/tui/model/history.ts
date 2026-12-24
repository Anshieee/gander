/** The places that the user visited, as in a web browser. */
export class History<Place> {
  private readonly before: Place[] = [];
  private after: Place[] = [];

  /** Leaves a place for a new one. */
  leave(place: Place): void {
    this.before.push(place);
    this.after = [];
  }

  /** The place to go back to from this one. null: a file that did not open has no place. */
  back(from: Place | null): Place | null {
    return this.step(this.before, this.after, from);
  }

  forward(from: Place | null): Place | null {
    return this.step(this.after, this.before, from);
  }

  private step(source: Place[], target: Place[], from: Place | null): Place | null {
    const place = source.pop();
    if (place === undefined) return null;
    if (from !== null) target.push(from);
    return place;
  }
}
