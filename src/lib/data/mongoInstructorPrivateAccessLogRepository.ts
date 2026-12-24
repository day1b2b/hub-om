import { randomUUID } from "node:crypto";
import { MongoServerError } from "mongodb";
import type { InstructorPrivateAccessLogRepository } from "./dataRepositoryContext";
import { encodeMongoRuntimeDocument } from "./mongoRuntimeCodec";
import { assertMongo, completeMongoRow, MongoOperationError, MongoOperationStore, type MongoOperationOptions } from "./mongoOperationStore";
import { assertMongoReadStoreReady, prepareMongoReadStore } from "./mongoReadStore";
import { lockMongoInstructorNote } from "./mongoInstructorNoteGuard";

// 강사 PII 열람 감사(instructor_private_access_logs). 코치 MongoRequestAuditRepository.recordAccess 미러이되
// 강사 전용 테이블/FK(InstructorNote)/전역 쓰기 가드를 쓴다. 감사는 PII 반환 전에 반드시 성공해야 한다.
export const INSTRUCTOR_PRIVATE_AUDIT_MODELS = ["InstructorNote", "InstructorPrivateAccessLog"] as const;
type Options = MongoOperationOptions & { allowShadowWrites: true };

export async function prepareMongoInstructorPrivateAccessLogStore(options: Options): Promise<void> {
  await prepareMongoReadStore(options, INSTRUCTOR_PRIVATE_AUDIT_MODELS);
}

export class MongoInstructorPrivateAccessLogRepository implements InstructorPrivateAccessLogRepository {
  private readonly store: MongoOperationStore;
  private constructor(store: MongoOperationStore) { this.store = store; }
  static async open(options: Options): Promise<MongoInstructorPrivateAccessLogRepository> {
    assertMongo(options.allowShadowWrites === true, "SHADOW_WRITE_GATE");
    const store = new MongoOperationStore(options, INSTRUCTOR_PRIVATE_AUDIT_MODELS);
    try {
      await assertMongoReadStoreReady(store);
      const hello = await store.db.command({ hello: 1 });
      assertMongo((typeof hello.setName === "string" || hello.msg === "isdbgrid") && typeof hello.logicalSessionTimeoutMinutes === "number", "TRANSACTIONS_REQUIRED");
      return new MongoInstructorPrivateAccessLogRepository(store);
    } catch (error) {
      if (error instanceof MongoOperationError) throw error;
      throw new MongoOperationError("INSTRUCTOR_PRIVATE_ACCESS_AUDIT_OPEN_FAILED");
    }
  }
  async recordAccess(instructorNoteId: string, accessedByEmail: string, context: string): Promise<void> {
    // 첫 가드 upsert가 11000으로 경합할 수 있어(일시 라벨 없음) 트랜잭션 전체를 재시작한다.
    for (let attempt = 0; attempt < 5; attempt++) {
      try { return await this.recordAccessOnce(instructorNoteId, accessedByEmail, context); }
      catch (error) { if (!(error instanceof MongoServerError && error.code === 11000 && attempt < 4)) throw error; }
    }
    throw new MongoOperationError("INSTRUCTOR_PRIVATE_ACCESS_AUDIT_FAILED");
  }
  private async recordAccessOnce(instructorNoteId: string, accessedByEmail: string, context: string): Promise<void> {
    const session = this.store.client.startSession();
    try {
      await session.withTransaction(async () => {
        // PG 외래키와 동일: 강사 노트가 있어야 감사 대상으로 유효하다.
        assertMongo(await this.store.one("InstructorNote", { _id: instructorNoteId }, session), "AUDIT_INSTRUCTOR_NOT_FOUND");
        // 동시 노트 쓰기/삭제와 충돌시켜 고아 감사행이 커밋되지 않게 한다.
        await lockMongoInstructorNote(this.store, session);
        const row = completeMongoRow("InstructorPrivateAccessLog", { id: randomUUID(), instructorNoteId, accessedByEmail, accessedAt: new Date(), context });
        await this.store.collection("InstructorPrivateAccessLog").insertOne(encodeMongoRuntimeDocument("InstructorPrivateAccessLog", row), { session });
      }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority", j: true }, readPreference: "primary", timeoutMS: 30_000 });
    } catch (error) {
      if (error instanceof MongoOperationError || (error instanceof MongoServerError && error.code === 11000)) throw error;
      throw new MongoOperationError("INSTRUCTOR_PRIVATE_ACCESS_AUDIT_FAILED");
    } finally { await session.endSession(); }
  }
}
