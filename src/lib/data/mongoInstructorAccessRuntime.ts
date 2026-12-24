import type { DataRepositories } from "./dataRepositoryContext";
import { registerDataRepositoryScope, runWithDataRepositories, runWithLockedRepositoryScope } from "./dataRepositoryContext";
import { INSTRUCTOR_PRIVATE_READ_MODELS, MongoInstructorPrivateRepository } from "./mongoInstructorPrivateRepository";
import { INSTRUCTOR_PRIVATE_AUDIT_MODELS, MongoInstructorPrivateAccessLogRepository } from "./mongoInstructorPrivateAccessLogRepository";
import { INSTRUCTOR_NOTE_MODELS, MongoInstructorNoteRepository } from "./mongoInstructorNoteRepository";
import { MongoOperationStore, type MongoOperationOptions } from "./mongoOperationStore";
import { prepareMongoReadStore } from "./mongoReadStore";
import { hasKnownMongoRuntimeCollections } from "./mongoRuntimeNamespace";

// 강사 PII 열람(클릭 열람·계약요청 이메일)이 라이브 Mongo를 읽도록 하는 전용 접근 런타임.
// 코치 mongoCoachAccessRuntime 미러. instructorNote를 함께 번들하는 이유: 소속(affiliation) 열람이
// 노션 스냅샷(InstructorNote.notionProfile)에서 읽히므로, 스코프 안에서 getInstructorNoteRepository()가
// override를 찾지 못해 fail-closed 되지 않게 한다.
export const MONGO_INSTRUCTOR_ACCESS_RUNTIME_MODELS = [...new Set([
  ...INSTRUCTOR_PRIVATE_READ_MODELS, ...INSTRUCTOR_PRIVATE_AUDIT_MODELS, ...INSTRUCTOR_NOTE_MODELS
])] as readonly string[];
type Options = MongoOperationOptions & { allowShadowWrites: true };
export type MongoInstructorAccessRepositories = Readonly<Pick<DataRepositories, "instructorPrivate" | "instructorPrivateAccessLog" | "instructorNote">>;
export interface MongoInstructorAccessRuntime { readonly repositories: MongoInstructorAccessRepositories; run<T>(work: () => T): T }
export async function openMongoInstructorAccessRuntime(options: Options): Promise<MongoInstructorAccessRuntime> {
  try {
    const [instructorPrivate, instructorPrivateAccessLog, instructorNote] = await Promise.all([
      MongoInstructorPrivateRepository.open(options),
      MongoInstructorPrivateAccessLogRepository.open(options),
      MongoInstructorNoteRepository.open(options)
    ]);
    const repositories: MongoInstructorAccessRepositories = Object.freeze({ instructorPrivate, instructorPrivateAccessLog, instructorNote });
    registerDataRepositoryScope(repositories);
    return Object.freeze({ repositories, run<T>(work: () => T): T { return runWithDataRepositories(repositories, () => runWithLockedRepositoryScope(work)); } });
  } catch { throw new Error("MONGO_INSTRUCTOR_ACCESS_RUNTIME_FAILED"); }
}
export async function prepareMongoInstructorAccessRuntime(options: Options): Promise<MongoInstructorAccessRuntime> {
  try {
    new MongoOperationStore(options, MONGO_INSTRUCTOR_ACCESS_RUNTIME_MODELS);
    if (!await hasKnownMongoRuntimeCollections(options)) {
      await prepareMongoReadStore(options, MONGO_INSTRUCTOR_ACCESS_RUNTIME_MODELS);
    }
    return await openMongoInstructorAccessRuntime(options);
  } catch { throw new Error("MONGO_INSTRUCTOR_ACCESS_RUNTIME_FAILED"); }
}
