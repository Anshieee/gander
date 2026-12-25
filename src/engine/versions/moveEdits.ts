import type { Address } from "../../shared/index.ts";
import { type AddressEdit, type Edit, subjectOf } from "../edits/editFile.ts";
import type { Edits } from "../edits/edits.ts";
import type { OpenImage } from "../openImage.ts";
import { codePlaceText } from "../uses/describeUse.ts";
import { matchVersions } from "./matchVersions.ts";
import { NewPlaces } from "./newPlaces.ts";

/** An edit that stays only in the old version, because a wrong place is worse than none. `before`: its place there, such as `parse+0x2e`. */
export interface LeftEdit { edit: AddressEdit; before: string; why: string; candidates: readonly Address[] }

/** `moved`: as they are for the next version. */
export interface MovedEdits { moved: readonly Edit[]; left: readonly LeftEdit[] }

/** Finds the places that some edits of an old version have in the next one. It writes nothing. */
export function moveEdits(edits: readonly Edit[], old: OpenImage, next: OpenImage): MovedEdits {
  const moved: Edit[] = [];
  const left: LeftEdit[] = [];
  const places = new NewPlaces(old, next, matchVersions(old, next));
  const taken = new Set(next.edits.history.map(subjectOf));
  for (const edit of edits) {
    if (edit.kind === "type") {
      moved.push(edit);
      continue;
    }
    const place = places.of(edit.address);
    const other = edit.kind === "name" ? next.names.find(edit.value!).find((at) => place.kind === "doubtful" || at !== place.at) : undefined;
    const before = codePlaceText(old, edit.address);
    if (other !== undefined) left.push({ edit, before, why: "something else has that name now", candidates: [other] });
    else if (place.kind === "doubtful") left.push({ edit, before, why: place.why, candidates: place.candidates });
    else if (edit.kind === "mark" && edit.value === "reviewed" && !place.isEqual && !next.edits.marks.has(place.at)) left.push({ edit, before, why: "the code changed after somebody read it", candidates: [place.at] });
    else if (taken.has(subjectOf({ ...edit, address: place.at }))) left.push({ edit, before, why: `the new version has another ${edit.kind} there, or had one`, candidates: [place.at] });
    else moved.push({ ...edit, address: place.at });
  }
  return { moved, left };
}

/** The edits that count, in the order in which they were made. */
export const currentEdits = ({ names, comments, marks, returns, prototypes, types }: Edits): Edit[] =>
  [names, comments, marks, returns, prototypes, types].flatMap((each) => [...each.values()] as Edit[]).sort((a, b) => a.id - b.id);
