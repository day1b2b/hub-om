import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mock, test } from "node:test";
import { MongoClient } from "mongodb";
import { MONGO_INSTRUCTOR_ACCESS_RUNTIME_MODELS, prepareMongoInstructorAccessRuntime } from "./mongoInstructorAccessRuntime";
import { MongoOperationStore, completeMongoRow } from "./mongoOperationStore";
import { encodeMongoRuntimeDocument } from "./mongoRuntimeCodec";

// 라이브 Mongo override가 켜지면 강사 PII 열람(연락처/이메일 + 소속 스냅샷)이 Postgres를 전혀 건드리지 않고
// 라이브 Mongo만 읽고, 감사행을 남기며, 평문이 Mongo 문서에 새지 않음을 검증한다. 전용 URI 없으면 skip.
mock.module("./prisma", { namedExports: { getPrismaClient: () => { throw new Error("INSTRUCTOR_ACCESS_PG_TRIPWIRE"); } } });
const { revealPiiField } = await import("./piiReveal");
const { runInstructorAccessRequest } = await import("./instructorAccessComposition");

const uri = process.env.MONGODB_INSTRUCTOR_ACCESS_COMPOSITION_TEST_URI;
const accessedBy = "instructor-access-admin@day1company.co.kr";

test("instructor PII reveal uses one selected Mongo scope", { skip: !uri, timeout: 120_000 }, async () => {
  const target = new URL(uri!); assert.equal(target.hostname, "127.0.0.1"); assert.ok(target.port);
  const client = new MongoClient(uri!, { serverSelectionTimeoutMS: 5000 });
  const databaseName = `hub_om_shadow_ia_${randomBytes(8).toString("hex")}`, namespace = `shadow_${randomBytes(8).toString("hex")}`;
  const names = ["DATABASE_URL", "INSTRUCTOR_ACCESS_BACKEND", "MONGODB_URI", "MONGODB_SHADOW_DATABASE", "MONGODB_SHADOW_NAMESPACE", "PII_ENCRYPTION_KEYS", "PII_ACTIVE_KEY_ID", "PII_INDEX_KEY", "PII_ALLOW_PLAINTEXT_READS"];
  const saved = new Map(names.map(name => [name, process.env[name]]));
  let connected = false;
  try {
    delete process.env.DATABASE_URL;
    Object.assign(process.env, {
      INSTRUCTOR_ACCESS_BACKEND: "mongodb-shadow", MONGODB_URI: uri!, MONGODB_SHADOW_DATABASE: databaseName, MONGODB_SHADOW_NAMESPACE: namespace,
      PII_ENCRYPTION_KEYS: JSON.stringify({ fixture: randomBytes(32).toString("base64") }), PII_ACTIVE_KEY_ID: "fixture", PII_INDEX_KEY: randomBytes(32).toString("base64"),
      PII_ALLOW_PLAINTEXT_READS: "false"
    });
    await client.connect(); connected = true;
    const options = { client, databaseName, namespace, allowShadowWrites: true as const };
    await prepareMongoInstructorAccessRuntime(options);
    const store = new MongoOperationStore(options, MONGO_INSTRUCTOR_ACCESS_RUNTIME_MODELS);
    const now = new Date(), noteId = randomUUID();
    const note = completeMongoRow("InstructorNote", { id: noteId, instructorName: "합성 강사", recruitAvoid: false, notionNo: null, notionId: null, displayName: null, partnerId: null, notes: null, notionProfile: { affiliation: "합성 소속" }, notionSyncedAt: now, createdAt: now, updatedAt: now });
    const profile = completeMongoRow("InstructorPrivateProfile", { instructorNoteId: noteId, contact: "010-1234-5678", contact2: null, email: "instructor-private@example.invalid", email2: null, birthDate: null, createdAt: now, updatedAt: now });
    await store.collection("InstructorNote").insertOne(encodeMongoRuntimeDocument("InstructorNote", note));
    await store.collection("InstructorPrivateProfile").insertOne(encodeMongoRuntimeDocument("InstructorPrivateProfile", profile));

    const revealedEmail = await runInstructorAccessRequest(() => revealPiiField("instructor", noteId, "email", accessedBy));
    assert.equal(revealedEmail, "instructor-private@example.invalid");
    // 소속은 암호화 저장이 아니라 노션 스냅샷. instructorNote를 런타임에 번들했으므로 스코프 안에서도 읽힌다.
    const revealedAffiliation = await runInstructorAccessRequest(() => revealPiiField("instructor", noteId, "affiliation", accessedBy));
    assert.equal(revealedAffiliation, "합성 소속");

    assert.equal(await store.collection("InstructorPrivateAccessLog").countDocuments(), 2);

    const raw = JSON.stringify(await Promise.all(MONGO_INSTRUCTOR_ACCESS_RUNTIME_MODELS.map(model => store.collection(model).find({}).toArray())));
    for (const value of [accessedBy, "instructor-private@example.invalid", "010-1234-5678"]) assert.equal(raw.includes(value), false);

    // 잘못된 네임스페이스 → 컴포지션 실패, 추가 감사행 없음(열람 전에 fail-closed).
    process.env.MONGODB_SHADOW_NAMESPACE = `shadow_missing_${randomBytes(6).toString("hex")}`;
    await assert.rejects(runInstructorAccessRequest(() => revealPiiField("instructor", noteId, "email", accessedBy)), /INSTRUCTOR_ACCESS_COMPOSITION_FAILED/);
    assert.equal(await store.collection("InstructorPrivateAccessLog").countDocuments(), 2);
  } finally {
    try { if (connected) await client.db(databaseName).dropDatabase(); }
    finally { try { await client.close(); } finally { for (const name of names) { const value = saved.get(name); if (value === undefined) delete process.env[name]; else process.env[name] = value; } } }
  }
});
