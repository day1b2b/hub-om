import { withActivity } from "@/lib/activity/request";
import { assertAdminSession } from "@/lib/auth/requireAdminSession";
import { backfillMissingEngagements } from "@/lib/data/engagementBackfill";

export const dynamic = "force-dynamic";

/**
 * 투입 연결 진단 화면의 "빠진 투입 연결하기" 버튼.
 *
 * 안전 규칙 (docs/operations/db-write-safety.md):
 *   - 버튼 클릭으로만 실행한다(자동 배치 없음).
 *   - 붙이기만 한다: 생성·전환(SHEET/CONTRACT→MANUAL)·재활성만 하고 취소·삭제는 하지 않는다.
 *   - 동명이인은 명부에서 빼고 돌리므로 엉뚱한 사람에게 붙지 않는다.
 *   - 키가 백필과 같은 sourceEngagementId라 여러 번 눌러도 중복이 생기지 않는다(멱등).
 */
async function activityPOST() {
  try { await assertAdminSession(); } catch { return Response.json({ ok: false, code: "ADMIN_REQUIRED" }, { status: 403 }); }
  try {
    const result = await backfillMissingEngagements();
    console.info(`[engagement-backfill] coach created=${result.coach.created} instructor created=${result.instructor.created}`);
    return Response.json({ ok: true, ...result });
  } catch {
    return Response.json({ ok: false, code: "ENGAGEMENT_BACKFILL_FAILED" }, { status: 500 });
  }
}

export const POST = withActivity("/api/admin/engagement-diagnosis/backfill", "POST", activityPOST);
