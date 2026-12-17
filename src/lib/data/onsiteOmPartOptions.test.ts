import assert from "node:assert/strict";
import { test } from "node:test";
import { buildOnsiteOmPartOptions } from "./onsiteOmPartOptions.ts";
import type { TeamUser } from "./teamUsers/teamUserTypes.ts";

function user(name: string, team: string, role: "ld" | "om", extra: Partial<TeamUser> = {}): TeamUser {
  return { createdAt: "", email: `${name}@example.com`, id: name, name, role, slackId: "", team, ...extra };
}

const users = [
  user("나OM", "AX 3파트", "om"),
  user("가OM", "AX 3파트", "om"),
  user("다OM", "AX 1파트", "om"),
  user("라LD", "AX 1파트", "ld"),
  user("퇴사OM", "AX 1파트", "om", { status: "departed" }),
  user("예전OM", "1팀", "om"),
  user("공공OM", "공공사업파트", "om")
];

test("파트 순서대로 재직 OM만 묶고, 퇴사자·LD·예전 파트 값은 뺀다", () => {
  const { groups } = buildOnsiteOmPartOptions(users, null);

  assert.deepEqual(groups, [
    { part: "AX 1파트", names: ["다OM"] },
    { part: "AX 3파트", names: ["가OM", "나OM"] },
    { part: "공공사업파트", names: ["공공OM"] }
  ]);
});

test("내 파트는 로그인 이메일로 찾는다(대소문자·공백 무시)", () => {
  assert.equal(buildOnsiteOmPartOptions(users, "  가OM@EXAMPLE.com ").myPart, "AX 3파트");
  assert.equal(buildOnsiteOmPartOptions(users, "라LD@example.com").myPart, "AX 1파트");
});

test("명단에 없거나 예전 파트 값이면 내 파트는 null", () => {
  assert.equal(buildOnsiteOmPartOptions(users, "nobody@example.com").myPart, null);
  assert.equal(buildOnsiteOmPartOptions(users, "예전OM@example.com").myPart, null);
  assert.equal(buildOnsiteOmPartOptions(users, undefined).myPart, null);
});
