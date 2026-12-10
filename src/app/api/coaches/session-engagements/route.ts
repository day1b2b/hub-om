import { withActivity } from "@/lib/activity/request";
import { requireWorkspaceSession } from "@/lib/auth/requireWorkspaceSession";
import { listSessionCoachEngagementsResponse } from "@/lib/coaches/coachEvaluationService";
import { runCoachEvaluationRequest } from "@/lib/data/coachEvaluationComposition";

export const dynamic = "force-dynamic";

// 운영현황 회차 상세의 코치 평가 입구용 읽기 라우트. 코치 평가와 같은 저장소(COACH_MANAGEMENT_BACKEND)를
// 쓰도록 runCoachEvaluationRequest 컴포지션을 공유한다(운영 페이지 런타임엔 평가 저장소가 없으므로 서버로딩 불가).

async function sessionUser() {
  const session = await requireWorkspaceSession();
  return { email: session.user?.email ?? "", name: session.user?.name ?? null };
}

async function activityGET(request: Request) {
  const user = await sessionUser();
  const sessionIds = (new URL(request.url).searchParams.get("sessionIds") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  return listSessionCoachEngagementsResponse(sessionIds, user);
}

export const GET = withActivity("/api/coaches/session-engagements", "GET", activityGET, runCoachEvaluationRequest);
