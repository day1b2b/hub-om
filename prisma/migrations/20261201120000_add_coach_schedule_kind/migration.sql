-- 코치 '불가능 날' 저장: available/unavailable 구분. 기존 행은 모두 가능(available) 기본값.
ALTER TABLE "coach_schedules" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'available';
