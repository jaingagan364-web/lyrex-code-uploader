import assert from "node:assert/strict";
import test from "node:test";

import {
  getReservationReconciliationResponseStatus,
} from "../src/lib/cron-reconciliation-response.ts";

test("reports a successful run when reconciliation and cleanup have no failures", () => {
  assert.equal(
    getReservationReconciliationResponseStatus({
      failed: 0,
      googleGrantCleanupFailed: false,
    }),
    200,
  );
});

test("reports a failed run when any stale reservation fails reconciliation", () => {
  assert.equal(
    getReservationReconciliationResponseStatus({
      failed: 1,
      googleGrantCleanupFailed: false,
    }),
    503,
  );
});

test("reports a failed run when best-effort Google grant-state cleanup fails", () => {
  assert.equal(
    getReservationReconciliationResponseStatus({
      failed: 0,
      googleGrantCleanupFailed: true,
    }),
    503,
  );
});

test("reports a failed run when reservation reconciliation and cleanup both fail", () => {
  assert.equal(
    getReservationReconciliationResponseStatus({
      failed: 2,
      googleGrantCleanupFailed: true,
    }),
    503,
  );
});
