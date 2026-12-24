import type { EducationFormat } from "./operationTypes";

export type CoachStatusValue = "pending" | "active" | "inactive";

export type CoachEngagementStatusValue =
  | "scheduled"
  | "in_progress"
  | "completed"
  | "cancelled";

export interface DateRange {
  from: string;
  to: string;
}

export interface CoachSummary {
  id: string;
  name: string;
  workType: string | null;
  status: CoachStatusValue;
  isActive: boolean;
  deletedAt: string | null;
  fields: string[];
  avgRating: number | null;
  workDayCount: number;
  notionPageId: string | null;
  /** 투입별 날짜(최근 시작일 순). 활동 상태 계산용이며 과정명·평가는 담지 않는다. */
  engagementFacts: CoachEngagementFact[];
  /** 최근 평가 평균. 평가가 기준 수보다 적으면 null. */
  recentAvgRating: number | null;
  /** 최근 평균 계산 범위 안의 평가 수. */
  recentRatingCount: number;
}

export interface CoachEngagementFact {
  engagementId: string;
  startDate: string;
  endDate: string;
  cancelled: boolean;
  /** 예전 방식의 투입 평점. 새 OM 평가가 있으면 그쪽을 쓴다(coachActivity). */
  rating: number | null;
}

export interface CoachDetail extends CoachSummary {
  curriculums: string[];
  coachInputUrl: string | null;
  statusNote: string | null;
  returnDate: string | null;
  availabilityDetail: string | null;
  dxTag: string | null;
}

export interface CoachEngagementView {
  id: string;
  courseName: string;
  operationSessionId: string | null;
  status: CoachEngagementStatusValue;
  source: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  rating: number | null;
  rehire: boolean | null;
  feedback: string | null;
  /** 연결된 운영현황 회차에서 읽은 교육형태·시간. 회차 연결이 없거나 회차가 지워졌으면 null. */
  linkedSession: CoachLinkedSessionFacts | null;
  /**
   * 운영현황(실습코치 coachText) 출신 투입인가. 투입현황 표시 기준(운영현황=정본).
   * 계약시트·삼성 스케줄시트 등 보조 소스는 false. 미지정(undefined)이면 판정 불가로 보고 숨기지 않는다.
   */
  operationBacked?: boolean;
}

/** 투입 화면에 붙이는 회차 정보. 저장하지 않고 읽을 때 회차에서 가져온다. */
export interface CoachLinkedSessionFacts {
  educationFormat: EducationFormat;
  timeText: string | null;
  /** 연결된 운영현황 회차의 운영 ID(과정 상세 /operations/[operationId] 링크 키). 회차 연결 없으면 null. */
  operationId: string | null;
}

export interface CoachScheduleView {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
}

export interface CoachEngagementScheduleView {
  id: string;
  engagementId: string;
  courseName: string;
  date: string;
  startTime: string;
  endTime: string;
}

export interface CoachScheduleDashboardEngagement {
  courseName: string;
  endDate: string;
}

export interface CoachDayReservationView {
  reservedByName: string;
  reservedByEmail: string;
}

export interface CoachScheduleDashboardCoach {
  id: string;
  name: string;
  workType: string | null;
  fields: string[];
  schedules: Array<{
    startTime: string;
    endTime: string;
  }>;
  avgRating: number | null;
  recentEngagements: CoachScheduleDashboardEngagement[];
  engagementCount: number;
  reservation: CoachDayReservationView | null;
  /** 그날 운영현황 투입이 배정돼 있다(일부 또는 종일). 종일 배정이면 schedules가 비고 '예약 불가'로 표시한다. */
  assigned: boolean;
}

export interface CoachScheduleDashboardDay {
  date: string;
  coaches: CoachScheduleDashboardCoach[];
}

export interface CoachScheduleDashboard {
  yearMonth: string;
  totalActiveCoaches: number;
  days: Record<string, CoachScheduleDashboardDay>;
}

// =============================================================================
// PRIVATE — admin 전용. 아래 타입은 민감(PII) 데이터를 담는다.
// 공개 repository/타입에서는 절대 노출하지 않는다. (CoachPrivateRepository 전용)
// =============================================================================

export interface CoachPrivateProfileView {
  coachId: string;
  employeeId: string | null;
  phone: string | null;
  email: string | null;
  birthDate: string | null;
  affiliation: string | null;
}

export interface CoachEngagementFeedbackView {
  engagementId: string;
  feedback: string | null;
  hiredByText: string | null;
}
