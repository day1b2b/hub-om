import { test, mock } from "node:test";
import assert from "node:assert/strict";

// 코치 공개 런타임(= 강사위키 상세·목록 페이지가 도는 스코프)에 instructorEngagement 주입의 degrade 동작 검증.
// open의 의존 repo들을 모두 모킹해 실제 Mongo 없이 돌린다. 모든 open은 호출마다 새 인스턴스를 돌려준다
// (registerDataRepositoryScope가 인스턴스별로 스코프를 고정하기 때문).
let engagementReady = true;
let scheduleReady = true;

mock.module("./mongoOperationStore", { namedExports: {
  MongoOperationStore: class { constructor(..._args: unknown[]) {} },
  OPERATION_MODELS: ["OperationSession"],
  prepareMongoOperationStore: async () => {}
} });
mock.module("./mongoReadStore", { namedExports: {
  COACH_READ_MODELS: ["Coach"],
  prepareMongoReadStore: async () => {}
} });
mock.module("./mongoRuntimeNamespace", { namedExports: { hasKnownMongoRuntimeCollections: async () => true } });
mock.module("./mongoOperationRepository", { namedExports: { MongoOperationRepository: { open: async () => ({ kind: "op" }) } } });
mock.module("./mongoInstructorNoteRepository", { namedExports: {
  INSTRUCTOR_NOTE_MODELS: ["InstructorNote"],
  MongoInstructorNoteRepository: { open: async () => ({ kind: "note" }) }
} });
mock.module("./mongoCoachRepository", { namedExports: { MongoCoachRepository: { open: async () => ({ kind: "coach" }) } } });
mock.module("./mongoCoachEvaluationRepository", { namedExports: { MongoCoachEvaluationRepository: { open: async () => ({ kind: "eval" }) } } });
mock.module("./mongoInstructorEngagementRepository", { namedExports: {
  MongoInstructorEngagementRepository: {
    open: async () => {
      if (!engagementReady) throw new Error("INSTRUCTOR_READ_FAILED");
      return { live: true, listEngagements: async () => [{ id: "live", operationBacked: true }] };
    }
  }
} });
mock.module("./mongoCoachScheduleRepository", { namedExports: {
  MongoCoachScheduleRepository: {
    open: async () => {
      if (!scheduleReady) throw new Error("COACH_SCHEDULE_OPEN_FAILED");
      return { live: true, listReservedCoachIdsOn: async () => ["c1"] };
    }
  }
} });

const { openMongoCoachPublicRuntime } = await import("./mongoCoachPublicRuntime");
const options = { client: {}, databaseName: "db", namespace: "ns", allowShadowWrites: true } as unknown as Parameters<typeof openMongoCoachPublicRuntime>[0];

test("투입 컬렉션 준비됨 → 코치 공개 스코프에 라이브 투입 주입", async () => {
  engagementReady = true;
  const rt = await openMongoCoachPublicRuntime(options);
  assert.equal((rt.repositories.instructorEngagement as { live?: boolean }).live, true);
  assert.ok(rt.repositories.coach); // 코치 스코프는 그대로
});

test("투입 미준비(open 실패) → 빈 투입으로 degrade, 코치 스코프는 영향 없음", async () => {
  engagementReady = false;
  const rt = await openMongoCoachPublicRuntime(options);
  assert.equal((rt.repositories.instructorEngagement as { live?: boolean }).live, undefined);
  assert.deepEqual(await rt.repositories.instructorEngagement!.listEngagements("n1"), []);
  assert.ok(rt.repositories.coach);
  assert.ok(rt.repositories.operations);
});

test("degrade 상태의 연속 요청에 CALENDAR_SCOPE_MISMATCH가 없다(매 호출 새 인스턴스)", async () => {
  engagementReady = false;
  await openMongoCoachPublicRuntime(options);
  await assert.doesNotReject(openMongoCoachPublicRuntime(options));
});

test("예약 스토어 준비됨 → 코치 공개 스코프에 라이브 예약조회 주입", async () => {
  scheduleReady = true;
  const rt = await openMongoCoachPublicRuntime(options);
  assert.equal((rt.repositories.coachSchedule as { live?: boolean }).live, true);
  assert.deepEqual(await rt.repositories.coachSchedule.listReservedCoachIdsOn("2026-01-01"), ["c1"]);
});

test("예약 스토어 미준비(open 실패) → 빈 예약조회로 degrade, 다른 스코프 무영향", async () => {
  scheduleReady = false;
  const rt = await openMongoCoachPublicRuntime(options);
  assert.equal((rt.repositories.coachSchedule as { live?: boolean }).live, undefined);
  assert.deepEqual(await rt.repositories.coachSchedule.listReservedCoachIdsOn("2026-01-01"), []);
  assert.ok(rt.repositories.coach);
  assert.ok(rt.repositories.operations);
});
