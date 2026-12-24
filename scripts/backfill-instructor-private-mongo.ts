/**
 * Postgres instructor_private_profiles → 라이브 Mongo InstructorPrivateProfile 백필.
 *
 * 강사 PII 열람 읽기를 Mongo로 전환(INSTRUCTOR_ACCESS_BACKEND 플립)하기 전에, 이미 Postgres에
 * 적재·검증된 강사 PII를 Mongo로 옮긴다. 플립 전까지 이 컬렉션은 어떤 경로도 읽지 않으므로
 * 이 백필만으로는 운영 동작이 바뀌지 않는다(불변·역전 가능).
 *
 *   npm run db:backfill:instructor-private-mongo -- --dry-run
 *   npm run db:backfill:instructor-private-mongo -- --apply --backup-confirmed --maintenance-confirmed
 *
 * apply 전 라이브 Mongo 백업·복구 확인이 필요하다. 멱등(upsert). InstructorNote(Mongo)가 없는
 * 행은 적재하지 않고 건너뛴 ID를 보고한다. dry-run은 컬렉션을 만들지 않고 건수만 보고한다.
 * 전체 적재는 300초 제한의 단일 트랜잭션이며 실패 시 전체 롤백한다.
 */
import nextEnv from "@next/env";
import { MongoClient } from "mongodb";
import { configuredMongoUri, mongoConnectionOptions, shadowDatabaseName } from "../src/lib/mongodb/connection";
import { backfillInstructorPrivateToMongo, parseInstructorPrivateMongoBackfillArgs } from "../src/lib/data/instructorPrivateMongoBackfill";
import { readInstructorPrivateProfilesFromPostgres } from "../src/lib/data/prismaInstructorPrivateBackfillSource";
import { MongoInstructorPrivateBackfillRepository, prepareMongoInstructorPrivateBackfillStore } from "../src/lib/data/mongoInstructorPrivateBackfillRepository";

const NAMESPACE_PATTERN = /^shadow_[A-Za-z0-9_-]{1,80}$/;

async function main(): Promise<void> {
  const { apply } = parseInstructorPrivateMongoBackfillArgs(process.argv.slice(2));
  // Next's loader matches app environment precedence without a new dependency.
  nextEnv.loadEnvConfig(process.cwd(), false, { info() {}, error() {} });

  const env = process.env;
  const namespace = env.MONGODB_SHADOW_NAMESPACE?.trim() ?? "";
  if (!NAMESPACE_PATTERN.test(namespace)) throw new Error("INSTRUCTOR_PRIVATE_BACKFILL_NAMESPACE_INVALID");

  // 1) Postgres(복호화) 전량 읽기 — 반드시 Mongo 연결/스코프 이전에.
  const source = await readInstructorPrivateProfilesFromPostgres();

  // 2) Mongo 연결 후 백필.
  const client = new MongoClient(configuredMongoUri(env), mongoConnectionOptions());
  const options = { client, databaseName: shadowDatabaseName(env), namespace, allowShadowWrites: true as const };
  let summary: Awaited<ReturnType<typeof backfillInstructorPrivateToMongo>>["summary"];
  let skippedNoteIds: string[];
  try {
    await client.connect();
    if (apply) await prepareMongoInstructorPrivateBackfillStore(options);
    const writer = apply
      ? await MongoInstructorPrivateBackfillRepository.openForApply(options)
      : await MongoInstructorPrivateBackfillRepository.openForDryRun(options);
    ({ summary, skippedNoteIds } = await backfillInstructorPrivateToMongo(source, writer, { apply }));
  } finally {
    await client.close();
  }

  console.log(
    `[backfill-instructor-private-mongo] ${apply ? "apply" : "dry-run"} 완료: ` +
    `Postgres ${summary.postgresProfiles} / Mongo노트매칭 ${summary.notesPresentInMongo} / ` +
    `노트누락 ${summary.notesMissingInMongo} / 기존 ${apply ? summary.alreadyInMongo : "미확인"} / 적재 ${summary.written}`,
  );
  if (skippedNoteIds.length) {
    console.log(`[backfill-instructor-private-mongo] 건너뜀(InstructorNote 없음) ${skippedNoteIds.length}건: ${skippedNoteIds.join(",")}`);
  }
}

main().catch(() => {
  console.error("[backfill-instructor-private-mongo] 실패. 인자·백업/maintenance 확인·MONGODB_SHADOW_NAMESPACE·DB 연결·암호화 설정을 점검하세요. 트랜잭션 실패 시 전체 변경이 롤백됩니다.");
  process.exitCode = 1;
});
