import type { DataRepositories } from "./dataRepositoryContext";
import { registerDataRepositoryScope, runWithDataRepositories, runWithLockedRepositoryScope } from "./dataRepositoryContext";
import { INSTRUCTOR_NOTE_MODELS, MongoInstructorNoteRepository } from "./mongoInstructorNoteRepository";
import { MongoCoachRepository } from "./mongoCoachRepository";
import { MongoCoachEvaluationRepository } from "./mongoCoachEvaluationRepository";
import { MongoInstructorEngagementRepository } from "./mongoInstructorEngagementRepository";
import type { InstructorEngagementRepository } from "./instructorEngagementRepository";
import type { CoachScheduleRepository } from "./coachScheduleRepository";
import { MongoCoachScheduleRepository } from "./mongoCoachScheduleRepository";
import { MongoOperationRepository } from "./mongoOperationRepository";
import { MongoOperationStore, OPERATION_MODELS, prepareMongoOperationStore, type MongoOperationOptions } from "./mongoOperationStore";
import { COACH_READ_MODELS, prepareMongoReadStore } from "./mongoReadStore";
import { hasKnownMongoRuntimeCollections } from "./mongoRuntimeNamespace";

type ScopeKey = "operations" | "instructorNote" | "coach" | "instructorEngagement" | "coachSchedule";
// 평가는 선택: 평가 컬렉션이 아직 준비되지 않은 운영에서도 코치 화면은 열려야 한다(평균은 예전 평점으로 표시).
export type MongoCoachPublicRepositories = Readonly<Pick<DataRepositories, ScopeKey> & Partial<Pick<DataRepositories, "coachEvaluation">>>;
// 강사위키 상세·목록 페이지가 이 런타임에서 돈다(operations·instructorNote가 필요해 coach 공개 런타임을 재사용). 그 페이지가
// 강사 투입이력을 읽으므로 instructorEngagement도 여기 주입한다. 투입 컬렉션이 prep 전이면 빈 투입으로 degrade한다(코치 화면엔
// 영향 없음, 강사 투입현황만 빈다). ★매 호출 새 인스턴스: registerDataRepositoryScope가 repo 인스턴스별로 스코프를 고정하므로
// 공유 const를 재사용하면 degrade 상태의 두 번째 요청부터 스코프 충돌(CALENDAR_SCOPE_MISMATCH)이 난다.
const emptyInstructorEngagement = (): InstructorEngagementRepository => ({ listEngagements: async () => [] });
// 이 런타임에선 예약 조회(listReservedCoachIdsOn)만 쓴다. 예약 스토어 미준비 시 빈 결과로 degrade해 추천이
// 예약 제외만 생략하고 뜨게 한다(강사위키·매칭 등 무영향). 쓰기·월 조회는 이 스코프에서 호출되지 않으므로
// 오사용을 삼키지 않고 throw한다. ★매 호출 새 인스턴스(instructorEngagement와 동일, 스코프 고정 회피).
const emptyCoachSchedule = (): CoachScheduleRepository => ({
  listReservedCoachIdsOn: async () => [],
  getCoachMonth: async () => { throw new Error("COACH_SCHEDULE_NOT_IN_PUBLIC_SCOPE"); },
  getManagerMonth: async () => { throw new Error("COACH_SCHEDULE_NOT_IN_PUBLIC_SCOPE"); },
  replaceCoachMonth: async () => { throw new Error("COACH_SCHEDULE_NOT_IN_PUBLIC_SCOPE"); },
  reserveDates: async () => { throw new Error("COACH_SCHEDULE_NOT_IN_PUBLIC_SCOPE"); },
  cancelDates: async () => { throw new Error("COACH_SCHEDULE_NOT_IN_PUBLIC_SCOPE"); }
});
type Options = MongoOperationOptions & { allowShadowWrites: true };
export const MONGO_COACH_PUBLIC_RUNTIME_MODELS = [...new Set([
  ...OPERATION_MODELS, ...INSTRUCTOR_NOTE_MODELS, ...COACH_READ_MODELS
])] as readonly string[];

export interface MongoCoachPublicRuntime {
  readonly repositories: MongoCoachPublicRepositories;
  run<T>(work: () => T): T;
}

/** Test/bootstrap boundary. Existing namespaces receive a read-only readiness check. */
export async function prepareMongoCoachPublicRuntime(options: Options & { processSequenceHighWater: number }): Promise<MongoCoachPublicRuntime> {
  try {
    new MongoOperationStore(options, MONGO_COACH_PUBLIC_RUNTIME_MODELS);
    if (!await hasKnownMongoRuntimeCollections(options)) {
      await prepareMongoOperationStore(options);
      await prepareMongoReadStore(options, INSTRUCTOR_NOTE_MODELS);
      await prepareMongoReadStore(options, COACH_READ_MODELS);
    }
    return await openMongoCoachPublicRuntime(options);
  } catch { throw new Error("MONGO_COACH_PUBLIC_RUNTIME_FAILED"); }
}

/** Opens prepared storage only; request handling never creates or repairs collections. */
export async function openMongoCoachPublicRuntime(options: Options): Promise<MongoCoachPublicRuntime> {
  try {
    new MongoOperationStore(options, MONGO_COACH_PUBLIC_RUNTIME_MODELS);
    const [operations, instructorNote, coach] = await Promise.all([
      MongoOperationRepository.open(options), MongoInstructorNoteRepository.open(options), MongoCoachRepository.open(options)
    ]);
    const coachEvaluation = await MongoCoachEvaluationRepository.open(options).catch(() => undefined);
    // 강사위키 페이지용 투입 읽기. 준비 전이면 빈 투입으로 degrade하되, 스코프에는 항상 넣는다
    // (getDataRepositoryOverride가 스코프 켜진 채 키가 없으면 fail-closed로 throw하기 때문).
    const instructorEngagement = await MongoInstructorEngagementRepository.open(options).catch(emptyInstructorEngagement);
    // 예약 조회용(listReservedCoachIdsOn). 준비 전이면 빈 결과로 degrade하되 스코프엔 항상 넣는다
    // (locked 스코프에서 키 부재는 fail-closed throw → 공유 런타임의 강사위키·매칭까지 막히므로).
    const coachSchedule = await MongoCoachScheduleRepository.open(options).catch(emptyCoachSchedule);
    const base = { operations, instructorNote, coach, instructorEngagement, coachSchedule };
    const repositories: MongoCoachPublicRepositories = Object.freeze(coachEvaluation
      ? { ...base, coachEvaluation }
      : base);
    registerDataRepositoryScope(repositories);
    return Object.freeze({ repositories, run<T>(work: () => T): T {
      return runWithDataRepositories(repositories, () => runWithLockedRepositoryScope(work));
    } });
  } catch { throw new Error("MONGO_COACH_PUBLIC_RUNTIME_FAILED"); }
}
