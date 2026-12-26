import { Database, SQLiteError } from "bun:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { type Address, address } from "../../shared/index.ts";
import { type CorrectionKind, isTargets } from "../corrections/corrections.ts";

/** Who made an edit. */
export type Editor = "user" | "agent";

/** What an edit is about. A mark and a prototype are of the function that starts at the address. `Corrections` says it for its kinds. */
export type Subject =
  | { kind: "name" | "comment" | "mark" | CorrectionKind; address: Address }
  /** `name`: the one that the function has in the text in C. */
  | { kind: "prototype"; address: Address; name: string }
  /** A type in C, by its name, such as `struct conn`. An `#include` is one too. */
  | { kind: "type"; name: string };

/** What a person or an agent says. */
export type NewEdit = Subject & {
  by: Editor;
  /** Why an agent thinks so, or why a function has its mark. */
  reason: string | null;
  /** null: it takes away the one that there was. */
  value: string | null;
};

export type Edit = NewEdit & {
  id: number;
  /** In milliseconds, as `Date.now` gives it. */
  time: number;
  undone: boolean;
  /** The user does not want it in newer versions of the file. */
  discarded: boolean;
};

/** What an edit is about, as a text. */
export const subjectOf = (edit: Subject) => `${edit.kind} ${edit.kind === "type" ? edit.name : edit.address}`;

/** An edit about something in the program. */
export type AddressEdit = Extract<Edit, { address: Address }>;
export type PrototypeEdit = Extract<Edit, { kind: "prototype" }>;
export type TypeEdit = Extract<Edit, { kind: "type" }>;

/** The version 1 had no marks, the version 2 no declarations, the version 3 only one image, the version 4 nothing discarded, and the version 5 no corrections. They cannot read the newer ones. */
const VERSION = 6;

/** Nothing here is ever deleted. The last row of a subject that is not undone is the one that counts. */
const DECLARATIONS = `
ALTER TABLE edit ADD COLUMN name TEXT; -- of a prototype or a type
CREATE TABLE compiled ( -- the declarations as the compiler describes them, so that nobody needs the compiler to read them
  key      TEXT PRIMARY KEY, -- a hash of the source and of the flags of the compiler
  object   BLOB NOT NULL
) STRICT;
`;
const IMAGE = "ALTER TABLE edit ADD COLUMN image TEXT NOT NULL DEFAULT ''; -- the SHA-256 of its file\n";
const DISCARDED = "ALTER TABLE edit ADD COLUMN discarded INTEGER NOT NULL DEFAULT 0; -- 1: it does not go to newer versions\n";
const SCHEMA = `
CREATE TABLE edit (
  id       INTEGER PRIMARY KEY,
  time     INTEGER NOT NULL,
  editor   TEXT NOT NULL,
  reason   TEXT,
  kind     TEXT NOT NULL,
  address  INTEGER NOT NULL, -- 64 bits with a sign, because SQLite has no others. 0 for a type
  value    TEXT,
  undone   INTEGER NOT NULL DEFAULT 0
) STRICT;
${DECLARATIONS}
${IMAGE}
${DISCARDED}
PRAGMA user_version = ${VERSION};
`;

interface Row { id: bigint; time: bigint; editor: Editor; reason: string | null; kind: Edit["kind"]; address: bigint; name: string | null; value: string | null; undone: bigint; discarded: bigint }

const isText = (value: unknown) => value === null || typeof value === "string";

/** A project can come from another person, so its file can have anything. */
const isRow = ({ id, time, editor, reason, kind, address: at, name, value, undone, discarded }: Row) =>
  [id, time, at, undone, discarded].every((number) => typeof number === "bigint") && ["user", "agent"].includes(editor) && [reason, name, value].every(isText)
  && (["name", "comment", "mark", "returns", "start"].includes(kind) || (kind === "targets" && (value === null || isTargets(value))) || (["prototype", "type"].includes(kind) && name !== null));

function toEdit({ id, time, editor: by, reason, kind, address: at, name, value, undone, discarded }: Row): Edit {
  const edit = { id: Number(id), time: Number(time), by, reason, value, undone: undone === 1n, discarded: discarded === 1n };
  const start = address(BigInt.asUintN(64, at));
  switch (kind) {
    case "type": return { ...edit, kind, name: name! };
    case "prototype": return { ...edit, kind, address: start, name: name! };
    case "name": case "comment": case "mark": case "returns": case "start": case "targets": return { ...edit, kind, address: start };
  }
}

/** The edits of one image on disk. The file of a project has those of many. Several ganders can use the same file at the same time. */
export class EditFile {
  private opened: Database | null = null;
  private lastVersion: bigint | null = null;

  /** `image`: the hash of its file. */
  constructor(private readonly path: string, private readonly image: string) {}

  /** Does all the writing together, and makes the file when there is none. */
  write<T>(work: () => T): T {
    if (!this.opened) mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
    // "immediate" waits for the other writers before `work` reads anything.
    return this.open().transaction(work).immediate();
  }

  /** Whether another gander wrote since the last call. The first one says whether there is a file. */
  hasNews(): boolean {
    if (!this.opened && !existsSync(this.path)) return false;
    const { data_version: version } = this.open().query<{ data_version: bigint }, []>("PRAGMA data_version").get()!;
    const isNew = version !== this.lastVersion;
    this.lastVersion = version;
    return isNew;
  }

  /** In the order in which they were made. */
  all(): Edit[] {
    const rows = this.opened ? this.opened.query<Row, [string]>("SELECT * FROM edit WHERE image = ? ORDER BY id").all(this.image) : [];
    if (!rows.every(isRow)) throw Object.assign(new Error(`${this.path} is damaged: it has something that is not an edit`), { code: "DAMAGED" });
    return rows.map(toEdit);
  }

  /** How many edits count for each image, by its hash. */
  counts(): ReadonlyMap<string, number> {
    if (!this.opened && !existsSync(this.path)) return new Map();
    return new Map(this.open().query<{ image: string; edits: bigint }, []>("SELECT image, count(*) AS edits FROM edit WHERE undone = 0 GROUP BY image").all().map(({ image, edits }) => [image, Number(edits)]));
  }

  /** Copies the edits of the image from another file, also the undone ones, with what the compiler made. It goes inside `write`. */
  copyFrom(other: EditFile): void {
    if (!other.hasNews()) return;
    for (const edit of other.all()) this.add(edit, edit.time, edit.undone);
    for (const { key, object } of other.open().query<{ key: string; object: Uint8Array }, []>("SELECT * FROM compiled").all()) this.keepCompiled(key, object);
  }

  add(edit: NewEdit, time = Date.now(), undone = false): Edit {
    const at = edit.kind === "type" ? 0n : BigInt.asIntN(64, edit.address);
    return toEdit(this.open().query<Row, (string | bigint | null)[]>("INSERT INTO edit (time, editor, reason, kind, address, name, value, image, undone) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *")
      .get(BigInt(time), edit.by, edit.reason, edit.kind, at, "name" in edit ? edit.name : null, edit.value, this.image, undone ? 1n : 0n)!);
  }

  /** The object file that the compiler made from the declarations, by its key. */
  compiled(key: string): Uint8Array<ArrayBuffer> | null {
    if (!this.opened && !existsSync(this.path)) return null;
    return this.open().query<{ object: Uint8Array<ArrayBuffer> }, [string]>("SELECT object FROM compiled WHERE key = ?").get(key)?.object ?? null;
  }

  keepCompiled(key: string, object: Uint8Array): void {
    this.open().query("INSERT OR IGNORE INTO compiled VALUES (?, ?)").run(key, object);
  }

  setUndone(id: number, undone: boolean): void {
    this.open().query("UPDATE edit SET undone = ? WHERE id = ?").run(undone ? 1 : 0, id);
  }

  /** It goes inside `write`. */
  discard(id: number): void {
    this.open().query("UPDATE edit SET discarded = 1 WHERE id = ?").run(id);
  }

  /** Takes back all that was discarded in the image. Gives how many edits. */
  restore(): number {
    return this.open().query("UPDATE edit SET discarded = 0 WHERE discarded = 1 AND image = ?").run(this.image).changes;
  }

  countDiscarded(): number {
    return Number(this.open().query<{ edits: bigint }, [string]>("SELECT count(*) AS edits FROM edit WHERE discarded = 1 AND image = ?").get(this.image)!.edits);
  }

  private open(): Database {
    if (this.opened) return this.opened;
    const database = new Database(this.path, { create: true, readwrite: true, safeIntegers: true });
    // One file that can be copied, and that is on the disk when a command ends.
    database.run("PRAGMA busy_timeout = 5000");
    try {
      database.run("PRAGMA schema_version"); // the first one that reads the file
    } catch (error) {
      if (error instanceof SQLiteError) error.message = `${this.path}: ${error.message}`;
      throw error;
    }
    database.run("PRAGMA synchronous = FULL");
    database.run("PRAGMA fullfsync = ON");
    const versionOf = () => Number(database.query<{ user_version: bigint }, []>("PRAGMA user_version").get()!.user_version);
    if (versionOf() === 0) database.transaction(() => void (versionOf() === 0 && database.run(SCHEMA))).immediate();
    const version = versionOf();
    if (version > VERSION) {
      database.close();
      throw Object.assign(new Error(`a newer gander wrote ${this.path}`), { code: "NEWER_VERSION" });
    }
    if (version < VERSION) database.transaction(() => {
      const now = versionOf(); // another gander can do it first
      if (now < 3) database.run(DECLARATIONS);
      if (now < 4) {
        database.run(IMAGE);
        database.run("UPDATE edit SET image = ?", [this.image]);
      }
      if (now < 5) database.run(DISCARDED);
      database.run(`PRAGMA user_version = ${VERSION}`);
    }).immediate();
    return (this.opened = database);
  }
}
