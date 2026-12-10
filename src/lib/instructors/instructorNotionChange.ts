// 노션 강사 동기화에서 "이번 행이 실제로 바뀌었는가"를 판정한다(순수, I/O 없음).
//
// 왜 필요한가: 동기화는 노션에 있고 허브에도 있는 강사를 전부 '수정'으로 세고 매번 다시 썼다.
// 그래서 매일 자동으로 돌고 있는데도 미리보기에 늘 '수정 825명'(= 기존 강사 전원)이 떠,
// 보는 사람마다 "뭐가 이렇게 밀렸나" 하고 되묻게 됐다. 바뀐 행만 세고 바뀐 행만 쓴다.
//
// syncedAt은 비교에서 뺀다 — 노션 페이지를 읽을 때마다 현재 시각으로 새로 찍히는 값이라
// 넣고 비교하면 영원히 "바뀜"이 된다. 그래서 notionSyncedAt도 바뀐 행에서만 갱신되며,
// 뜻이 '마지막으로 동기화를 시도한 시각'이 아니라 '노션 프로필이 마지막으로 바뀐 시각'이 된다
// (화면에 쓰이는 곳은 없다).

/** 비교에 쓰는 기존 행의 칸들. 저장소가 읽어서 넘긴다. */
export interface InstructorNotionTarget {
  notionNo?: unknown;
  instructorName?: unknown;
  notionId?: unknown;
  recruitAvoid?: unknown;
  notionProfile?: unknown;
}

/** 비교에 쓰는 노션 쪽 값. mapPageToInstructor 결과에서 필요한 것만 추린 모양. */
export interface InstructorNotionIncoming {
  name: string;
  notionNo: unknown;
  note: { notionId?: unknown; recruitAvoid?: boolean; notion?: unknown };
}

/** 키 순서에 흔들리지 않게 정렬해서 직렬화한다. undefined 칸은 없는 것으로 본다(저장 결과가 같다). */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, raw) => {
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return raw;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(raw as Record<string, unknown>).sort()) {
      const item = (raw as Record<string, unknown>)[key];
      if (item !== undefined) sorted[key] = item;
    }
    return sorted;
  }) ?? "null";
}

/** 매번 새로 찍히는 syncedAt을 떼고 프로필을 비교 가능한 모양으로 만든다. */
function profileForCompare(profile: unknown): string {
  if (profile === null || profile === undefined) return "null";
  if (typeof profile !== "object") return canonical(profile);
  const { syncedAt: _syncedAt, ...rest } = profile as Record<string, unknown>;
  return canonical(rest);
}

/** recruitAvoid는 저장할 때 기존 값과 OR한다(한 번 켜지면 안 꺼짐). 비교도 그 결과 기준으로 한다. */
export function nextRecruitAvoid(target: InstructorNotionTarget | null, incoming: InstructorNotionIncoming): boolean {
  return (target?.recruitAvoid === true) || (incoming.note.recruitAvoid ?? false);
}

/**
 * 기존 행을 노션 값으로 덮었을 때 실제로 달라지는 칸이 있는가.
 * target이 없으면(신규) 비교 대상이 아니므로 호출하지 않는다.
 */
export function instructorNotionChanged(target: InstructorNotionTarget, incoming: InstructorNotionIncoming): boolean {
  if (target.notionNo !== incoming.notionNo) return true;
  if (target.instructorName !== incoming.name) return true;
  // notionId는 노션 값이 있을 때만 덮어쓰므로, 없을 때는 비교하지 않는다.
  if (incoming.note.notionId && target.notionId !== incoming.note.notionId) return true;
  if ((target.recruitAvoid === true) !== nextRecruitAvoid(target, incoming)) return true;
  return profileForCompare(target.notionProfile) !== profileForCompare(incoming.note.notion);
}
