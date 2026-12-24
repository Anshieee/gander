import type { FunctionListing, ListingLine } from "../../engine/index.ts";
import type { Address } from "../../shared/index.ts";
import { BY_LISTING, ScrollList } from "./scrollList.ts";
import type { PlaceOf, Workspace } from "./workspace.ts";

/** The code of the function in the centre. */
export function listingOf(workspace: Workspace, changed: () => void): ScrollList<ListingLine, Address, FunctionListing> {
  return new ScrollList(BY_LISTING, async (at, margin) => {
    const current = workspace.current as PlaceOf<"code">;
    const page = await workspace.engine.listing(current.function, at, margin);
    // At the end of the analysis, what looked like a function can turn out to be a part of another one.
    if (page.function !== current.function && workspace.current === current) {
      workspace.current = { ...current, function: page.function };
      void workspace.functions.show(page.function);
    }
    return page;
  }, changed);
}
