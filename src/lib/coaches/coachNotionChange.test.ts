import assert from "node:assert/strict";
import { test } from "node:test";
import { coachNotionChanged } from "./coachNotionSyncWorkflow";
import type { NotionCoachRecord } from "./notionCoachMap";
import type { NotionSyncCoach } from "../data/coachNotionSyncRepository";

const BIRTH = new Date("1995-03-04T00:00:00.000Z");

function record(overrides: Partial<NotionCoachRecord> = {}): NotionCoachRecord {
  return {
    name: "김시은",
    employeeNo: "A100",
    notionNo: 7,
    notionPageId: "page-7",
    phone: "010-0000-0000",
    email: "a@b.com",
    birthDate: BIRTH,
    affiliation: "데이원",
    workType: "실습코치",
    fields: ["AI"],
    curriculums: ["GWS"],
    portfolioUrl: "https://example.invalid/p",
    selfNote: "메모",
    availabilityDetail: "주중",
    ...overrides
  };
}

function coach(overrides: Partial<NotionSyncCoach> = {}): NotionSyncCoach {
  return {
    id: "coach-1",
    name: "김시은",
    normalizedName: "김시은",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    employeeNo: "A100",
    notionNo: 7,
    notionPageId: "page-7",
    workType: "실습코치",
    portfolioUrl: "https://example.invalid/p",
    selfNote: "메모",
    availabilityDetail: "주중",
    privateProfile: { employeeId: "A100", phone: "010-0000-0000", email: "a@b.com", birthDate: BIRTH, affiliation: "데이원" },
    fields: ["AI"],
    curriculums: ["GWS"],
    ...overrides
  };
}

test("노션과 허브가 같으면 바뀐 것으로 보지 않는다 — 매일 전원이 '수정'으로 집계되던 원인", () => {
  assert.equal(coachNotionChanged(coach(), record(), false), false);
});

test("공개 칸이 바뀌면 잡는다", () => {
  assert.equal(coachNotionChanged(coach(), record({ workType: "운영조교" }), false), true);
  assert.equal(coachNotionChanged(coach(), record({ selfNote: "다른 메모" }), false), true);
  assert.equal(coachNotionChanged(coach(), record({ notionPageId: "page-9" }), false), true);
});

test("노션 쪽이 비어 있으면 덮어쓰지 않으므로 변경이 아니다", () => {
  assert.equal(coachNotionChanged(coach(), record({ workType: null, selfNote: null, portfolioUrl: null }), false), false);
});

test("개인정보가 바뀌면 잡고, 같으면 안 잡는다", () => {
  assert.equal(coachNotionChanged(coach(), record({ phone: "010-1111-1111" }), false), true);
  assert.equal(coachNotionChanged(coach(), record({ email: "c@d.com" }), false), true);
  assert.equal(coachNotionChanged(coach(), record({ birthDate: new Date("1990-01-01T00:00:00.000Z") }), false), true);
  // 같은 시각이면 Date 객체가 달라도 변경 아님
  assert.equal(coachNotionChanged(coach(), record({ birthDate: new Date(BIRTH.getTime()) }), false), false);
});

test("개인정보 행이 아예 없으면 만들어야 하므로 변경으로 본다", () => {
  assert.equal(coachNotionChanged(coach({ privateProfile: null }), record(), false), true);
});

test("태그가 바뀌면 잡는다", () => {
  assert.equal(coachNotionChanged(coach(), record({ fields: ["AI", "데이터"] }), false), true);
  assert.equal(coachNotionChanged(coach(), record({ curriculums: ["Gemini"] }), false), true);
});

test("노션 태그가 비면 replaceTags를 안 부르므로 변경이 아니다", () => {
  assert.equal(coachNotionChanged(coach(), record({ fields: [], curriculums: [] }), false), false);
});

test("중복 행 합치기(duplicate)는 빈 칸만 채우므로, 이미 값이 있으면 변경이 아니다", () => {
  // 허브에 값이 있고 노션 값이 달라도 duplicate 경로는 덮지 않는다
  assert.equal(coachNotionChanged(coach(), record({ workType: "운영조교", selfNote: "다른 메모" }), true), false);
  // 허브가 비어 있으면 채우므로 변경
  assert.equal(coachNotionChanged(coach({ workType: null }), record({ workType: "운영조교" }), true), true);
});

test("duplicate 경로는 기존 태그가 있으면 건드리지 않는다", () => {
  assert.equal(coachNotionChanged(coach(), record({ fields: ["완전히", "다른"] }), true), false);
  assert.equal(coachNotionChanged(coach({ fields: [] }), record({ fields: ["AI"] }), true), true);
});
