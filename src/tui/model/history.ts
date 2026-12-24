/** The places that the user visited, as in a web browser. */
export class History<Place> {
  private readonly before: Place[] = [];
  private after: Place[] = [];

  /** Leaves a place for a new one. */
  leave(place: Place): void {
    this.before.push(place);
    this.after = [];
  }

  /** The place to go back to from this one. */
  back(from: Place): Place | null {
    return this.step(this.before, this.after, from);
  }

  forward(from: Place): Place | null {
    return this.step(this.after, this.before, from);
  }

  private step(source: Place[], target: Place[], from: Place): Place | null {
    const place = source.pop();
    if (place === undefined) return null;
    target.push(from);
    return place;
  }
}
