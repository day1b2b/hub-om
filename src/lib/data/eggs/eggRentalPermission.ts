import type { EggRentalRecord } from "./eggTypes";

/** 반납·취소 버튼을 쓸 수 있는지 판단할 때 필요한 사람 정보 */
export interface EggRentalViewer {
  email: string | null | undefined;
  isAdmin: boolean;
}

export const EGG_RENTAL_DENIED_MESSAGE = {
  cancel: "본인 또는 지정된 관리자만 취소할 수 있습니다.",
  return: "본인 또는 지정된 관리자만 반납 처리할 수 있습니다."
} as const;

function sameEmail(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = a?.trim().toLowerCase();
  const right = b?.trim().toLowerCase();
  return Boolean(left) && left === right;
}

/**
 * 예약 취소·반납 처리는 본인(대여자 또는 예약을 등록한 사람)과 관리자만 할 수 있다.
 * 화면(버튼 비활성화)과 API(403)가 같은 기준을 쓰도록 이 함수 하나로 판단한다.
 * 반납 시 함께 닫히는 같은 에그의 이전 미반납 건은 대상이 아니다 — 권한은 누른 대여 한 건만 본다.
 */
export function canManageEggRental(
  rental: Pick<EggRentalRecord, "borrowerEmail" | "createdBy">,
  viewer: EggRentalViewer
): boolean {
  if (viewer.isAdmin) return true;
  return sameEmail(rental.borrowerEmail, viewer.email) || sameEmail(rental.createdBy, viewer.email);
}
