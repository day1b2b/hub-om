/** "available"=가능 시간대 / "unavailable"=코치가 막은 '불가능 날'(하루 통째, 시간은 00:00 자리값). */
export type CoachScheduleKind = "available" | "unavailable";
/** Dates are UTC calendar strings; timestamps are ISO strings. Authorization stays at the route boundary. */
interface CoachTimeBlock { date: string; startTime: string; endTime: string }
/** 코치 본인 가용 입력. kind=available은 가능 시간대, unavailable은 막은 '불가능 날'. */
export interface CoachScheduleEntry extends CoachTimeBlock { kind: CoachScheduleKind }
export interface CoachScheduleItem extends CoachScheduleEntry { id: string }
export interface CoachScheduleEngagement {
  id: string;
  courseName: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  status: string;
}
export interface CoachEngagementScheduleItem extends CoachTimeBlock { courseName: string; status: string }
export interface CoachMonthSchedules {
  schedules: CoachScheduleItem[];
  engagements: CoachScheduleEngagement[];
  engagementSchedules: CoachEngagementScheduleItem[];
  /** 매니저가 확정 이전에 잡아둔 예약(날짜+예약자). 코치 포털에 '예약됨'으로 보여주기 위해 함께 내려준다. */
  reservations: CoachDateReservation[];
  lastSavedAt: string | null;
}
export interface CoachManagerMonthSchedules {
  schedules: CoachScheduleItem[];
  engagementSchedules: CoachEngagementScheduleItem[];
  accessLog: { yearMonth: string; accessedAt: string; lastEditedAt: string | null } | null;
}
export interface CoachDateReservation { date: string; reservedByName: string; reservedByEmail: string }
export interface CoachScheduleRepository {
  getCoachMonth(coachId: string, yearMonth: string): Promise<CoachMonthSchedules>;
  replaceCoachMonth(coachId: string, yearMonth: string, entries: CoachScheduleEntry[]): Promise<void>;
  getManagerMonth(coachId: string, yearMonth: string): Promise<CoachManagerMonthSchedules | null>;
  reserveDates(coachId: string, dates: string[], author: { name: string; email: string }): Promise<CoachDateReservation[] | null>;
  cancelDates(coachId: string, dates: string[], email: string): Promise<string[]>;
  /** 그 날짜에 (취소되지 않은) 매니저 예약이 잡힌 코치 ID들. 코치 추천에서 예약된 코치를 빼는 데 쓴다. */
  listReservedCoachIdsOn(date: string): Promise<string[]>;
}
