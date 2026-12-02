// 매니저 예약(CoachDayReservation)은 확정 이전의 '선점'이라, 확정으로 이어지지 않으면 코치 가용일을
// 영원히 막지 않도록 일정 기간 뒤 만료된 것으로 본다. 만료는 별도 작업(크론) 없이 "읽을 때 제외 +
// 재예약 때 정리"로 처리한다 — 즉 아래 기준 시각보다 이르게 생성된 미확정 예약은 모든 화면·추천에서
// 빠지고, 같은 코치·날짜를 다시 예약하면 옛 예약을 취소하고 새로 만든다.
//
// 만료 기준은 '생성 시점부터 3영업일'이다. 영업일 = 토·일·대한민국 공휴일(대체공휴일 포함) 제외,
// KST(한국 표준시) 달력 기준. 공휴일은 외부 API가 아니라 정적 표(holidays.ts)를 쓴다 — 매니저
// 일정판이 보는 공휴일과 같은 소스이며, 매년 익년도 공휴일을 그 표에 추가해 갱신한다.
import { holidayName } from "@/features/dashboard/holidays";
import { kstDateString, shiftDateString } from "@/lib/reminders/reminderDates";

export const RESERVATION_EXPIRY_BUSINESS_DAYS = 3;

// YYYY-MM-DD(KST)가 영업일인지: 토·일·공휴일(대체공휴일 포함, 정적 표) 제외.
// 날짜 성분만 쓰는 로컬 프레임 Date로 판정해 서버 TZ와 무관하게 결과가 같다.
function isKstBusinessDay(dateString: string): boolean {
  const [year, month, day] = dateString.split("-").map(Number);
  const local = new Date(year, month - 1, day);
  const weekday = local.getDay();
  if (weekday === 0 || weekday === 6) return false; // 일·토
  return holidayName(local) === null;
}

/**
 * '활성 예약'으로 인정하는 생성 하한 시각. now의 KST 날짜부터 과거로 세어 3영업일째 되는 날의
 * KST 자정(00:00+09:00)을 돌려준다. createdAt이 이보다 이르면 생성일로부터 3영업일이 지난
 * 것이라 만료로 본다. 예: 금요일 생성 → (주말 건너뜀) 월·화·수 3영업일 경과 → 수요일부터 만료.
 */
export function reservationActiveSince(now: Date): Date {
  let cursor = kstDateString(now); // now의 KST 날짜(뒤로 세는 첫 후보)
  let counted = 0;
  for (let guard = 0; guard < 400; guard += 1) {
    if (isKstBusinessDay(cursor)) {
      counted += 1;
      if (counted === RESERVATION_EXPIRY_BUSINESS_DAYS) break;
    }
    cursor = shiftDateString(cursor, -1);
  }
  return new Date(`${cursor}T00:00:00+09:00`); // 하한 날짜의 KST 자정을 UTC instant로
}
