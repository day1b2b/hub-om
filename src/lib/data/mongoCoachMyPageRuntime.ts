import type { DataRepositories } from "./dataRepositoryContext";
import { registerDataRepositoryScope, runWithDataRepositories, runWithLockedRepositoryScope } from "./dataRepositoryContext";
import { COACH_MANAGER_MY_PAGE_MODELS, MongoCoachManagerMyPageRepository, prepareMongoCoachManagerMyPageStore } from "./mongoCoachManagerMyPageRepository";
import { MongoOperationStore, type MongoOperationOptions } from "./mongoOperationStore";
import { hasKnownMongoRuntimeCollections } from "./mongoRuntimeNamespace";

export const MONGO_COACH_MY_PAGE_RUNTIME_MODELS = [...COACH_MANAGER_MY_PAGE_MODELS] as readonly string[];
type Options = MongoOperationOptions & { allowShadowWrites: true };
export type MongoCoachMyPageRepositories = Readonly<Pick<DataRepositories, "coachManagerMyPage">>;
export interface MongoCoachMyPageRuntime { readonly repositories: MongoCoachMyPageRepositories; run<T>(work: () => T): T }

/** Single-key read-only runtime for the coach manager my-page screen. It owns no
 * write path: the coach reservation/engagement writes keep their own selector and
 * runtime so my-page read cutover stays independent of write cutover. */
export async function openMongoCoachMyPageRuntime(options: Options): Promise<MongoCoachMyPageRuntime> {
  try {
    const coachManagerMyPage = await MongoCoachManagerMyPageRepository.open(options);
    const repositories: MongoCoachMyPageRepositories = Object.freeze({ coachManagerMyPage });
    registerDataRepositoryScope(repositories);
    return Object.freeze({ repositories, run<T>(work: () => T): T { return runWithDataRepositories(repositories, () => runWithLockedRepositoryScope(work)); } });
  } catch { throw new Error("MONGO_COACH_MY_PAGE_RUNTIME_FAILED"); }
}
export async function prepareMongoCoachMyPageRuntime(options: Options): Promise<MongoCoachMyPageRuntime> {
  try {
    new MongoOperationStore(options, MONGO_COACH_MY_PAGE_RUNTIME_MODELS);
    if (!await hasKnownMongoRuntimeCollections(options)) await prepareMongoCoachManagerMyPageStore(options);
    return await openMongoCoachMyPageRuntime(options);
  } catch { throw new Error("MONGO_COACH_MY_PAGE_RUNTIME_FAILED"); }
}
