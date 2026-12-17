import { withActivity } from "@/lib/activity/request";
import { NextResponse } from "next/server";
import type { Session } from "next-auth";
import { isAdminEmail } from "@/lib/auth/requireAdminSession";
import { requireSupplyApiSession } from "@/lib/auth/requireSupplySession";
import { getEggRepository } from "@/lib/data/eggs/eggRepositoryFactory";
import { canManageEggRental, EGG_RENTAL_DENIED_MESSAGE } from "@/lib/data/eggs/eggRentalPermission";
import { runEggRequest } from "@/lib/data/eggSupplyComposition";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{
    id: string;
  }>;
}

/** 본인 또는 관리자인지 확인한다. 통과하면 null, 막히면 바로 돌려줄 응답 */
async function checkRentalPermission(session: Session, rentalId: string, action: "cancel" | "return") {
  const email = session.user?.email ?? "";
  const rental = await getEggRepository().getRental(rentalId);
  if (!rental) {
    return NextResponse.json({ ok: false, error: "대여를 찾을 수 없습니다." }, { status: 404 });
  }
  if (!canManageEggRental(rental, { email, isAdmin: isAdminEmail(email) })) {
    return NextResponse.json({ ok: false, error: EGG_RENTAL_DENIED_MESSAGE[action] }, { status: 403 });
  }
  return null;
}

/**
 * 반납 처리. 같은 에그의 이전 미반납 대여도 함께 닫고, 닫은 건수를 돌려준다.
 * 권한은 누른 대여 한 건만 본다 — 에그가 돌아왔으면 그보다 먼저 빌린 건은 대여자가 누구든 이미 돌아온 것이다.
 */
async function activityPATCH(_request: Request, { params }: RouteContext) {
  const session = await requireSupplyApiSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "지금은 관리자만 사용할 수 있습니다." }, { status: 403 });
  }
  const actorEmail = session.user?.email ?? "";
  const { id } = await params;

  try {
    const denied = await checkRentalPermission(session, id, "return");
    if (denied) return denied;
    const { returnedCount } = await getEggRepository().markReturned(id, actorEmail);
    return NextResponse.json({ ok: true, returnedCount });
  } catch {
    return NextResponse.json({ ok: false, error: "반납 처리에 실패했습니다." }, { status: 500 });
  }
}

/** 예약 취소. 실제 행을 지우지 않고 삭제 표시만 남긴다. */
async function activityDELETE(_request: Request, { params }: RouteContext) {
  const session = await requireSupplyApiSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "지금은 관리자만 사용할 수 있습니다." }, { status: 403 });
  }
  const actorEmail = session.user?.email ?? "";
  const { id } = await params;

  try {
    const denied = await checkRentalPermission(session, id, "cancel");
    if (denied) return denied;
    await getEggRepository().cancelRental(id, actorEmail);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: "예약 취소에 실패했습니다." }, { status: 500 });
  }
}

export const PATCH = withActivity("/api/eggs/rentals/[id]", "PATCH", activityPATCH, runEggRequest);

export const DELETE = withActivity("/api/eggs/rentals/[id]", "DELETE", activityDELETE, runEggRequest);
