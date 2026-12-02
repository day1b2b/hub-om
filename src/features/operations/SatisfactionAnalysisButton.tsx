"use client";

import { useState } from "react";

const ANALYSIS_SITE_URL = "http://127.0.0.1:7890";

/**
 * 설치 창구 — 회사 구글 계정으로 열리고, 프로그램과 본인 설정 파일이 한 파일로 내려온다.
 * (Apps Script, 액세스: 조직 내 사용자)
 */
const INSTALL_URL =
  "https://script.google.com/a/macros/day1company.co.kr/s/AKfycbyXCmCLb9z7rN5NZ-T-Jpdm0bV6q42ZrtX1MNJt7vFnsjRPbC-G3ZCFPStjEs8bebb9/exec";

/**
 * courseId 를 주면 분석 사이트를 그 코스ID 로 열어, 고객사·과정명·회차가 미리 채워진다.
 * 과정 상세처럼 어떤 과정인지 아는 화면에서만 넘긴다(대시보드에서는 넘길 값이 없다).
 */
export function SatisfactionAnalysisButton({ courseId }: { courseId?: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const openUrl = courseId?.trim()
    ? `${ANALYSIS_SITE_URL}/?courseId=${encodeURIComponent(courseId.trim())}`
    : ANALYSIS_SITE_URL;

  return (
    <>
      <button className="secondary-action add-round-trigger satisfaction-analysis-trigger" onClick={openDialog} type="button">
        만족도 분석
      </button>

      {isOpen ? (
        <div aria-modal="true" className="drive-review-modal" role="dialog">
          <div className="drive-review-backdrop" onClick={closeDialog} />
          <section
            aria-labelledby="satisfaction-analysis-title"
            className="drive-review-dialog satisfaction-analysis-dialog"
          >
            <div className="drive-review-header">
              <div>
                <h2 id="satisfaction-analysis-title">만족도 분석</h2>
                <p>만족도 조사 결과를 분석하고 이 회차에 반영합니다.</p>
              </div>
              <button aria-label="만족도 분석 닫기" onClick={closeDialog} type="button">
                닫기
              </button>
            </div>

            <div className="lecture-note-body satisfaction-analysis-guide">
              <ol>
                <li>
                  처음이시면 아래 <b>설치하기</b>를 눌러주세요.
                  <ol>
                    <li>프로그램과 설정 파일이 zip 파일로 받아집니다.</li>
                    <li>압축을 푸신 후 설치해주세요.</li>
                    <li>
                      설치가 완료되면 바탕화면에 <b>분석 사이트 열기</b> 아이콘이 생깁니다.
                    </li>
                  </ol>
                </li>
                <li>
                  설치하셨으면 아래 <b>분석 사이트 열기</b>를 눌러주세요.
                </li>
              </ol>
            </div>

            <div className="lecture-note-footer">
              <div className="lecture-note-actions">
                <a
                  className="satisfaction-analysis-install"
                  href={INSTALL_URL}
                  rel="noreferrer"
                  target="_blank"
                >
                  설치하기
                </a>
                <a
                  className="satisfaction-analysis-open"
                  href={openUrl}
                  onClick={closeDialog}
                  rel="noreferrer"
                  target="_blank"
                >
                  분석 사이트 열기
                </a>
              </div>
            </div>
          </section>
        </div>
      ) : null}
    </>
  );

  function openDialog() {
    setIsOpen(true);
  }

  function closeDialog() {
    setIsOpen(false);
  }
}
