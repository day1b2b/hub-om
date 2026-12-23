// SessionCoachSyncRepository의 라이브(Mongo-shadow) 구현.
// 읽기(readInputs)는 스냅샷 읽기 트랜잭션, 쓰기(withWriter)는 코치 카탈로그 락을 잡은 쓰기 트랜잭션에서만.
// 쓰기는 반드시 writeRow(=completeMongoRow→encodeMongoRuntimeDocument 암호화/PII색인 + audit로 ActivityChange)를
// 거쳐야 Postgres의 withPrivacyDatabase(암호화)·withActivityDatabase(활동기록)와 동작이 같아진다. raw updateOne 금지.
// 락은 Postgres 구현(prismaSessionCoachSyncRepository)과 동일하게 '카탈로그 락'만 잡는다(시트 동기화의 per-coach 락은
// SessionCoachWriter 계약에 없고 Postgres도 안 쓰므로 복제하지 않는다).
import { randomUUID } from "node:crypto";
import { MongoServerError, type ClientSession } from "mongodb";
import { activityContext } from "../activity/context";
import {
  assertMongo,
  completeMongoRow,
  MongoOperationError,
  MongoOperationStore,
  type MongoOperationOptions,
  type MongoRow
} from "./mongoOperationStore";
import { encodeMongoRuntimeDocument } from "./mongoRuntimeCodec";
import { assertMongoReadStoreReady, prepareMongoReadStore } from "./mongoReadStore";
import { operationAuditRow } from "./mongoOperationAudit";
import { assertMongoCoachCatalogGuardReady, lockMongoCoachCatalog, prepareMongoCoachCatalogGuard } from "./mongoCoachCatalogGuard";
import type { SessionCoachSyncInputs, SessionCoachSyncRepository } from "./sessionCoachSyncRepository";
import type { ExistingSessionEngagement } from "../coaches/sessionCoachSync";
import type { SessionCoachWriter, SyncSessionInput } from "../coaches/sessionCoachSyncWorkflow";
import { applySessionCoachesByIds, type ApplySessionCoachesResult } from "../coaches/sessionCoachSyncWorkflow";

// 읽기: Course(과정명 조인)·OperationSession·Coach·CoachEngagement. 쓰기: CoachEngagement·CoachEngagementSchedule·ActivityChange(감사).
export const SESSION_COACH_SYNC_MODELS = ["Course", "OperationSession", "Coach", "CoachEngagement", "CoachEngagementSchedule", "CoachDayReservation", "ActivityChange"] as const;
type Options = MongoOperationOptions & { allowShadowWrites: true };
const TXN_TIMEOUT_MS = 60_000; // Postgres TXN_TIMEOUT_MS와 맞춤. 청크(50)당 트랜잭션 1개.
const READ_TIMEOUT_MS = 30_000;

/** 명시적 준비(open-only CLI는 쓰지 않음). 네임스페이스가 없을 때만 런타임이 호출한다. */
export async function prepareMongoSessionCoachSyncStore(options: Options): Promise<void> {
  await prepareMongoReadStore(options, SESSION_COACH_SYNC_MODELS);
  await prepareMongoCoachCatalogGuard(new MongoOperationStore(options, SESSION_COACH_SYNC_MODELS), options.allowShadowWrites);
}

export class MongoSessionCoachSyncRepository implements SessionCoachSyncRepository {
  private readonly store: MongoOperationStore;
  private constructor(store: MongoOperationStore) { this.store = store; }

  static async open(options: Options): Promise<MongoSessionCoachSyncRepository> {
    try {
      assertMongo(options.allowShadowWrites === true, "SHADOW_WRITE_GATE");
      const store = new MongoOperationStore(options, SESSION_COACH_SYNC_MODELS);
      const hello = await store.db.command({ hello: 1 });
      assertMongo((hello.setName || hello.msg === "isdbgrid") && hello.logicalSessionTimeoutMinutes != null, "TRANSACTIONS_REQUIRED");
      await assertMongoReadStoreReady(store);
      await assertMongoCoachCatalogGuardReady(store);
      return new MongoSessionCoachSyncRepository(store);
    } catch (error) {
      if (error instanceof MongoOperationError) throw error;
      throw new MongoOperationError("SESSION_COACH_SYNC_OPEN_FAILED");
    }
  }

  private async audit(model: string, before: MongoRow | null, after: MongoRow | null, session: ClientSession) {
    const row = operationAuditRow(model, before, after);
    if (row) await this.store.collection("ActivityChange").insertOne(encodeMongoRuntimeDocument("ActivityChange", row), { session });
  }

  /** 모든 비즈니스 쓰기는 이 경로로만: 암호화/PII색인(encode) + 감사(audit). before가 있으면 full-row replace. */
  private async writeRow(model: string, fields: MongoRow, before: MongoRow | null, session: ClientSession): Promise<MongoRow> {
    const row = completeMongoRow(model, fields), document = encodeMongoRuntimeDocument(model, row);
    if (before) {
      const result = await this.store.collection(model).replaceOne({ _id: document._id }, document, { session });
      assertMongo(result.matchedCount === 1, "SESSION_COACH_SYNC_ROW_DISAPPEARED");
    } else {
      await this.store.collection(model).insertOne(document, { session });
    }
    await this.audit(model, before, row, session);
    return row;
  }

  private writer(session: ClientSession): SessionCoachWriter {
    const store = this.store;
    // 복호화된 full 논리행을 before로 읽어 와야 full-row replace가 평가·기존필드를 보존한다.
    const previous = async (model: string, id: string): Promise<MongoRow> => {
      const row = await store.one(model, { _id: id }, session);
      assertMongo(row, "SESSION_COACH_SYNC_ROW_DISAPPEARED");
      return row;
    };
    const remove = async (model: string, row: MongoRow) => {
      await store.collection(model).deleteOne({ _id: row.id as string }, { session });
      await this.audit(model, row, null, session);
    };
    return {
      createEngagement: async (input) => {
        const id = randomUUID();
        await this.writeRow("CoachEngagement", { id, ...input, createdAt: new Date() }, null, session);
        return { id };
      },
      replaceSchedules: async (engagementId, rows) => {
        // Postgres의 deleteMany+createMany를 감사 보존을 위해 per-row 삭제+생성으로 미러.
        for (const row of await store.scan("CoachEngagementSchedule", { engagementId }, session)) await remove("CoachEngagementSchedule", row);
        for (const row of rows) await this.writeRow("CoachEngagementSchedule", { id: randomUUID(), ...row }, null, session);
        // 운영현황 투입이 확정되면 같은 코치·날짜의 '예약(선점)'은 더 필요 없어 취소하고, 어느 확정으로
        // 이어졌는지 confirmedEngagementId에 남긴다(Prisma cancelReservationsForConfirmedSchedules 미러).
        const datesByCoach = new Map<string, Date[]>();
        for (const row of rows) { const list = datesByCoach.get(row.coachId) ?? []; list.push(row.date); datesByCoach.set(row.coachId, list); }
        const now = new Date();
        for (const [coachId, dates] of datesByCoach) {
          for (const reservation of await store.scan("CoachDayReservation", { coachId, date: { $in: dates }, cancelledAt: null }, session)) {
            await this.writeRow("CoachDayReservation", { ...reservation, cancelledAt: now, confirmedEngagementId: engagementId }, reservation, session);
          }
        }
      },
      convertToManual: async (ids) => {
        for (const id of ids) { const row = await previous("CoachEngagement", id); await this.writeRow("CoachEngagement", { ...row, source: "MANUAL" }, row, session); }
      },
      reactivateEngagements: async (ids, status) => {
        for (const id of ids) { const row = await previous("CoachEngagement", id); await this.writeRow("CoachEngagement", { ...row, status, source: "MANUAL" }, row, session); }
      },
      cancelEngagements: async (ids) => {
        for (const id of ids) { const row = await previous("CoachEngagement", id); await this.writeRow("CoachEngagement", { ...row, status: "CANCELLED" }, row, session); }
      }
    };
  }

  async readInputs(): Promise<SessionCoachSyncInputs> {
    return this.transaction(async (session) => {
      // Node 드라이버는 한 트랜잭션 내 병렬 작업을 지원하지 않으므로 순차 scan.
      const operations = await this.store.scan("OperationSession", { deletedAt: null }, session);
      const courses = await this.store.scan("Course", {}, session);
      const engagements = await this.store.scan("CoachEngagement", { operationSessionId: { $ne: null } }, session);
      const coaches = await this.store.scan("Coach", { deletedAt: null }, session);

      // Prisma의 course relation은 Mongo에 없으므로 courseRecordId→Course.id 수동 조인으로 과정명을 푼다.
      const courseById = new Map(courses.map((row) => [row.id as string, row]));
      const sessions: SyncSessionInput[] = operations.map((row) => ({
        operationSessionId: row.id as string,
        operationId: row.operationId as string | null,
        courseName: (courseById.get(row.courseRecordId as string)?.name as string) ?? "",
        coachText: row.coachText as string | null,
        startDate: row.startDate as Date,
        endDate: row.endDate as Date,
        scheduleDates: (row.educationDates as Date[]) ?? [],
        startTime: null, // 회차 timeText 파싱은 신뢰도가 낮아 기본값(09:00~18:00)을 쓴다.
        endTime: null
      }));

      const existingBySession = new Map<string, ExistingSessionEngagement[]>();
      for (const row of engagements) {
        const sid = row.operationSessionId as string | null;
        if (!sid) continue;
        const list = existingBySession.get(sid) ?? [];
        list.push({ id: row.id as string, coachId: row.coachId as string, source: row.source as "SHEET" | "MANUAL", status: row.status as string });
        existingBySession.set(sid, list);
      }

      const coachesOut = coaches.map((row) => ({ id: row.id as string, name: row.name as string }));
      return { sessions, existingBySession, coaches: coachesOut };
    }, READ_TIMEOUT_MS);
  }

  async withWriter<T>(run: (writer: SessionCoachWriter) => Promise<T>): Promise<T> {
    // 생성/전환/취소가 ActivityChange 감사행을 쓰므로 activity 컨텍스트가 필수(Mongo 런타임이 합성 액터로 세운다).
    assertMongo(activityContext.getStore(), "ACTIVITY_CONTEXT_REQUIRED");
    return this.transaction(async (session) => {
      await lockMongoCoachCatalog(this.store, session); // 시트 동기화와 직렬화(카탈로그 락 하나만, Postgres와 동일).
      return run(this.writer(session));
    }, TXN_TIMEOUT_MS);
  }

  // operationId는 URL/라우트가 쓰는 업무키(OperationSession.operationId, 예: manual-…)다.
  // 투입의 앵커는 백필(readInputs)과 같은 OperationSession.id여야 sourceEngagementId가 수렴하므로,
  // 업무키로 회차를 찾은 뒤 그 행의 id로 바꿔서 읽기·쓰기에 쓴다.
  async setSessionCoaches(operationId: string, coachIds: ReadonlyArray<string>, today: Date): Promise<ApplySessionCoachesResult> {
    assertMongo(activityContext.getStore(), "ACTIVITY_CONTEXT_REQUIRED");
    return this.transaction(async (session) => {
      await lockMongoCoachCatalog(this.store, session);
      // 읽기+적용을 한 트랜잭션에서: 그 회차·기존 투입을 읽어 선택 집합으로 맞춘다.
      const operation = await this.store.one("OperationSession", { operationId, deletedAt: null }, session);
      assertMongo(operation, "SESSION_COACH_SYNC_SESSION_MISSING");
      const operationSessionId = operation.id as string;
      const course = operation.courseRecordId ? await this.store.one("Course", { _id: operation.courseRecordId as string }, session) : null;
      const engagementRows = await this.store.scan("CoachEngagement", { operationSessionId }, session);
      const existing: ExistingSessionEngagement[] = engagementRows.map((row) => ({
        id: row.id as string,
        coachId: row.coachId as string,
        source: row.source as "SHEET" | "MANUAL",
        status: row.status as string
      }));
      return applySessionCoachesByIds(
        {
          operationSessionId,
          courseName: (course?.name as string) ?? "",
          coachIds,
          startDate: operation.startDate as Date,
          endDate: operation.endDate as Date,
          scheduleDates: (operation.educationDates as Date[]) ?? [],
          startTime: null,
          endTime: null
        },
        existing,
        this.writer(session),
        today
      );
    }, TXN_TIMEOUT_MS);
  }

  private async transaction<T>(work: (session: ClientSession) => Promise<T>, timeoutMs: number): Promise<T> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const session = this.store.client.startSession();
      try {
        return await session.withTransaction(() => work(session), {
          readConcern: { level: "snapshot" }, writeConcern: { w: "majority", j: true }, readPreference: "primary", timeoutMS: timeoutMs
        });
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000 && attempt < 4) continue;
        if (error instanceof MongoOperationError) throw error;
        throw new MongoOperationError("SESSION_COACH_SYNC_TRANSACTION_FAILED");
      } finally { await session.endSession(); }
    }
    throw new MongoOperationError("SESSION_COACH_SYNC_RETRY_LIMIT");
  }
}
