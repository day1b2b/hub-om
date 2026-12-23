"use client";

import Link from "next/link";
import { useState } from "react";
import { lockBrowserDrafts } from "@/lib/privacy/browserDraftRuntime";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { useCanAccessSatisfactionMatching, useIsAdmin } from "@/lib/auth/RoleContext";
import { SUPPLY_ADMIN_ONLY } from "@/lib/auth/supplyAccessPolicy";
import type { TeamScope } from "@/lib/teamScope";

interface AppSidebarProps {
  label?: string;
  teamScope: TeamScope;
}

export function AppSidebar({ label = "Operations", teamScope }: AppSidebarProps) {
  const pathname = usePathname();
  const { data: session } = useSession();
  const isAdmin = useIsAdmin();
  const canAccessSatisfactionMatching = useCanAccessSatisfactionMatching();
  const displayName = session?.user?.name || session?.user?.email || "";
  void teamScope;
  void label;
  const isDatabaseAdminPage = pathname?.startsWith("/admin/database") ?? false;
  const isImportAdminPage = pathname?.startsWith("/admin/imports") ?? false;
  const isSyncAdminPage = pathname?.startsWith("/admin/sync") ?? false;
  const isUsersAdminPage = pathname?.startsWith("/admin/users") ?? false;
  const isSatisfactionPreviewPage = pathname?.startsWith("/admin/satisfaction-preview") ?? false;
  const isCourseNameRestorePage = pathname?.startsWith("/admin/course-name-restore") ?? false;
  const isEngagementDiagnosisPage = pathname?.startsWith("/admin/engagement-diagnosis") ?? false;
  const isMyDashboardPage = pathname === "/me";
  const isInstructorWikiPage = pathname === "/instructor-wiki";
  const isCompanyWikiPage = pathname === "/company-wiki";
  const isAnnouncementsPage = pathname?.startsWith("/announcements") ?? false;
  const isQuickLinksPage = pathname?.startsWith("/quick-links") ?? false;
  const isCreatePage = pathname === "/operations/new";
  const isOperationsPage = pathname === "/operations" || (pathname?.startsWith("/operations/") && !isCreatePage);
  const isCoachSchedulePage = pathname === "/coaches/schedule";
  const isCoachMyPage = pathname === "/coaches/my-page";
  const isCoachAdminPage = pathname === "/coaches/admin";
  const isCoachListPage =
    pathname === "/coaches" ||
    ((pathname?.startsWith("/coaches/") ?? false) && !isCoachSchedulePage && !isCoachMyPage && !isCoachAdminPage);
  const isResourcesPage = pathname === "/resources";
  const isEggRentalPage = pathname?.startsWith("/eggs") ?? false;
  const isMicRentalPage = pathname?.startsWith("/mics") ?? false;
  // 운영물품 관리는 접을 수 있게 두되, 지금은 펼친 상태가 기본이다
  const [supplyOpen, setSupplyOpen] = useState(true);
  // 1080px 이하(휴대폰·좁은 창)에서만 쓰는 메뉴 펼침 상태. 데스크톱에서는 버튼이 숨겨져 영향이 없다
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const isOmManagePage = pathname?.startsWith("/om-request/manage") ?? false;
  const isOmRequestPage = !isOmManagePage && (pathname?.startsWith("/om-request") ?? false);

  return (
    <aside className={mobileMenuOpen ? "sidebar sidebar--menu-open" : "sidebar"} aria-label="hub-om 메뉴">
      <Link className="brand" href="/dashboard">
        <div>
          <strong>Hello{displayName ? `, ${displayName}` : ""}!</strong>
        </div>
      </Link>
      <button
        type="button"
        className="sidebar-menu-toggle"
        aria-controls="hub-om-nav-list"
        aria-expanded={mobileMenuOpen}
        onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
      >
        {mobileMenuOpen ? "✕ 닫기" : "☰ 메뉴"}
      </button>
      {displayName ? (
        <button
          type="button"
          className="sidebar-signout"
          onClick={() => { lockBrowserDrafts(); void signOut({ redirectTo: "/sign-in" }); }}
        >
          로그아웃
        </button>
      ) : null}
      <nav
        className="nav-list"
        id="hub-om-nav-list"
        onClick={(event) => {
          // 모바일에서 메뉴를 고르면 펼친 메뉴를 닫는다
          if ((event.target as HTMLElement).closest("a")) setMobileMenuOpen(false);
        }}
      >
        <div className="nav-section">
          <div className="nav-section-title">대시보드</div>
          <Link className={isMyDashboardPage ? "active" : ""} data-icon="👤" href="/me">내 대시보드</Link>
          <Link className={pathname === "/dashboard" ? "active" : ""} data-icon="📊" href="/dashboard">대시보드(전체)</Link>
        </div>

        <div className="nav-section">
          <div className="nav-section-title">운영 요청</div>
          <Link className={isOmRequestPage ? "active" : ""} data-icon="📋" href="/om-request">업무 요청</Link>
          <Link className={isOmManagePage ? "active" : ""} data-icon="☑" href="/om-request/manage">담당 관리</Link>
          <Link className={isResourcesPage ? "active" : ""} data-icon="📁" href="/resources">과정 캘린더</Link>
        </div>

        <div className="nav-section">
          <div className="nav-section-title">운영 현황</div>
          <Link className={isOperationsPage ? "active" : ""} data-icon="⭐" href="/operations">운영 현황</Link>
        </div>

        {!SUPPLY_ADMIN_ONLY || isAdmin ? (
          <div className="nav-section">
            <button
              type="button"
              className="nav-section-title nav-section-toggle"
              aria-expanded={supplyOpen}
              onClick={() => setSupplyOpen(!supplyOpen)}
            >
              <span className="nav-section-caret" aria-hidden="true">
                {supplyOpen ? "▾" : "▸"}
              </span>
              운영물품 관리
            </button>
            {supplyOpen ? (
              <>
                <Link className={isEggRentalPage ? "active" : ""} data-icon="📶" href="/eggs">에그 대여</Link>
                <Link className={isMicRentalPage ? "active" : ""} data-icon="🎤" href="/mics">마이크 대여</Link>
              </>
            ) : null}
          </div>
        ) : null}

        {isAdmin ? <div className="nav-section nav-section-locked">
          <div className="nav-section-title">전체 활동</div>
          <Link className={pathname === "/usage" ? "active" : ""} data-icon="📊" href="/usage">오늘의 이용 현황</Link>
          <Link className={pathname === "/changes" ? "active" : ""} data-icon="📝" href="/changes">전체 변경 이력</Link>
        </div> : null}

        {isAdmin ? (
          <div className="nav-section nav-section-locked">
            <div className="nav-section-title">데이터 관리</div>
            <Link className={isSyncAdminPage ? "active" : ""} data-icon="🔒" href="/admin/sync">데이터 동기화</Link>
            {canAccessSatisfactionMatching ? (
              <Link className={isSatisfactionPreviewPage ? "active" : ""} data-icon="🔒" href="/admin/satisfaction-preview">만족도 매칭</Link>
            ) : null}
            <Link className={isImportAdminPage ? "active" : ""} data-icon="🔒" href="/admin/imports">데이터 일괄 등록</Link>
            <Link className={isUsersAdminPage ? "active" : ""} data-icon="🔒" href="/admin/users">멤버 관리</Link>
            <Link className={isDatabaseAdminPage ? "active" : ""} data-icon="🔒" href="/admin/database">DB 조회</Link>
            <Link className={isCourseNameRestorePage ? "active" : ""} data-icon="🔒" href="/admin/course-name-restore">과정명 되돌리기</Link>
            <Link className={isEngagementDiagnosisPage ? "active" : ""} data-icon="🔒" href="/admin/engagement-diagnosis">투입 연결 진단</Link>
          </div>
        ) : null}

        <div className="nav-section">
          <div className="nav-section-title">위키</div>
          <Link className={isCompanyWikiPage ? "active" : ""} data-icon="🏢" href="/company-wiki">기업 위키</Link>
          <Link className={isInstructorWikiPage ? "active" : ""} data-icon="🎓" href="/instructor-wiki">강사 위키</Link>
          <Link className={isCoachListPage ? "active" : ""} data-icon="🤝" href="/coaches">코치 위키</Link>
        </div>

        <div className="nav-section">
          <div className="nav-section-title">코치</div>
          <Link className={isCoachSchedulePage ? "active" : ""} data-icon="🗓️" href="/coaches/schedule">코치 섭외</Link>
        </div>

        {isAdmin ? (
          <div className="nav-section">
            <div className="nav-section-title">공지/운영TOOL</div>
            <Link className={isAnnouncementsPage ? "active" : ""} data-icon="🔒" href="/announcements">공지사항</Link>
            <Link className={isQuickLinksPage ? "active" : ""} data-icon="🔒" href="/quick-links">주요링크모음</Link>
          </div>
        ) : null}
      </nav>
    </aside>
  );
}
