import type {
  CoachAudienceValue,
  CoachEngagementRoleValue,
  CoachEvaluationScores,
  CoachFactKindValue,
  CoachFactRecordInput,
  CoachOmEvaluationInput,
  CoachPracticeDifficultyValue,
  CoachRehireIntentValue
} from "@/lib/coaches/coachEvaluationRules";

/** 평가 대상 투입의 최소 정보. 날짜는 YYYY-MM-DD. */
export interface CoachEvaluationEngagementRef {
  id: string;
  coachId: string;
  courseName: string;
  startDate: string;
  endDate: string;
  /** 연결된 운영현황 회차의 담당 OM·현장 OM 이름(원문 그대로). 연결이 없으면 빈 배열. */
  operationManagers: string[];
  /** 계약 요청 시트의 요청자 이름. 운영현황 연결이 없을 때만 담당 판단에 쓴다. */
  contractRequester: string | null;
}

export interface CoachEngagementDetailRecord {
  engagementId: string;
  role: CoachEngagementRoleValue;
  practiceDifficulty: CoachPracticeDifficultyValue | null;
  audience: CoachAudienceValue | null;
  isNewClient: boolean | null;
  updatedAt: Date;
}

/** 이번 PR은 OM 평가만 쓴다. 리드·강사 출처는 나중에 붙인다. */
export interface CoachEvaluationRecord {
  id: string;
  coachId: string;
  engagementId: string | null;
  source: "OM";
  courseName: string;
  startDate: string;
  endDate: string;
  scores: CoachEvaluationScores;
  rehire: CoachRehireIntentValue;
  rehireReason: string | null;
  evidence: string | null;
  evaluatorEmail: string;
  evaluatorName: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** 사실 기록. 투입이 지워져도 남도록 과정명을 함께 둔다. */
export interface CoachFactRecordView {
  id: string;
  coachId: string;
  engagementId: string | null;
  kind: CoachFactKindValue;
  occurredOn: string;
  courseName: string | null;
  description: string;
  recordedByEmail: string;
  recordedByName: string | null;
  createdAt: Date;
}

export interface CoachEvaluationActor {
  email: string;
  name: string | null;
}

/** 목록의 최근 평균 계산용. 삭제되지 않은 OM 평가만. */
export interface CoachEvaluationAverageInput {
  coachId: string;
  engagementId: string | null;
  scores: CoachEvaluationScores;
}

/**
 * 운영현황 회차(OperationSession.id)에 연결된 operationBacked 투입 1건. 운영현황에서 코치 평가 입구를
 * 띄우기 위한 읽기 전용 조회 결과다. engagementId가 평가 앵커(= CoachEvaluation.engagementId)이며,
 * 코치 투입현황과 같은 소스(MANUAL·manual-session) — 여기서 새 투입·평가를 만들지 않는다.
 */
export interface SessionCoachEngagement {
  /** OperationSession.id(회차 앵커). */
  operationSessionId: string;
  /** CoachEngagement.id. 평가·사실 기록은 이 id로 쓴다. */
  engagementId: string;
  coachId: string;
  coachName: string;
  /** YYYY-MM-DD. 평가 가능 시점(종료 후) 판단에 쓴다. */
  startDate: string;
  endDate: string;
  /** 취소된 투입(status=CANCELLED). 새 평가는 막고, 기존 평가 열람만 허용한다. */
  cancelled: boolean;
}

export type CoachEvaluationErrorCode = "ENGAGEMENT_NOT_FOUND" | "ALREADY_EVALUATED" | "EVALUATION_NOT_FOUND" | "FACT_NOT_FOUND";

export class CoachEvaluationError extends Error {
  readonly code: CoachEvaluationErrorCode;
  constructor(code: CoachEvaluationErrorCode) {
    super(code);
    this.name = "CoachEvaluationError";
    this.code = code;
  }
}

/**
 * 권한·검증은 API에서 한다. 저장소는 아래를 보장한다.
 * - 투입은 그 코치의 것이어야 한다(아니면 ENGAGEMENT_NOT_FOUND).
 * - 투입 1건 × OM 출처당 삭제되지 않은 평가는 1개(ALREADY_EVALUATED). 삭제 후 다시 쓸 수 있다.
 * - 평가에는 과정명·기간을 함께 남긴다(삼성 일정 동기화가 투입을 지우고 다시 만들기 때문).
 * - 역할 등 투입 정보(CoachEngagementDetail)는 평가 저장과 같은 트랜잭션에서 덮어쓴다.
 * - 삭제는 소프트 삭제(deletedAt·deletedBy).
 */
export interface CoachEvaluationRepository {
  getEngagement(coachId: string, engagementId: string): Promise<CoachEvaluationEngagementRef | null>;
  listForCoach(coachId: string): Promise<{ evaluations: CoachEvaluationRecord[]; details: CoachEngagementDetailRecord[]; engagements: CoachEvaluationEngagementRef[]; facts: CoachFactRecordView[] }>;
  /** 운영현황 회차(OperationSession.id)들에 연결된 operationBacked(MANUAL·manual-session) 투입을 코치별로 돌려준다(읽기 전용). */
  listOperationBackedEngagementsForSessions(operationSessionIds: string[]): Promise<SessionCoachEngagement[]>;
  getEvaluation(coachId: string, evaluationId: string): Promise<CoachEvaluationRecord | null>;
  createOmEvaluation(coachId: string, engagementId: string, input: CoachOmEvaluationInput, actor: CoachEvaluationActor): Promise<CoachEvaluationRecord>;
  updateOmEvaluation(coachId: string, evaluationId: string, input: CoachOmEvaluationInput, actor: CoachEvaluationActor): Promise<CoachEvaluationRecord>;
  deleteEvaluation(coachId: string, evaluationId: string, actor: CoachEvaluationActor): Promise<void>;
  listOmAverageInputs(): Promise<CoachEvaluationAverageInput[]>;
  getFactRecord(coachId: string, factId: string): Promise<CoachFactRecordView | null>;
  /** 투입은 그 코치의 것이어야 한다(ENGAGEMENT_NOT_FOUND). */
  createFactRecord(coachId: string, engagementId: string, input: CoachFactRecordInput, actor: CoachEvaluationActor): Promise<CoachFactRecordView>;
  /** 소프트 삭제. 없으면 FACT_NOT_FOUND. */
  deleteFactRecord(coachId: string, factId: string, actor: CoachEvaluationActor): Promise<void>;
}
