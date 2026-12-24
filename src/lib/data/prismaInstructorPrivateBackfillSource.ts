import type { InstructorPrivateSourceRow } from "./instructorPrivateMongoBackfill";
import { getPrismaClient } from "./prisma";

/**
 * Postgres instructor_private_profiles 전량을 복호화해 읽는다(withPrivacyDatabase 투명 복호화).
 * Mongo 백필 전용 소스. 반드시 Mongo 저장소 스코프 밖에서 호출한다 — 스코프가 열려 있으면
 * getPrismaClient가 DEFAULT_DATABASE_ACCESS_BLOCKED로 막힌다.
 */
export async function readInstructorPrivateProfilesFromPostgres(): Promise<InstructorPrivateSourceRow[]> {
  const prisma = getPrismaClient();
  const rows = await prisma.instructorPrivateProfile.findMany({
    select: { instructorNoteId: true, contact: true, contact2: true, email: true, email2: true, birthDate: true },
    orderBy: { instructorNoteId: "asc" },
  });
  return rows.map(row => ({
    instructorNoteId: row.instructorNoteId,
    contact: row.contact,
    contact2: row.contact2,
    email: row.email,
    email2: row.email2,
    birthDate: row.birthDate ? row.birthDate.toISOString().slice(0, 10) : null,
  }));
}
