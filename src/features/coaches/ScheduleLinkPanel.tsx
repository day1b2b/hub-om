"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { buildCoachLinkMailUrl, type CoachLinkMailLogEntry } from "@/lib/coaches/coachLinkMail";

interface ScheduleRegistrationRow {
  id: string;
  name: string;
  workType: string | null;
  coachInputUrl: string | null;
  status: "completed" | "accessedOnly" | "notAccessed";
}

interface ScheduleRegistrationResponse {
  ok: boolean;
  yearMonth?: string;
  counts?: { completed: number; accessedOnly: number; notAccessed: number; total: number };
  coaches?: ScheduleRegistrationRow[];
  error?: string;
}

type FilterKey = "all" | "completed" | "accessedOnly" | "notAccessed";

const FILTER_LABEL: Record<FilterKey, string> = {
  all: "전체",
  completed: "입력완료",
  accessedOnly: "접속만",
  notAccessed: "미확인"
};

// 순차 발송 중 현재 코치의 작성창 상태. 허브는 '발송'까지는 알 수 없고 '작성창을 열었다'까지만 안다.
type BatchStep = "opening" | "opened" | "noemail" | "error";

export function ScheduleLinkPanel() {
  const [yearMonth, setYearMonth] = useState(() => currentYearMonth());
  const [rows, setRows] = useState<ScheduleRegistrationRow[]>([]);
  const [counts, setCounts] = useState({ completed: 0, accessedOnly: 0, notAccessed: 0, total: 0 });
  const [filter, setFilter] = useState<FilterKey>("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // 안내 메일을 한 번이라도 작성(작성창 열기)한 코치 집합. 버튼 라벨을 '메일 쓰기'↔'다시 쓰기'로 바꾸는 데만 쓴다.
  // (시각·보낸사람은 '발송됨'으로 오해돼 화면에 안 보인다 — 허브는 발송 여부를 모른다. 감사 로그는 서버에 그대로 남는다.)
  const [mailedIds, setMailedIds] = useState<Set<string>>(new Set());
  const [mailBusyId, setMailBusyId] = useState<string | null>(null);
  const [noEmailIds, setNoEmailIds] = useState<Set<string>>(new Set());
  const [mailError, setMailError] = useState<string | null>(null);

  // 순차 반자동 일괄 발송 상태. 체크한 코치를 한 명씩 자동으로 넘기며 작성창을 띄운다.
  const [batchActive, setBatchActive] = useState(false);
  const [batchQueue, setBatchQueue] = useState<string[]>([]);
  const [batchIndex, setBatchIndex] = useState(0);
  const [batchStep, setBatchStep] = useState<BatchStep>("opening");
  const [batchOpened, setBatchOpened] = useState(0);
  const [batchSkipped, setBatchSkipped] = useState(0);

  const loadMailLogs = useCallback(async () => {
    const response = await fetch("/api/coaches/link-mail-log");
    const payload = (await response.json().catch(() => ({ ok: false }))) as { ok: boolean; logs?: CoachLinkMailLogEntry[] };
    if (response.ok && payload.ok && payload.logs) {
      setMailedIds(new Set(payload.logs.map((log) => log.coachId)));
    }
  }, []);

  useEffect(() => {
    // 작성 기록(버튼 라벨용)은 표와 따로 한 번 읽는다(월이 바뀌어도 기록은 같다).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadMailLogs();
  }, [loadMailLogs]);

  // 한 코치의 이메일을 열람(감사 1건)하고 Gmail 작성창을 띄운다. 개별·일괄이 같은 경로를 쓴다.
  // popup은 '클릭 순간' 미리 연 빈 탭(팝업 차단 회피). 이메일이 없거나 실패하면 그 빈 탭은 닫는다.
  const revealAndOpen = useCallback(async (row: ScheduleRegistrationRow, popup: Window | null): Promise<BatchStep> => {
    if (!row.coachInputUrl) {
      popup?.close();
      return "error";
    }
    const response = await fetch(`/api/coaches/${row.id}/link-mail`, { method: "POST" });
    const payload = (await response.json().catch(() => ({ ok: false }))) as { ok: boolean; email?: string | null; error?: string };

    if (!response.ok || !payload.ok) {
      popup?.close();
      setMailError(payload.error ?? "이메일을 불러오지 못했습니다.");
      return "error";
    }
    void loadMailLogs();
    if (!payload.email) {
      popup?.close();
      setNoEmailIds((prev) => new Set(prev).add(row.id));
      return "noemail";
    }
    const url = buildCoachLinkMailUrl({
      to: payload.email,
      coachName: row.name,
      link: row.coachInputUrl,
      authuser: process.env.NEXT_PUBLIC_SKILLFLO_COACH_MAIL_AUTHUSER
    });
    if (popup) popup.location.href = url;
    else window.open(url, "_blank");
    return "opened";
  }, [loadMailLogs]);

  async function writeLinkMail(row: ScheduleRegistrationRow) {
    if (!row.coachInputUrl || mailBusyId) return;
    // 응답을 기다린 뒤 여는 창은 팝업 차단에 걸리므로, 클릭 순간 빈 탭을 먼저 연다.
    const popup = window.open("", "_blank");
    setMailBusyId(row.id);
    setMailError(null);
    await revealAndOpen(row, popup);
    setMailBusyId(null);
  }

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setIsLoading(true);
      setError(null);
      const response = await fetch(`/api/admin/schedule-registration/${yearMonth}`);
      const payload = (await response.json().catch(() => ({ ok: false }))) as ScheduleRegistrationResponse;
      if (cancelled) return;

      if (!response.ok || !payload.ok || !payload.coaches || !payload.counts) {
        setError(payload.error ?? "일정 등록 현황을 불러오지 못했습니다.");
        setIsLoading(false);
        return;
      }

      setRows(payload.coaches);
      setCounts(payload.counts);
      setSelected(new Set());
      setIsLoading(false);
    }

    load();

    return () => {
      cancelled = true;
    };
  }, [yearMonth]);

  const filteredRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return rows.filter((row) => {
      const filterMatches = filter === "all" || row.status === filter;
      const queryMatches = !normalizedQuery || row.name.toLowerCase().includes(normalizedQuery);
      return filterMatches && queryMatches;
    });
  }, [rows, filter, query]);

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) =>
      prev.size === filteredRows.length ? new Set() : new Set(filteredRows.map((row) => row.id))
    );
  }

  const currentBatchRow = batchActive ? rows.find((row) => row.id === batchQueue[batchIndex]) ?? null : null;

  // 큐의 index번째 코치를 열람·작성창 띄우기. 결과를 단계 상태로 남긴다(열림/이메일없음/실패).
  const runBatchStep = useCallback(async (queue: string[], index: number, popup: Window | null) => {
    const row = rows.find((item) => item.id === queue[index]);
    if (!row) {
      popup?.close();
      return;
    }
    setBatchStep("opening");
    const result = await revealAndOpen(row, popup);
    setBatchStep(result);
    if (result === "opened") setBatchOpened((n) => n + 1);
    else if (result === "noemail") setBatchSkipped((n) => n + 1);
  }, [rows, revealAndOpen]);

  function startBatch() {
    // 보낼 수 있는(개인 링크 있는) 선택 코치만, 화면에 보이는 순서로 큐를 만든다.
    const queue = filteredRows.filter((row) => selected.has(row.id) && row.coachInputUrl).map((row) => row.id);
    if (queue.length === 0) {
      setMailError("선택한 코치 중 보낼 수 있는 링크가 없습니다.");
      return;
    }
    const popup = window.open("", "_blank"); // 시작 클릭(제스처) 안에서 첫 코치 작성창을 연다.
    setMailError(null);
    setBatchQueue(queue);
    setBatchIndex(0);
    setBatchOpened(0);
    setBatchSkipped(0);
    setBatchActive(true);
    void runBatchStep(queue, 0, popup);
  }

  function nextCoach() {
    const nextIndex = batchIndex + 1;
    if (nextIndex >= batchQueue.length) {
      setBatchIndex(nextIndex); // 큐를 다 돌면 완료 화면으로.
      return;
    }
    const popup = window.open("", "_blank"); // '다음' 클릭(제스처) 안에서 다음 작성창을 연다.
    setBatchIndex(nextIndex);
    void runBatchStep(batchQueue, nextIndex, popup);
  }

  function reopenCurrent() {
    const row = rows.find((item) => item.id === batchQueue[batchIndex]);
    if (!row) return;
    const popup = window.open("", "_blank");
    setBatchStep("opening");
    void revealAndOpen(row, popup).then((result) => setBatchStep(result)); // 재열기는 집계(열림/건너뜀)에 다시 세지 않는다.
  }

  function stopBatch() {
    setBatchActive(false);
  }

  return (
    <div className="coach-admin-schedule-link">
      <div className="coach-admin-schedule-month">
        <button onClick={() => setYearMonth((prev) => shiftMonth(prev, -1))} type="button">‹</button>
        <strong>{formatMonthLabel(yearMonth)}</strong>
        <button onClick={() => setYearMonth((prev) => shiftMonth(prev, 1))} type="button">›</button>
      </div>

      {error ? (
        <div className="coach-origin-empty-panel">{error}</div>
      ) : (
        <>
          <div className="coach-admin-schedule-filters">
            {(Object.keys(FILTER_LABEL) as FilterKey[]).map((key) => (
              <button
                className={filter === key ? "selected" : ""}
                key={key}
                onClick={() => setFilter(key)}
                type="button"
              >
                {FILTER_LABEL[key]} ({key === "all" ? counts.total : counts[key]})
              </button>
            ))}
            <span className="coach-origin-toolbar-spacer" />
            <label className="coach-schedule-search">
              <span aria-hidden="true">⌕</span>
              <input
                onChange={(event) => setQuery(event.target.value)}
                placeholder="이름 검색"
                type="search"
                value={query}
              />
            </label>
          </div>

          {selected.size > 0 ? (
            <div className="coach-batch-bar">
              <span><b>{selected.size}</b>명 선택됨</span>
              <button className="coach-batch-start" onClick={startBatch} type="button">
                선택 {selected.size}명 순차 발송 ▶
              </button>
            </div>
          ) : null}

          {mailError ? <div className="coach-origin-empty-panel">{mailError}</div> : null}

          {isLoading ? (
            <div className="coach-doc-empty"><span>불러오는 중…</span></div>
          ) : filteredRows.length === 0 ? (
            <div className="coach-origin-empty-panel">조건에 맞는 코치가 없습니다.</div>
          ) : (
            <table className="coach-admin-deleted-table">
              <thead>
                <tr>
                  <th>
                    <input
                      checked={selected.size === filteredRows.length && filteredRows.length > 0}
                      onChange={toggleAll}
                      type="checkbox"
                    />
                  </th>
                  <th>이름</th>
                  <th>근무유형</th>
                  <th>등록 상태</th>
                  <th>개인 링크</th>
                  <th>안내 메일</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <input checked={selected.has(row.id)} onChange={() => toggleOne(row.id)} type="checkbox" />
                    </td>
                    <td>{row.name}</td>
                    <td>{row.workType || "-"}</td>
                    <td>
                      <span className={`coach-admin-schedule-status ${row.status}`}>{FILTER_LABEL[row.status]}</span>
                    </td>
                    <td>
                      {row.coachInputUrl ? (
                        <a href={row.coachInputUrl} rel="noreferrer" target="_blank">열기</a>
                      ) : (
                        <span className="coach-origin-empty-text">링크 없음</span>
                      )}
                    </td>
                    <td>
                      {row.coachInputUrl ? (
                        <div className="coach-link-mail-cell">
                          <button disabled={mailBusyId !== null} onClick={() => writeLinkMail(row)} type="button">
                            {mailBusyId === row.id ? "여는 중" : mailedIds.has(row.id) ? "다시 쓰기" : "메일 쓰기"}
                          </button>
                          {noEmailIds.has(row.id) ? (
                            <span className="coach-link-mail-warning">등록된 이메일 없음</span>
                          ) : null}
                        </div>
                      ) : (
                        <span className="coach-origin-empty-text">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      {batchActive ? (
        <div className="coach-batch-overlay" role="dialog" aria-modal="true" aria-label="코치 순차 발송">
          <div className="coach-batch-box">
            {batchIndex < batchQueue.length ? (
              <>
                <div className="coach-batch-prog">일정 요청 발송 {batchIndex + 1} / {batchQueue.length}</div>
                <div className="coach-batch-track">
                  <div className="coach-batch-fill" style={{ width: `${(batchIndex / batchQueue.length) * 100}%` }} />
                </div>
                <div className="coach-batch-name">{currentBatchRow?.name ?? ""} 코치</div>
                <div className="coach-batch-sub">
                  {batchStep === "opening" ? "작성창 여는 중…" : null}
                  {batchStep === "opened" ? "작성창이 열렸습니다 · 이메일 열람·감사 기록됨" : null}
                  {batchStep === "noemail" ? <span className="warn">등록된 이메일 없음 · 건너뜁니다</span> : null}
                  {batchStep === "error" ? <span className="warn">이메일을 불러오지 못했습니다 · 다시 열기 또는 다음</span> : null}
                </div>
                <div className="coach-batch-acts">
                  <button onClick={reopenCurrent} type="button">작성창 다시 열기</button>
                  <button className="primary" onClick={nextCoach} type="button">
                    {batchIndex + 1 >= batchQueue.length ? "완료 ▶" : "다음 코치 ▶"}
                  </button>
                  <button className="stop" onClick={stopBatch} type="button">중단</button>
                </div>
                <p className="coach-batch-hint">
                  Gmail 작성창에서 내용을 확인하고 <b>보내기</b>를 누른 뒤 “다음 코치”를 누르세요. 허브는 발송 여부를 알 수 없어, 실제로 보냈는지는 각자 Gmail에서 확인해 주세요.
                </p>
              </>
            ) : (
              <>
                <div className="coach-batch-done-ico" aria-hidden="true">✅</div>
                <div className="coach-batch-name">발송 진행 완료</div>
                <div className="coach-batch-sub">작성창 {batchOpened}건 열림 · 건너뜀 {batchSkipped}건</div>
                <div className="coach-batch-acts">
                  <button className="primary" onClick={stopBatch} type="button">현황으로 돌아가기</button>
                </div>
                <p className="coach-batch-hint">
                  코치가 링크로 들어와 일정을 입력하면 등록 상태가 미확인 → 접속만 → 입력완료로 바뀝니다. 다음엔 ‘미확인’만 체크해 다시 보내면 돼요.
                </p>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function currentYearMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function shiftMonth(yearMonth: string, offset: number): string {
  const [year, month] = yearMonth.split("-").map(Number);
  const date = new Date(year, month - 1 + offset, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(yearMonth: string): string {
  const [year, month] = yearMonth.split("-").map(Number);
  return `${year}년 ${month}월`;
}
