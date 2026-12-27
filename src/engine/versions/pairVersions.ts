import type { OpenImage } from "../openImage.ts";
import { type Matches, matchVersions } from "./matchVersions.ts";
import { pairAlike } from "./pairAlike.ts";
import { pairByFacts } from "./pairByFacts.ts";

/** All the pairs that gander can find, also those that are only probable. They are good to show what changed. To move the names of the user, use `matchVersions`. */
export const pairVersions = (old: OpenImage, next: OpenImage): Matches => pairByFacts(old, next, pairAlike(matchVersions(old, next)));
