import { type Author, comment, type Edit, rename, searchComments } from "../../engine/index.ts";
import { hex } from "../../shared/index.ts";
import { AUTHOR } from "../cli/options.ts";
import type { Row } from "../output.ts";
import type { CodeCommand, EditCommand, Problem } from "./command.ts";
import { findAddress } from "./findAddress.ts";

export const editCommands: Record<string, CodeCommand | EditCommand> = {
  rename: editCommand(rename, "name", "Gives a name to a function or data. With --remove, it has the name of the file again"),
  comment: editCommand(comment, "text", "Writes a comment at an instruction or data"),
  comments: {
    needs: "code", inProject: "eachFile",
    summary: "The comments, or only the ones with the letters of the text",
    args: "[text]",
    run: (opened, [text = ""]) => searchComments(opened, text, Infinity).hits.map(({ place, name }) => ({ address: hex(place.at), comment: name })),
  },
  edits: {
    needs: "edits", inProject: "eachFile",
    summary: "All the names, comments, marks and declarations that the user and agents gave, also the undone ones",
    run: ({ history }) => history.map(describeEdit),
  },
  undo: { needs: "edits", options: ["agent"], summary: "Undoes the last edit", run: (edits, { by }) => rowOf(edits.undo(by), "undo", by) },
  redo: { needs: "edits", options: ["agent"], summary: "Does the last undone edit again", run: (edits, { by }) => rowOf(edits.redo(by), "redo", by) },
};

function editCommand(change: typeof rename, what: string, summary: string): CodeCommand {
  return {
    needs: "code", options: ["remove", ...AUTHOR], summary, args: `<address> [${what}]`,
    run: (opened, [place, value], author, { remove }) => {
      if (remove !== (value === undefined)) return { problem: `write the ${what}, or --remove to take it away, and not both` };
      const at = findAddress(opened, place!);
      if (typeof at === "object") return at;
      const edit = change(opened, at, value ?? "", author);
      return "problem" in edit ? edit : [describeEdit(edit)];
    },
  };
}

/** The user and the agents each have their own edits to undo. */
const rowOf = (edit: Edit | Problem | null, action: string, by: Author["by"]): Row[] | Problem => (edit ? "problem" in edit ? edit : [describeEdit(edit)] : { problem: by === "user" ? `the user has nothing to ${action}. --agent is for the edits of agents` : `agents have nothing to ${action}` });

export const describeEdit = (edit: Edit): Row => ({
  address: edit.kind === "type" ? null : hex(edit.address), kind: edit.kind, value: edit.value ?? (edit.kind === "type" ? `${edit.name}: taken away` : null),
  by: edit.by, reason: edit.reason, time: new Date(edit.time).toISOString(), undone: edit.undone,
});
