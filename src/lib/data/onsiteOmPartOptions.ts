import { TEAM_OPTIONS, type TeamUser } from "./teamUsers/teamUserTypes";

export interface OnsiteOmPartGroup {
  part: string;
  names: string[];
}

export interface OnsiteOmPartOptions {
  /** 멤버관리 파트(TEAM_OPTIONS) 순서. 재직 중인 OM이 한 명도 없는 파트는 뺀다. */
  groups: OnsiteOmPartGroup[];
  /** 로그인한 사람의 파트. 명단에 없거나 TEAM_OPTIONS 밖의 파트면 null. */
  myPart: null | string;
}

// 현장운영 OM 선택용 파트별 OM 명단을 만든다.
// 퇴사자와 "1팀"·"2팀" 같은 예전 파트 값(TEAM_OPTIONS 밖)은 목록에서 뺀다.
export function buildOnsiteOmPartOptions(users: TeamUser[], email: null | string | undefined): OnsiteOmPartOptions {
  const groups = TEAM_OPTIONS.map((part) => ({
    part,
    names: [
      ...new Set(
        users
          .filter((user) => user.role === "om" && user.team === part && user.status !== "departed")
          .map((user) => user.name.trim())
          .filter(Boolean)
      )
    ].sort((a, b) => a.localeCompare(b, "ko-KR"))
  })).filter((group) => group.names.length > 0);

  const target = email?.trim().toLowerCase();
  const currentUser = target ? users.find((user) => user.email.trim().toLowerCase() === target) : undefined;
  const myPart = groups.some((group) => group.part === currentUser?.team) ? (currentUser?.team ?? null) : null;

  return { groups, myPart };
}
