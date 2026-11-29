import assert from "node:assert/strict";
import { test } from "node:test";

import {
  applyNotionLinks,
  groupEntriesByCategory,
  instructorWikiHref,
  mergeNotionNotes,
  parseInstructorNames,
  restrictEntryToBackedSessions,
  type InstructorCourse,
  type InstructorWikiEntry
} from "@/features/wiki/instructorWikiModel.ts";
import type { InstructorNote } from "@/lib/data/instructorNoteRepository.ts";

function entry(name: string, categories: string[] = [], courseCount = 0): InstructorWikiEntry {
  return { id: name, name, companies: [], courseCount, courses: [], coach: null, categories };
}

test("공백·구분자로 나열된 강사명을 분리한다", () => {
  assert.deepEqual(parseInstructorNames("신동형 정백 신도용"), ["신동형", "정백", "신도용"]);
  assert.deepEqual(parseInstructorNames("홍길동, 김철수/이영희"), ["홍길동", "김철수", "이영희"]);
});

test("이름 자리에 들어온 자리표시자는 걸러낸다", () => {
  // 배포 화면에 "강사"라는 이름의 강사 카드가 생긴 사례가 있었다.
  assert.deepEqual(parseInstructorNames("강사"), []);
  assert.deepEqual(parseInstructorNames("없음 (VOD) 미정 담당자"), []);
  assert.deepEqual(parseInstructorNames("홍길동 강사"), ["홍길동"]);
});

test("이름에 포함된 글자는 자리표시자로 오인하지 않는다", () => {
  // "강사"가 들어간 이름은 남아야 한다(완전일치만 제외).
  assert.deepEqual(parseInstructorNames("박강사현"), ["박강사현"]);
});

function note(notionNo: number, instructorName: string, categories: string[] = []): InstructorNote {
  return { notionNo, instructorName, notion: { syncedAt: "2026-08-25T00:00:00.000Z", categories } };
}

test("노션에만 있는 강사를 코스 없는 항목으로 합친다", () => {
  const merged = mergeNotionNotes([entry("정백", [], 2)], [note(1, "정백"), note(2, "이한나")]);
  assert.equal(merged.length, 2);
  // 이름이 겹치면 운영 현황 쪽 이력을 유지하고 NO만 붙는다.
  const jb = merged.find((item) => item.name === "정백");
  assert.equal(jb?.courseCount, 2);
  assert.equal(jb?.notionNo, 1);
  assert.equal(merged.find((item) => item.name === "이한나")?.courseCount, 0);
});

test("노션 카테고리가 합칠 때 함께 붙는다", () => {
  const merged = mergeNotionNotes([entry("정백", [], 1)], [note(1, "정백", ["생성형AI"])]);
  assert.deepEqual(merged[0].categories, ["생성형AI"]);
});

test("동명이인은 운영 항목에 붙이지 않고 각각 세운다", () => {
  // 김준범 NO=185 / NO=746 처럼 이름이 같으면 운영 현황의 그 이름이 누구인지 알 수 없다.
  // 추측해서 한쪽에 붙이면 다른 사람 이력이 섞인다.
  const merged = mergeNotionNotes([entry("김준범", [], 3)], [note(185, "김준범"), note(746, "김준범")]);
  assert.equal(merged.length, 3);
  assert.equal(merged.filter((item) => item.notionNo === undefined).length, 1, "운영 항목은 NO 없이 남는다");
  assert.deepEqual(
    merged.filter((item) => item.notionNo !== undefined).map((item) => item.notionNo).sort((a, b) => a! - b!),
    [185, 746]
  );
});

test("상세 주소는 NO가 있으면 NO, 없으면 이름", () => {
  assert.equal(instructorWikiHref({ name: "정백", notionNo: 12 }), "/instructor-wiki/12");
  assert.equal(instructorWikiHref({ name: "디노랩스_김진태" }), "/instructor-wiki/%EB%94%94%EB%85%B8%EB%9E%A9%EC%8A%A4_%EA%B9%80%EC%A7%84%ED%83%9C");
});

test("카테고리별로 묶고 미지정은 맨 뒤에 둔다", () => {
  const groups = groupEntriesByCategory([
    entry("A", ["마케팅"]),
    entry("B", ["마케팅", "생성형AI"]),
    entry("C", [])
  ]);
  assert.deepEqual(groups.map((group) => group.label), ["마케팅", "생성형AI", "카테고리 미지정"]);
  // 복수 카테고리 강사는 각 그룹에 모두 들어간다.
  assert.equal(groups[0].entries.length, 2);
  assert.equal(groups[1].entries.length, 1);
  assert.equal(groups[2].entries.length, 1);
});

function withCourse(name: string, company: string, startDate: string): InstructorWikiEntry {
  return {
    id: name,
    name,
    companies: [company],
    courseCount: 1,
    courses: [
      {
        operationId: `${name}-1`,
        operationSessionId: `${name}-session-1`,
        companyName: company,
        courseName: "과정",
        roundNo: "1",
        role: "강사",
        status: "진행중",
        startDate,
        endDate: startDate,
        om: "OM",
        educationFormat: "",
        region: "",
        avgSatisfaction: "",
        instructorSatisfaction: "",
        instructorWikiLink: ""
      }
    ],
    coach: null,
    categories: []
  };
}

test("연결된 표기의 코스 이력을 노션 강사 항목으로 합친다", () => {
  const merged = applyNotionLinks(
    [withCourse("디노랩스_김진태", "A사", "2026-01-01"), withCourse("김진태", "B사", "2026-03-01")],
    { "디노랩스_김진태": "김진태" }
  );

  assert.deepEqual(merged.map((item) => item.name), ["김진태"]);
  assert.equal(merged[0].courseCount, 2);
  // 최근 순 정렬 유지 + 기업 목록 재계산
  assert.equal(merged[0].courses[0].startDate, "2026-03-01");
  assert.deepEqual([...merged[0].companies].sort(), ["A사", "B사"]);
});

test("연결 대상이 목록에 없으면 빈 항목을 만들어 이력을 옮긴다", () => {
  const merged = applyNotionLinks([withCourse("파이퀀트_유종훈", "C사", "2026-02-01")], {
    "파이퀀트_유종훈": "유종훈"
  });
  assert.deepEqual(merged.map((entry) => entry.name), ["유종훈"]);
  assert.equal(merged[0].courseCount, 1);
});

test("자기 자신을 가리키는 연결은 무시한다", () => {
  const entries = [withCourse("김진태", "A사", "2026-01-01")];
  const merged = applyNotionLinks(entries, { 김진태: "김진태" });
  assert.deepEqual(merged.map((item) => item.name), ["김진태"]);
  assert.equal(merged[0].courseCount, 1);
});

test("연결이 없으면 목록을 그대로 둔다", () => {
  const entries = [withCourse("김진태", "A사", "2026-01-01")];
  assert.equal(applyNotionLinks(entries, {}), entries);
});

function courseOn(sessionId: string, company: string): InstructorCourse {
  return {
    operationId: `${sessionId}-op`,
    operationSessionId: sessionId,
    companyName: company,
    courseName: "과정",
    roundNo: "1",
    role: "강사",
    status: "완료",
    startDate: "2026-01-01",
    endDate: "2026-01-02",
    om: "",
    educationFormat: "",
    region: "",
    avgSatisfaction: "",
    instructorSatisfaction: "",
    instructorWikiLink: ""
  };
}

test("restrictEntryToBackedSessions: 운영현황 출신(operationBacked) 회차만 남기고 courseCount·companies를 다시 계산한다", () => {
  const entry: InstructorWikiEntry = {
    id: "홍길동",
    name: "홍길동",
    companies: ["가나전자", "다라금융", "마바상사"],
    courseCount: 3,
    courses: [courseOn("s1", "가나전자"), courseOn("s2", "다라금융"), courseOn("s3", "마바상사")],
    coach: null,
    categories: []
  };

  const restricted = restrictEntryToBackedSessions(entry, new Set(["s1", "s3"]));

  assert.deepEqual(restricted.courses.map((c) => c.operationSessionId), ["s1", "s3"]);
  assert.equal(restricted.courseCount, 2);
  assert.deepEqual(restricted.companies, ["가나전자", "마바상사"]);
  // 원본은 건드리지 않는다(순수 함수).
  assert.equal(entry.courses.length, 3);
});

test("restrictEntryToBackedSessions: 출신 회차가 하나도 없으면 빈 투입현황이 된다(백필 전 상태)", () => {
  const entry: InstructorWikiEntry = {
    id: "홍길동",
    name: "홍길동",
    companies: ["가나전자"],
    courseCount: 1,
    courses: [courseOn("s1", "가나전자")],
    coach: null,
    categories: ["생성형AI"]
  };

  const restricted = restrictEntryToBackedSessions(entry, new Set());

  assert.deepEqual(restricted.courses, []);
  assert.equal(restricted.courseCount, 0);
  assert.deepEqual(restricted.companies, []);
  // 투입과 무관한 노션 메타(카테고리)는 유지한다.
  assert.deepEqual(restricted.categories, ["생성형AI"]);
});

test("restrictEntryToBackedSessions: 같은 기업의 회차가 섞여도 기업 목록은 중복 없이 재계산된다", () => {
  const entry: InstructorWikiEntry = {
    id: "홍길동",
    name: "홍길동",
    companies: ["가나전자"],
    courseCount: 3,
    courses: [courseOn("s1", "가나전자"), courseOn("s2", "가나전자"), courseOn("s3", "다라금융")],
    coach: null,
    categories: []
  };

  const restricted = restrictEntryToBackedSessions(entry, new Set(["s1", "s2"]));

  assert.equal(restricted.courseCount, 2);
  assert.deepEqual(restricted.companies, ["가나전자"]);
});
