import assert from "node:assert/strict";
import test from "node:test";
import {
  backfillInstructorPrivateToMongo,
  parseInstructorPrivateMongoBackfillArgs,
  type InstructorPrivateMongoWriter,
  type InstructorPrivateSourceRow,
} from "./instructorPrivateMongoBackfill";

function source(ids: string[]): InstructorPrivateSourceRow[] {
  return ids.map(id => ({ instructorNoteId: id, contact: `c-${id}`, contact2: null, email: `${id}@x.io`, email2: null, birthDate: "1990-01-01" }));
}

class FakeWriter implements InstructorPrivateMongoWriter {
  wrote: InstructorPrivateSourceRow[] | null = null;
  private readonly present: Set<string>;
  private readonly existing: Set<string>;
  constructor(present: Set<string>, existing: Set<string>) {
    this.present = present;
    this.existing = existing;
  }
  async presentNoteIds(ids: string[]): Promise<Set<string>> { return new Set(ids.filter(id => this.present.has(id))); }
  async existingProfileIds(ids: string[]): Promise<Set<string>> { return new Set(ids.filter(id => this.existing.has(id))); }
  async write(rows: InstructorPrivateSourceRow[]): Promise<number> { this.wrote = rows; return rows.length; }
}

test("parse: dry-run and confirmed apply are accepted; others rejected", () => {
  assert.deepEqual(parseInstructorPrivateMongoBackfillArgs(["--dry-run"]), { apply: false });
  assert.deepEqual(parseInstructorPrivateMongoBackfillArgs([]), { apply: false });
  assert.deepEqual(parseInstructorPrivateMongoBackfillArgs(["--apply", "--backup-confirmed", "--maintenance-confirmed"]), { apply: true });
  assert.throws(() => parseInstructorPrivateMongoBackfillArgs(["--apply"]), /backup and maintenance/);
  assert.throws(() => parseInstructorPrivateMongoBackfillArgs(["--apply", "--backup-confirmed"]), /backup and maintenance/);
  assert.throws(() => parseInstructorPrivateMongoBackfillArgs(["--dry-run", "--apply"]), /Invalid/);
  assert.throws(() => parseInstructorPrivateMongoBackfillArgs(["--wat"]), /Invalid/);
});

test("dry-run reports counts and never writes", async () => {
  const writer = new FakeWriter(new Set(["a", "b"]), new Set(["a"]));
  const { summary, skippedNoteIds } = await backfillInstructorPrivateToMongo(source(["a", "b", "c"]), writer, { apply: false });
  assert.equal(writer.wrote, null);
  assert.deepEqual(summary, { postgresProfiles: 3, notesPresentInMongo: 2, notesMissingInMongo: 1, alreadyInMongo: 1, written: 0 });
  assert.deepEqual(skippedNoteIds, ["c"]);
});

test("apply writes only rows whose InstructorNote exists in Mongo", async () => {
  const writer = new FakeWriter(new Set(["a", "b"]), new Set());
  const { summary, skippedNoteIds } = await backfillInstructorPrivateToMongo(source(["a", "b", "c"]), writer, { apply: true });
  assert.deepEqual(writer.wrote?.map(row => row.instructorNoteId), ["a", "b"]);
  assert.equal(summary.written, 2);
  assert.equal(summary.notesMissingInMongo, 1);
  assert.deepEqual(skippedNoteIds, ["c"]);
});

test("apply with no writable rows skips write entirely", async () => {
  const writer = new FakeWriter(new Set(), new Set());
  const { summary } = await backfillInstructorPrivateToMongo(source(["a"]), writer, { apply: true });
  assert.equal(writer.wrote, null);
  assert.equal(summary.written, 0);
  assert.equal(summary.notesMissingInMongo, 1);
});
