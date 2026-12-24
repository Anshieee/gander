import { Database } from "bun:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { type Address, address } from "../../shared/index.ts";

/** Who made an edit. */
export type Editor = "user" | "agent";

/** What a person or an agent says about an address. A mark is of the function that starts there, as in `mark.ts`. */
export interface NewEdit {
  by: Editor;
  /** Why an agent thinks so, or why a function has its mark. */
  reason: string | null;
  kind: "name" | "comment" | "mark";
  address: Address;
  /** null: it takes away the one that the address had. */
  value: string | null;
}

export interface Edit extends NewEdit {
  id: number;
  /** In milliseconds, as `Date.now` gives it. */
  time: number;
  undone: boolean;
}

/** The version 1 had no marks, and it cannot read them. */
const VERSION = 2;

/** Nothing here is ever deleted. The last row of an address that is not undone is the one that counts. */
const SCHEMA = `
CREATE TABLE edit (
  id       INTEGER PRIMARY KEY,
  time     INTEGER NOT NULL,
  editor   TEXT NOT NULL,
  reason   TEXT,
  kind     TEXT NOT NULL,
  address  INTEGER NOT NULL, -- 64 bits with a sign, because SQLite has no others
  value    TEXT,
  undone   INTEGER NOT NULL DEFAULT 0
) STRICT;
PRAGMA user_version = ${VERSION};
`;

interface Row { id: bigint; time: bigint; editor: Editor; reason: string | null; kind: Edit["kind"]; address: bigint; value: string | null; undone: bigint }

const toEdit = ({ editor, ...row }: Row): Edit => ({
  ...row, by: editor, id: Number(row.id), time: Number(row.time), address: address(BigInt.asUintN(64, row.address)), undone: row.undone === 1n,
});

/** The edits of one image on disk. Several ganders can use the same file at the same time. */
export class EditFile {
  private opened: Database | null = null;
  private lastVersion: bigint | null = null;

  constructor(private readonly path: string) {}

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
    return this.opened ? this.opened.query<Row, []>("SELECT * FROM edit ORDER BY id").all().map(toEdit) : [];
  }

  add({ by, reason, kind, address, value }: NewEdit): Edit {
    return toEdit(this.open().query<Row, (string | bigint | null)[]>("INSERT INTO edit (time, editor, reason, kind, address, value) VALUES (?, ?, ?, ?, ?, ?) RETURNING *")
      .get(BigInt(Date.now()), by, reason, kind, BigInt.asIntN(64, address), value)!);
  }

  setUndone(id: number, undone: boolean): void {
    this.open().query("UPDATE edit SET undone = ? WHERE id = ?").run(undone ? 1 : 0, id);
  }

  private open(): Database {
    if (this.opened) return this.opened;
    const database = new Database(this.path, { create: true, readwrite: true, safeIntegers: true });
    // One file that can be copied, and that is on the disk when a command ends.
    database.run("PRAGMA busy_timeout = 5000");
    database.run("PRAGMA synchronous = FULL");
    database.run("PRAGMA fullfsync = ON");
    const versionOf = () => Number(database.query<{ user_version: bigint }, []>("PRAGMA user_version").get()!.user_version);
    if (versionOf() === 0) database.transaction(() => void (versionOf() === 0 && database.run(SCHEMA))).immediate();
    const version = versionOf();
    if (version > VERSION) {
      database.close();
      throw Object.assign(new Error(`a newer gander wrote ${this.path}`), { code: "NEWER_VERSION" });
    }
    if (version < VERSION) database.run(`PRAGMA user_version = ${VERSION}`);
    return (this.opened = database);
  }
}
