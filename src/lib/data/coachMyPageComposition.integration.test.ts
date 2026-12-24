import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mock, test } from "node:test";
import { MongoClient } from "mongodb";
import { prepareMongoCoachManagerMyPageStore, COACH_MANAGER_MY_PAGE_MODELS } from "./mongoCoachManagerMyPageRepository";
import { MongoOperationStore } from "./mongoOperationStore";
import { coachFixtureRow } from "./mongoCoachFixtures";
import { encodeMongoRuntimeDocument } from "./mongoRuntimeCodec";
import { runCoachMyPageRequest } from "./coachMyPageComposition";
import { listMyActiveReservations, listMyConfirmedCourses } from "./coachMyPage";

let pgCalls = 0;
mock.module("./prisma", { namedExports: { getPrismaClient: () => { pgCalls++; throw new Error("Unexpected PostgreSQL access"); } } });

// Exercises the new wiring the PR adds on top of the already-covered Mongo repository:
// coachMyPageComposition (COACH_MY_PAGE_BACKEND gate) -> mongoCoachMyPageRuntime (locked
// scope providing the coachManagerMyPage key) -> factory override -> Mongo read. Nothing
// else runs runCoachMyPageRequest through its mongodb-shadow branch end to end.
const uri = process.env.MONGODB_COACH_MY_PAGE_COMPOSITION_TEST_URI;
test("coach my-page selector routes reads through the owned scope without PostgreSQL", { skip: !uri, timeout: 120_000 }, async () => {
  const url = new URL(uri!); assert.equal(url.protocol, "mongodb:"); assert.equal(url.hostname, "127.0.0.1"); assert.ok(url.port); assert.equal(url.username, ""); assert.equal(url.password, "");
  const names = ["DATABASE_URL", "COACH_MY_PAGE_BACKEND", "MONGODB_URI", "MONGODB_SHADOW_DATABASE", "MONGODB_SHADOW_NAMESPACE", "PII_ENCRYPTION_KEYS", "PII_ACTIVE_KEY_ID", "PII_INDEX_KEY", "PII_ALLOW_PLAINTEXT_READS"];
  const saved = new Map(names.map(name => [name, process.env[name]]));
  const databaseName = `hub_om_shadow_mypage_${randomBytes(8).toString("hex")}`, namespace = `shadow_${randomBytes(8).toString("hex")}`;
  const client = new MongoClient(uri!, { serverSelectionTimeoutMS: 5000 });
  const email = "mypage-manager@day1company.co.kr", managerName = "Synthetic my-page manager";
  let connected = false;
  try {
    delete process.env.DATABASE_URL;
    Object.assign(process.env, {
      COACH_MY_PAGE_BACKEND: "mongodb-shadow", MONGODB_URI: uri!, MONGODB_SHADOW_DATABASE: databaseName, MONGODB_SHADOW_NAMESPACE: namespace,
      PII_ENCRYPTION_KEYS: JSON.stringify({ fixture: randomBytes(32).toString("base64") }), PII_ACTIVE_KEY_ID: "fixture", PII_INDEX_KEY: randomBytes(32).toString("base64"), PII_ALLOW_PLAINTEXT_READS: "false"
    });
    await client.connect(); connected = true;
    const options = { client, databaseName, namespace, allowShadowWrites: true as const };
    await prepareMongoCoachManagerMyPageStore(options);
    const store = new MongoOperationStore(options, COACH_MANAGER_MY_PAGE_MODELS), coachId = randomUUID();
    await store.collection("Coach").insertOne(encodeMongoRuntimeDocument("Coach", coachFixtureRow("Coach", { id: coachId, name: "가상 마이페이지 코치" })));
    await store.collection("TeamUser").insertOne(encodeMongoRuntimeDocument("TeamUser", coachFixtureRow("TeamUser", { email, name: managerName })));
    await store.collection("CoachDayReservation").insertOne(encodeMongoRuntimeDocument("CoachDayReservation", coachFixtureRow("CoachDayReservation", { coachId, reservedByEmail: email, date: new Date("2099-01-01"), cancelledAt: null })));
    for (const past of [false, true]) await store.collection("CoachEngagement").insertOne(encodeMongoRuntimeDocument("CoachEngagement", coachFixtureRow("CoachEngagement", { coachId, courseName: past ? "Synthetic past" : "Synthetic future", hiredByText: managerName, startDate: new Date(past ? "2000-01-01" : "2099-01-01"), endDate: new Date(past ? "2000-01-02" : "2099-01-02") })));

    const [reservations, confirmedCourses] = await runCoachMyPageRequest(() => Promise.all([listMyActiveReservations(email), listMyConfirmedCourses(email)]));
    assert.deepEqual(reservations, [{ coachId, coachName: "가상 마이페이지 코치", date: "2099-01-01" }]);
    assert.deepEqual(new Set(confirmedCourses.map(course => course.courseName)), new Set(["Synthetic future", "Synthetic past"]));

    // The gate stays closed: an unknown selector fails closed, not silently to Postgres.
    process.env.COACH_MY_PAGE_BACKEND = "mongo";
    await assert.rejects(runCoachMyPageRequest(() => listMyActiveReservations(email)), /COACH_MY_PAGE_COMPOSITION_FAILED/);

    const raw = JSON.stringify(await Promise.all(store.models.map(model => store.collection(model).find({}).toArray())));
    for (const value of [email, managerName, "가상 마이페이지 코치"]) assert.ok(!raw.includes(value));
    assert.equal(pgCalls, 0);
  } finally {
    if (connected) await client.db(databaseName).dropDatabase();
    await client.close();
    for (const [name, value] of saved) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  }
});
