import { MongoClient } from "mongodb";
import { configuredMongoUri, mongoConnectionOptions } from "../src/lib/mongodb/connection";
import { requireMongoShadowComposition } from "../src/lib/data/mongoShadowComposition";
import { mongoFailureCode } from "../src/lib/data/mongoOperationPrimitives";
import { assertMongoReadStoreReady, prepareMongoReadStore } from "../src/lib/data/mongoReadStore";
import { MongoOperationStore } from "../src/lib/data/mongoOperationStore";

const MODEL = "CoachSchedule";

/**
 * CoachSchedule 컬렉션 validator 점검/적용 전용. 다른 컬렉션은 건드리지 않는다.
 *
 * 계기: CoachSchedule 계약에 nullable 필드 `kind`가 추가됐는데(코치 '불가능 날'), 운영 Mongo
 * 컬렉션의 validator는 아직 옛 계약이라 운영 페이지 런타임이 `VALIDATOR_NOT_READY`로 열기를
 * 거부한다. CoachSchedule은 SessionSurveyResult와 달리 **운영 페이지 런타임의 엄격 검사 대상**이라,
 * validator가 맞지 않으면 /operations·/om-request·코치 포털 등 운영 화면 전체가 실패한다.
 *
 * `/api/health`는 이 컬렉션을 검사하지 않으므로 새 빌드 배포 자체는 "성공"하지만, 배포되는 순간부터
 * 이 스크립트로 validator를 적용하기 전까지 운영 화면이 `VALIDATOR_NOT_READY`로 **1~3분 실패한다.**
 * 그래서 **유지보수 창**에서 저트래픽 시간에, 팀에 미리 알리고: 백업 → 새 빌드 배포 → 그 컨테이너에서
 * 즉시 `--apply` → 화면 복구 확인, 순서로 진행한다. 절차: docs/operations/mongodb-coach-schedule-collection.md
 *
 *   Run as: node --experimental-strip-types --experimental-loader ./scripts/ts-loader.mjs scripts/apply-mongodb-coach-schedule-collection.ts [args]
 *   점검(읽기 전용, 기본값):  (인자 없음)
 *   적용:                MONGODB_ALLOW_SHADOW_WRITES=true, --apply --confirm-target=<db>/<namespace> --backup-confirmed
 *
 * `--apply`는 새 계약이 든 빌드(main) 컨테이너에서 실행해야 kind를 포함한 validator가 적용된다.
 * kind는 nullable이라 기존 문서(약 1,169건)를 거부하지 않으며 새 필드를 채우지도 않는다(validator만 변경).
 */
async function main() {
  const args = process.argv.slice(2);
  const { databaseName, namespace } = requireMongoShadowComposition(process.env);
  const apply = args.length === 3 && args[0] === "--apply" && args[1] === `--confirm-target=${databaseName}/${namespace}` && args[2] === "--backup-confirmed";
  if (!(args.length === 0 || apply)) throw new Error("INVALID_ARGUMENTS");
  if (apply && process.env.MONGODB_ALLOW_SHADOW_WRITES !== "true") throw new Error("SHADOW_WRITE_GATE");
  const client = new MongoClient(configuredMongoUri(), mongoConnectionOptions());
  try {
    await client.connect();
    const options = { client, databaseName, namespace };
    const target = `${databaseName}/${namespace}`;
    if (apply) {
      await prepareMongoReadStore({ ...options, allowShadowWrites: true }, [MODEL]);
      console.log(JSON.stringify({ target, mode: "applied", model: MODEL, next: "Validator updated; deploy the new build so every operation page opens again." }, null, 2));
      return;
    }
    const store = new MongoOperationStore(options, [MODEL]);
    try {
      await assertMongoReadStoreReady(store);
      console.log(JSON.stringify({ target, mode: "report", model: MODEL, ready: true }, null, 2));
    } catch (error) {
      console.log(JSON.stringify({ target, mode: "report", model: MODEL, ready: false, code: mongoFailureCode(error) }, null, 2));
      process.exitCode = 2;
    }
  } finally {
    await client.close();
  }
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({ ok: false, code: mongoFailureCode(error) }));
  process.exitCode = 1;
});
