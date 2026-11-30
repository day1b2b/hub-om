import { test } from "node:test";
import assert from "node:assert/strict";
import { RESERVATION_EXPIRY_DAYS, reservationActiveSince } from "./reservationExpiry";

test("reservationActiveSince: now - 7일을 활성 하한으로 돌려준다", () => {
  assert.equal(RESERVATION_EXPIRY_DAYS, 7);
  const now = new Date("2026-11-30T12:00:00.000Z");
  assert.equal(reservationActiveSince(now).toISOString(), "2026-11-23T12:00:00.000Z");
});

test("reservationActiveSince: 하한 이전 생성은 만료, 이후·동일은 활성", () => {
  const now = new Date("2026-11-30T00:00:00.000Z");
  const cutoff = reservationActiveSince(now);
  assert.ok(new Date("2026-11-22T23:59:59.000Z") < cutoff); // 8일 전 = 만료
  assert.ok(!(new Date("2026-11-23T00:00:00.000Z") < cutoff)); // 정확히 7일 전 = 활성(경계 포함)
  assert.ok(!(new Date("2026-11-29T00:00:00.000Z") < cutoff)); // 1일 전 = 활성
});
