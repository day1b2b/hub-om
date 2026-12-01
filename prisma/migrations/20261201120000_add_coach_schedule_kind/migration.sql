-- 코치 '불가능 날' 저장: available/unavailable 구분. 기존 행은 모두 가능(available) 기본값.
ALTER TABLE "coach_schedules" ADD COLUMN "kind" TEXT DEFAULT 'available';

-- 활동 변경 캡처 트리거에 kind를 추가(policy.values와 일치해야 함).
DROP TRIGGER IF EXISTS activity_change ON coach_schedules;
CREATE TRIGGER activity_change AFTER INSERT OR UPDATE OR DELETE ON coach_schedules
 FOR EACH ROW EXECUTE FUNCTION capture_activity_change('["coach_id", "date", "kind", "start_time", "end_time"]');
