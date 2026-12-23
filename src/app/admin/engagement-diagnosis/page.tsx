import Link from "next/link";
import { AppSidebar } from "@/components/AppSidebar";
import { requireAdminSession } from "@/lib/auth/requireAdminSession";
import { EngagementBackfillPanel } from "@/features/admin/EngagementBackfillPanel";
import { diagnoseEngagements, type AxisDiagnosis, type EngagementGapRow, type GapReason } from "@/lib/data/engagementDiagnosis";

export const dynamic = "force-dynamic";

// 투입 연결 진단(읽기 전용). 운영현황 칸에 적힌 이름과 실제 투입을 대조해 어긋난 회차만 보여준다.
// 아무것도 만들거나 저장하지 않는다(코치 포털 진단과 같은 규칙).

const REASON_LABEL: Record<GapReason, string> = {
  unlinked: "연결 안 됨",
  homonym: "동명이인",
  unknown: "명단에 없음",
  pending: "미정"
};

const REASON_HINT: Record<GapReason, string> = {
  unlinked: "이름은 명단에 있는데 투입이 비어 있습니다. 아래 버튼으로 한 번에 연결할 수 있습니다.",
  homonym: "명단에 같은 이름이 둘 이상이라 누구인지 정할 수 없습니다. 노션에서 A·B로 구분해야 합니다.",
  unknown: "명단에 없는 이름입니다. 노션에 등록하거나 오타를 고쳐야 합니다.",
  pending: "사람 이름이 아니라 아직 안 정해졌다는 표기입니다(예정·미정·없음·- 등). 고칠 것이 없어 목록에는 올리지 않고 숫자만 셉니다."
};

function formatPeriod(startDate: Date, endDate: Date): string {
  const format = (date: Date) => `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, "0")}.${String(date.getDate()).padStart(2, "0")}`;
  const start = format(startDate);
  const end = format(endDate);
  return start === end ? start : `${start} ~ ${end}`;
}

function AxisPanel({ title, axisHint, diagnosis, failed }: { title: string; axisHint: string; diagnosis: AxisDiagnosis | null; failed: boolean }) {
  if (failed || !diagnosis) {
    return (
      <div className="detail-section">
        <div className="section-title"><h2>{title}</h2><span>조회 실패</span></div>
        <div className="iw-bucket-body"><p className="field-hint">이 축은 읽지 못했습니다. 잠시 후 새로고침해 주세요.</p></div>
      </div>
    );
  }

  const total = diagnosis.counts.unlinked + diagnosis.counts.homonym + diagnosis.counts.unknown;
  return (
    <div className="detail-section">
      <div className="section-title">
        <h2>{title}</h2>
        <span>{axisHint}</span>
      </div>

      <div className="detail-grid">
        <div className="detail-panel"><span>이름이 적힌 회차</span><strong>{diagnosis.namedSessions}건</strong></div>
        <div className="detail-panel"><span>어긋난 회차</span><strong>{diagnosis.rows.length}건</strong></div>
        <div className="detail-panel"><span>연결 안 됨</span><strong>{diagnosis.counts.unlinked}명</strong></div>
        <div className="detail-panel"><span>동명이인</span><strong>{diagnosis.counts.homonym}명</strong></div>
        <div className="detail-panel"><span>명단에 없음</span><strong>{diagnosis.counts.unknown}명</strong></div>
        <div className="detail-panel"><span>미정 표기</span><strong>{diagnosis.counts.pending}건</strong></div>
      </div>

      {total === 0 ? (
        <div className="iw-bucket-body"><p className="field-hint">어긋난 회차가 없습니다.</p></div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>과정</th>
                <th>일정</th>
                <th>칸에 적힌 이름</th>
                <th>투입에 있는 이름</th>
                <th>어긋난 것</th>
              </tr>
            </thead>
            <tbody>
              {diagnosis.rows.map((row: EngagementGapRow) => (
                <tr key={`${row.operationSessionId}`}>
                  <td>
                    {row.operationId ? (
                      <Link href={`/operations/${encodeURIComponent(row.operationId)}`}>{row.courseName || "(과정명 없음)"}</Link>
                    ) : (
                      row.courseName || "(과정명 없음)"
                    )}
                  </td>
                  <td>{formatPeriod(row.startDate, row.endDate)}</td>
                  <td>{row.textNames.join(", ")}</td>
                  <td>{row.linkedNames.length > 0 ? row.linkedNames.join(", ") : "-"}</td>
                  <td>
                    {row.gaps.map(gap => (
                      <div key={`${gap.name}-${gap.reason}`}>
                        <strong>{gap.name}</strong> <span className="status muted">{REASON_LABEL[gap.reason]}</span>
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default async function EngagementDiagnosisPage() {
  await requireAdminSession();
  const diagnosis = await diagnoseEngagements();

  return (
    <main className="dashboard-shell">
      <AppSidebar label="데이터 관리" teamScope="both" />

      <section className="content">
        <Link className="back-link" href="/coaches/admin">← 코치 관리로</Link>

        <div className="detail-section">
          <div className="section-title">
            <h2>투입 연결 진단</h2>
            <span>조회만 (저장·생성 안 함)</span>
          </div>
          <div className="iw-bucket-body">
            <p className="field-hint">
              운영현황 회차의 실습코치·강사 칸에 <strong>적힌 이름</strong>과, 그 회차에 <strong>실제로 연결된 투입</strong>을 대조합니다.
              어긋난 회차만 최근 순으로 보여줍니다. 빈 칸은 어긋남이 아니므로 세지 않습니다.
            </p>
            <ul className="field-hint">
              {(Object.keys(REASON_LABEL) as GapReason[]).map(reason => (
                <li key={reason}><strong>{REASON_LABEL[reason]}</strong> — {REASON_HINT[reason]}</li>
              ))}
            </ul>
          </div>
        </div>

        <EngagementBackfillPanel
          unlinkedCoach={diagnosis.coach?.counts.unlinked ?? 0}
          unlinkedInstructor={diagnosis.instructor?.counts.unlinked ?? 0}
        />

        <AxisPanel
          title="실습코치"
          axisHint="운영현황 '실습코치' 칸 ↔ 코치 투입"
          diagnosis={diagnosis.coach}
          failed={diagnosis.failed.coach}
        />
        <AxisPanel
          title="강사"
          axisHint="운영현황 '강사' 칸 ↔ 강사 투입"
          diagnosis={diagnosis.instructor}
          failed={diagnosis.failed.instructor}
        />
      </section>
    </main>
  );
}
