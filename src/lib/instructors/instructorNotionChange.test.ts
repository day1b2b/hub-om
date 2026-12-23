import assert from "node:assert/strict";
import { test } from "node:test";
import { instructorNotionChanged, nextRecruitAvoid } from "./instructorNotionChange";

function incoming(overrides: Partial<{ name: string; notionNo: unknown; notionId: unknown; recruitAvoid: boolean; notion: unknown }> = {}) {
  return {
    name: overrides.name ?? "홍길동",
    notionNo: "notionNo" in overrides ? overrides.notionNo : 12,
    note: {
      notionId: overrides.notionId,
      recruitAvoid: overrides.recruitAvoid,
      notion: "notion" in overrides ? overrides.notion : { syncedAt: "2026-12-10T00:00:00.000Z", affiliation: "데이원", baseFee: 500000 }
    }
  };
}

function target(overrides: Record<string, unknown> = {}) {
  return {
    notionNo: 12,
    instructorName: "홍길동",
    notionId: "page-1",
    recruitAvoid: false,
    notionProfile: { syncedAt: "2026-12-01T00:00:00.000Z", affiliation: "데이원", baseFee: 500000 },
    ...overrides
  };
}

test("syncedAt만 다르면 바뀐 것으로 보지 않는다 — 매일 전원이 '수정'으로 집계되던 원인", () => {
  assert.equal(instructorNotionChanged(target(), incoming()), false);
});

test("프로필 칸 순서가 달라도 바뀐 것으로 보지 않는다", () => {
  const reordered = { baseFee: 500000, affiliation: "데이원", syncedAt: "2025-01-01T00:00:00.000Z" };
  assert.equal(instructorNotionChanged(target({ notionProfile: reordered }), incoming()), false);
});

test("프로필 값이 실제로 바뀌면 잡는다", () => {
  assert.equal(instructorNotionChanged(target(), incoming({ notion: { syncedAt: "2026-12-10T00:00:00.000Z", affiliation: "데이원", baseFee: 600000 } })), true);
});

test("이름·NO·notionId 변경을 잡는다", () => {
  assert.equal(instructorNotionChanged(target(), incoming({ name: "홍길동B" })), true);
  assert.equal(instructorNotionChanged(target(), incoming({ notionNo: 13 })), true);
  assert.equal(instructorNotionChanged(target(), incoming({ notionId: "page-2" })), true);
});

test("노션에 notionId가 없으면 덮어쓰지 않으므로 비교도 하지 않는다", () => {
  assert.equal(instructorNotionChanged(target({ notionId: "page-1" }), incoming({ notionId: undefined })), false);
});

test("섭외지양은 OR이라 켜질 때만 바뀐 것으로 본다", () => {
  assert.equal(nextRecruitAvoid(target({ recruitAvoid: true }), incoming({ recruitAvoid: false })), true);
  // 허브에서 이미 켜져 있으면 노션이 꺼져 있어도 결과가 같다 = 변경 아님
  assert.equal(instructorNotionChanged(target({ recruitAvoid: true }), incoming({ recruitAvoid: false })), false);
  // 노션에서 새로 켜지면 변경
  assert.equal(instructorNotionChanged(target({ recruitAvoid: false }), incoming({ recruitAvoid: true })), true);
});

test("프로필이 양쪽 다 비어 있으면 변경 아님, 한쪽만 있으면 변경", () => {
  assert.equal(instructorNotionChanged(target({ notionProfile: null }), incoming({ notion: undefined })), false);
  assert.equal(instructorNotionChanged(target({ notionProfile: null }), incoming({ notion: { syncedAt: "x", memo: "메모" } })), true);
});

test("값이 undefined인 칸은 없는 칸과 같게 본다", () => {
  assert.equal(
    instructorNotionChanged(
      target({ notionProfile: { affiliation: "데이원", baseFee: 500000 } }),
      incoming({ notion: { syncedAt: "x", affiliation: "데이원", baseFee: 500000, memo: undefined } })
    ),
    false
  );
});
