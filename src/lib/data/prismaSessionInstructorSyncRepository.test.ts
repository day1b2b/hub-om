// prismaSessionCoachSyncRepository.test.ts 미러 — 강사 쪽도 같은 키 규칙을 고정한다.
// 라우트(/api/operations/[operationId]/instructors)가 넘기는 값은 업무키(OperationSession.operationId)이고,
// 투입 앵커는 그 행의 OperationSession.id다.
import assert from "node:assert/strict";
import { mock, test } from "node:test";

type Row = Record<string, unknown>;

const SESSION_ROW = {
  id: "11111111-2222-3333-4444-555555555555",
  operationId: "manual-99999999-8888-7777-6666-555555555555",
  deletedAt: null,
  startDate: new Date("2026-12-07T00:00:00.000Z"),
  endDate: new Date("2026-12-07T00:00:00.000Z"),
  educationDates: [new Date("2026-12-07T00:00:00.000Z")],
  course: { name: "팀장 AI/AX 교육" }
};

const created: Row[] = [];
const schedules: Row[] = [];

const tx = {
  $queryRaw: async () => [],
  operationSession: {
    findFirst: async ({ where }: { where: Row }) =>
      where.operationId === SESSION_ROW.operationId && where.deletedAt === null ? SESSION_ROW : null
  },
  instructorEngagement: {
    findMany: async () => [],
    create: async ({ data }: { data: Row }) => {
      created.push(data);
      return { id: `eng-${created.length}` };
    },
    update: async () => ({})
  },
  instructorEngagementSchedule: {
    deleteMany: async () => ({ count: 0 }),
    createMany: async ({ data }: { data: Row[] }) => {
      schedules.push(...data);
      return { count: data.length };
    }
  }
};

mock.module("./prisma", {
  namedExports: { getPrismaClient: () => ({ $transaction: async (work: (client: unknown) => Promise<unknown>) => work(tx) }) }
});

const { getPrismaSessionInstructorSyncRepository } = await import("./prismaSessionInstructorSyncRepository");

test("업무키(operationId)로 회차를 찾고, 투입은 그 행의 id에 매단다", async () => {
  created.length = 0;
  schedules.length = 0;
  const result = await getPrismaSessionInstructorSyncRepository().setSessionInstructors(
    SESSION_ROW.operationId,
    ["note-aaa"],
    new Date("2026-12-09T00:00:00.000Z")
  );

  assert.equal(result.created, 1);
  assert.equal(created.length, 1);
  assert.equal(created[0].operationSessionId, SESSION_ROW.id);
  assert.equal(created[0].sourceEngagementId, `manual-session:${SESSION_ROW.id}:note-aaa`);
  assert.equal(created[0].courseName, "팀장 AI/AX 교육");
  assert.equal(schedules.length, 1);
});

test("행 id를 넘기면 회차를 못 찾는다 — 업무키만 받는다", async () => {
  created.length = 0;
  await assert.rejects(
    () =>
      getPrismaSessionInstructorSyncRepository().setSessionInstructors(SESSION_ROW.id, ["note-aaa"], new Date("2026-12-09T00:00:00.000Z")),
    /SESSION_INSTRUCTOR_SYNC_SESSION_MISSING/
  );
  assert.equal(created.length, 0);
});
