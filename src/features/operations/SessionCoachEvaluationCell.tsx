"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CoachEvaluationProvider,
  EngagementEvaluationButton,
  EngagementEvaluationPanel,
  type EvaluableEngagement
} from "@/features/coaches/CoachEngagementEvaluation";
import { splitPersonNames } from "@/lib/data/personNames";

// =============================================================================
// 운영현황 회차 목록의 "평가" 열. 회차(OperationSession.id)에 연결된 코치별 투입을 불러와
// 코치마다 기존 평가 UI(Provider+버튼+폼)를 그대로 띄운다. 쓰기·권한·종료게이트는 모두
// /api/coaches/[id]/evaluations가 담당하므로, 코치 상세에서 넣든 여기서 넣든 같은 레코드다.
// 실습코치 이름 칸(coachText)은 표시용이고, 평가는 투입 레코드(engagementId)로만 돈다.
// =============================================================================

interface SessionCoachEngagement {
  operationSessionId: string;
  engagementId: string;
  coachId: string;
  coachName: string;
  startDate: string;
  endDate: string;
  cancelled: boolean;
}

interface LoadState {
  status: "loading" | "ready" | "error";
  canView: boolean;
  engagements: SessionCoachEngagement[];
}

function toEvaluable(engagement: SessionCoachEngagement): EvaluableEngagement {
  return { id: engagement.engagementId, startDate: engagement.startDate, endDate: engagement.endDate, cancelled: engagement.cancelled };
}

export function SessionCoachEvaluationCell({
  operationSessionId,
  coachText,
  coachNameToId
}: {
  operationSessionId: string;
  coachText: string | null;
  coachNameToId: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  // 실습코치 이름이 하나도 없는 회차는 평가할 대상이 없어 버튼을 숨긴다.
  const hasCoach = !!(coachText && coachText.trim());
  return (
    <td className="session-eval-cell" style={{ textAlign: "center" }}>
      {hasCoach ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          style={evalOpenButtonStyle}
        >
          평가
        </button>
      ) : null}
      {open ? (
        <SessionCoachEvaluationModal
          coachNameToId={coachNameToId}
          coachText={coachText}
          onClose={() => setOpen(false)}
          operationSessionId={operationSessionId}
        />
      ) : null}
    </td>
  );
}

function SessionCoachEvaluationModal({
  operationSessionId,
  coachText,
  coachNameToId,
  onClose
}: {
  operationSessionId: string;
  coachText: string | null;
  coachNameToId: Record<string, string>;
  onClose: () => void;
}) {
  const [state, setState] = useState<LoadState>({ status: "loading", canView: false, engagements: [] });

  useEffect(() => {
    let alive = true;
    fetch(`/api/coaches/session-engagements?sessionIds=${encodeURIComponent(operationSessionId)}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null)
      .then((body: { ok?: boolean; canView?: boolean; engagements?: SessionCoachEngagement[] } | null) => {
        if (!alive) return;
        if (body?.ok) setState({ status: "ready", canView: body.canView === true, engagements: body.engagements ?? [] });
        else setState({ status: "error", canView: false, engagements: [] });
      });
    return () => {
      alive = false;
    };
  }, [operationSessionId]);

  // 미매칭 코치: 실습코치 이름 중 투입 레코드로 잡히지 않은 이름(동명이인·오타 등 → 평가 대상 아님).
  const unmatchedNames = useMemo(() => {
    const matchedCoachIds = new Set(state.engagements.map((engagement) => engagement.coachId));
    return splitPersonNames(coachText ?? "", "").filter((name) => {
      const coachId = coachNameToId[name] ?? coachNameToId[name.trim()];
      return !coachId || !matchedCoachIds.has(coachId);
    });
  }, [coachNameToId, coachText, state.engagements]);

  const empty = state.status === "ready" && state.canView && state.engagements.length === 0 && unmatchedNames.length === 0;

  return (
    <div onClick={onClose} role="presentation" style={overlayStyle}>
      <div aria-modal="true" onClick={(event) => event.stopPropagation()} role="dialog" style={modalStyle}>
        <header style={modalHeaderStyle}>
          <strong>실습코치 평가</strong>
          <button aria-label="닫기" onClick={onClose} style={closeButtonStyle} type="button">×</button>
        </header>
        <div style={modalBodyStyle}>
          {state.status === "loading" ? <p style={noteStyle}>불러오는 중…</p> : null}
          {state.status === "error" ? <p style={noteStyle}>평가 정보를 불러오지 못했어요. 다시 시도해 주세요.</p> : null}
          {state.status === "ready" && !state.canView ? <p style={noteStyle}>실습코치 평가는 OM·LD만 볼 수 있어요.</p> : null}
          {empty ? <p style={noteStyle}>이 회차에 연결된 코치 투입이 없어요.</p> : null}
          {state.status === "ready" && state.canView
            ? state.engagements.map((engagement) => (
                <div key={engagement.engagementId} style={coachRowStyle}>
                  <div style={coachNameStyle}>
                    {engagement.coachName || engagement.coachId}
                    {engagement.cancelled ? <span style={mutedTagStyle}>취소된 투입</span> : null}
                  </div>
                  <CoachEvaluationProvider coachId={engagement.coachId}>
                    <EngagementEvaluationButton engagement={toEvaluable(engagement)} />
                    <EngagementEvaluationPanel engagement={toEvaluable(engagement)} />
                  </CoachEvaluationProvider>
                </div>
              ))
            : null}
          {state.status === "ready" && state.canView
            ? unmatchedNames.map((name) => (
                <div key={`unmatched-${name}`} style={{ ...coachRowStyle, opacity: 0.7 }}>
                  <div style={coachNameStyle}>{name}</div>
                  <span style={mutedTagStyle}>명단 미매칭 · 평가 불가</span>
                </div>
              ))
            : null}
          {state.status === "ready" && state.canView && unmatchedNames.length > 0 ? (
            <p style={hintStyle}>이름이 실습코치 명단과 다르면 투입 레코드가 없어 평가 대상이 아니에요. 실습코치DB 노션을 확인해 주세요.</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

const evalOpenButtonStyle: React.CSSProperties = {
  border: "1px solid var(--line, #c9d6e6)",
  borderRadius: 7,
  background: "transparent",
  color: "var(--accent, #185fa5)",
  fontSize: 12,
  padding: "4px 11px",
  cursor: "pointer"
};
const overlayStyle: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(20,20,18,0.45)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 20,
  zIndex: 1000
};
const modalStyle: React.CSSProperties = {
  background: "#fff",
  borderRadius: 14,
  width: 700,
  maxWidth: "92vw",
  maxHeight: "88vh",
  overflow: "auto",
  boxShadow: "0 10px 40px rgba(0,0,0,0.2)"
};
const modalHeaderStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "14px 18px",
  borderBottom: "1px solid #ecece7"
};
const closeButtonStyle: React.CSSProperties = { border: "none", background: "none", fontSize: 20, lineHeight: 1, cursor: "pointer", color: "#8b8a83" };
const modalBodyStyle: React.CSSProperties = { padding: "8px 18px 18px" };
const coachRowStyle: React.CSSProperties = { padding: "12px 0", borderTop: "1px solid #ecece7" };
const coachNameStyle: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, fontWeight: 500, marginBottom: 6 };
const mutedTagStyle: React.CSSProperties = { fontSize: 11, color: "#8b8a83", background: "#f1efe9", borderRadius: 20, padding: "2px 9px" };
const noteStyle: React.CSSProperties = { color: "#6b6a63", fontSize: 13, padding: "10px 0" };
const hintStyle: React.CSSProperties = { color: "#8b8a83", fontSize: 12, marginTop: 10, paddingTop: 10, borderTop: "1px dashed #ecece7" };
