// 투입 연결 진단 화면의 "빠진 투입 연결하기" 버튼이 실행하는 쓰기.
// 백필 커맨드(sessionCoachSyncCommand)와 같은 계획 로직을 쓰되, **취소만 막는다**.
//
// 왜 취소를 막나: 버튼이 고치려는 것은 "칸에 이름이 있는데 투입이 비어 있는" 경우뿐이다.
// 동기화 계획에는 '명단에서 빠진 활성 MANUAL 취소'도 들어 있는데, 화면에서 취소 대상은 보여준 적이
// 없으므로 버튼이 조용히 투입을 내리면 안 된다. writer의 cancelEngagements를 비워 계획만 세고 넘긴다
// (건수는 skippedCancels로 돌려줘 화면이 "건드리지 않은 것"으로 보고한다).
// 생성·전환(SHEET/CONTRACT→MANUAL)·재활성은 모두 '연결을 붙이는' 쪽이라 그대로 실행한다.
// 키는 백필과 같은 sourceEngagementId(manual-session:<OperationSession.id>:<id>)라 여러 번 눌러도 수렴한다.
import { normalizeCoachName } from "../coaches/accessToken";
import { syncSessionCoaches, type SessionCoachWriter } from "../coaches/sessionCoachSyncWorkflow";
import { normalizeInstructorName } from "../instructors/instructorContractMatch";
import { syncSessionInstructors, type SessionInstructorWriter } from "../instructors/sessionInstructorSyncWorkflow";
import { getSessionCoachSyncRepository } from "./sessionCoachSyncRepositoryFactory";
import { getSessionInstructorSyncRepository } from "./sessionInstructorSyncRepositoryFactory";
import { runSessionCoachSyncWriteRequest } from "./sessionCoachSyncWriteComposition";
import { runSessionInstructorSyncWriteRequest } from "./sessionInstructorSyncWriteComposition";

/** 청크 1개 = 트랜잭션 1개. 백필 커맨드와 같은 크기. */
const CHUNK_SIZE = 50;

export interface BackfillAxisResult {
  checkedSessions: number;
  created: number;
  converted: number;
  reactivated: number;
  /** 계획에는 있었지만 버튼이 실행하지 않은 취소 건수(= 건드리지 않은 것). */
  skippedCancels: number;
}

export interface BackfillResult {
  coach: BackfillAxisResult;
  instructor: BackfillAxisResult;
}

function chunk<T>(items: ReadonlyArray<T>, size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** 정규화 이름이 겹치는 사람은 명부에서 빼 동명이인 오배정을 막는다(백필 커맨드와 같은 규칙). */
function rosterWithoutNameCollisions(
  people: ReadonlyArray<{ id: string; name: string }>,
  normalize: (name: string) => string
): Array<{ id: string; name: string }> {
  const byKey = new Map<string, Array<{ id: string; name: string }>>();
  for (const person of people) {
    const key = normalize(person.name);
    if (!key) continue;
    byKey.set(key, [...(byKey.get(key) ?? []), person]);
  }
  return [...byKey.values()].filter(group => group.length === 1).map(group => group[0]);
}

/** 취소만 비운 writer. 나머지 쓰기는 그대로 통과시킨다. */
function withoutCancels<W extends { cancelEngagements(ids: string[]): Promise<void> }>(
  writer: W,
  onSkip: (count: number) => void
): W {
  // Object.create로 원본에 위임시킨다 — 메서드가 프로토타입에 있든 객체 리터럴이든 그대로 통한다.
  const wrapper = Object.create(writer as object) as W;
  wrapper.cancelEngagements = async (ids: string[]) => { onSkip(ids.length); };
  return wrapper;
}

async function backfillCoaches(today: Date): Promise<BackfillAxisResult> {
  return runSessionCoachSyncWriteRequest(async () => {
    const repository = getSessionCoachSyncRepository();
    const { sessions, existingBySession, coaches } = await repository.readInputs();
    const roster = rosterWithoutNameCollisions(coaches, normalizeCoachName);
    const total: BackfillAxisResult = { checkedSessions: 0, created: 0, converted: 0, reactivated: 0, skippedCancels: 0 };

    for (const part of chunk(sessions, CHUNK_SIZE)) {
      const result = await repository.withWriter((writer: SessionCoachWriter) =>
        syncSessionCoaches(part, existingBySession, roster, withoutCancels(writer, count => { total.skippedCancels += count; }), today, false)
      );
      total.checkedSessions += result.checkedSessions;
      total.created += result.created;
      total.converted += result.converted;
      total.reactivated += result.reactivated;
    }
    return total;
  });
}

async function backfillInstructors(today: Date): Promise<BackfillAxisResult> {
  return runSessionInstructorSyncWriteRequest(async () => {
    const repository = getSessionInstructorSyncRepository();
    const { sessions, existingBySession, instructors } = await repository.readInputs();
    const roster = rosterWithoutNameCollisions(instructors, normalizeInstructorName);
    const total: BackfillAxisResult = { checkedSessions: 0, created: 0, converted: 0, reactivated: 0, skippedCancels: 0 };

    for (const part of chunk(sessions, CHUNK_SIZE)) {
      const result = await repository.withWriter((writer: SessionInstructorWriter) =>
        syncSessionInstructors(part, existingBySession, roster, withoutCancels(writer, count => { total.skippedCancels += count; }), today, false)
      );
      total.checkedSessions += result.checkedSessions;
      total.created += result.created;
      total.converted += result.converted;
      total.reactivated += result.reactivated;
    }
    return total;
  });
}

/** 두 축 모두 빠진 투입을 채운다. 축 하나가 실패하면 그 축만 실패로 올린다(다른 축은 이미 쓴 것이 유지된다). */
export async function backfillMissingEngagements(today: Date = new Date()): Promise<BackfillResult> {
  const coach = await backfillCoaches(today);
  const instructor = await backfillInstructors(today);
  return { coach, instructor };
}
