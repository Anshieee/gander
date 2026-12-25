import type { ImportLink } from "../../engine/index.ts";
import { hex } from "../../shared/index.ts";
import type { LinkCommand } from "./command.ts";

export const linkCommands: Record<string, LinkCommand> = {
  libraries: {
    needs: "libraries", inProject: "eachFile",
    options: ["libraries"],
    summary: "The libraries that the system loads with the file, and where they are",
    run: (_, { libraries }, short) => Object.assign(libraries.slice(1).map((library) => ({ // the first one is the file
      library: library.name,
      status: library.kind,
      paths: (library.kind === "found" ? [library.path] : library.kind === "ambiguous" ? library.candidates : []).map(short),
    })), { ifEmpty: "The file needs no other one. gander inside shows the libraries that are in it" }),
  },
  links: {
    needs: "libraries", inProject: "eachFile",
    options: ["libraries"],
    summary: "The function or the data in a library that each import is",
    run: ({ imports }, scope, short) => imports.map((imported) => {
      const link = scope.link(imported);
      return { name: imported.name, sourceName: imported.sourceName === imported.name ? null : imported.sourceName, status: link.kind, address: link.kind === "linked" ? hex(link.target.address) : null, paths: pathsOf(link).map(short), libraries: link.kind === "libraryNotFound" ? link.libraries : [] };
    }),
  },
};

function pathsOf(link: ImportLink): readonly string[] {
  switch (link.kind) {
    case "linked": return [link.target.path];
    case "noAddress": return [link.path];
    case "ambiguous": return link.candidates;
    case "libraryNotFound":
    case "exportNotFound": return [];
  }
}
