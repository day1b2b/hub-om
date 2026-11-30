// 매니저 예약(CoachDayReservation)은 확정 이전의 '선점'이라, 확정으로 이어지지 않으면 코치 가용일을
// 영원히 막지 않도록 일정 기간 뒤 만료된 것으로 본다. 만료는 별도 작업(크론) 없이 "읽을 때 제외 +
// 재예약 때 정리"로 처리한다 — 즉 아래 기준일보다 오래된 미확정 예약은 모든 화면·추천에서 빠지고,
// 같은 코치·날짜를 다시 예약하면 옛 예약을 취소하고 새로 만든다.
export const RESERVATION_EXPIRY_DAYS = 7;

/** '활성 예약'으로 인정하는 생성 하한 시각 = now - 7일. createdAt이 이보다 이르면 만료로 본다. */
export function reservationActiveSince(now: Date): Date {
  return new Date(now.getTime() - RESERVATION_EXPIRY_DAYS * 24 * 60 * 60 * 1000);
}
