import { MongoClient } from "mongodb";
import { configuredMongoUri, mongoConnectionOptions } from "../src/lib/mongodb/connection";
import { requireMongoShadowComposition } from "../src/lib/data/mongoShadowComposition";
import { mongoFailureCode } from "../src/lib/data/mongoOperationPrimitives";
import { applyCatchUp, applyEnumWidening, inspectCatchUp, inspectOperationValidators, parseEnumWidening, restoreDeployedValidator } from "../src/lib/data/mongoValidatorWidening";
import { applyFieldAddition, applyFieldAdditionCatchUp, emitFieldAdditionTarget, FIELD_ADDITION_MODELS, inspectFieldAddition, inspectFieldAdditionCatchUp, parseFieldAdditionTarget, restoreFieldAddition, storedValidatorIsFieldAddition } from "../src/lib/data/mongoValidatorFieldAddition";

/**
 * Operation and coach evaluation collection validators vs the contract. Procedure: docs/operations/mongodb-operation-validator-change.md
 * Enum widening and its rollback cover both; nullable field addition covers operation collections and supported coach read collections (e.g. CoachSchedule).
 *   Run as: node --experimental-strip-types --experimental-loader ./scripts/ts-loader.mjs scripts/apply-mongodb-operation-validator.ts [args]
 *   Report (read-only):  (no args)
 *   Enum widening
 *     Plan (read-only):  --widen=OperationSession.educationFormat=OFFLINE,REMOTE,ONLINE,...
 *     Apply:             MONGODB_ALLOW_SHADOW_WRITES=true, --widen=... --apply --confirm-target=<db>/<namespace> --backup-confirmed
 *   Nullable field addition
 *     Token (no DB, from the build with the next contract): --emit-field-addition=Company
 *     Plan (read-only):  --add-fields=<token>
 *     Apply:             MONGODB_ALLOW_SHADOW_WRITES=true, --add-fields=<token> --apply --confirm-target=<db>/<namespace> --backup-confirmed
 *   Coach evaluation catch-up (from the NEW build, after deploying a contract that widens a coach evaluation enum)
 *     Plan (read-only):  --catch-up=CoachEngagementDetail
 *     Apply:             MONGODB_ALLOW_SHADOW_WRITES=true, --catch-up=CoachEngagementDetail --apply --confirm-target=<db>/<namespace> --backup-confirmed
 *   Field addition catch-up (from the NEW build, after deploying a contract that adds nullable fields to a strict read collection, e.g. CoachSchedule)
 *     Plan (read-only):  --catch-up-fields=CoachSchedule
 *     Apply:             MONGODB_ALLOW_SHADOW_WRITES=true, --catch-up-fields=CoachSchedule --apply --confirm-target=<db>/<namespace> --backup-confirmed
 *   Roll back a widening or a field addition (from the build whose deploy you are returning to):
 *                      MONGODB_ALLOW_SHADOW_WRITES=true, --restore=OperationSession --apply --confirm-target=<db>/<namespace> --backup-confirmed
 */
async function main() {
  const args = process.argv.slice(2);
  const emitModel = args.length === 1 && args[0].startsWith("--emit-field-addition=") ? args[0].slice("--emit-field-addition=".length) : undefined;
  if (emitModel !== undefined) {
    console.log(JSON.stringify(emitFieldAdditionTarget(emitModel), null, 2));
    return;
  }
  const { databaseName, namespace } = requireMongoShadowComposition(process.env);
  const widenArgument = args[0]?.startsWith("--widen=") ? args[0].slice("--widen=".length) : undefined;
  const additionArgument = args[0]?.startsWith("--add-fields=") ? args[0].slice("--add-fields=".length) : undefined;
  const restoreModel = args[0]?.startsWith("--restore=") ? args[0].slice("--restore=".length) : undefined;
  const catchUpModel = args[0]?.startsWith("--catch-up=") ? args[0].slice("--catch-up=".length) : undefined;
  const catchUpFieldsModel = args[0]?.startsWith("--catch-up-fields=") ? args[0].slice("--catch-up-fields=".length) : undefined;
  const apply = args.length === 4 && !!(widenArgument || additionArgument || restoreModel || catchUpModel || catchUpFieldsModel) && args[1] === "--apply" && args[2] === `--confirm-target=${databaseName}/${namespace}` && args[3] === "--backup-confirmed";
  if (!(args.length === 0 || (args.length === 1 && (widenArgument || additionArgument || catchUpModel || catchUpFieldsModel)) || apply)) throw new Error("INVALID_VALIDATOR_ARGUMENTS");
  if (apply && process.env.MONGODB_ALLOW_SHADOW_WRITES !== "true") throw new Error("SHADOW_WRITE_GATE");
  const widening = widenArgument ? parseEnumWidening(widenArgument) : undefined;
  const addition = additionArgument ? parseFieldAdditionTarget(additionArgument) : undefined;
  const client = new MongoClient(configuredMongoUri(), mongoConnectionOptions());
  try {
    await client.connect();
    const options = { client, databaseName, namespace };
    const target = `${databaseName}/${namespace}`;
    if (apply && restoreModel) {
      // Field additions exist for operation and supported coach read collections; coach evaluation collections only widen.
      if (FIELD_ADDITION_MODELS.includes(restoreModel) && await storedValidatorIsFieldAddition(options, restoreModel)) {
        const outcome = await restoreFieldAddition({ ...options, allowShadowWrites: true }, restoreModel);
        console.log(JSON.stringify({ target, mode: outcome.outcome, model: restoreModel, fields: outcome.fields, cleared: outcome.cleared }, null, 2));
        return;
      }
      const outcome = await restoreDeployedValidator({ ...options, allowShadowWrites: true }, restoreModel);
      console.log(JSON.stringify({ target, mode: outcome, model: restoreModel }, null, 2));
      return;
    }
    if (catchUpModel) {
      if (apply) {
        const outcome = await applyCatchUp({ ...options, allowShadowWrites: true }, catchUpModel);
        console.log(JSON.stringify({ target, mode: outcome, model: catchUpModel, next: "Coach evaluation reads and writes work again; run the report to confirm every collection is same." }, null, 2));
        return;
      }
      const { model, comparison, nonconformingSample } = await inspectCatchUp(options, catchUpModel);
      console.log(JSON.stringify({ target, mode: "plan", catchUp: { model, ...comparison, nonconformingSample } }, null, 2));
      return;
    }
    if (catchUpFieldsModel) {
      if (apply) {
        const outcome = await applyFieldAdditionCatchUp({ ...options, allowShadowWrites: true }, catchUpFieldsModel);
        console.log(JSON.stringify({ target, mode: outcome.outcome, model: catchUpFieldsModel, filled: outcome.filled, indexesCreated: outcome.indexesCreated, next: "Operation pages open again; run the report to confirm every collection is same." }, null, 2));
        return;
      }
      console.log(JSON.stringify({ target, mode: "plan", ...await inspectFieldAdditionCatchUp(options, catchUpFieldsModel) }, null, 2));
      return;
    }
    if (apply && addition) {
      const outcome = await applyFieldAddition({ ...options, allowShadowWrites: true }, addition);
      console.log(JSON.stringify({ target, mode: outcome.outcome, model: addition.model, digest: addition.digest, filled: outcome.filled, indexesCreated: outcome.indexesCreated,
        next: "Deploy the matching contract now; the running build fails readiness until it does." }, null, 2));
      return;
    }
    if (addition) {
      console.log(JSON.stringify({ target, mode: "plan", ...await inspectFieldAddition(options, addition) }, null, 2));
      return;
    }
    if (apply) {
      const outcome = await applyEnumWidening({ ...options, allowShadowWrites: true }, widening!);
      console.log(JSON.stringify({ target, mode: outcome, widening, next: "Deploy the matching contract now; the running build fails readiness until it does." }, null, 2));
      return;
    }
    const statuses = await inspectOperationValidators(options, widening);
    console.log(JSON.stringify({
      target,
      mode: widening ? "plan" : "report",
      widening,
      collections: statuses.map(({ model, comparison, nonconformingSample }) => ({ model, ...comparison, nonconformingSample })),
    }, null, 2));
    if (!widening && statuses.some(status => status.comparison.kind !== "same")) process.exitCode = 2;
  } finally {
    await client.close();
  }
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({ ok: false, code: mongoFailureCode(error) }));
  process.exitCode = 1;
});
