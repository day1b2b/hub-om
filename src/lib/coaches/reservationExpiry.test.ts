import { test } from "node:test";
import assert from "node:assert/strict";
import { RESERVATION_EXPIRY_BUSINESS_DAYS, reservationActiveSince } from "./reservationExpiry";

// iso에 +09:00 오프셋을 명시한 KST 시각을 UTC Date로.
const at = (iso: string) => new Date(iso);

test("상수: 만료 기준은 3영업일", () => {
  assert.equal(RESERVATION_EXPIRY_BUSINESS_DAYS, 3);
});

test("금요일 생성 → 수요일 만료(주말 건너뜀, 공휴일 없음)", () => {
  // 2026-12 둘째 주: 금4·토5·일6·월7·화8·수9 (이 구간 공휴일 없음)
  const createdFri = at("2026-12-04T09:00:00+09:00");

  // 화요일엔 아직 활성 — 하한 = 금4 00:00 KST (월7·화8 2영업일만 경과)
  const onTue = reservationActiveSince(at("2026-12-08T10:00:00+09:00"));
  assert.equal(onTue.toISOString(), "2026-12-03T15:00:00.000Z"); // 금4 00:00 KST
  assert.ok(!(createdFri < onTue), "화요일: 금요일 생성 예약은 활성");

  // 수요일엔 만료 — 하한 = 월7 00:00 KST (월7·화8·수9 3영업일 경과)
  const onWed = reservationActiveSince(at("2026-12-09T10:00:00+09:00"));
  assert.equal(onWed.toISOString(), "2026-12-06T15:00:00.000Z"); // 월7 00:00 KST
  assert.ok(createdFri < onWed, "수요일: 금요일 생성 예약은 만료");
});

test("주말 생성은 금요일 생성과 같은 만료일(첫 영업일이 월요일)", () => {
  const createdSat = at("2026-12-05T14:00:00+09:00"); // 토요일 생성
  assert.ok(
    !(createdSat < reservationActiveSince(at("2026-12-08T10:00:00+09:00"))),
    "화요일: 주말 생성 예약은 활성"
  );
  assert.ok(
    createdSat < reservationActiveSince(at("2026-12-09T10:00:00+09:00")),
    "수요일: 주말 생성 예약은 만료"
  );
});

test("공휴일(크리스마스)이 끼면 만료가 하루 뒤로 밀린다", () => {
  // 2026-12: 수23·목24·금25(크리스마스)·토26·일27·월28·화29
  const createdWed = at("2026-12-23T09:00:00+09:00");

  // 월28: 25일 공휴일을 건너뛰어(수23·목24·월28 아직 2영업일) 활성 — 하한 = 수23 00:00 KST
  const onMon = reservationActiveSince(at("2026-12-28T10:00:00+09:00"));
  assert.equal(onMon.toISOString(), "2026-12-22T15:00:00.000Z"); // 수23 00:00 KST
  assert.ok(!(createdWed < onMon), "월요일: 공휴일 낀 예약은 아직 활성");

  // 화29: 목24·월28·화29 3영업일 경과 → 만료 — 하한 = 목24 00:00 KST
  const onTue = reservationActiveSince(at("2026-12-29T10:00:00+09:00"));
  assert.equal(onTue.toISOString(), "2026-12-23T15:00:00.000Z"); // 목24 00:00 KST
  assert.ok(createdWed < onTue, "화요일: 공휴일 낀 예약 만료");
});
