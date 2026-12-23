import { test } from "node:test";
import assert from "node:assert/strict";
import type { CoachPrivateAccessLogRepository } from "./dataRepositoryContext";
import { runWithDataRepositories } from "./dataRepositoryContext";
import { listLatestCoachLinkMails } from "./coachLinkMailLog";
import { LINK_MAIL_CONTEXT } from "../coaches/coachLinkMail";

// coachPrivateAccessLog override(라이브 Mongo 등)가 걸리면, 리더가 Prisma(Postgres) 대신 override를 읽어야 한다.
// 이 전환이 빠지면 열람 감사쓰기는 Mongo로 가는데 기록칸 리더만 Postgres에 묶여 목록이 빈다(LANDMINE).
test("coachPrivateAccessLog override가 있으면 override.listRecentByContext로 최근순 기록을 읽는다", async () => {
  const calls: Array<{ context: string; limit: number }> = [];
  const fake: CoachPrivateAccessLogRepository = {
    async recordAccess() {},
    async listRecentByContext(context: string, limit: number) {
      calls.push({ context, limit });
      // 입력은 최신순(accessedAt desc) 전제. c1은 2건 중 최신만 남아야 한다.
      return [
        { coachId: "c1", accessedAt: new Date("2026-12-20T00:00:00.000Z"), accessedByEmail: "a@day1company.co.kr" },
        { coachId: "c2", accessedAt: new Date("2026-12-15T00:00:00.000Z"), accessedByEmail: null },
        { coachId: "c1", accessedAt: new Date("2026-12-10T00:00:00.000Z"), accessedByEmail: "b@day1company.co.kr" }
      ];
    }
  };

  const result = await runWithDataRepositories({ coachPrivateAccessLog: fake }, () => listLatestCoachLinkMails());

  assert.deepEqual(calls, [{ context: LINK_MAIL_CONTEXT, limit: 5000 }]);
  assert.deepEqual(result, [
    { coachId: "c1", at: "2026-12-20T00:00:00.000Z", byEmail: "a@day1company.co.kr" },
    { coachId: "c2", at: "2026-12-15T00:00:00.000Z", byEmail: null }
  ]);
});
