# 운영 Mongo CoachSchedule validator 반영 절차

`CoachSchedule` 계약(`mongoRuntimeContracts.json`)에 nullable 필드 `kind`가 추가됐다(코치 '불가능 날'). 운영 Mongo `coach_schedules` 컬렉션의 validator도 같은 내용으로 바꿔야 운영 화면이 열린다. 도구: `scripts/apply-mongodb-coach-schedule-collection.ts`. 계기: [2026-12-02 장애](#2026-12-02-장애).

## 왜 필요한가

운영 페이지 런타임은 열 때마다 `coach_schedules`의 저장된 validator가 코드 계약과 **완전히 같은지** 검사한다(`assertMongoReadStoreReady` → `VALIDATOR_NOT_READY`). 다르면 열기를 거부하고 **`/operations`·`/om-request`·대시보드·코치 포털 등 운영 화면 전체가 500**이 된다. 계약 변경은 코드 배포만으로 끝나지 않고, 운영 validator도 같이 바꿔야 한다.

## 왜 표준 validator 도구가 아닌가 / 다운타임

- 표준 도구(`apply-mongodb-operation-validator.ts`)는 `OperationSession` 등 운영/코치평가 컬렉션만 다룬다. `CoachSchedule`은 그 범위 밖이라(`UNKNOWN_OPERATION_MODEL`) 이 전용 스크립트를 쓴다.
- `/api/health`는 이 컬렉션을 검사하지 않는다. 그래서 새 빌드 배포는 **성공**하지만, 배포되는 순간부터 validator를 적용하기 전까지 운영 화면이 **1~3분 실패한다.** 저트래픽 시간에, 팀에 미리 알리고 진행한다.

## 절차

운영 컨테이너 명령은 Coolify → hub-om → **Terminal**에서 실행한다. `--apply`는 **새 계약이 든 빌드(main)** 컨테이너에서 실행해야 kind를 포함한 validator가 적용된다.

```bash
V="node --experimental-strip-types --experimental-loader ./scripts/ts-loader.mjs scripts/apply-mongodb-coach-schedule-collection.ts"
```

1. 계약 PR을 `dev`→`main`에 반영한다. 라벨 `database-change-reviewed`, `mongodb-validator-ready`. (이 스크립트가 빌드에 포함돼야 컨테이너에서 실행 가능.)
2. [DB 작업 안전 규칙](db-write-safety.md)에 따라 운영 Mongo 백업을 확인한다. 실행 범위: "운영 Mongo `coach_schedules` validator 1개 변경, 문서 변경 없음(kind는 nullable이라 기존 문서 미변경)".
3. 저트래픽 시간에 팀에 공지하고 **Deploy**한다. 배포 직후 운영 화면은 `VALIDATOR_NOT_READY`로 실패한다(정상).
4. **새 컨테이너** Terminal에서 바로 적용한다.

```bash
# 점검(읽기 전용): 배포 전엔 ready:false(VALIDATOR_NOT_READY)여야 한다.
$V

# 적용(운영 DB 쓰기): <db>/<namespace>는 점검 출력의 target을 그대로 쓴다.
MONGODB_ALLOW_SHADOW_WRITES=true $V --apply --confirm-target=<db>/<namespace> --backup-confirmed
```

- 결과가 `"mode": "applied"`이면 성공이다. 바로 운영 화면이 복구된다.
5. `/operations`·`/om-request`·코치 포털을 열어 확인하고, `$V`가 `ready:true`인지 본다. Logs에 `*_COMPOSITION_FAILED`·`VALIDATOR_NOT_READY`가 없는지 10분 이상 본다.

## 배포가 실패하면 / 되돌리기

적용 전이라면 validator는 아직 옛 계약이므로 **이전 빌드로 Rollback**(Coolify → Rollback → 직전 정상 이미지)하면 바로 정상화된다. 이것이 2026-12-02 복구 방법이었다. 적용 후 롤백은 이전 빌드가 새 validator를 거부하므로, 롤백 대신 새 빌드 유지를 기본으로 하고 꼭 돌려야 하면 데이터/기술 책임자와 상의한다.

## 2026-12-02 장애

코치 '불가능 날'(#1074)의 `CoachSchedule.kind` 계약 변경이 main-sync(#1078/#1082)로 배포됐으나 이 절차(라이브 validator 적용)를 하지 않아, 운영 페이지 런타임이 `VALIDATOR_NOT_READY`로 실패하며 `/operations`·`/om-request` 등이 전부 500. **Coolify Rollback(직전 이미지)으로 복구**했다. 재배포 시 이 절차를 따른다.

## 후속 개선(권장)

- `CoachSchedule`을 `/api/health`의 준비 검사와 표준 validator 도구 범위에 넣으면, 이런 변경이 배포 헬스체크에서 막히고(장애 대신 "배포 실패") 표준 토큰 절차로 다운타임 없이 반영할 수 있다.
