import type { Location } from "../../engine/index.ts";

const keyOf = ({ path, address }: Location) => `${path} ${address}`;

/** Where code stops, in any file of the project. They stay when the code ends, for the next time. */
export class Breakpoints {
  private readonly places = new Map<string, Location>();

  get all(): readonly Location[] {
    return [...this.places.values()];
  }

  has(at: Location): boolean {
    return this.places.has(keyOf(at));
  }

  /** Puts it, or takes it away when it is there. true: it is there now. */
  toggle(at: Location): boolean {
    if (this.places.delete(keyOf(at))) return false;
    this.places.set(keyOf(at), at);
    return true;
  }
}
