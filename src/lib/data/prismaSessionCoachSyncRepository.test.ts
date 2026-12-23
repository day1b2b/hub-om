// setSessionCoaches가 회차를 어느 키로 지목하는지 고정한다.
// 라우트(/api/operations/[operationId]/coaches)가 넘기는 값은 URL의 업무키(OperationSession.operationId,
// 예: manual-…)인데 구현이 OperationSession.id로 조회하면 회차를 영영 못 찾아 투입 연결이 항상 실패한다.
// 투입이 매달리는 앵커는 백필(readInputs)과 같은 OperationSession.id여야 sourceEngagementId가 수렴한다.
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
  coachEngagement: {
    findMany: async () => [],
    create: async ({ data }: { data: Row }) => {
      created.push(data);
      return { id: `eng-${created.length}` };
    },
    update: async () => ({})
  },
  coachEngagementSchedule: {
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

const { getPrismaSessionCoachSyncRepository } = await import("./prismaSessionCoachSyncRepository");

test("업무키(operationId)로 회차를 찾고, 투입은 그 행의 id에 매단다", async () => {
  created.length = 0;
  schedules.length = 0;
  const result = await getPrismaSessionCoachSyncRepository().setSessionCoaches(
    SESSION_ROW.operationId,
    ["coach-aaa"],
    new Date("2026-12-09T00:00:00.000Z")
  );

  assert.equal(result.created, 1);
  assert.equal(created.length, 1);
  assert.equal(created[0].operationSessionId, SESSION_ROW.id);
  // 백필(manual-session:<OperationSession.id>:<coachId>)과 같은 키라야 재실행이 멱등 수렴한다.
  assert.equal(created[0].sourceEngagementId, `manual-session:${SESSION_ROW.id}:coach-aaa`);
  assert.equal(created[0].courseName, "팀장 AI/AX 교육");
  assert.equal(schedules.length, 1);
  assert.equal(schedules[0].sourceEngagementScheduleId, `manual-session:${SESSION_ROW.id}:coach-aaa:2026-12-07`);
});

test("행 id를 넘기면 회차를 못 찾는다 — 업무키만 받는다", async () => {
  created.length = 0;
  await assert.rejects(
    () => getPrismaSessionCoachSyncRepository().setSessionCoaches(SESSION_ROW.id, ["coach-aaa"], new Date("2026-12-09T00:00:00.000Z")),
    /SESSION_COACH_SYNC_SESSION_MISSING/
  );
  assert.equal(created.length, 0);
});
