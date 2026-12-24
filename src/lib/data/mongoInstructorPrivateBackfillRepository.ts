import { MongoServerError } from "mongodb";
import type { InstructorPrivateMongoWriter, InstructorPrivateSourceRow } from "./instructorPrivateMongoBackfill";
import { assertMongo, completeMongoRow, MongoOperationError, MongoOperationStore, type MongoOperationOptions } from "./mongoOperationStore";
import { encodeMongoRuntimeDocument } from "./mongoRuntimeCodec";
import { assertMongoReadStoreReady, prepareMongoReadStore } from "./mongoReadStore";

const DRY_RUN_MODELS = ["InstructorNote"] as const;
const APPLY_MODELS = ["InstructorNote", "InstructorPrivateProfile"] as const;
type Options = MongoOperationOptions & { allowShadowWrites: true };
const TIMEOUT_MS = 300_000;

/**
 * apply 전용 준비. 아직 없을 수 있는 InstructorPrivateProfile 컬렉션+validator+인덱스만 만든다.
 * InstructorNote는 모델 집합에 넣지 않으므로 기존 라이브 컬렉션/가드를 건드리지 않는다.
 */
export async function prepareMongoInstructorPrivateBackfillStore(options: Options): Promise<void> {
  try {
    await prepareMongoReadStore(options, ["InstructorPrivateProfile"]);
  } catch (error) {
    if (error instanceof MongoOperationError) throw error;
    throw new MongoOperationError("INSTRUCTOR_PRIVATE_BACKFILL_PREPARE_FAILED");
  }
}

/**
 * 명시적 maintenance 전용 shadow 어댑터. dry-run은 InstructorNote만 열어 컬렉션을 만들거나
 * 쓰지 않는다. apply는 사전 prepare로 만들어진 두 컬렉션을 열고 하나의 트랜잭션으로 upsert한다.
 */
export class MongoInstructorPrivateBackfillRepository implements InstructorPrivateMongoWriter {
  private readonly store: MongoOperationStore;
  private readonly canWrite: boolean;
  private constructor(store: MongoOperationStore, canWrite: boolean) {
    this.store = store;
    this.canWrite = canWrite;
  }

  static openForDryRun(options: Options): Promise<MongoInstructorPrivateBackfillRepository> {
    return MongoInstructorPrivateBackfillRepository.open(options, DRY_RUN_MODELS, false);
  }

  static openForApply(options: Options): Promise<MongoInstructorPrivateBackfillRepository> {
    return MongoInstructorPrivateBackfillRepository.open(options, APPLY_MODELS, true);
  }

  private static async open(options: Options, models: readonly string[], canWrite: boolean): Promise<MongoInstructorPrivateBackfillRepository> {
    try {
      assertMongo(options.allowShadowWrites === true, "SHADOW_WRITE_GATE");
      const store = new MongoOperationStore(options, models);
      const hello = await store.db.command({ hello: 1 });
      assertMongo(typeof hello.setName === "string" && typeof hello.logicalSessionTimeoutMinutes === "number", "REPLICA_SET_REQUIRED");
      await assertMongoReadStoreReady(store);
      return new MongoInstructorPrivateBackfillRepository(store, canWrite);
    } catch (error) {
      if (error instanceof MongoOperationError) throw error;
      throw new MongoOperationError("INSTRUCTOR_PRIVATE_BACKFILL_OPEN_FAILED");
    }
  }

  async presentNoteIds(ids: string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const found = await this.store.collection("InstructorNote")
      .find({ _id: { $in: ids } }, { projection: { _id: 1 }, collation: { locale: "simple" }, maxTimeMS: 60_000 })
      .toArray();
    return new Set(found.map(document => document._id as unknown as string));
  }

  async existingProfileIds(ids: string[]): Promise<Set<string>> {
    if (!this.canWrite || !ids.length) return new Set();
    const found = await this.store.collection("InstructorPrivateProfile")
      .find({ _id: { $in: ids } }, { projection: { _id: 1 }, collation: { locale: "simple" }, maxTimeMS: 60_000 })
      .toArray();
    return new Set(found.map(document => document._id as unknown as string));
  }

  async write(rows: InstructorPrivateSourceRow[]): Promise<number> {
    assertMongo(this.canWrite, "INSTRUCTOR_PRIVATE_BACKFILL_READ_ONLY");
    for (let attempt = 0; attempt < 5; attempt++) {
      const session = this.store.client.startSession();
      try {
        return await session.withTransaction(async () => {
          let written = 0;
          for (const row of rows) {
            const existing = await this.store.one("InstructorPrivateProfile", { _id: row.instructorNoteId }, session);
            const now = new Date();
            const complete = completeMongoRow("InstructorPrivateProfile", {
              instructorNoteId: row.instructorNoteId,
              contact: row.contact,
              contact2: row.contact2,
              email: row.email,
              email2: row.email2,
              birthDate: row.birthDate ? new Date(`${row.birthDate}T00:00:00.000Z`) : null,
              createdAt: (existing?.createdAt as Date | undefined) ?? now,
              updatedAt: now,
            });
            const document = encodeMongoRuntimeDocument("InstructorPrivateProfile", complete);
            if (existing) {
              const result = await this.store.collection("InstructorPrivateProfile").replaceOne({ _id: document._id }, document, { session });
              assertMongo(result.matchedCount === 1, "INSTRUCTOR_PRIVATE_BACKFILL_ROW_DISAPPEARED");
            } else {
              await this.store.collection("InstructorPrivateProfile").insertOne(document, { session });
            }
            written++;
          }
          return written;
        }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority", j: true }, readPreference: "primary", timeoutMS: TIMEOUT_MS });
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000 && attempt < 4) continue;
        if (error instanceof MongoOperationError) throw error;
        throw new MongoOperationError("INSTRUCTOR_PRIVATE_BACKFILL_FAILED");
      } finally {
        await session.endSession();
      }
    }
    throw new MongoOperationError("INSTRUCTOR_PRIVATE_BACKFILL_RETRY_LIMIT");
  }
}
