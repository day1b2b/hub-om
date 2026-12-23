import type { JsonObject, mapPageToInstructor } from "../instructors/notionInstructorMap";

export type InstructorNotionRecord = NonNullable<ReturnType<typeof mapPageToInstructor>>;
export interface InstructorNotionMatch {
  /** 변경 감지(instructorNotionChanged)에 쓰는 칸까지 함께 읽어 온다 — 미리보기도 같은 판정을 해야 한다. */
  target:
    | { id: string; instructorName: string; recruitAvoid: boolean; notionNo?: unknown; notionId?: unknown; notionProfile?: unknown }
    | null;
  by: "notionNo" | "legacy" | "none";
}
export interface InstructorNotionSyncRepository {
  /** Original synchronous client configuration check, after source collection and before any row. */
  initialize(): void;
  findMatch(record: InstructorNotionRecord): Promise<InstructorNotionMatch>;
  /** One source row; implementations must preserve fields owned by manual editing.
   *  바뀐 칸이 없으면 쓰지 않고 "unchanged"를 돌려준다(매일 전원 다시 쓰던 것을 멈춘다). */
  applyRecord(record: InstructorNotionRecord): Promise<"created" | "updated" | "unchanged">;
}
export interface InstructorNotionSource { readPages(): Promise<JsonObject[]> }
