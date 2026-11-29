import { notFound, redirect } from "next/navigation";
import { InstructorWikiDetail } from "@/features/wiki/InstructorWikiDetail";
import {
  aggregateInstructors,
  applyNotionLinks,
  restrictEntryToBackedSessions,
  type InstructorWikiEntry
} from "@/features/wiki/instructorWikiModel";
import { resolveSessionIsAdmin } from "@/lib/auth/requireAdminSession";
import { requireWorkspaceSession } from "@/lib/auth/requireWorkspaceSession";
import { getCoachRepository } from "@/lib/data/coachRepositoryFactory";
import { getInstructorEngagementRepository } from "@/lib/data/instructorEngagementRepositoryFactory";
import {
  getInstructorNote,
  getInstructorNoteByNotionNo,
  listInstructorNotes,
  resolveNotionLinkTargets
} from "@/lib/data/instructorWikiStore";
import { getOperationRepository } from "@/lib/data/operationRepositoryFactory";
import { runCoachPublicRequest } from "@/lib/data/coachPublicComposition";

export const dynamic = "force-dynamic";

interface InstructorWikiDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function InstructorWikiDetailPage({ params }: InstructorWikiDetailPageProps) {
  await requireWorkspaceSession();
  // 강사 위키는 OM 전원이 보되, 노션 강사 연결(관리자 전용 API)은 관리자에게만 보인다.
  const isAdmin = await resolveSessionIsAdmin();
  return runCoachPublicRequest(() => renderInstructorWikiDetailPage(params, isAdmin));
}

async function renderInstructorWikiDetailPage(params: InstructorWikiDetailPageProps["params"], isAdmin: boolean) {
  const { id } = await params;

  // 주소는 노션 NO가 정본이다(동명이인까지 구분됨). 숫자가 아니면 노션에 없는 강사이거나
  // 예전 이름 주소로 들어온 것이라 이름으로 찾는다.
  const notionNo = /^\d+$/.test(id) ? Number(id) : null;
  const notes = await listInstructorNotes();
  const linkTargets = resolveNotionLinkTargets(notes);

  const noteByNo = notionNo === null ? null : await getInstructorNoteByNotionNo(notionNo);
  if (notionNo !== null && !noteByNo?.instructorName) {
    notFound();
  }

  const name = noteByNo?.instructorName?.trim() || safeDecode(id);

  // 이름 주소로 들어왔고 그 표기가 노션 강사에 연결돼 있으면 정본 주소로 보낸다.
  if (notionNo === null) {
    const linkedTo = linkTargets[name];
    if (linkedTo && linkedTo !== name) {
      const target = notes.find((note) => (note.instructorName ?? "").trim() === linkedTo);
      redirect(
        target?.notionNo !== undefined
          ? `/instructor-wiki/${target.notionNo}`
          : `/instructor-wiki/${encodeURIComponent(linkedTo)}`
      );
    }
  }

  let entry: InstructorWikiEntry | undefined;
  try {
    const operations = await getOperationRepository().listOperations();
    entry = applyNotionLinks(aggregateInstructors(operations), linkTargets).find((item) => item.name === name);
    if (entry && notionNo !== null) entry.notionNo = notionNo;
  } catch {
    entry = undefined;
  }

  // 운영 배정 이력이 없어도 노션 강사 DB에 있으면 상세를 연다(코스는 빈 상태로).
  // 목록이 노션 명단 기준이라, 여기서 막으면 목록에서 클릭해도 404가 난다.
  if (!entry) {
    const note = noteByNo?.instructorName ? noteByNo : await getInstructorNote(name);
    if (note?.notion) {
      entry = {
        id: name,
        name,
        companies: [],
        courseCount: 0,
        courses: [],
        coach: null,
        categories: note.notion.categories ?? [],
        ...(note.notionNo !== undefined ? { notionNo: note.notionNo } : {})
      };
    }
  }

  if (!entry) {
    notFound();
  }

  // 투입현황은 '운영현황 출신(operationBacked)'만 보인다 — 코치 투입현황과 동일(운영현황=정본).
  // OM이 운영현황에서 강사를 골라 저장한 회차(manual-session)만 남기고, instructorsText 자유표기만 있던 회차는 뺀다.
  // 앵커는 노션 강사(InstructorNote.id). 노션에 없는 강사(이름 주소)는 앵커가 없어 거르지 않는다(현행 유지).
  // 강사 투입 읽기는 코치 공개 런타임에 항상 주입돼 있어 라이브 Mongo를 읽거나(prep·백필 후), 준비 전엔 빈 []로 degrade된다(→ 투입현황 빈칸).
  const engagementAnchorId = noteByNo?.id ?? null;
  if (engagementAnchorId) {
    try {
      const engagements = await getInstructorEngagementRepository().listEngagements(engagementAnchorId);
      const backedSessionIds = new Set(
        engagements
          .filter((item) => item.operationBacked && item.status !== "cancelled")
          .map((item) => item.operationSessionId)
          .filter((sessionId): sessionId is string => Boolean(sessionId))
      );
      entry = restrictEntryToBackedSessions(entry, backedSessionIds);
    } catch {
      // 예기치 못한 읽기 오류 → 필터 생략(전체 표시). 정상 경로(prep 전)는 throw 없이 빈 []로 degrade된다.
    }
  }

  // coach-db 연결 시 전문분야/평가/커리큘럼 보강(best-effort).
  try {
    const repository = getCoachRepository();
    const coaches = await repository.listCoaches();
    const matched = coaches.find((coach) => coach.name.trim() === entry.name.trim());
    if (matched) {
      const detail = await repository.getCoachById(matched.id);
      if (detail) {
        entry.coach = {
          coachId: detail.id,
          status: detail.status,
          workType: detail.workType,
          fields: detail.fields,
          avgRating: detail.avgRating,
          curriculums: detail.curriculums
        };
      }
    }
  } catch {
    // coach-db 미연결 → 보강 생략
  }

  // 저장값은 여기(저장소 범위 안)에서 읽어 넘긴다 — InstructorWikiDetail 안에서 읽으면 범위 밖이라 기본 저장소를 읽는다.
  // 노션 NO가 있으면 그것으로 읽는다(동명이인 구분). 없으면 운영 현황 표기라 이름으로 읽는다.
  const note = entry.notionNo !== undefined ? await getInstructorNoteByNotionNo(entry.notionNo) : await getInstructorNote(entry.name);

  return <InstructorWikiDetail allNotes={notes} canManageNotionLinks={isAdmin} entry={entry} note={note} />;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
