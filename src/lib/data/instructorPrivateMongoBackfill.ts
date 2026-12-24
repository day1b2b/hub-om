/**
 * 강사 PII(instructor_private_profiles)를 Postgres에서 라이브 Mongo(InstructorPrivateProfile)로
 * 옮기는 백필 코어. 쓰기측(Writer)을 주입받아 순수하게 조율만 한다(테스트 용이).
 *
 * - FK 대상(InstructorNote)이 Mongo에 없는 행은 버리지 않고 skippedNoteIds로 보고한다.
 * - 멱등: 이미 있는 프로필은 writer가 upsert(교체)한다.
 * - dry-run은 writer.write를 호출하지 않는다.
 */

export type InstructorPrivateMongoBackfillSummary = {
  postgresProfiles: number;
  notesPresentInMongo: number;
  notesMissingInMongo: number;
  alreadyInMongo: number;
  written: number;
};

export interface InstructorPrivateSourceRow {
  instructorNoteId: string;
  contact: string | null;
  contact2: string | null;
  email: string | null;
  email2: string | null;
  /** YYYY-MM-DD 또는 null. */
  birthDate: string | null;
}

/** 쓰기측 계약. dry-run에서는 existingProfileIds가 빈 집합을, write는 호출되지 않는다. */
export interface InstructorPrivateMongoWriter {
  /** 주어진 instructorNoteId 중 Mongo InstructorNote에 실제 존재하는 것들. */
  presentNoteIds(ids: string[]): Promise<Set<string>>;
  /** 주어진 instructorNoteId 중 이미 Mongo InstructorPrivateProfile에 있는 것들. */
  existingProfileIds(ids: string[]): Promise<Set<string>>;
  /** 전량을 하나의 트랜잭션으로 upsert하고 적재 건수를 반환한다. */
  write(rows: InstructorPrivateSourceRow[]): Promise<number>;
}

/** apply는 코치 백필과 동일하게 백업·maintenance 확인 플래그를 요구한다. */
export function parseInstructorPrivateMongoBackfillArgs(args: string[]): { apply: boolean } {
  const allowed = new Set(["--dry-run", "--apply", "--backup-confirmed", "--maintenance-confirmed"]);
  if (args.some(arg => !allowed.has(arg)) || (args.includes("--dry-run") && args.includes("--apply"))) {
    throw new Error("Invalid backfill arguments.");
  }
  const apply = args.includes("--apply");
  if (apply && (!args.includes("--backup-confirmed") || !args.includes("--maintenance-confirmed"))) {
    throw new Error("Apply requires backup and maintenance confirmation.");
  }
  return { apply };
}

export async function backfillInstructorPrivateToMongo(
  source: readonly InstructorPrivateSourceRow[],
  writer: InstructorPrivateMongoWriter,
  { apply }: { apply: boolean },
): Promise<{ summary: InstructorPrivateMongoBackfillSummary; skippedNoteIds: string[] }> {
  const present = await writer.presentNoteIds(source.map(row => row.instructorNoteId));
  const writable = source.filter(row => present.has(row.instructorNoteId));
  const skippedNoteIds = source.filter(row => !present.has(row.instructorNoteId)).map(row => row.instructorNoteId);
  const existing = writable.length ? await writer.existingProfileIds(writable.map(row => row.instructorNoteId)) : new Set<string>();

  const summary: InstructorPrivateMongoBackfillSummary = {
    postgresProfiles: source.length,
    notesPresentInMongo: writable.length,
    notesMissingInMongo: skippedNoteIds.length,
    alreadyInMongo: existing.size,
    written: 0,
  };
  if (apply && writable.length) summary.written = await writer.write(writable);
  return { summary, skippedNoteIds };
}
