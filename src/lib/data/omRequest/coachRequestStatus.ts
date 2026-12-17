import type { OmRequest, YN } from "./omRequestTypes";

/**
 * 업무 요청의 "실습 코치 요청"(Y/N)을 연결된 운영 회차 operationId 기준으로 모은다.
 * 요청은 접수 때 만든 첫 회차 operationId 하나로만 묶인다(omRequestOperationLink.ts).
 * 같은 회차에 요청이 여럿 묶이면(중복 접수) Y가 하나라도 있으면 Y로 본다 — 코치를 원한 요청을 "없음"으로 덮지 않는다.
 */
export function buildCoachRequestByOperationId(requests: readonly Pick<OmRequest, "coachRequest" | "operationId">[]): Record<string, YN> {
  const map: Record<string, YN> = {};
  for (const request of requests) {
    const operationId = request.operationId?.trim();
    if (!operationId) continue;
    if (request.coachRequest === "Y") map[operationId] = "Y";
    else if (request.coachRequest === "N" && map[operationId] !== "Y") map[operationId] = "N";
  }
  return map;
}

/**
 * 과정(회차 묶음)이 "실습코치 요청 N"인지. 회차 중 하나라도 N 요청에 묶여 있고 Y 요청은 없을 때만 true.
 * 연결된 요청이 없으면(엑셀 이관·직접 등록 과정) false — 요청 여부를 모르므로 기존 "미정"/"-" 표시를 둔다.
 */
export function isCoachNotRequested(operationIds: readonly string[], coachRequestByOperationId: Readonly<Record<string, YN>>): boolean {
  const values = operationIds.map((operationId) => coachRequestByOperationId[operationId]).filter(Boolean);
  return values.length > 0 && values.every((value) => value === "N");
}

/** 실습코치 요청 N인 과정에서 코치 칸이 비었을 때 보일 문구. */
export const COACH_NOT_REQUESTED_LABEL = "없음";
