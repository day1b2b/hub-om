import { OperationDashboard, type OmRosterEntry } from "@/features/operations/OperationDashboard";
import { isAdminEmail } from "@/lib/auth/requireAdminSession";
import { requireWorkspaceSession } from "@/lib/auth/requireWorkspaceSession";
import { resolveOmNameByEmail } from "@/lib/data/myOperations";
import { normalizePersonKey } from "@/lib/data/roleAssignees";
import { listOperationsCached } from "@/lib/data/operationListCache";
import { getOperationRepository } from "@/lib/data/operationRepositoryFactory";
import { buildCoachRequestByOperationId } from "@/lib/data/omRequest/coachRequestStatus";
import { getOmRequestRepository } from "@/lib/data/omRequest/omRequestRepositoryFactory";
import { getStoredTeamMemberRepository } from "@/lib/data/teamMemberRepositoryFactory";
import { listTeamUsers } from "@/lib/data/teamUsers/teamUserRepository";
import type { TeamUser } from "@/lib/data/teamUsers/teamUserTypes";
import type { YN } from "@/lib/data/omRequest/omRequestTypes";
import type { OperationSession } from "@/lib/data/operationTypes";
import { filterOperationsByTeamScope, resolveTeamScope } from "@/lib/teamScope";
import { runOperationPagesRequest } from "@/lib/data/operationPagesComposition";

export const dynamic = "force-dynamic";

interface OperationsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function OperationsPage({ searchParams }: OperationsPageProps) {
  return runOperationPagesRequest(() => renderOperationsPage({ searchParams }));
}

async function renderOperationsPage({ searchParams }: OperationsPageProps) {
  const session = await requireWorkspaceSession();

  const repository = getOperationRepository();
  const teamMemberRepository = getStoredTeamMemberRepository();
  const [operations, ownerRoster, teamUsers, params, myOmName, coachRequestByOperationId] = await Promise.all([
    listOperationsCached(repository),
    teamMemberRepository.listResourceOwners(),
    listTeamUsers(),
    searchParams,
    // 로그인한 사람의 OM 이름. 내 대시보드(/me)와 같은 규칙을 쓴다 — 매핑을 두 벌 만들지 않는다.
    resolveOmNameByEmail(session.user?.email),
    // 실습코치 요청 N인 과정은 코치 칸을 "-" 대신 "없음"으로 보인다. 부가 정보라 읽기에 실패하면 기존 표시("-")를 둔다.
    getOmRequestRepository()
      .listOmRequests()
      .then(buildCoachRequestByOperationId)
      .catch(() => {
        console.error("[operations] om requests unavailable");
        return {};
      })
  ]);
  const teamScope = resolveTeamScope(params, session, ownerRoster);
  const scopedOperations = filterOperationsByTeamScope(operations, teamScope, ownerRoster);
  const partByPersonKey = buildPartByPersonKey(teamUsers);
  const omRoster = buildOmRoster(teamUsers);
  const myTeamUser = findMyTeamUser(teamUsers, session.user?.email);
  // 관리자·LD는 "본인 파트" 기준으로 보는 게 자연스럽고, OM 담당 과정 명의는 의미가 없다
  // (관리자 겸 OM이어도 관리자 권한이 우선). 그 외(순수 OM)는 기존처럼 본인 담당 과정 기준.
  const preferPartFilter = isAdminEmail(session.user?.email) || myTeamUser?.role === "ld";
  const defaultPartFilter = preferPartFilter ? myTeamUser?.team ?? null : null;

  return (
    <OperationDashboard
      coachRequestByOperationId={pickCoachRequests(coachRequestByOperationId, scopedOperations)}
      defaultPartFilter={defaultPartFilter}
      myOmName={myOmName}
      omRoster={omRoster}
      operations={scopedOperations}
      partByPersonKey={partByPersonKey}
      preferPartFilter={preferPartFilter}
      teamScope={teamScope}
    />
  );
}

/** 화면에 보낼 범위(팀 스코프 안 회차)만 남긴다 — 다른 팀 회차 ID까지 클라이언트로 내려보내지 않는다. */
function pickCoachRequests(coachRequestByOperationId: Record<string, YN>, operations: OperationSession[]): Record<string, YN> {
  const picked: Record<string, YN> = {};
  for (const operation of operations) {
    const value = coachRequestByOperationId[operation.operationId];
    if (value) picked[operation.operationId] = value;
  }
  return picked;
}

function findMyTeamUser(teamUsers: TeamUser[], email: null | string | undefined): TeamUser | undefined {
  const target = (email ?? "").trim().toLowerCase();
  if (!target) return undefined;
  return teamUsers.find((user) => user.email.trim().toLowerCase() === target);
}

/**
 * 멤버관리(TeamUser)의 "팀"(AX N파트) 값을 이름 기준으로 조회할 수 있게 정규화한 맵으로 만든다.
 * 운영현황의 OM/LD 이름 표기가 멤버관리 등록명과 완전히 같지 않을 수 있어 normalizePersonKey로 비교한다.
 */
function buildPartByPersonKey(teamUsers: Awaited<ReturnType<typeof listTeamUsers>>): Record<string, string> {
  const map: Record<string, string> = {};
  for (const user of teamUsers) {
    if (!user.team) continue;
    map[normalizePersonKey(user.name)] = user.team;
  }
  return map;
}

/** 파트 필터/OM 필터 옵션은 운영 데이터가 아니라 멤버관리에 등록된 OM만 기준으로 삼는다. */
function buildOmRoster(teamUsers: Awaited<ReturnType<typeof listTeamUsers>>): OmRosterEntry[] {
  return teamUsers
    .filter((user) => user.role === "om" && user.name)
    .map((user) => ({ name: user.name, team: user.team ?? null }));
}
