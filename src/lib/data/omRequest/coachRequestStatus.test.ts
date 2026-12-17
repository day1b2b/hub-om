import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCoachRequestByOperationId, isCoachNotRequested } from "./coachRequestStatus";

test("요청이 N이면 그 회차는 N, 연결 안 된 요청은 무시한다", () => {
  const map = buildCoachRequestByOperationId([
    { coachRequest: "N", operationId: "op-1" },
    { coachRequest: "Y", operationId: "op-2" },
    { coachRequest: "N", operationId: undefined },
    { coachRequest: "N", operationId: "  " }
  ]);
  assert.deepEqual(map, { "op-1": "N", "op-2": "Y" });
});

test("같은 회차에 중복 요청이 묶이면 순서와 관계없이 Y가 이긴다", () => {
  assert.deepEqual(buildCoachRequestByOperationId([{ coachRequest: "N", operationId: "op-1" }, { coachRequest: "Y", operationId: "op-1" }]), { "op-1": "Y" });
  assert.deepEqual(buildCoachRequestByOperationId([{ coachRequest: "Y", operationId: "op-1" }, { coachRequest: "N", operationId: "op-1" }]), { "op-1": "Y" });
});

test("과정 회차 중 N 요청만 있으면 true, Y가 섞이거나 요청이 없으면 false", () => {
  const map = { "op-1": "N", "op-3": "Y" } as const;
  assert.equal(isCoachNotRequested(["op-1", "op-2"], map), true);
  assert.equal(isCoachNotRequested(["op-1", "op-3"], map), false);
  assert.equal(isCoachNotRequested(["op-2"], map), false);
  assert.equal(isCoachNotRequested([], map), false);
});
