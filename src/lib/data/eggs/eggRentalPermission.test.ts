import assert from "node:assert/strict";
import test from "node:test";
import { canManageEggRental } from "./eggRentalPermission";

const rental = { borrowerEmail: "Borrower@day1company.co.kr", createdBy: "booker@day1company.co.kr" };

test("관리자는 누구의 대여든 반납·취소할 수 있다", () => {
  assert.equal(canManageEggRental(rental, { email: "admin@day1company.co.kr", isAdmin: true }), true);
});

test("대여자 본인은 대소문자·공백이 달라도 할 수 있다", () => {
  assert.equal(canManageEggRental(rental, { email: " borrower@DAY1COMPANY.co.kr ", isAdmin: false }), true);
});

test("대리 예약을 등록한 사람도 할 수 있다", () => {
  assert.equal(canManageEggRental(rental, { email: "booker@day1company.co.kr", isAdmin: false }), true);
});

test("다른 사람은 할 수 없다", () => {
  assert.equal(canManageEggRental(rental, { email: "other@day1company.co.kr", isAdmin: false }), false);
});

test("이메일이 비어 있으면 비관리자는 막힌다(빈 값끼리 같다고 보지 않는다)", () => {
  assert.equal(canManageEggRental({ borrowerEmail: null, createdBy: null }, { email: "", isAdmin: false }), false);
  assert.equal(canManageEggRental({ borrowerEmail: "", createdBy: undefined }, { email: null, isAdmin: false }), false);
});
