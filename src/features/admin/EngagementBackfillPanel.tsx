"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

interface BackfillAxis {
  created: number;
  converted: number;
  reactivated: number;
  skippedCancels: number;
}

interface BackfillResponse {
  ok: boolean;
  code?: string;
  coach?: BackfillAxis;
  instructor?: BackfillAxis;
}

// 투입 연결 진단 화면의 실행 버튼. '연결 안 됨'으로 잡힌 투입만 붙인다.
// 취소·삭제는 하지 않으며, 같은 키로 멱등이라 여러 번 눌러도 중복이 생기지 않는다.
export function EngagementBackfillPanel({ unlinkedCoach, unlinkedInstructor }: { unlinkedCoach: number; unlinkedInstructor: number }) {
  const router = useRouter();
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const total = unlinkedCoach + unlinkedInstructor;

  async function runBackfill() {
    if (total === 0 || isBusy) return;
    if (!confirm(`'연결 안 됨'으로 잡힌 투입 ${total}건을 연결합니다.\n\n투입을 붙이기만 하고 취소·삭제는 하지 않습니다.\n회차 수가 많아 1~2분 걸릴 수 있습니다. 계속할까요?`)) return;

    setIsBusy(true);
    setMessage(null);
    const response = await fetch("/api/admin/engagement-diagnosis/backfill", { method: "POST" });
    const payload = (await response.json().catch(() => ({ ok: false }))) as BackfillResponse;
    setIsBusy(false);

    if (!response.ok || !payload.ok) {
      setMessage(`연결하지 못했습니다. 코드: ${payload.code ?? response.status}`);
      return;
    }
    const coach = payload.coach, instructor = payload.instructor;
    const describe = (label: string, axis?: BackfillAxis) =>
      axis ? `${label} 새로 연결 ${axis.created}건 · 전환 ${axis.converted}건 · 되살림 ${axis.reactivated}건` : `${label} 결과 없음`;
    const skipped = (coach?.skippedCancels ?? 0) + (instructor?.skippedCancels ?? 0);
    setMessage(
      `${describe("실습코치", coach)} / ${describe("강사", instructor)}` +
      (skipped > 0 ? ` · 취소 대상 ${skipped}건은 건드리지 않았습니다.` : "")
    );
    router.refresh();
  }

  return (
    <section className="detail-section">
      <div className="section-title">
        <h2>빠진 투입 연결하기</h2>
        <span>&apos;연결 안 됨&apos;만 채웁니다. 취소·삭제는 하지 않습니다.</span>
      </div>

      <div className="coach-admin-deleted-panel">
        <div className="coach-admin-deleted-toolbar">
          <span>실습코치 {unlinkedCoach}건 · 강사 {unlinkedInstructor}건</span>
          <div className="coach-admin-deleted-actions">
            <button disabled={total === 0 || isBusy} onClick={runBackfill} type="button">
              {isBusy ? "연결하는 중" : "빠진 투입 연결하기"}
            </button>
          </div>
        </div>

        <div className="coach-origin-empty-panel">
          동명이인·명단에 없는 이름은 누구인지 정할 수 없어 건너뜁니다. 그쪽은 노션 명부를 먼저 고쳐야 합니다.
        </div>
        {message ? <div className="coach-origin-empty-panel">{message}</div> : null}
      </div>
    </section>
  );
}
