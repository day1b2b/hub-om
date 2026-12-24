import type { InstructorPrivateProfile } from "@prisma/client";
import type { InstructorPrivateProfileView, InstructorPrivateRepository } from "./instructorPrivateRepository";
import { MongoOperationError, MongoOperationStore, type MongoOperationOptions } from "./mongoOperationStore";
import { assertMongoReadStoreReady } from "./mongoReadStore";

// 강사 PII(연락처·이메일·생년월일) 읽기 전용 Mongo 구현. 코치 MongoCoachPrivateRepository 미러.
// 권한/감사는 호출부(piiReveal) 책임. 암호화 컬럼은 store 코덱이 투명 복호화한다. 팩토리 미연동(런타임 override로만 주입).
export const INSTRUCTOR_PRIVATE_READ_MODELS = ["InstructorPrivateProfile"] as const;

async function instructorPrivateRead<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); }
  catch (error) { if (error instanceof MongoOperationError) throw error; throw new MongoOperationError("INSTRUCTOR_PRIVATE_READ_FAILED"); }
}

export class MongoInstructorPrivateRepository implements InstructorPrivateRepository {
  private readonly store: MongoOperationStore;
  private constructor(store: MongoOperationStore) { this.store = store; }
  static async open(options: MongoOperationOptions) {
    return instructorPrivateRead(async () => {
      const store = new MongoOperationStore(options, INSTRUCTOR_PRIVATE_READ_MODELS);
      await assertMongoReadStoreReady(store);
      return new MongoInstructorPrivateRepository(store);
    });
  }
  async getPrivateProfile(instructorNoteId: string): Promise<InstructorPrivateProfileView | null> {
    return instructorPrivateRead(async () => {
      const row = await this.store.one("InstructorPrivateProfile", { _id: instructorNoteId }) as unknown as InstructorPrivateProfile | null;
      return row ? {
        instructorNoteId: row.instructorNoteId,
        contact: row.contact,
        contact2: row.contact2,
        email: row.email,
        email2: row.email2,
        // PrismaInstructorPrivateRepository.toDateString와 같은 포맷(YYYY-MM-DD)으로 맞춘다.
        birthDate: row.birthDate ? row.birthDate.toISOString().slice(0, 10) : null
      } : null;
    });
  }
}
