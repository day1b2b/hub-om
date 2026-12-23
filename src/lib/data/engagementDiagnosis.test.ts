import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnoseAxis } from "./engagementDiagnosis";

const DAY = new Date("2026-12-07T00:00:00.000Z");

function session(overrides: Partial<{ operationSessionId: string; operationId: string | null; text: string | null; existing: Array<{ coachId: string; status: string }> }> = {}) {
  return {
    operationSessionId: overrides.operationSessionId ?? "row-1",
    operationId: overrides.operationId ?? "manual-1",
    courseName: "팀장 AI/AX 교육",
    startDate: DAY,
    endDate: DAY,
    text: overrides.text ?? null,
    existing: overrides.existing ?? []
  };
}

// 명부: 김시은·임종현은 유일, 홍길동은 둘(동명이인)
const helpers = {
  parseNames: (text: string | null) => String(text ?? "").split(",").map(part => part.trim()).filter(Boolean),
  resolve: (name: string) => ({ "김시은": "c-sieun", "임종현": "c-jong" } as Record<string, string>)[name],
  isHomonym: (name: string) => name === "홍길동",
  nameOf: (id: string) => ({ "c-sieun": "김시은", "c-jong": "임종현" } as Record<string, string>)[id] ?? id
};

const idOf = (row: { coachId: string }) => row.coachId;

test("칸에 있는데 투입이 없으면 unlinked로 잡고, 이미 연결된 사람은 안 잡는다", () => {
  const result = diagnoseAxis(
    [session({ text: "김시은, 임종현", existing: [{ coachId: "c-sieun", status: "SCHEDULED" }] })],
    idOf,
    helpers
  );
  assert.equal(result.rows.length, 1);
  assert.deepEqual(result.rows[0].gaps, [{ name: "임종현", reason: "unlinked" }]);
  assert.deepEqual(result.rows[0].linkedNames, ["김시은"]);
  assert.equal(result.counts.unlinked, 1);
  assert.equal(result.namedSessions, 1);
});

test("취소된 투입은 연결로 치지 않는다", () => {
  const result = diagnoseAxis(
    [session({ text: "김시은", existing: [{ coachId: "c-sieun", status: "CANCELLED" }] })],
    idOf,
    helpers
  );
  assert.deepEqual(result.rows[0].gaps, [{ name: "김시은", reason: "unlinked" }]);
  assert.deepEqual(result.rows[0].linkedNames, []);
});

test("동명이인과 명단 밖 이름은 사유를 갈라 센다", () => {
  const result = diagnoseAxis([session({ text: "홍길동, 없는사람" })], idOf, helpers);
  assert.deepEqual(result.rows[0].gaps, [
    { name: "홍길동", reason: "homonym" },
    { name: "없는사람", reason: "unknown" }
  ]);
  assert.equal(result.counts.homonym, 1);
  assert.equal(result.counts.unknown, 1);
  assert.equal(result.counts.unlinked, 0);
});

test("빈 칸은 어긋남이 아니고, 전부 연결된 회차는 목록에 안 올라온다", () => {
  const result = diagnoseAxis(
    [
      session({ operationSessionId: "row-empty", text: null }),
      session({ operationSessionId: "row-ok", text: "김시은", existing: [{ coachId: "c-sieun", status: "SCHEDULED" }] })
    ],
    idOf,
    helpers
  );
  assert.equal(result.checkedSessions, 2);
  assert.equal(result.namedSessions, 1);
  assert.deepEqual(result.rows, []);
});

test("같은 이름이 두 번 적혀 있어도 한 번만 센다", () => {
  const result = diagnoseAxis([session({ text: "임종현, 임종현" })], idOf, helpers);
  assert.deepEqual(result.rows[0].gaps, [{ name: "임종현", reason: "unlinked" }]);
  assert.equal(result.counts.unlinked, 1);
});

test("어긋난 회차는 최근 일정이 먼저 온다", () => {
  const older = { ...session({ operationSessionId: "old", text: "임종현" }), startDate: new Date("2026-01-05T00:00:00.000Z") };
  const newer = session({ operationSessionId: "new", text: "임종현" });
  const result = diagnoseAxis([older, newer], idOf, helpers);
  assert.deepEqual(result.rows.map(row => row.operationSessionId), ["new", "old"]);
});

test("미정 표기는 명단 밖 이름이 아니라 pending으로 세고, 목록에는 올리지 않는다", () => {
  const result = diagnoseAxis(
    [
      session({ operationSessionId: "row-pending", text: "예정" }),
      session({ operationSessionId: "row-dash", text: "-" }),
      session({ operationSessionId: "row-none", text: "없음" })
    ],
    idOf,
    helpers
  );
  assert.equal(result.counts.pending, 3);
  assert.equal(result.counts.unknown, 0);
  assert.deepEqual(result.rows, []);
});

test("미정 표기와 진짜 이름이 같이 적혀 있으면 회차는 목록에 올라오고 미정도 표시된다", () => {
  const result = diagnoseAxis([session({ text: "예정, 임종현" })], idOf, helpers);
  assert.equal(result.rows.length, 1);
  assert.deepEqual(result.rows[0].gaps, [
    { name: "예정", reason: "pending" },
    { name: "임종현", reason: "unlinked" }
  ]);
  assert.equal(result.counts.pending, 1);
  assert.equal(result.counts.unlinked, 1);
});

test("미정 표기 판정은 기호·대소문자 변형도 걸러낸다", () => {
  for (const text of ["미정", "( 예정 )", "TBD", "x", "N/A", "~"]) {
    const result = diagnoseAxis([session({ text })], idOf, helpers);
    assert.equal(result.counts.pending, 1, `pending이 아님: ${text}`);
    assert.equal(result.counts.unknown, 0, `unknown으로 샘: ${text}`);
  }
});
