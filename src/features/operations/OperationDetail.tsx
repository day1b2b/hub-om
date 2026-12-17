import Link from "next/link";
import { AppSidebar } from "@/components/AppSidebar";
import { AddRoundButton } from "./AddRoundButton";
import { BulkAddRoundsButton } from "./BulkAddRoundsButton";
import { BulkEditRoundsButton } from "./BulkEditRoundsButton";
import { BulkSaveRoundsButton } from "./BulkSaveRoundsButton";
import { DeleteRoundButton } from "./DeleteRoundButton";
import { RoundOrderCell } from "./RoundOrderCell";
import { RoundReorderProvider } from "./RoundReorderProvider";
import { EditAllRoundsProvider } from "./EditAllRoundsProvider";
import { courseLinkValue } from "./courseLinkSource";
import { EditableTitleCompany } from "./EditableTitleCompany";
import { EditableCourseNameItem } from "./EditableCourseNameItem";
import { EditableCourseLectureManagementRow } from "./EditableCourseLectureManagementRow";
import { EditableCourseReportLinkRow } from "./EditableCourseReportLinkRow";
import { EditableInfoItem } from "./EditableInfoItem";
import { EditableOnsiteOmCell } from "./EditableOnsiteOmCell";
import { EditableResourceRow } from "./EditableResourceRow";
import { EditableRoundResourceCell } from "./EditableRoundResourceCell";
import { EditableSessionNamesCell } from "./EditableSessionNamesCell";
import { EditableSessionRegionCell } from "./EditableSessionRegionCell";
import { EditableSessionScheduleCell } from "./EditableSessionScheduleCell";
import { EditableToolsItem } from "./EditableToolsItem";
import { InstructorContractRequestSection } from "./InstructorContractRequestSection";
import { CourseInvoiceRequestSection } from "./CourseInvoiceRequestSection";
import { resolveCourseStage } from "./courseStage";
import { seoulTodayKey } from "@/lib/coaches/coachActivity";
import { CourseNotesWorkspace } from "./CourseNotesWorkspace";
import { OnsiteRequiredConditionSelect } from "./OnsiteRequiredConditionSelect";
import { OperationDiscussionPanel } from "./OperationDiscussionPanel";
import { ResultReportConditionSelect } from "./ResultReportConditionSelect";
import { SatisfactionAnalysisButton } from "./SatisfactionAnalysisButton";
import { SatisfactionSurveyConditionSelect } from "./SatisfactionSurveyConditionSelect";
import type {
  OperationSession
} from "@/lib/data/operationTypes";
import type {
  OperationCollaboration,
  OperationDiscussionItem
} from "@/lib/data/operationCollaboration";
import { isSameCourse } from "@/lib/data/operationCalculations";
import { COACH_NOT_REQUESTED_LABEL } from "@/lib/data/omRequest/coachRequestStatus";
import { COURSE_CATEGORY_GROUPS } from "@/lib/data/omRequest/omCourseCategoryOptions";
import type { OnsiteOmPartOptions } from "@/lib/data/onsiteOmPartOptions";
import type { PersonOptions } from "@/lib/data/personOptions";
import { displayRoleAssigneeText } from "@/lib/data/roleAssignees";
import { isNavigableHref } from "@/lib/links";
import { satisfactionNumber } from "@/lib/data/satisfaction";
import { teamScopeSearchParam, type TeamScope } from "@/lib/teamScope";
import { RoundSurveyCommentsSection } from "./RoundSurveyCommentsSection";
import { buildRoundSurveyComments } from "./roundSurveyComments";
import type { SessionSurveyResult } from "@/lib/data/sessionSurveyResultTypes";

const SHOW_OPERATION_DISCUSSION = false;
const SHOW_LECTURE_REPORTS = false;
const SHOW_READINESS_SUMMARY = false;
const SHOW_BULK_EDIT_ROUNDS = false;

const EDUCATION_FORMAT_OPTIONS = ["오프라인", "비대면", "온라인", "블렌디드", "플립러닝", "PBL", "해커톤", "검토필요"];

interface OperationDetailProps {
  coachOptions?: string[];
  /** 유일 이름(동명이인 제외) → 위키 coachId. 코치 셀 저장 시 투입(engagement) 반영에 쓴다. */
  coachNameToId?: Readonly<Record<string, string>>;
  /** 업무 요청에서 실습코치 요청이 N인 과정. 코치 칸이 비면 "미정" 대신 "없음"으로 보인다. */
  coachNotRequested?: boolean;
  collaboration: OperationCollaboration;
  extraTools?: string[];
  instructorOptions?: string[];
  /** 유일 이름(동명이인 제외) → InstructorNote.id. 강사 셀 저장 시 투입(engagement) 반영에 쓴다. */
  instructorNameToId?: Readonly<Record<string, string>>;
  /** 현장운영 OM 선택용 파트별 OM 명단(퇴사자 제외)과 처음 보여줄 내 파트. 못 읽으면 groups가 비어 전체 OM 명단으로 대신한다. */
  onsiteOmPartOptions?: OnsiteOmPartOptions;
  operation: OperationSession;
  personOptions?: PersonOptions;
  relatedOperations?: OperationSession[];
  sameCourseIdOperations?: OperationSession[];
  /** 회차별 만족도 결과(수강생 코멘트). 읽지 못하면 빈 목록 — 코멘트 칸만 빈 안내. */
  surveyResults?: readonly SessionSurveyResult[];
  /** normalizePersonKey(멤버 이름) → 팀. 강사 계약폼 "소속 및 부서장" 자동 선택용(못 읽으면 빈 객체). */
  teamByPersonKey?: Readonly<Record<string, string>>;
  teamScope: TeamScope;
}

export function OperationDetail({
  coachOptions = [],
  coachNameToId = {},
  coachNotRequested = false,
  collaboration,
  extraTools = [],
  instructorOptions = [],
  instructorNameToId = {},
  onsiteOmPartOptions = { groups: [], myPart: null },
  operation,
  personOptions = { ld: [], om: [] },
  relatedOperations = [operation],
  sameCourseIdOperations = [],
  surveyResults = [],
  teamByPersonKey = {},
  teamScope
}: OperationDetailProps) {
  const courseOperations = getCourseOperations(operation, relatedOperations);
  // 업무 순서(배정 → 계약요청 → 회고)에서 지금 어느 단계인지. 해당 칸만 강조·접기에 쓴다.
  const courseStage = resolveCourseStage(
    courseOperations.map((candidate, candidateIndex) => ({
      operationId: candidate.operationId,
      label: roundLabel(candidate, candidateIndex),
      instructors: candidate.instructors,
      startDate: candidate.startDate,
      endDate: candidate.endDate
    })),
    new Set(surveyResults.map((result) => result.operationId)),
    seoulTodayKey()
  );
  const courseGroups = getCourseGroups(operation, sameCourseIdOperations);
  const educationFormatText = aggregateUniqueValues(courseOperations, (candidate) => candidate.educationFormat);
  const requiredArchiveItems = getRequiredArchiveItems(courseOperations);
  const courseRecordId = operation.courseRecordId ?? "";
  const completedArchiveItems = requiredArchiveItems.filter((archiveItem) => archiveItem.done);
  const satisfactionSummary = getSatisfactionSummary(courseOperations);
  const teamQuery = teamScopeSearchParam(teamScope);
  const existingRoundNumbers = courseOperations
    .map((candidate) => Number(candidate.roundNo))
    .filter((roundNo) => Number.isFinite(roundNo));
  const nextRoundNo = String(Math.max(0, ...existingRoundNumbers) + 1);
  const fallbackOperationId =
    courseOperations.find((candidate) => candidate.operationId !== operation.operationId)?.operationId ?? null;
  // "1회차는 삭제 불가" 보호는 과정당 1회차가 유일할 때만 건다 — 중복 생성된 경우(예: om-request
  // 중복 접수 후 잔존) 둘 다 보호되면 화면에서 중복을 정리할 방법이 없어진다. API도 동일하게 확인한다.
  const firstRoundSiblingCount = courseOperations.filter((candidate) => candidate.roundNo.trim() === "1").length;
  // 과정명(과정ID 단위)은 코스ID명(코스ID 단위)보다 좁다 — 같은 코스ID라도 커리큘럼이 다르면
  // 과정명은 따로 가야 하므로 이 과정(courseOperations)의 회차에만 반영한다.
  const courseOperationIds = courseOperations.map((candidate) => candidate.operationId);

  return (
    <main className="dashboard-shell">
      <AppSidebar label="Course detail" teamScope={teamScope} />

      <section className="content operation-detail-content">
        <header className="page-header detail-header">
          <div className="title-row">
            <EditableTitleCompany companyName={operation.companyName} operationId={operation.operationId} />
            <h1>{operation.courseName}</h1>
            {operation.courseId ? null : <span className="title-course-id">코스ID 검토 필요</span>}
            {operation.processId ? <span className="title-tag">{operation.processId}</span> : null}
            {educationFormatText !== "확인 필요" ? <span className="title-tag">{educationFormatText}</span> : null}
            <span className="title-tag">{formatCourseDateRange(courseOperations)}</span>
            <span className="title-tag">{formatTotalEducationDays(courseOperations)}</span>
          </div>
          <div className="detail-header-actions">
            {SHOW_READINESS_SUMMARY ? (
              <span>준비도 {completedArchiveItems.length}/{requiredArchiveItems.length}</span>
            ) : null}
          </div>
        </header>

        {SHOW_LECTURE_REPORTS && collaboration.lectureReports.length > 0 ? (
          <LectureReportsByRound
            courseOperations={courseOperations}
            currentOperation={operation}
            reports={collaboration.lectureReports}
            teamQuery={teamQuery}
          />
        ) : null}

        <section className="operation-detail-layout">
          <div className="detail-primary-stack">
            <section className="detail-section compact-info-section">
              <div className="section-title">
                <h2>코스 정보 (백오피스 정보)</h2>
              </div>
              <div className="info-grid">
                <EditableInfoItem
                  displayValue={operation.courseId || "미정"}
                  fields={[{ name: "courseId", placeholder: "예: 261326", value: operation.courseId }]}
                  label="코스ID"
                  operationId={operation.operationId}
                  operationIds={courseOperationIds}
                />
                <EditableInfoItem
                  displayValue={operation.courseIdLabel || "미정"}
                  fields={[{ name: "courseIdLabel", placeholder: "예: 2026 AI 역량강화", value: operation.courseIdLabel }]}
                  label="코스ID명"
                  operationId={operation.operationId}
                  operationIds={courseOperationIds}
                />
              </div>
            </section>

            <section className="detail-section compact-info-section">
              <div className="section-title">
                <h2>과정 정보</h2>
              </div>
              <div className="info-grid">
                <EditableCourseNameItem
                  displayValue={operation.courseName || "미정"}
                  label="과정명"
                  operationIds={courseOperationIds}
                  value={operation.courseName}
                />
                <EditableInfoItem
                  displayValue={operation.educationFormat}
                  fields={[
                    { name: "educationFormat", options: EDUCATION_FORMAT_OPTIONS, type: "select", value: operation.educationFormat }
                  ]}
                  label="교육형태"
                  operationId={operation.operationId}
                  operationIds={courseOperationIds}
                />
                <EditableInfoItem
                  displayValue={operation.courseCategory || "미정"}
                  fields={[
                    {
                      name: "courseCategory",
                      optionGroups: COURSE_CATEGORY_GROUPS.map((group) => ({ label: group.major, options: group.minors })),
                      type: "select",
                      value: operation.courseCategory
                    }
                  ]}
                  label="과정 카테고리 소분류"
                  operationId={operation.operationId}
                  operationIds={courseOperationIds}
                />
                <EditableToolsItem
                  displayValue={operation.tools || "미정"}
                  extraTools={extraTools}
                  operationId={operation.operationId}
                  operationIds={courseOperationIds}
                  value={operation.tools}
                />
                <ResultReportConditionSelect
                  rounds={courseOperations.map((candidate) => ({
                    hasResultReport: candidate.hasResultReport,
                    operationId: candidate.operationId
                  }))}
                />
                <SatisfactionSurveyConditionSelect
                  rounds={courseOperations.map((candidate) => ({
                    hasSatisfactionSurvey: candidate.hasSatisfactionSurvey,
                    operationId: candidate.operationId
                  }))}
                />
              </div>
            </section>
          </div>

          <div className="detail-side-stack">
            <section className="detail-section compact-info-section">
              <div className="section-title">
                <h2>담당자</h2>
              </div>
              <div className="info-grid info-grid--row">
                <EditableInfoItem
                  displayValue={operation.om || "미정"}
                  fields={[{ name: "om", options: personOptions.om, type: "name-select", value: operation.om }]}
                  label="OM"
                  operationId={operation.operationId}
                  operationIds={courseOperationIds}
                />
                <EditableInfoItem
                  displayValue={operation.ld || "미정"}
                  fields={[{ name: "ld", options: personOptions.ld, type: "name-select", value: operation.ld }]}
                  label="LD"
                  operationId={operation.operationId}
                  operationIds={courseOperationIds}
                />
                <OnsiteRequiredConditionSelect
                  rounds={courseOperations.map((candidate) => ({
                    onsiteRequired: candidate.onsiteRequired,
                    operationId: candidate.operationId
                  }))}
                />
              </div>
            </section>

            <section className="detail-section compact-info-section">
              <div className="section-title">
                <h2>지표</h2>
              </div>
              <div className="info-grid">
                <InfoItem label="만족도(평균)" value={satisfactionSummary.totalAverage ?? "미입력"} />
                <InfoItem label="매출" value={formatMoney(operation.revenue)} />
              </div>
            </section>

            <section className="detail-section resource-status-section required-items-section" id="links">
              <div className="resource-card-grid">
                <div className="resource-summary-card">
                  <div className="archive-item-list" aria-label="아카이브 필수 항목">
                    {requiredArchiveItems.map((archiveItem) => (
                      <EditableResourceRow
                        done={archiveItem.done}
                        doneText={archiveItem.doneText}
                        field={archiveItem.field}
                        isLink
                        key={archiveItem.label}
                        label={archiveItem.label}
                        missingText={archiveItem.missingText}
                        operationIds={courseOperationIds}
                        placeholder="https://"
                        value={archiveItem.value}
                      />
                    ))}
                    {courseRecordId ? (
                      <>
                        <EditableCourseReportLinkRow courseRecordId={courseRecordId} value={operation.courseResultReportLink ?? ""} />
                        <EditableCourseLectureManagementRow
                          courseRecordId={courseRecordId}
                          lectureManagementLink={operation.courseLectureManagementLink ?? ""}
                          lectureManagementNote={operation.courseLectureManagementNote ?? ""}
                        />
                      </>
                    ) : null}
                  </div>
                </div>
              </div>
            </section>
          </div>

          <section className="detail-section course-sessions-section">
            <EditAllRoundsProvider>
            <div className="section-title">
              <h2>회차 목록</h2>
              <div className="course-sessions-header-actions">
                <SatisfactionAnalysisButton courseId={operation.courseId} />
                <AddRoundButton
                  baseCoach={operation.coach}
                  baseInstructors={operation.instructors}
                  baseOperationId={operation.operationId}
                  baseRegion={operation.region}
                  baseTimeText={operation.timeText}
                  coachOptions={coachOptions}
                  instructorOptions={instructorOptions}
                  nextRoundNo={nextRoundNo}
                />
                <BulkAddRoundsButton
                  baseOperationId={operation.operationId}
                  existingRoundNumbers={existingRoundNumbers}
                  instructorOptions={instructorOptions}
                />
                <Link className="company-wiki-jump-link" href={companyWikiHref(operation)}>기업 위키로 이동</Link>
                {SHOW_BULK_EDIT_ROUNDS && courseOperations.length > 1 ? <BulkEditRoundsButton /> : null}
              </div>
            </div>
            <RoundReorderProvider
              baseOperationId={operation.operationId}
              rounds={courseOperations.map((candidate, candidateIndex) => ({
                label: roundLabel(candidate, candidateIndex),
                operationId: candidate.operationId,
                roundNo: candidate.roundNo
              }))}
            >
            <div className="session-table-wrap">
              <table className="session-table">
                <thead>
                  <tr>
                    <th>회차</th>
                    <th>OM</th>
                    <th>현장운영</th>
                    <th>장소</th>
                    <th>일정 / 시간</th>
                    <th>강사</th>
                    <th>실습코치</th>
                    <th>만족도</th>
                    <th>패들렛</th>
                    <th>삭제</th>
                  </tr>
                </thead>
                <tbody>
                  {courseOperations.map((courseOperation, index) => (
                    <tr
                      className={courseOperation.operationId === operation.operationId ? "current-session" : undefined}
                      key={courseOperation.operationId}
                    >
                      <RoundOrderCell
                        href={`/operations/${courseOperation.operationId}${teamQuery}`}
                        label={roundLabel(courseOperation, index)}
                        operationId={courseOperation.operationId}
                        reorderable={courseOperations.length > 1}
                      />
                      <td>{displayRoleAssigneeText(courseOperation.om, "배정필요")}</td>
                      <EditableOnsiteOmCell
                        coachOptions={coachOptions}
                        om={courseOperation.om}
                        onsiteOm={courseOperation.onsiteOm}
                        onsiteRequired={courseOperation.onsiteRequired}
                        operationId={courseOperation.operationId}
                        options={personOptions.om}
                        partOptions={onsiteOmPartOptions}
                      />
                      <EditableSessionRegionCell operationId={courseOperation.operationId} region={courseOperation.region} />
                      <EditableSessionScheduleCell
                        educationDates={courseOperation.educationDates}
                        endDate={courseOperation.endDate}
                        operationId={courseOperation.operationId}
                        startDate={courseOperation.startDate}
                        timeText={courseOperation.timeText}
                      />
                      <EditableSessionNamesCell
                        field="instructors"
                        label="강사"
                        nameToId={instructorNameToId}
                        operationId={courseOperation.operationId}
                        options={instructorOptions}
                        placeholder="강사명 (여러 명은 콤마로 구분)"
                        unmatchedHint="등록된 강사 명단과 이름이 달라요. 강사DB 노션을 확인해주세요."
                        value={courseOperation.instructors}
                      />
                      <EditableSessionNamesCell
                        emptyLabel={coachNotRequested ? COACH_NOT_REQUESTED_LABEL : "미정"}
                        field="coach"
                        label="실습코치"
                        nameToId={coachNameToId}
                        operationId={courseOperation.operationId}
                        options={coachOptions}
                        placeholder="실습코치명 (여러 명은 콤마로 구분)"
                        unmatchedHint="등록된 실습코치 명단과 이름이 달라요. 실습코치DB 노션을 확인해주세요."
                        value={courseOperation.coach}
                      />
                      <td>
                        <SessionMetricPill
                          doneText={courseOperation.avgSatisfaction}
                          missingText={courseOperation.hasSatisfactionSurvey === "불필요" ? "없음" : "미입력"}
                          muted={courseOperation.hasSatisfactionSurvey === "불필요"}
                        />
                      </td>
                      <EditableRoundResourceCell
                        done={isNavigableHref(courseOperation.padletLink)}
                        field="padletLink"
                        label="패들렛"
                        operationId={courseOperation.operationId}
                        value={courseOperation.padletLink}
                      />
                      <td>
                        <DeleteRoundButton
                          fallbackOperationId={fallbackOperationId}
                          isCurrent={courseOperation.operationId === operation.operationId}
                          isFirstRound={courseOperation.roundNo.trim() === "1" && firstRoundSiblingCount <= 1}
                          isLastRound={courseOperations.length === 1}
                          operationId={courseOperation.operationId}
                          roundLabel={roundLabel(courseOperation, index)}
                          teamQuery={teamQuery}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </RoundReorderProvider>
            {SHOW_BULK_EDIT_ROUNDS ? <BulkSaveRoundsButton /> : null}
            </EditAllRoundsProvider>
          </section>
          {/* 회차 목록 → 현장 인사이트(교육 후) → 메모 → … → 강사 계약 현황 | 계산서 발행 요청 현황(맨 아래, 반반). 후보 강사는 강사 위키 "강사 추천"에서 본다. */}
          <RoundSurveyCommentsSection
            pendingLabels={courseStage.pendingSurveyLabels}
            rows={buildRoundSurveyComments(
              courseOperations.map((candidate, candidateIndex) => ({ operationId: candidate.operationId, label: roundLabel(candidate, candidateIndex) })),
              surveyResults
            )}
            stage={courseStage.stage}
          />
          <CourseNotesWorkspace
            className="wide-detail-section"
            commonNote={operation.courseCommonNote}
            operationId={operation.operationId}
          />

          {courseGroups.length > 0 ? (
            <section className="detail-section course-groups-section">
              <div className="section-title">
                <h2>연관 과정 바로가기 (코스 ID {operation.courseId})</h2>
                <span>{courseGroups.length}개 과정</span>
              </div>
              <ul className="course-group-list">
                {courseGroups.map((group) => (
                  <li className="course-group-item" key={group.key}>
                    <Link href={`/operations/${group.operations[0].operationId}${teamQuery}`}>{group.courseName}</Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {SHOW_OPERATION_DISCUSSION && (
            <section className="detail-section wide-detail-section slack-discussion-section" id="discussions">
              <OperationDiscussionPanel
                availability={collaboration.discussionSourceAvailability}
                companyName={operation.companyName}
                diagnostics={collaboration.discussionDiagnostics}
                emailCandidates={collaboration.discussionEmailCandidates}
                initialItems={collaboration.discussionReferences}
                issues={collaboration.discussionIssues}
                key={operation.operationId}
                operationId={operation.operationId}
                status={collaboration.discussionStatus}
              />
            </section>
          )}

          <InstructorContractRequestSection courseOperations={courseOperations} stage={courseStage.stage} teamByPersonKey={teamByPersonKey} />
          <CourseInvoiceRequestSection
            companyId={operation.companyId}
            companyName={operation.companyName}
            courseId={operation.courseId}
            courseIdLabel={operation.courseIdLabel}
          />
        </section>
      </section>
    </main>
  );
}

// 기업위키는 ?companyId=…&company=…로 들어오면 그 기업 상세를 바로 연다(companyId 우선, 없으면 기업명).
function companyWikiHref(operation: OperationSession): string {
  const params = new URLSearchParams();
  if (operation.companyId?.trim()) params.set("companyId", operation.companyId.trim());
  if (operation.companyName.trim()) params.set("company", operation.companyName.trim());
  const query = params.toString();
  return query ? `/company-wiki?${query}` : "/company-wiki";
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="info-item">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

interface ArchiveReadinessItem {
  done: boolean;
  doneText: string;
  field: "driveLink" | "operationDetail";
  href?: string;
  label: string;
  missingText: string;
  value: string;
}

function LectureReportsByRound({
  courseOperations,
  currentOperation,
  reports,
  teamQuery
}: {
  courseOperations: OperationSession[];
  currentOperation: OperationSession;
  reports: OperationDiscussionItem[];
  teamQuery: string;
}) {
  if (reports.length === 0) {
    return null;
  }

  const groupedReports = groupLectureReportsByRound(reports, currentOperation);

  return (
    <section className="detail-section course-report-section">
      <div className="course-report-list">
        {groupedReports.map((group) => {
          const courseOperation = findCourseOperationByRound(courseOperations, group.roundNo);
          const courseOperationIndex = courseOperation
            ? courseOperations.findIndex((candidate) => candidate.operationId === courseOperation.operationId)
            : -1;

          return (
            <div className="course-report-row" key={group.roundNo}>
              <div className="course-report-title">
                <strong>회차별 운영보고</strong>
              </div>
              <div className="course-report-items">
                {group.items.map((report) => (
                  <a className="course-report-link" href={report.sourceUrl} key={report.id} rel="noreferrer" target="_blank">
                    <span>{formatShortDateTime(report.occurredAt)}</span>
                    <strong>{discussionTitleWithoutCompany(report.title, currentOperation.companyName)}</strong>
                  </a>
                ))}
              </div>
              <div className="course-report-round">
                {courseOperation ? (
                  <Link href={`/operations/${courseOperation.operationId}${teamQuery}`}>
                    {roundLabel(courseOperation, courseOperationIndex >= 0 ? courseOperationIndex : 0)}
                  </Link>
                ) : (
                  <strong>{group.label}</strong>
                )}
                <span>{group.items.length}건</span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// 드라이브·싱크업은 과정 단위 값으로 보여 준다(courseLinkSource.ts) — 지금 회차에만 값이 없다고 "링크 없음"이 되지 않게.
function getRequiredArchiveItems(courseOperations: OperationSession[]): ArchiveReadinessItem[] {
  const drive = courseLinkValue(courseOperations, "driveLink");
  const syncup = courseLinkValue(courseOperations, "operationDetail");

  return [
    {
      done: Boolean(drive),
      doneText: "등록됨",
      field: "driveLink",
      href: drive,
      label: "드라이브",
      missingText: "링크 없음",
      value: drive
    },
    {
      done: Boolean(syncup),
      doneText: "등록됨",
      field: "operationDetail",
      href: syncup,
      label: "싱크업",
      missingText: "링크 없음",
      value: syncup
    }
  ];
}

function SessionMetricPill({
  doneText,
  missingText,
  muted = false
}: {
  doneText: string;
  missingText: string;
  muted?: boolean;
}) {
  const isDone = Boolean(doneText.trim());
  const variant = isDone ? "done" : muted ? "muted" : "needed";

  return <span className={`archive-pill ${variant}`}>{isDone ? doneText : missingText}</span>;
}

function formatMoney(value: number | null): string {
  if (value === null) return "-";
  return `${new Intl.NumberFormat("ko-KR").format(value)}원`;
}

function groupLectureReportsByRound(reports: OperationDiscussionItem[], currentOperation: OperationSession) {
  const fallbackRoundNo = normalizeRoundNo(currentOperation.roundNo) || "current";
  const groups = new Map<string, { items: OperationDiscussionItem[]; label: string; roundNo: string }>();

  for (const report of reports) {
    const roundNo = extractReportRoundNo(report) || fallbackRoundNo;
    const label = roundNo === "current"
      ? (currentOperation.roundNo ? `${currentOperation.roundNo}회차` : "현재 회차")
      : `${roundNo}회차`;
    const group = groups.get(roundNo) ?? { items: [], label, roundNo };

    group.items.push(report);
    groups.set(roundNo, group);
  }

  return [...groups.values()]
    .map((group) => ({
      ...group,
      items: [...group.items].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    }))
    .sort((a, b) => compareRoundGroup(a.roundNo, b.roundNo));
}

function extractReportRoundNo(report: OperationDiscussionItem) {
  return normalizeRoundNo(`${report.title} ${report.summary ?? ""}`);
}

function normalizeRoundNo(value: string) {
  return value.match(/(\d{1,2})\s*(회차|차수|주차|차)/)?.[1] ?? "";
}

function compareRoundGroup(a: string, b: string) {
  const aNumber = Number(a);
  const bNumber = Number(b);

  if (Number.isFinite(aNumber) && Number.isFinite(bNumber) && aNumber !== bNumber) {
    return aNumber - bNumber;
  }

  return a.localeCompare(b);
}

function findCourseOperationByRound(operations: OperationSession[], roundNo: string) {
  const normalizedRoundNo = Number(roundNo);

  if (!Number.isFinite(normalizedRoundNo)) {
    return null;
  }

  return operations.find((operation) => Number(operation.roundNo) === normalizedRoundNo) ?? null;
}

function formatShortDateTime(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat("ko-KR", {
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(date);
}

function discussionTitleWithoutCompany(title: string, companyName: string): string {
  const normalizedCompany = companyName.trim();

  if (!normalizedCompany) return title;

  return title
    .replace(new RegExp(`^${escapeRegExp(normalizedCompany)}\\s*[-_/|:]?\\s*`, "i"), "")
    .trim() || title;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function formatCourseDateRange(courseOperations: OperationSession[]): string {
  const startDates = courseOperations.map((candidate) => candidate.startDate).filter(Boolean).sort();
  const endDates = courseOperations.map((candidate) => candidate.endDate).filter(Boolean).sort();
  const start = startDates[0];
  const end = endDates[endDates.length - 1];

  if (!start || !end) return "확인 필요";

  return start === end ? start : `${start} ~ ${end}`;
}

function aggregateUniqueValues(
  operations: OperationSession[],
  mapper: (operation: OperationSession) => string
): string {
  const uniqueValues = [...new Set(operations.map(mapper).map((value) => value.trim()).filter(Boolean))];

  if (uniqueValues.length === 0) return "확인 필요";

  return uniqueValues.join(", ");
}

function formatTotalEducationDays(operations: OperationSession[]): string {
  const totalDays = operations.reduce(
    (sum, candidate) =>
      sum + (candidate.educationDates.length > 0 ? candidate.educationDates.length : candidate.sessionDurationDays ?? 0),
    0
  );

  return totalDays > 0 ? `총 ${totalDays}일` : "확인 필요";
}

function getCourseOperations(operation: OperationSession, relatedOperations: OperationSession[]): OperationSession[] {
  const baseOperations = relatedOperations.filter((candidate) => isSameCourse(candidate, operation));

  const uniqueOperations = new Map<string, OperationSession>();

  for (const candidate of baseOperations) {
    uniqueOperations.set(candidate.operationId, candidate);
  }

  if (!uniqueOperations.has(operation.operationId)) {
    uniqueOperations.set(operation.operationId, operation);
  }

  return [...uniqueOperations.values()].sort(compareCourseOperation);
}

interface CourseGroup {
  courseName: string;
  key: string;
  operations: OperationSession[];
}

function getCourseGroups(operation: OperationSession, sameCourseIdOperations: OperationSession[]): CourseGroup[] {
  const currentGroupKey = courseGroupKey(operation);
  const groups = new Map<string, CourseGroup>();

  for (const candidate of sameCourseIdOperations) {
    const key = courseGroupKey(candidate);
    if (key === currentGroupKey) continue;

    const group = groups.get(key) ?? { courseName: candidate.courseName, key, operations: [] };
    group.operations.push(candidate);
    groups.set(key, group);
  }

  for (const group of groups.values()) {
    group.operations.sort(compareCourseOperation);
  }

  return [...groups.values()].sort((a, b) => a.courseName.localeCompare(b.courseName));
}

function courseGroupKey(operation: OperationSession): string {
  return `${operation.companyName}__${operation.courseId}__${operation.courseName}`;
}

function compareCourseOperation(a: OperationSession, b: OperationSession): number {
  const aRound = Number(a.roundNo);
  const bRound = Number(b.roundNo);

  if (Number.isFinite(aRound) && Number.isFinite(bRound) && aRound !== bRound) {
    return aRound - bRound;
  }

  if (a.startDate !== b.startDate) {
    return a.startDate.localeCompare(b.startDate);
  }

  return a.operationId.localeCompare(b.operationId);
}

function roundLabel(operation: OperationSession, index: number): string {
  if (operation.roundNo) return `${operation.roundNo}회차`;
  return `${index + 1}번째`;
}

function getSatisfactionSummary(operations: OperationSession[]) {
  const totalValues = operations.map((operation) => satisfactionNumber(operation.avgSatisfaction)).filter(isNumber);
  const instructorValues = operations.map((operation) => satisfactionNumber(operation.instructorSatisfaction)).filter(isNumber);

  return {
    instructorAverage: averageSatisfaction(instructorValues),
    instructorCount: instructorValues.length,
    totalAverage: averageSatisfaction(totalValues),
    totalCount: totalValues.length
  };
}

function averageSatisfaction(values: number[]) {
  if (values.length === 0) return null;

  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  return average.toFixed(2);
}

function isNumber(value: number | null): value is number {
  return value !== null;
}
