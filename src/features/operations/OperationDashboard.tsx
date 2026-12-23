"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AppSidebar } from "@/components/AppSidebar";
import { ExternalTableLink, isSafeHttpUrl } from "@/components/ExternalTableLink";
import { SearchableSelect } from "@/components/SearchableSelect";
import { COACH_NOT_REQUESTED_LABEL, isCoachNotRequested } from "@/lib/data/omRequest/coachRequestStatus";
import { listBuiltinTools, splitToolsValue } from "@/lib/data/omRequest/omToolOptions";
import type { YN } from "@/lib/data/omRequest/omRequestTypes";
import { sumRevenueByCourseId } from "@/lib/data/operationCalculations";
import type {
  EducationFormat,
  OperationSession
} from "@/lib/data/operationTypes";
import { splitPersonNames } from "@/lib/data/personNames";
import { normalizePersonKey } from "@/lib/data/roleAssignees";
import { satisfactionNumber } from "@/lib/data/satisfaction";
import { getSeoulToday } from "@/lib/seoulDate";
import { teamScopeSearchParam, type TeamScope } from "@/lib/teamScope";
import { courseLinkValue } from "./courseLinkSource";

const 전체_파트 = "전체 파트";
const 전체_OM = "전체 OM";
const 전체_TOOL = "전체 사용 Tool";
const 그외_TOOL = "그 외";
// 업무 요청 폼 기본 선택지에는 없지만 직접입력으로 자주 들어오는 실제 도구. 필터 선택지에만 따로 둔다.
const FILTER_EXTRA_TOOLS = ["Codex", "Cursor", "n8n", "Dify", "Power Automate", "Power BI", "Figma"];
// "codex"·"Codex"처럼 대소문자만 다른 입력을 같은 선택지로 모은다.
const FILTER_TOOL_BY_KEY = new Map(
  [...listBuiltinTools(), ...FILTER_EXTRA_TOOLS].map((tool) => [tool.toLowerCase(), tool] as const)
);

export interface OmRosterEntry {
  name: string;
  team: string | null;
}

interface OperationDashboardProps {
  /** 회차 operationId → 연결된 업무 요청의 실습코치 요청(Y/N). 요청 N인 과정은 코치 칸을 "-" 대신 "없음"으로 보인다. */
  coachRequestByOperationId?: Record<string, YN>;
  /** LD·관리자용 파트 필터 기본값(멤버관리 등록 파트). 해당 없으면 null → 전체 파트 유지. */
  defaultPartFilter: null | string;
  /** 로그인한 사람의 OM 이름(명단에 없으면 null) — OM 필터 기본값으로 쓴다. */
  myOmName: null | string;
  omRoster: OmRosterEntry[];
  operations: OperationSession[];
  partByPersonKey: Record<string, string>;
  /** true면 관리자·LD — 파트 필터를 우선하고, OM 필터는 본인 이름으로 좁히지 않는다(전체 OM 유지). */
  preferPartFilter: boolean;
  teamScope: TeamScope;
}

/**
 * 담당 OM 이름을 멤버관리 등록 파트(TeamUser.team)로 조회해, 이 운영건이 속한 파트 목록을 구한다.
 * LD 파트는 보지 않는다 — LD 소속이 바뀌면 지난 과정·매출이 새 파트에 중복으로 잡혔다(2026-12-03).
 * 대시보드 OM 파트 탭·엑셀 "OM 파트" 열과 같은 OM 기준이다.
 */
function operationParts(operation: OperationSession, partByPersonKey: Record<string, string>): Set<string> {
  const names = splitPersonNames(operation.om, "");
  const parts = new Set<string>();
  for (const name of names) {
    const part = partByPersonKey[normalizePersonKey(name)];
    if (part) parts.add(part);
  }
  return parts;
}

/**
 * 표 정렬 정의. 비교값은 **화면에 찍는 값을 만드는 함수를 그대로 써서** 뽑는다 —
 * 보이는 값과 정렬 기준이 어긋나면 사용자는 정렬이 고장난 것으로 읽는다.
 * 숫자 칼럼은 숫자로, 나머지는 한국어 로케일 문자열로 비교한다.
 * (#·싱크업은 정렬 대상이 아니다 — 행 번호와 링크 유무라 순서에 의미가 없다.)
 */
type SortKey =
  | "coach"
  | "companyName"
  | "courseId"
  | "courseName"
  | "educationFormat"
  | "instructors"
  | "ld"
  | "om"
  | "revenue"
  | "roundCount"
  | "satisfaction"
  | "startDate"
  | "endDate";

/** 만족도 정렬값. average() 가 표시용 문자열(toFixed(2))이라 그대로 비교하면 "10.00" < "4.62" 가 된다. */
function satisfactionSortValue(group: CourseGroup): null | number {
  const shown = average(satisfactionValues(group.operations, (operation) => operation.avgSatisfaction));
  return shown === null ? null : Number(shown);
}

/**
 * 칼럼마다 '정렬에 쓸 값' 만 정의한다. 비교·빈값·방향 처리는 compareGroups 한 곳에서 한다 —
 * 칼럼별로 흩어 놓으면 "빈 값은 늘 뒤" 같은 규칙이 한두 칼럼에서 조용히 깨진다.
 * 값은 **화면에 찍는 값을 만드는 함수를 그대로 써서** 뽑는다. 보이는 값과 정렬 기준이
 * 어긋나면 사용자는 정렬이 고장난 것으로 읽는다.
 */
const SORT_COLUMNS: Record<SortKey, { label: string; value: (group: CourseGroup) => null | number | string }> = {
  coach: { label: "실습코치", value: (g) => g.coachText },
  companyName: { label: "기업", value: (g) => g.companyName },
  // 표시와 같은 폴백을 쓴다 — "검토필요"(코스ID 미입력)를 정렬로 모아 보는 게 이 칼럼 정렬의 주 용도다.
  courseId: { label: "코스ID", value: (g) => g.courseId || "검토필요" },
  courseName: { label: "과정명", value: (g) => g.courseName },
  educationFormat: { label: "교육형태", value: (g) => summarizeText(g.operations, (o) => o.educationFormat) },
  endDate: { label: "종료일", value: (g) => g.endDate },
  instructors: { label: "강사", value: (g) => summarizeInstructors(g.operations) },
  ld: { label: "LD", value: (g) => summarizeText(g.operations, (o) => o.ld, "미정") },
  om: { label: "OM", value: (g) => summarizeText(g.operations, (o) => o.om, "배정필요") },
  revenue: { label: "매출(코스ID기준)", value: (g) => sumRevenueByCourseId(g.operations) },
  roundCount: { label: "총 회차", value: (g) => g.operations.length },
  satisfaction: { label: "만족도(평균)", value: satisfactionSortValue },
  startDate: { label: "시작일", value: (g) => g.startDate }
};

/**
 * '값 없음' 판정. 문자 칼럼은 화면 폴백("검토필요"·"배정필요"·"미정"·"-")을 정렬값으로 쓰므로
 * 여기 걸리지 않는다 — 그 문구를 정렬로 모아 보는 것이 정렬의 주 용도이기 때문이다.
 * 실제로 걸리는 것은 만족도 미입력(null) 같은 숫자 칼럼이다.
 */
function isEmptySortValue(value: null | number | string): boolean {
  return value === null || (typeof value === "string" && !value.trim());
}

/**
 * 정렬 비교. 빈 값("미정"·"검토필요"·미입력)은 **오름·내림 어느 쪽이든 늘 뒤로** 보낸다 —
 * 방향을 뒤집을 때마다 빈 칸이 1페이지를 덮으면 정렬이 쓸모없어진다.
 * 값이 같으면 기본 순서(최신 시작일순)로 갈라 페이지를 넘길 때 순서가 흔들리지 않게 한다.
 */
function compareGroups(a: CourseGroup, b: CourseGroup, key: SortKey, dir: "asc" | "desc"): number {
  const left = SORT_COLUMNS[key].value(a);
  const right = SORT_COLUMNS[key].value(b);
  const leftEmpty = isEmptySortValue(left);
  const rightEmpty = isEmptySortValue(right);

  if (leftEmpty && rightEmpty) return b.startDate.localeCompare(a.startDate);
  if (leftEmpty) return 1;
  if (rightEmpty) return -1;

  // 문자 비교는 이 화면의 필터 드롭다운(unique)과 같은 compareStableText 를 쓴다 —
  // 같은 화면에서 목록 순서와 표 순서가 어긋나면 둘 중 하나가 고장난 것처럼 보인다.
  const compared =
    typeof left === "number" && typeof right === "number"
      ? left - right
      : compareStableText(String(left), String(right));

  if (compared !== 0) return compared * (dir === "asc" ? 1 : -1);
  return b.startDate.localeCompare(a.startDate);
}

export function OperationDashboard({
  coachRequestByOperationId = {},
  defaultPartFilter,
  myOmName,
  omRoster,
  operations,
  partByPersonKey,
  preferPartFilter,
  teamScope
}: OperationDashboardProps) {
  const today = useMemo(() => getSeoulToday(), []);
  const teamQuery = teamScopeSearchParam(teamScope);
  const [companyFilter, setCompanyFilter] = useState("전체 기업");
  const [formatFilter, setFormatFilter] = useState<"전체 교육형태" | EducationFormat>("전체 교육형태");
  const [toolFilter, setToolFilter] = useState(전체_TOOL);
  // 기본값 = 로그인한 사람. 자기 과정부터 보는 게 대부분의 목적이라 기본을 그쪽으로 둔다.
  //
  // ★단, 본인 건이 하나도 없으면 전체로 둔다.
  //   처음 넣을 때는 "명단에 있으면 건다" 였는데, 그러면 담당 과정이 아직 없는 사람이
  //   첫 접속에 빈 목록을 본다. 실측으로 등록 OM 29명 중 13명이 0건이었고, LD 가 OM 명단에
  //   올라 있는 경우에도 같은 일이 난다(2026-09-02 LD 한 명이 아무것도 안 보인다고 제보).
  //   빈 화면은 "권한이 없나" · "데이터가 사라졌나" 로 읽힌다 — 편의 기능이 그 값을 치를 수는 없다.
  //
  // ★단, 관리자·LD(preferPartFilter)는 파트 필터만 적용하고 OM 필터는 건드리지 않는다.
  //   관리자 겸 OM이 본인 담당 과정으로 좁혀지면 관리자로서 파트 전체를 보려는 목적과 어긋난다.
  const [omFilter, setOmFilter] = useState(() => {
    if (preferPartFilter) return 전체_OM;
    if (!myOmName || !omRoster.some((om) => om.name === myOmName)) return 전체_OM;
    const hasOwnOperations = operations.some((operation) => splitPersonNames(operation.om).includes(myOmName));
    return hasOwnOperations ? myOmName : 전체_OM;
  });
  // 기본값 = LD·관리자는 본인 소속 파트(defaultPartFilter), 그 외(순수 OM)는 전체.
  // 관리자 권한이 최우선이라, OM으로 등록돼 있어도 관리자 계정이면 파트 필터가 적용된다
  // (defaultPartFilter/preferPartFilter 계산은 page.tsx 참고).
  //
  // ★단, 본인 파트 값이 드롭다운 선택지(멤버관리 OM 명단의 파트)에 없으면 전체로 둔다.
  //   멤버관리 팀이 옛 값("2팀" 등)으로 남은 LD는 선택지에 없는 값으로 필터가 걸려,
  //   드롭다운은 "전체 파트"처럼 보이는데 목록은 비는 상태가 됐다(2026-11-13 LD 제보).
  const [partFilter, setPartFilter] = useState(() =>
    defaultPartFilter && omRoster.some((om) => om.team === defaultPartFilter) ? defaultPartFilter : 전체_파트
  );
  const [archiveOnly, setArchiveOnly] = useState(false);
  const [query, setQuery] = useState("");
  // 기본 날짜 필터는 "전체"(빈 범위 = 전체 조회). 사용자가 필요할 때 좁힌다.
  const [range, setRange] = useState<{ start: string; end: string }>({ start: "", end: "" });
  // 표 정렬. null = 기본(최신 시작일순) — 머리글을 세 번 누르면 이 상태로 돌아온다.
  const [sort, setSort] = useState<null | { dir: "asc" | "desc"; key: SortKey }>(null);
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState("");
  const pageSize = 15;
  const teamOperations = operations;

  const filterOptions = useMemo(() => {
    const omsInPart = partFilter === 전체_파트 ? omRoster : omRoster.filter((om) => om.team === partFilter);

    return {
      companies: ["전체 기업", ...unique(teamOperations.map((operation) => operation.companyName))],
      formats: ["전체 교육형태", ...unique(teamOperations.map((operation) => operation.educationFormat))] as Array<
        "전체 교육형태" | EducationFormat
      >,
      tools: buildToolFilterOptions(teamOperations),
      oms: [전체_OM, ...unique(omsInPart.map((om) => om.name))],
      parts: [전체_파트, ...unique(omRoster.map((om) => om.team ?? ""))]
    };
  }, [omRoster, partFilter, teamOperations]);

  function handlePartFilterChange(nextPart: string) {
    setPartFilter(nextPart);
    // 파트가 바뀌면 그 파트에 없는 OM이 선택된 채로 남지 않도록 되돌린다.
    setOmFilter(전체_OM);
  }

  const baseFilteredOperations = useMemo(() => {
    return teamOperations.filter((operation) => {
      const normalizedQuery = query.trim().toLowerCase();
      const queryMatches =
        !normalizedQuery ||
        [
          operation.companyName,
          operation.courseName,
          operation.courseId,
          operation.om,
          operation.ld,
          operation.instructors,
          operation.coach
        ]
          .join(" ")
          .toLowerCase()
          .includes(normalizedQuery);
      const rangeMatches = overlapsRange(operation, range.start, range.end);
      const companyMatches = companyFilter === "전체 기업" || operation.companyName === companyFilter;
      const formatMatches = formatFilter === "전체 교육형태" || operation.educationFormat === formatFilter;
      const toolMatches = toolFilter === 전체_TOOL || operationMatchesTool(operation, toolFilter);
      const omMatches = omFilter === 전체_OM || splitPersonNames(operation.om).includes(omFilter);
      const partMatches = partFilter === 전체_파트 || operationParts(operation, partByPersonKey).has(partFilter);
      const archiveMatches = !archiveOnly || operation.archiveStatus === "아카이빙필요";

      return (
        queryMatches &&
        rangeMatches &&
        companyMatches &&
        formatMatches &&
        toolMatches &&
        omMatches &&
        partMatches &&
        archiveMatches
      );
    });
  }, [archiveOnly, companyFilter, formatFilter, omFilter, partByPersonKey, partFilter, query, range, teamOperations, toolFilter]);

  const filteredOperations = baseFilteredOperations;

  const courseGroups = useMemo(() => {
    const groups = groupOperationsByCourse(filteredOperations, today, coachRequestByOperationId);
    if (!sort) return groups;   // 기본 = groupOperationsByCourse 의 최신 시작일 내림차순

    // ★ 페이지를 자르기 전에 전체를 정렬한다. 보이는 15건만 정렬하면 정렬이 아니라 착시다.
    return groups.slice().sort((a, b) => compareGroups(a, b, sort.key, sort.dir));
  }, [coachRequestByOperationId, filteredOperations, sort, today]);

  // 필터로 결과가 줄면 현재 페이지를 유효 범위로 클램프해 빈 페이지가 뜨지 않게 한다.
  const totalPages = Math.max(1, Math.ceil(courseGroups.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pagedGroups = courseGroups.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const pageNumbers = getPageNumbers(currentPage, totalPages);

  // 오름차순 → 내림차순 → 기본. 기본(최신순)이 의미 있는 순서라 되돌아갈 길을 남긴다.
  function toggleSort(key: SortKey) {
    setPage(1);
    setSort((current) => {
      if (!current || current.key !== key) return { dir: "asc", key };
      if (current.dir === "asc") return { dir: "desc", key };
      return null;
    });
  }

  function renderSortableHeader(key: SortKey) {
    const column = SORT_COLUMNS[key];
    const active = sort?.key === key;
    const mark = active ? (sort?.dir === "asc" ? "▲" : "▼") : "";
    return (
      <th
        aria-sort={active ? (sort?.dir === "asc" ? "ascending" : "descending") : "none"}
        className={active ? "operations-th-sortable is-sorted" : "operations-th-sortable"}
        onClick={() => toggleSort(key)}
        title={`${column.label} 기준으로 정렬`}
      >
        {column.label}
        <span className="operations-sort-mark">{mark}</span>
      </th>
    );
  }

  function goToPage(target: number) {
    setPage(Math.min(Math.max(1, target), totalPages));
  }

  function goToInputPage() {
    const parsed = Number(pageInput);
    if (Number.isFinite(parsed) && parsed >= 1) {
      goToPage(Math.floor(parsed));
    }
    setPageInput("");
  }

  function renderPagination() {
    if (totalPages <= 1) return null;
    return (
      <nav className="operations-pagination" aria-label="페이지 이동">
        <button type="button" className="page-nav" disabled={currentPage <= 1} onClick={() => goToPage(1)}>
          처음
        </button>
        <button
          type="button"
          className="page-nav"
          disabled={currentPage <= 1}
          onClick={() => goToPage(currentPage - 1)}
        >
          이전
        </button>
        {pageNumbers.map((pageNumber, index) =>
          pageNumber === "ellipsis" ? (
            <span key={`ellipsis-${index}`} className="page-ellipsis">
              …
            </span>
          ) : (
            <button
              key={pageNumber}
              type="button"
              className={pageNumber === currentPage ? "page-number is-active" : "page-number"}
              aria-current={pageNumber === currentPage ? "page" : undefined}
              onClick={() => goToPage(pageNumber)}
            >
              {pageNumber}
            </button>
          )
        )}
        <button
          type="button"
          className="page-nav"
          disabled={currentPage >= totalPages}
          onClick={() => goToPage(currentPage + 1)}
        >
          다음
        </button>
        <button
          type="button"
          className="page-nav"
          disabled={currentPage >= totalPages}
          onClick={() => goToPage(totalPages)}
        >
          끝
        </button>
        <span className="page-jump">
          <input
            type="number"
            min={1}
            max={totalPages}
            value={pageInput}
            placeholder={String(currentPage)}
            onChange={(event) => setPageInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") goToInputPage();
            }}
            aria-label="이동할 페이지 번호"
          />
          <button type="button" onClick={goToInputPage}>
            이동
          </button>
          <span>/ {totalPages}</span>
        </span>
      </nav>
    );
  }

  const metricCounts = useMemo(() => {
    return {
      진행중: filteredOperations.filter((operation) => isOngoing(operation, today)).length,
      예정: filteredOperations.filter((operation) => isUpcoming(operation, today)).length,
      완료: filteredOperations.filter((operation) => isPast(operation, today)).length
    };
  }, [filteredOperations, today]);

  const satisfaction = average(
    filteredOperations
      .map((operation) => satisfactionNumber(operation.avgSatisfaction))
      .filter((value): value is number => value !== null)
  );
  const totalRevenue = sumRevenueByCourseId(filteredOperations);

  function resetFilters() {
    setCompanyFilter("전체 기업");
    setFormatFilter("전체 교육형태");
    setToolFilter(전체_TOOL);
    setOmFilter(전체_OM);
    setPartFilter(전체_파트);
    setArchiveOnly(false);
    setQuery("");
    setRange({ start: "", end: "" });
  }

  return (
    <main className="dashboard-shell">
      <AppSidebar label="Operations" teamScope={teamScope} />

      <section className="content operations-page" id="operations">
        <header className="page-header">
          <div>
            <p className="eyebrow">2026.06.09 기준</p>
            <h1>운영 현황</h1>
            <p className="lede">
              기간, 상태, 기업, 교육형태, 담당 OM 기준으로 전체 운영 건을 조회하고 누락/아카이빙 상태를 확인합니다.
            </p>
          </div>
          <div className="header-panel">
            <span>행 기준</span>
            <strong>운영 차수 1개</strong>
          </div>
          <Link className="primary-action" href={`/operations/new${teamQuery}`}>
            + 새 과정 등록
          </Link>
        </header>

        <details className="operations-list-guide">
          <summary>이 목록의 표시 기준</summary>
          <ol>
            <li>
              기본 필터 : OM은 본인 담당 과정, LD는 파트의 전체 과정이 보입니다.
              <br />※ [필터 초기화]를 누르면 전체 과정을 확인할 수 있습니다.
            </li>
            <li>파트 필터와 총 매출은 담당 OM의 파트 기준입니다(LD 파트는 보지 않습니다).</li>
            <li>기간을 고르면 교육 기간이 그 기간과 하루라도 겹치는 과정이 보입니다.</li>
            <li>[엑셀 다운로드]는 지금 필터에 걸린 과정 전체를 받습니다(현재 페이지만이 아닙니다).</li>
          </ol>
        </details>

        <section className="range-panel operations-range-panel" aria-label="기간 선택">
          <div className="date-range">
            <span>기간</span>
            <input
              aria-label="시작일"
              onChange={(event) => setRange((current) => ({ ...current, start: event.target.value }))}
              type="date"
              value={range.start}
            />
            <span>~</span>
            <input
              aria-label="종료일"
              onChange={(event) => setRange((current) => ({ ...current, end: event.target.value }))}
              type="date"
              value={range.end}
            />
          </div>
          <div className="quick-range" role="group" aria-label="빠른 기간 선택">
            <button type="button" onClick={() => setRange({ start: "", end: "" })}>전체</button>
            <button type="button" onClick={() => setRange(getMonthRange(today, 0))}>이번달</button>
            <button type="button" onClick={() => setRange(getMonthRange(today, 1))}>다음달</button>
            <button type="button" onClick={() => setRange(getQuarterRange(today))}>이번 분기</button>
            <button type="button" onClick={() => setRange(getYearRange(today))}>올해</button>
          </div>
        </section>

        <section className="metrics operations-metrics" aria-label="운영 요약">
          <Metric label="진행중" value={metricCounts.진행중} caption="표시 기준" />
          <Metric label="예정" value={metricCounts.예정} caption="표시 기준" />
          <Metric label="완료" value={metricCounts.완료} caption="표시 기준" />
          <Metric label="평균 만족도" value={satisfaction ?? "-"} caption="표시 기준" />
          <Metric label="총 매출" value={formatShortMoney(totalRevenue)} caption="표시 기준" />
        </section>

        <section className="filter-panel operations-filter-panel" aria-label="상세 필터">
          <SearchableSelect
            ariaLabel="전체 기업"
            onChange={setCompanyFilter}
            options={filterOptions.companies}
            placeholder="기업 검색"
            value={companyFilter}
          />
          <select
            value={formatFilter}
            onChange={(event) => setFormatFilter(event.target.value as "전체 교육형태" | EducationFormat)}
          >
            {filterOptions.formats.map((format) => (
              <option key={format}>{format}</option>
            ))}
          </select>
          <select aria-label="사용 Tool" value={toolFilter} onChange={(event) => setToolFilter(event.target.value)}>
            {filterOptions.tools.map((tool) => (
              <option key={tool}>{tool}</option>
            ))}
          </select>
          <select value={partFilter} onChange={(event) => handlePartFilterChange(event.target.value)}>
            {filterOptions.parts.map((part) => (
              <option key={part}>{part}</option>
            ))}
          </select>
          <select value={omFilter} onChange={(event) => setOmFilter(event.target.value)}>
            {filterOptions.oms.map((om) => (
              <option key={om}>{om}</option>
            ))}
          </select>
          <label className="search">
            <span>검색</span>
            <input
              onChange={(event) => setQuery(event.target.value)}
              placeholder="과정명, 기업명, 강사, 코스ID"
              type="search"
              value={query}
            />
          </label>
          <label className="toggle-filter">
            <input checked={archiveOnly} onChange={(event) => setArchiveOnly(event.target.checked)} type="checkbox" />
            아카이빙 미완료
          </label>
          <button className="secondary-action" type="button" onClick={resetFilters}>
            필터 초기화
          </button>
          <button className="secondary-action" onClick={() => downloadOperationsCsv(courseGroups, partByPersonKey, today)} type="button">
            엑셀 다운로드
          </button>
          <span className="filter-result-count">총 {courseGroups.length}건</span>
        </section>

        <section className="dashboard-panel operations-list-panel">
          <div className="section-title">
            <h2>운영 목록 (과정 기준)</h2>
            <div className="dashboard-table-meta">
              <span>{courseGroups.length}건</span>
              <span>과정 기준</span>
            </div>
          </div>
          <div className="table-wrap">
            <table className="operations-table">
              <thead>
                <tr>
                  <th>#</th>
                  {renderSortableHeader("educationFormat")}
                  {renderSortableHeader("courseId")}
                  {renderSortableHeader("companyName")}
                  {renderSortableHeader("courseName")}
                  {renderSortableHeader("roundCount")}
                  <th>싱크업</th>
                  {renderSortableHeader("om")}
                  {renderSortableHeader("ld")}
                  {renderSortableHeader("startDate")}
                  {renderSortableHeader("endDate")}
                  {renderSortableHeader("instructors")}
                  {renderSortableHeader("coach")}
                  {renderSortableHeader("satisfaction")}
                  {renderSortableHeader("revenue")}
                </tr>
              </thead>
              <tbody>
                {courseGroups.length > 0 ? (
                  pagedGroups.map((group, index) => (
                    <tr key={group.key}>
                      <td>{(currentPage - 1) * pageSize + index + 1}</td>
                      <td>{summarizeText(group.operations, (operation) => operation.educationFormat)}</td>
                      <td>{group.courseId || "검토필요"}</td>
                      <td><strong>{group.companyName}</strong></td>
                      <td>
                        <Link className="course-link" href={`/operations/${group.linkOperationId}${teamQuery}`}>
                          <strong>{group.courseName}</strong>
                          {summarizeTools(group.operations) ? (
                            <span className="course-tools">{summarizeTools(group.operations)}</span>
                          ) : null}
                        </Link>
                      </td>
                      <td>{group.operations.length}</td>
                      <td><ExternalTableLink href={group.operationDetail} /></td>
                      <td>{summarizeText(group.operations, (operation) => operation.om, "배정필요")}</td>
                      <td>{summarizeText(group.operations, (operation) => operation.ld, "미정")}</td>
                      <td>{group.startDate}</td>
                      <td>{group.endDate}</td>
                      <td>{summarizeInstructors(group.operations)}</td>
                      <td>{group.coachText}</td>
                      <td>{formatSatisfactionValue(average(satisfactionValues(group.operations, (operation) => operation.avgSatisfaction)))}</td>
                      <td>{formatMoney(sumRevenueByCourseId(group.operations))}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td className="empty-state" colSpan={15}>
                      <strong>표시할 운영 건이 없습니다.</strong>
                      <span>필터를 초기화하거나 연결된 운영 데이터 상태를 확인하세요.</span>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {renderPagination()}
        </section>
      </section>
    </main>
  );
}

function formatSatisfactionValue(value: string | null) {
  return value ?? "-";
}

/**
 * 페이지 번호 목록을 만든다. 페이지가 많으면 현재 페이지 주변만 보이고 나머지는 "…"로 접는다.
 * 예) 현재 5 / 전체 10 → [1, "…", 3, 4, 5, 6, 7, "…", 10]
 */
function getPageNumbers(current: number, total: number): Array<number | "ellipsis"> {
  // 한 번에 숫자 3개만 보여준다(현재 페이지 중심으로 슬라이드). 처음/끝 버튼으로 양끝 이동.
  const windowSize = 3;
  let start = current - 1;
  let end = current + 1;

  if (start < 1) {
    start = 1;
    end = Math.min(total, windowSize);
  }
  if (end > total) {
    end = total;
    start = Math.max(1, total - windowSize + 1);
  }

  const pages: Array<number | "ellipsis"> = [];
  for (let pageNumber = start; pageNumber <= end; pageNumber += 1) pages.push(pageNumber);
  return pages;
}

const OPERATIONS_CSV_HEADERS = [
  "#",
  "교육형태",
  "과정코드",
  "코스ID",
  "기업",
  "과정명",
  "과정 카테고리 소분류",
  "사용 Tool",
  "총 회차",
  "총 교육일수",
  "싱크업",
  "강의관리 링크",
  "결과보고서 링크",
  "드라이브 링크",
  "패들렛 링크",
  "OM 파트",
  "OM",
  "OM(현장운영)",
  "LD",
  "시작일",
  "종료일",
  "교육시간",
  "강사",
  "장소",
  "실습코치",
  "현장 투입 여부",
  "만족도 여부",
  "만족도(전체)",
  "결과보고서 여부",
  "매출(코스ID기준)"
];

function downloadOperationsCsv(courseGroups: CourseGroup[], partByPersonKey: Record<string, string>, today: Date) {
  const rows = courseGroups.map((group, index) => [
    `${index + 1}`,
    summarizeText(group.operations, (operation) => operation.educationFormat),
    summarizeText(group.operations, (operation) => operation.processId ?? ""),
    group.courseId || "검토필요",
    group.companyName,
    group.courseName,
    summarizeText(group.operations, (operation) => operation.courseCategory),
    summarizeText(group.operations, (operation) => operation.tools),
    `${group.operations.length}`,
    sumEducationDays(group.operations),
    isSafeHttpUrl(group.operationDetail) ? group.operationDetail : "-",
    isSafeHttpUrl(group.lectureManagementNote) ? group.lectureManagementNote : "-",
    isSafeHttpUrl(group.resultReportLink) ? group.resultReportLink : "-",
    isSafeHttpUrl(group.driveLink) ? group.driveLink : "-",
    padletLinksLabel(group.operations),
    omPartsLabel(group.operations, partByPersonKey),
    summarizeText(group.operations, (operation) => operation.om, "배정필요"),
    summarizeText(group.operations, (operation) => resolveOnsiteOm(operation)),
    summarizeText(group.operations, (operation) => operation.ld, "미정"),
    group.startDate,
    group.endDate,
    sessionValuesLabel(group.operations, (operation) => operation.timeText),
    summarizeInstructors(group.operations),
    sessionValuesLabel(group.operations, (operation) => operation.region),
    group.coachText,
    summarizeText(group.operations, (operation) => operation.onsiteRequired),
    requiredLabel(summarizeText(group.operations, (operation) => operation.hasSatisfactionSurvey)),
    formatSatisfactionValue(average(satisfactionValues(group.operations, (operation) => operation.avgSatisfaction))),
    requiredLabel(summarizeText(group.operations, (operation) => operation.hasResultReport)),
    formatMoney(sumRevenueByCourseId(group.operations))
  ]);

  const csvBody = [OPERATIONS_CSV_HEADERS, ...rows]
    .map((row) => row.map(escapeCsvField).join(","))
    .join("\r\n");
  const blob = new Blob(["﻿" + csvBody], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = `운영현황_${formatDate(today)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * 엑셀 "OM 파트" 열. 과정의 담당 OM 이름을 멤버관리 등록 파트로 바꿔 보여준다.
 * OM이 비면 "-", 멤버관리에 없는 이름이면 "미등록"으로 남겨 파트 필터에 안 걸리는 이유를 알 수 있게 한다.
 */
function omPartsLabel(operations: OperationSession[], partByPersonKey: Record<string, string>): string {
  const names = unique(operations.flatMap((operation) => splitPersonNames(operation.om, "")));
  if (names.length === 0) return "-";
  const parts = unique(names.map((name) => partByPersonKey[normalizePersonKey(name)] ?? "미등록"));
  return parts.join(", ");
}

/**
 * 엑셀 "패들렛 링크" 열. 패들렛은 회차마다 따로 저장되므로 회차별 링크를 겹치지 않게 모아 보여준다.
 */
function padletLinksLabel(operations: OperationSession[]): string {
  const links = unique(operations.map((operation) => (operation.padletLink ?? "").trim()).filter(isSafeHttpUrl));
  return links.length > 0 ? links.join(", ") : "-";
}

/**
 * 엑셀 "교육시간"·"장소" 열. 회차마다 따로 저장되는 값이라 "상이"로 묶지 않고 회차별 값을 겹치지 않게 모아 보여준다.
 */
function sessionValuesLabel(operations: OperationSession[], getValue: (operation: OperationSession) => string | undefined): string {
  const values = unique(operations.map((operation) => (getValue(operation) ?? "").trim()).filter(Boolean));
  return values.length > 0 ? values.join(", ") : "-";
}

function requiredLabel(value: string): string {
  if (value === "불필요") return "N";
  if (value === "확인필요" || value === "유" || value === "무") return "Y";
  return value;
}

function escapeCsvField(value: string): string {
  return `"${value.replaceAll("\"", "\"\"")}"`;
}

function Metric({ caption, label, value }: { caption?: string; label: string; value: number | string }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
      {caption ? <small>{caption}</small> : null}
    </div>
  );
}

interface CourseGroup {
  /** 실습코치 칸 표시값. 화면·정렬·엑셀이 같은 값을 쓰도록 그룹을 만들 때 한 번 정한다. */
  coachText: string;
  companyName: string;
  courseId: string;
  courseName: string;
  driveLink: string;
  endDate: string;
  key: string;
  lectureManagementNote: string;
  linkOperationId: string;
  operationDetail: string;
  operations: OperationSession[];
  resultReportLink: string;
  startDate: string;
}

function groupOperationsByCourse(
  operations: OperationSession[],
  today: Date,
  coachRequestByOperationId: Readonly<Record<string, YN>>
): CourseGroup[] {
  const groups = new Map<string, OperationSession[]>();

  for (const operation of operations) {
    const key = courseGroupKey(operation);
    const existing = groups.get(key) ?? [];
    existing.push(operation);
    groups.set(key, existing);
  }

  return [...groups.entries()]
    .map(([key, groupOperations]) => buildCourseGroup(key, groupOperations, today, coachRequestByOperationId))
    // 최신 과정이 위에 오도록 시작일 내림차순 정렬(오래된 빈 과정이 1페이지를 가리지 않게).
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
}

function courseGroupKey(operation: OperationSession): string {
  return `${operation.companyName}__${operation.courseId}__${operation.courseName}`;
}

function buildCourseGroup(
  key: string,
  operations: OperationSession[],
  today: Date,
  coachRequestByOperationId: Readonly<Record<string, YN>>
): CourseGroup {
  const first = operations[0];
  const startDates = operations.map((operation) => operation.startDate).filter(Boolean).sort();
  const endDates = operations.map((operation) => operation.endDate).filter(Boolean).sort();
  const representative = pickRepresentativeOperation(operations, today);

  // 코치 이름이 하나도 없을 때만 폴백이 쓰인다 — 요청 N 과정은 "없음", 그 외(요청 Y·요청 모름)는 기존 "-".
  const coachEmptyFallback = isCoachNotRequested(
    operations.map((operation) => operation.operationId),
    coachRequestByOperationId
  )
    ? COACH_NOT_REQUESTED_LABEL
    : "-";

  return {
    coachText: summarizeText(operations, (operation) => operation.coach, coachEmptyFallback),
    companyName: first.companyName,
    courseId: first.courseId,
    courseName: first.courseName,
    driveLink: courseLinkValue(operations, "driveLink"),
    endDate: endDates[endDates.length - 1] ?? "",
    key,
    lectureManagementNote: operations.find((operation) => operation.lectureManagementNote)?.lectureManagementNote ?? "",
    linkOperationId: representative.operationId,
    operationDetail: operations.find((operation) => operation.operationDetail)?.operationDetail ?? "",
    operations,
    // 결과보고서는 과정(Course) 단위 값 — 운영 상세 화면과 같은 값을 쓴다.
    resultReportLink: operations.find((operation) => operation.courseResultReportLink?.trim())?.courseResultReportLink ?? "",
    startDate: startDates[0] ?? ""
  };
}

function pickRepresentativeOperation(operations: OperationSession[], today: Date): OperationSession {
  const todayTime = stripTime(today).getTime();
  const withDates = operations.filter((operation) => parseDate(operation.startDate) && parseDate(operation.endDate));

  const current = withDates.find((operation) => {
    const start = parseDate(operation.startDate)!.getTime();
    const end = parseDate(operation.endDate)!.getTime();
    return start <= todayTime && todayTime <= end;
  });
  if (current) return current;

  const upcoming = withDates
    .filter((operation) => parseDate(operation.startDate)!.getTime() > todayTime)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (upcoming.length > 0) return upcoming[0];

  const past = withDates.slice().sort((a, b) => b.endDate.localeCompare(a.endDate));
  if (past.length > 0) return past[0];

  return operations[0];
}

function summarizeText(
  operations: OperationSession[],
  getValue: (operation: OperationSession) => string,
  emptyFallback = "-"
): string {
  const values = unique(operations.map(getValue));
  if (values.length === 0) return emptyFallback;
  if (values.length === 1) return values[0];
  return "상이";
}

// 사용 Tool은 "ChatGPT, Claude"처럼 한 칸에 여러 개라 하나씩 나눠 선택지로 만든다.
// 그 밖의 직접입력 값(사내 자체 도구, 메모성 문구 등)은 표기가 제각각이라
// 하나하나 선택지로 두면 목록이 지저분해져 "그 외" 하나로 묶는다.
function operationFilterTools(operation: OperationSession): string[] {
  return splitToolsValue(operation.tools ?? "").map((tool) => FILTER_TOOL_BY_KEY.get(tool.toLowerCase()) ?? 그외_TOOL);
}

function buildToolFilterOptions(operations: OperationSession[]): string[] {
  const tools = operations.flatMap(operationFilterTools);
  const hasOther = tools.includes(그외_TOOL);
  return [전체_TOOL, ...unique(tools.filter((tool) => tool !== 그외_TOOL)), ...(hasOther ? [그외_TOOL] : [])];
}

function operationMatchesTool(operation: OperationSession, toolFilter: string): boolean {
  return operationFilterTools(operation).includes(toolFilter);
}

// 과정명 아래 보조 표시용. 회차마다 값이 달라도 "상이" 대신 쓰는 Tool을 모두 모아 보여준다.
function summarizeTools(operations: OperationSession[]): string {
  return unique(operations.flatMap((operation) => splitToolsValue(operation.tools ?? ""))).join(", ");
}

function resolveOnsiteOm(operation: OperationSession): string {
  if (operation.onsiteRequired !== "Y") return "";
  return operation.onsiteOm || operation.om;
}

function resolveEducationDays(operation: OperationSession): string {
  if (operation.educationDays.trim()) return operation.educationDays;
  return operation.sessionDurationDays !== null ? `${operation.sessionDurationDays}` : "";
}

function sumEducationDays(operations: OperationSession[]): string {
  const total = operations.reduce((sum, operation) => {
    const days = Number(resolveEducationDays(operation));
    return Number.isFinite(days) ? sum + days : sum;
  }, 0);
  return `${total}`;
}

function summarizeInstructors(operations: OperationSession[]): string {
  const names = unique(operations.flatMap((operation) => splitPersonNames(operation.instructors, "")));

  if (names.length === 0) return "-";
  if (names.length === 1) return names[0];

  const firstRoundOperation = pickEarliestOperation(operations);
  const firstRoundNames = splitPersonNames(firstRoundOperation.instructors, "").filter(Boolean);
  const primaryName = firstRoundNames[0] ?? names[0];

  return `${primaryName} 외 ${names.length - 1}명`;
}

function pickEarliestOperation(operations: OperationSession[]): OperationSession {
  const withDates = operations.filter((operation) => parseDate(operation.startDate));
  if (withDates.length === 0) return operations[0];
  return withDates.slice().sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
}

function satisfactionValues(
  operations: OperationSession[],
  getValue: (operation: OperationSession) => string
): number[] {
  return operations
    .map((operation) => satisfactionNumber(getValue(operation)))
    .filter((value): value is number => value !== null);
}

function isUpcoming(operation: OperationSession, today: Date) {
  const start = parseDate(operation.startDate);
  return start ? start.getTime() > stripTime(today).getTime() : false;
}

function isOngoing(operation: OperationSession, today: Date) {
  const start = parseDate(operation.startDate);
  const end = parseDate(operation.endDate);
  if (!start || !end) return false;
  const todayTime = stripTime(today).getTime();
  return start.getTime() <= todayTime && todayTime <= end.getTime();
}

function isPast(operation: OperationSession, today: Date) {
  const end = parseDate(operation.endDate);
  return end ? end.getTime() < stripTime(today).getTime() : false;
}

function overlapsRange(operation: OperationSession, startValue: string, endValue: string) {
  const start = parseDate(startValue);
  const end = parseDate(endValue);
  const operationStart = parseDate(operation.startDate);
  const operationEnd = parseDate(operation.endDate);

  if (!start || !end || !operationStart || !operationEnd) return true;

  return operationStart.getTime() <= end.getTime() && start.getTime() <= operationEnd.getTime();
}

function getMonthRange(date: Date, offset: number) {
  const start = new Date(date.getFullYear(), date.getMonth() + offset, 1);
  const end = new Date(date.getFullYear(), date.getMonth() + offset + 1, 0);

  return { start: formatDate(start), end: formatDate(end) };
}

function getQuarterRange(date: Date) {
  const quarterStartMonth = Math.floor(date.getMonth() / 3) * 3;
  const start = new Date(date.getFullYear(), quarterStartMonth, 1);
  const end = new Date(date.getFullYear(), quarterStartMonth + 3, 0);

  return { start: formatDate(start), end: formatDate(end) };
}

function getYearRange(date: Date) {
  return {
    start: `${date.getFullYear()}-01-01`,
    end: `${date.getFullYear()}-12-31`
  };
}

function parseDate(value: string) {
  if (!value) return null;
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function stripTime(value: Date) {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

function formatDate(value: Date) {
  const year = value.getFullYear();
  const month = `${value.getMonth() + 1}`.padStart(2, "0");
  const day = `${value.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatMoney(value: number | null): string {
  if (value === null) return "-";
  return new Intl.NumberFormat("ko-KR").format(value);
}

function formatShortMoney(value: number): string {
  if (value >= 100000000) return `${(value / 100000000).toFixed(1)}억`;
  if (value >= 10000) return `${Math.round(value / 10000).toLocaleString("ko-KR")}만`;
  return value.toLocaleString("ko-KR");
}

function average(values: number[]) {
  if (values.length === 0) return null;
  return (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2);
}

function unique(values: string[]) {
  return Array.from(new Set(values.filter(Boolean))).sort(compareStableText);
}

function compareStableText(a: string, b: string) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
