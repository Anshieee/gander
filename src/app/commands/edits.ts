import { comment, type Edit, rename, searchComments } from "../../engine/index.ts";
import { hex } from "../../shared/index.ts";
import type { Row } from "../output.ts";
import type { CodeCommand, EditCommand, Problem } from "./command.ts";
import { findAddress } from "./findAddress.ts";

export const editCommands: Record<string, CodeCommand | EditCommand> = {
  rename: editCommand(rename, "[name]", "Gives a name to a function or data. Without one, it has the name of the file again"),
  comment: editCommand(comment, "[text]", "Writes a comment at an instruction or data. Without text, it takes the comment away"),
  comments: {
    needs: "code",
    summary: "The comments, or only the ones with the letters of the text",
    args: "[text]",
    run: (opened, words) => searchComments(opened, words.join(" "), Infinity).hits.map(({ place, name }) => ({ address: hex(place.at), comment: name })),
  },
  edits: {
    needs: "edits",
    summary: "All the names, comments and marks that the user and agents gave, also the undone ones",
    run: ({ history }) => history.map(describeEdit),
  },
  undo: { needs: "edits", summary: "Undoes the last edit", run: (edits, { by }) => rowOf(edits.undo(by), "undo") },
  redo: { needs: "edits", summary: "Does the last undone edit again", run: (edits, { by }) => rowOf(edits.redo(by), "do again") },
};

function editCommand(change: typeof rename, value: string, summary: string): CodeCommand {
  return {
    needs: "code", summary, args: `<address> ${value}`,
    run: (opened, [text, ...words], author) => {
      const at = findAddress(opened, text);
      if (typeof at === "object") return at;
      const edit = change(opened, at, words.join(" "), author);
      return "problem" in edit ? edit : [describeEdit(edit)];
    },
  };
}

const rowOf = (edit: Edit | null, action: string): Row[] | Problem => (edit ? [describeEdit(edit)] : { problem: `there is nothing to ${action}` });

export const describeEdit = ({ address, kind, value, by, reason, time, undone }: Edit): Row => ({
  address: hex(address), kind, value, by, reason, time: new Date(time).toISOString(), undone,
});
