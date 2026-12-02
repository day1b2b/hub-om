# 운영 Mongo CoachSchedule validator 반영 절차

`CoachSchedule` 계약에 nullable 필드 `kind`가 추가됐다(코치 '불가능 날'). 운영 Mongo `coach_schedules` 컬렉션의 validator도 같이 바꿔야 운영 화면이 열린다. **표준 field-addition 도구(`scripts/apply-mongodb-operation-validator.ts`)를 쓴다** — 이 도구가 CoachSchedule을 지원하도록 범위에 넣었고(`FIELD_ADDITION_MODELS`), 기존 문서에 `kind`를 `null`로 **백필**까지 해준다. 전체 배경은 [mongodb-operation-validator-change.md](mongodb-operation-validator-change.md)(B. nullable 필드 추가). 계기: [2026-12-02 장애](#2026-12-02-장애).

## 왜 수제 스크립트가 아니라 이 도구인가

운영 페이지 런타임은 `coach_schedules`의 저장된 validator가 코드 계약과 **완전히 같은지** 검사한다. 다르면 `VALIDATOR_NOT_READY`로 `/operations`·`/om-request` 등 운영 화면 전체가 500이 된다. `kind`는 새 계약에서 **required**이므로, 기존 문서 전체에 `kind=null`을 **먼저 채워야(백필)** validator를 적용할 수 있다(안 채우면 `EXISTING_DOCUMENTS_POLICY_MISMATCH`). 표준 field-addition 도구는 인덱스 생성 → validator 변경 → 백필을 올바른 순서로, **읽기전용 plan**으로 미리 건수까지 확인한 뒤 적용한다.

## 다운타임

`CoachSchedule`은 운영 페이지 런타임의 엄격 검사 대상이라, 도구를 쓰는 build가 배포된 순간부터 validator를 적용하기 전까지 운영 화면이 **1~3분 실패한다**. 저트래픽 시간에, 팀에 미리 알리고 진행한다. (도구 지원이 새 build에 들어 있으므로, 이 반영은 **배포 후 새 컨테이너에서** 한다.)

## 절차

운영 컨테이너 명령은 Coolify → hub-om → **Terminal**에서 실행한다.

1. 도구 지원 + `kind` 계약이 든 build를 `dev`→`main`에 반영한다. 라벨 `database-change-reviewed`, `mongodb-validator-ready`.
2. [DB 작업 안전 규칙](db-write-safety.md)에 따라 운영 Mongo 백업을 확인한다. 실행 범위: "운영 Mongo `coach_schedules` validator 1개 변경 + 기존 문서 전체에 `kind` `null` 추가(기존 값 변경·삭제 없음)".
3. 저트래픽 시간에 팀에 공지하고 **Deploy**한다. 배포 직후 운영 화면은 `VALIDATOR_NOT_READY`로 실패한다(정상).
4. **새 컨테이너** Terminal에서:

```bash
V="node --experimental-strip-types --experimental-loader ./scripts/ts-loader.mjs scripts/apply-mongodb-operation-validator.ts"

# 토큰(DB 연결 없음): 이 build의 CoachSchedule validator를 한 줄 토큰으로.
$V --emit-field-addition=CoachSchedule
# → 출력의 token을 적어 둔다.

# 계획(읽기 전용): state "ready", fields ["kind"], documentsToFill≈1169, nonconformingSample false 확인.
$V --add-fields=<token>

# 적용(운영 DB 쓰기): <db>/<namespace>는 계획 출력의 target을 그대로 쓴다.
MONGODB_ALLOW_SHADOW_WRITES=true $V --add-fields=<token> --apply --confirm-target=<db>/<namespace> --backup-confirmed
```

- 결과가 `"mode": "applied"`, `filled≈1169`이면 성공이다. 바로 운영 화면이 복구된다.
- `nonconformingSample`이 true거나 계획이 이상하면 **적용하지 말고** 멈춘다.
5. `/operations`·`/om-request`·코치 포털을 열어 확인한다. `$V`(인자 없음)로 모든 컬렉션이 `"same"`인지 보고, Logs에 `*_COMPOSITION_FAILED`·`VALIDATOR_NOT_READY`가 없는지 10분 이상 본다.

## 되돌리기

적용 **전**이면 이전 빌드로 **Rollback**(Coolify → Rollback → 직전 정상 이미지)하면 바로 정상화된다. 적용 **후** 배포가 실패하면, 이전 빌드를 되돌리기 전에 validator를 되돌린다(이전 빌드의 도구는 CoachSchedule을 지원하지 않으니 **현재 새 빌드 컨테이너에서** 실행):

```bash
MONGODB_ALLOW_SHADOW_WRITES=true $V --restore=CoachSchedule --apply --confirm-target=<db>/<namespace> --backup-confirmed
```

새 필드에 값이 저장된 문서가 있으면 `FIELD_ADDITION_HAS_VALUES`로 거부한다. 이 경우 데이터/기술 책임자와 상의한다.

## 2026-12-02 장애

코치 '불가능 날'(#1074)의 `CoachSchedule.kind` 계약이 main-sync로 배포됐으나 라이브 validator cutover를 안 해 운영 화면 전체 500(Rollback으로 복구). 이후 **백필을 안 하는 수제 스크립트**로 적용을 시도했다가 `EXISTING_DOCUMENTS_POLICY_MISMATCH`로 또 실패(다시 Rollback). 데이터 변경은 없었다. 원인: nullable 필드 추가인데 기존 문서에 `kind`를 안 채웠음. 해결: CoachSchedule을 표준 field-addition 도구 범위에 넣어(백필 포함) 이 절차로 반영한다.
