# 운영 Mongo CoachSchedule validator 반영 절차

`CoachSchedule` 계약에 nullable 필드 `kind`가 추가됐다(코치 '불가능 날'). 운영 Mongo `coach_schedules` 컬렉션의 validator도 같이 바꿔야 운영 화면이 열린다. **표준 도구(`scripts/apply-mongodb-operation-validator.ts`)의 field-addition catch-up**을 쓴다 — 배포된 새 계약 기준으로 라이브 validator를 따라잡히고, 기존 문서에 `kind`를 `null`로 **백필**한다. 배경: [mongodb-operation-validator-change.md](mongodb-operation-validator-change.md). 계기: [2026-12-02 장애](#2026-12-02-장애).

## 왜 catch-up인가 (토큰 방식이 아니라)

field-addition의 기본 방식(토큰)은 **배포 전**, 옛 계약이 도는 컨테이너에서 적용한다(실행 중 계약=옛 vs 토큰=새 → addition). 그런데 CoachSchedule은 이 지원이 **새 빌드에만** 있으므로(롤백된 옛 컨테이너엔 없음) 배포 전 적용이 불가능하다. 그래서 **배포 후**, 새 빌드가 '라이브(옛) validator vs 배포(새) 계약'을 비교해 따라잡는 **catch-up**을 쓴다(코치평가 enum catch-up과 같은 방식 + 백필).

`CoachSchedule`은 운영 페이지 런타임의 엄격 검사 대상이라, **새 빌드 배포 순간부터 catch-up 적용 전까지 운영 화면이 1~3분 실패한다.** 저트래픽 시간에, 팀에 미리 알리고 진행한다.

## 절차

운영 컨테이너 명령은 Coolify → hub-om → **Terminal**에서 실행한다.

1. `kind` 계약 + catch-up 지원이 든 빌드를 `dev`→`main`에 반영한다. 라벨 `database-change-reviewed`, `mongodb-validator-ready`.
2. [DB 작업 안전 규칙](db-write-safety.md)에 따라 운영 Mongo 백업을 확인한다. 실행 범위: "운영 Mongo `coach_schedules` validator 1개 변경 + 기존 문서 전체에 `kind` `null` 추가(기존 값 변경·삭제 없음)".
3. 저트래픽 시간에 팀에 공지하고 **Deploy**한다. 배포 직후 운영 화면은 `VALIDATOR_NOT_READY`로 실패한다(정상).
4. **새 컨테이너** Terminal에서:

```bash
V="node --experimental-strip-types --experimental-loader ./scripts/ts-loader.mjs scripts/apply-mongodb-operation-validator.ts"

# 계획(읽기 전용): state "ready", fields ["kind"], documentsToFill≈1169, nonconformingSample false 확인.
$V --catch-up-fields=CoachSchedule

# 적용(운영 DB 쓰기): <db>/<namespace>는 계획 출력의 target을 그대로 쓴다.
MONGODB_ALLOW_SHADOW_WRITES=true $V --catch-up-fields=CoachSchedule --apply --confirm-target=<db>/<namespace> --backup-confirmed
```

- 결과가 `"mode": "applied"`, `filled≈1169`이면 성공이다. 바로 운영 화면이 복구된다.
- `nonconformingSample`이 true거나 계획이 이상하면 **적용하지 말고** 멈춘다.
5. `/operations`·`/om-request`·코치 포털을 열어 확인한다. `$V`(인자 없음)로 모든 컬렉션이 `"same"`인지 보고, Logs에 `*_COMPOSITION_FAILED`·`VALIDATOR_NOT_READY`가 없는지 10분 이상 본다.

## 되돌리기 / 중단 시

- **적용이 거부되면**(plan이 이상하거나 apply가 `EXISTING_DOCUMENTS_POLICY_MISMATCH` 등으로 멈춤): 라이브 validator는 **아직 안 바뀐 상태**다 → 이전 빌드로 **Rollback**(Coolify → Rollback → 직전 정상 이미지)하면 바로 정상화된다(2026-12-02 복구 방법).
- **적용이 중간에 끊기면**(validator는 바뀌었고 백필이 덜 됨): **같은 `--catch-up-fields=CoachSchedule --apply`를 다시 실행**하면 멱등적으로 남은 백필을 끝낸다. 재실행 시 plan이 `"partially-applied"`로 보이고, apply가 collMod는 건너뛰고 백필만 마저 한다.
- **validator가 이미 새 계약으로 바뀐 뒤**엔 이전 빌드가 그 validator를 거부하므로 **롤백을 강행하지 말고**, catch-up 재실행으로 복구한다. (`--restore`는 '옛 계약 + CoachSchedule 도구 지원'을 동시에 가진 빌드가 없어 CoachSchedule엔 적용 불가.) 복구가 꼬이면 데이터/기술 책임자와 상의한다.

## 2026-12-02 장애

코치 '불가능 날'(#1074)의 `CoachSchedule.kind` 계약이 main-sync로 배포됐으나 라이브 validator cutover를 안 해 운영 화면 전체 500(Rollback으로 복구). 이후 **백필을 안 하는 수제 스크립트**로 적용을 시도했다가 `EXISTING_DOCUMENTS_POLICY_MISMATCH`로 또 실패(다시 Rollback). 데이터 변경은 없었다. 그 뒤 **토큰 방식**을 계획했으나, 배포 후 새 컨테이너에서는 '실행 중 계약=새 vs 토큰=새'가 `"same"`으로 비교돼(배포 전 전용) 쓸 수 없음을 코드로 확인 → **field-addition catch-up**(배포 후, 라이브 옛 vs 배포 새 비교)으로 해결한다. 원인: nullable 필드 추가인데 기존 문서에 `kind`를 안 채웠고, 적용 순서(배포↔적용)가 틀렸음.
