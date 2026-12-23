// 투입 연결 진단(읽기 전용). 운영현황 회차의 "칸에 적힌 이름"(coachText / instructorsText)과
// 그 회차에 실제로 연결된 투입(CoachEngagement / InstructorEngagement)을 대조해, 어긋난 회차만 모은다.
// 아무것도 만들거나 저장하지 않는다 — 백필 커맨드(sessionCoachSyncCommand)의 dry-run과 같은 입력을 쓰되,
// 집계 숫자가 아니라 "어느 회차의 누가 왜 빠졌는지"를 돌려준다.
//
// 어긋나는 사유는 셋이고 처방이 서로 다르다:
//   unlinked = 이름도 명부에 있고 해석도 되는데 투입이 없다  → 앱이 채우면 된다(칸 다시 저장 또는 백필)
//   homonym  = 명부에 같은 이름이 둘 이상이라 특정 불가        → 노션에서 A·B로 구분해야 한다
//   unknown  = 명부에 없는 이름                                → 노션 명부에 등록하거나 오타를 고쳐야 한다
//   pending  = 사람 이름이 아니라 미정 표기("예정"·"-"·"없음" 등) → 고칠 게 없다. 세기만 하고 목록에는 올리지 않는다
import { normalizeCoachName } from "../coaches/accessToken";
import { parseSessionCoachNames } from "../coaches/sessionCoachSync";
import {
  buildInstructorNameToIdMap,
  parseSessionInstructorNames,
  resolveInstructorNoteId
} from "../instructors/sessionInstructorSync";
import { normalizeInstructorName } from "../instructors/instructorContractMatch";
import { getSessionCoachSyncRepository } from "./sessionCoachSyncRepositoryFactory";
import { getSessionInstructorSyncRepository } from "./sessionInstructorSyncRepositoryFactory";
import { runSessionCoachSyncWriteRequest } from "./sessionCoachSyncWriteComposition";
import { runSessionInstructorSyncWriteRequest } from "./sessionInstructorSyncWriteComposition";

const CANCELLED = "CANCELLED";

export type GapReason = "unlinked" | "homonym" | "unknown" | "pending";

/**
 * 칸에 적힌 값이 사람 이름이 아니라 "아직 안 정해짐" 표기인 경우. 운영현황에서 실제로 쓰이는 값들이라
 * 명단 밖 이름으로 세면 숫자가 부풀어 진짜 등록 대상이 묻힌다(실측: 코치축 241건 중 209건).
 * 기호·공백을 걷어낸 뒤 비교하므로 "미정 -", "( 예정 )" 같은 변형도 걸린다.
 */
const PENDING_TOKENS = new Set(["예정", "미정", "없음", "추후", "추후확정", "확정전", "협의중", "x", "n", "tbd", "na", "-"]);

/** 미정 표기인지 판단한다. 값이 비면(기호만 남으면) 그것도 미정으로 본다. */
export function isPendingName(name: string): boolean {
  const bare = name.replace(/[()[\]{}<>·,/\s_.~!?]/g, "").toLowerCase();
  return bare.length === 0 || PENDING_TOKENS.has(bare);
}

export interface EngagementGap {
  name: string;
  reason: GapReason;
}

export interface EngagementGapRow {
  /** OperationSession.id — 투입이 매달리는 앵커. */
  operationSessionId: string;
  /** 업무키(manual-…). 회차 화면 링크용이며, 없으면 링크를 걸지 않는다. */
  operationId: string | null;
  courseName: string;
  startDate: Date;
  endDate: Date;
  /** 칸에 적힌 이름들(순서 보존). */
  textNames: string[];
  /** 그 회차에 실제로 연결된(취소 아님) 투입의 이름들. */
  linkedNames: string[];
  gaps: EngagementGap[];
}

export interface AxisDiagnosis {
  checkedSessions: number;
  /** 이름이 한 명이라도 적혀 있는 회차 수(빈 칸 제외). */
  namedSessions: number;
  rows: EngagementGapRow[];
  counts: Record<GapReason, number>;
}

export interface EngagementDiagnosis {
  coach: AxisDiagnosis | null;
  instructor: AxisDiagnosis | null;
  /** 축별로 따로 실패할 수 있다(한쪽이 막혀도 다른 쪽은 보여준다). */
  failed: { coach: boolean; instructor: boolean };
}

interface AxisSession<T> {
  operationSessionId: string;
  operationId: string | null;
  courseName: string;
  startDate: Date;
  endDate: Date;
  text: string | null;
  existing: ReadonlyArray<T>;
}

interface AxisHelpers {
  parseNames(text: string | null): string[];
  /** 명부에서 이름을 푼다(동명이인 제거 전 맵이 아니라, 유일한 이름만 담긴 맵 기준). */
  resolve(name: string): string | undefined;
  /** 정규화 이름이 명부에서 둘 이상과 겹치는가. */
  isHomonym(name: string): boolean;
  nameOf(id: string): string;
}

/** 순수 코어: 축(코치·강사)에 상관없이 같은 규칙으로 어긋난 회차를 모은다. */
export function diagnoseAxis<T extends { status: string }>(
  sessions: ReadonlyArray<AxisSession<T>>,
  idOf: (row: T) => string,
  helpers: AxisHelpers
): AxisDiagnosis {
  const rows: EngagementGapRow[] = [];
  const counts: Record<GapReason, number> = { unlinked: 0, homonym: 0, unknown: 0, pending: 0 };
  let namedSessions = 0;

  for (const session of sessions) {
    const textNames = helpers.parseNames(session.text);
    if (textNames.length === 0) continue; // 빈 칸은 어긋남이 아니다(투입이 없는 게 정상).
    namedSessions += 1;

    const linkedIds = new Set<string>();
    for (const row of session.existing) if (row.status !== CANCELLED) linkedIds.add(idOf(row));

    const gaps: EngagementGap[] = [];
    const seen = new Set<string>();
    for (const name of textNames) {
      if (seen.has(name)) continue;
      seen.add(name);
      const id = helpers.resolve(name);
      if (id) {
        if (!linkedIds.has(id)) gaps.push({ name, reason: "unlinked" });
      } else if (isPendingName(name)) {
        gaps.push({ name, reason: "pending" });
      } else {
        gaps.push({ name, reason: helpers.isHomonym(name) ? "homonym" : "unknown" });
      }
    }
    // 집계는 미정까지 전부 센다(화면이 "미정 N건"으로 보여줘야 숫자가 어디로 갔는지 보인다).
    for (const gap of gaps) counts[gap.reason] += 1;
    // 목록에는 손댈 거리가 있는 회차만 올린다 — 미정뿐이면 고칠 게 없다.
    if (!gaps.some(gap => gap.reason !== "pending")) continue;
    rows.push({
      operationSessionId: session.operationSessionId,
      operationId: session.operationId,
      courseName: session.courseName,
      startDate: session.startDate,
      endDate: session.endDate,
      textNames,
      linkedNames: [...linkedIds].map(helpers.nameOf).sort((a, b) => a.localeCompare(b, "ko")),
      gaps
    });
  }

  // 최근 회차부터 — 지금 운영 중인 건이 먼저 눈에 들어와야 한다.
  rows.sort((a, b) => b.startDate.getTime() - a.startDate.getTime());
  return { checkedSessions: sessions.length, namedSessions, rows, counts };
}

/** 정규화 이름이 겹치는 사람은 맵에서 모두 빼고(동명이인), 겹친 정규화 이름은 따로 모은다. */
function splitRoster(
  people: ReadonlyArray<{ id: string; name: string }>,
  normalize: (name: string) => string
): { unique: Map<string, string>; collided: Set<string>; nameById: Map<string, string> } {
  const byKey = new Map<string, Array<{ id: string; name: string }>>();
  const nameById = new Map<string, string>();
  for (const person of people) {
    nameById.set(person.id, person.name);
    const key = normalize(person.name);
    if (!key) continue;
    byKey.set(key, [...(byKey.get(key) ?? []), person]);
  }
  const unique = new Map<string, string>();
  const collided = new Set<string>();
  for (const [key, group] of byKey) {
    if (group.length === 1) unique.set(key, group[0].id);
    else collided.add(key);
  }
  return { unique, collided, nameById };
}

async function diagnoseCoachAxis(): Promise<AxisDiagnosis> {
  // 읽기만 한다. 저장소 열기는 기존 쓰기 경로와 같은 composition을 쓰되(라이브 Mongo 라우팅이 거기에 있다),
  // writer를 한 번도 잡지 않으므로 아무것도 쓰지 않는다.
  return runSessionCoachSyncWriteRequest(async () => {
    const { sessions, existingBySession, coaches } = await getSessionCoachSyncRepository().readInputs();
    const { unique, collided, nameById } = splitRoster(coaches, normalizeCoachName);
    return diagnoseAxis(
      sessions.map((session) => ({
        operationSessionId: session.operationSessionId,
        operationId: session.operationId ?? null,
        courseName: session.courseName,
        startDate: session.startDate,
        endDate: session.endDate,
        text: session.coachText,
        existing: existingBySession.get(session.operationSessionId) ?? []
      })),
      (row) => row.coachId,
      {
        parseNames: parseSessionCoachNames,
        resolve: (name) => unique.get(normalizeCoachName(name)),
        isHomonym: (name) => collided.has(normalizeCoachName(name)),
        nameOf: (id) => nameById.get(id) ?? id
      }
    );
  });
}

async function diagnoseInstructorAxis(): Promise<AxisDiagnosis> {
  return runSessionInstructorSyncWriteRequest(async () => {
    const { sessions, existingBySession, instructors } = await getSessionInstructorSyncRepository().readInputs();
    const { collided, nameById } = splitRoster(instructors, normalizeInstructorName);
    // 강사는 '풀네임 우선, 안 맞으면 괄호 떼고 재시도' 규칙이 따로 있어 그 해석기를 그대로 쓴다.
    const uniqueMap = buildInstructorNameToIdMap(
      instructors.filter((row) => !collided.has(normalizeInstructorName(row.name)))
    );
    return diagnoseAxis(
      sessions.map((session) => ({
        operationSessionId: session.operationSessionId,
        operationId: session.operationId ?? null,
        courseName: session.courseName,
        startDate: session.startDate,
        endDate: session.endDate,
        text: session.instructorsText,
        existing: existingBySession.get(session.operationSessionId) ?? []
      })),
      (row) => row.instructorNoteId,
      {
        parseNames: parseSessionInstructorNames,
        resolve: (name) => resolveInstructorNoteId(name, uniqueMap),
        isHomonym: (name) => collided.has(normalizeInstructorName(name)),
        nameOf: (id) => nameById.get(id) ?? id
      }
    );
  });
}

/** 두 축을 각각 진단한다. 한쪽이 실패해도 다른 쪽은 그대로 돌려준다. */
export async function diagnoseEngagements(): Promise<EngagementDiagnosis> {
  const [coach, instructor] = await Promise.allSettled([diagnoseCoachAxis(), diagnoseInstructorAxis()]);
  return {
    coach: coach.status === "fulfilled" ? coach.value : null,
    instructor: instructor.status === "fulfilled" ? instructor.value : null,
    failed: { coach: coach.status === "rejected", instructor: instructor.status === "rejected" }
  };
}
