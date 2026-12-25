import assert from "node:assert/strict";
import test from "node:test";

import {
  isCronRequestAuthorized,
  isProductionCleanupRuntime,
  shouldSkipAutomaticVercelSchedule,
} from "../src/lib/cron-auth.ts";

const secret = "a".repeat(64);

test("accepts the standard Vercel Cron Bearer authorization header", () => {
  assert.equal(
    isCronRequestAuthorized(new Headers({ authorization: `Bearer ${secret}` }), secret),
    true,
  );
});

test("accepts a dedicated Febily secret header for protected Preview requests", () => {
  assert.equal(
    isCronRequestAuthorized(new Headers({ "x-febily-cron-secret": secret }), secret),
    true,
  );
});

test("accepts either header when both are present", () => {
  assert.equal(
    isCronRequestAuthorized(
      new Headers({
        authorization: "Bearer wrong",
        "x-febily-cron-secret": secret,
      }),
      secret,
    ),
    true,
  );
});

test("rejects incorrect, missing, and empty credentials", () => {
  assert.equal(
    isCronRequestAuthorized(new Headers({ authorization: `Bearer ${"b".repeat(64)}` }), secret),
    false,
  );
  assert.equal(isCronRequestAuthorized(new Headers(), secret), false);
  assert.equal(
    isCronRequestAuthorized(new Headers({ "x-febily-cron-secret": secret }), ""),
    false,
  );
});

test("trims harmless surrounding whitespace but never weakens the secret comparison", () => {
  assert.equal(
    isCronRequestAuthorized(
      new Headers({ "x-febily-cron-secret": `  ${secret}  ` }),
      secret,
    ),
    true,
  );
  assert.equal(
    isCronRequestAuthorized(
      new Headers({ "x-febily-cron-secret": "not-the-secret" }),
      secret,
    ),
    false,
  );
});


test("skips automatic Vercel Schedule deliveries in Preview only", () => {
  const scheduleHeaders = new Headers({
    "ce-type": "com.vercel.schedule.v1beta",
  });

  assert.equal(shouldSkipAutomaticVercelSchedule(scheduleHeaders, "preview"), true);
  assert.equal(shouldSkipAutomaticVercelSchedule(scheduleHeaders, "production"), false);
  assert.equal(shouldSkipAutomaticVercelSchedule(scheduleHeaders, "development"), true);
});

test("keeps manually authenticated Preview reconciliation requests available", () => {
  assert.equal(
    shouldSkipAutomaticVercelSchedule(
      new Headers({ authorization: `Bearer ${secret}` }),
      "preview",
    ),
    false,
  );
  assert.equal(
    shouldSkipAutomaticVercelSchedule(new Headers(), "preview"),
    false,
  );
});


test("uses Vercel's deployment environment as authoritative for cleanup", () => {
  assert.equal(isProductionCleanupRuntime("production", undefined), true);
  assert.equal(isProductionCleanupRuntime("preview", undefined), false);
  assert.equal(isProductionCleanupRuntime("preview", "production"), false);
  assert.equal(isProductionCleanupRuntime("development", "production"), false);
});

test("uses APP_DEPLOYMENT_ENV for Netlify when Vercel is not present", () => {
  assert.equal(isProductionCleanupRuntime(undefined, "production", true), true);
  assert.equal(isProductionCleanupRuntime(undefined, " deploy-preview ", true), false);
  assert.equal(isProductionCleanupRuntime(undefined, undefined, true), false);
});

test("Netlify cleanup ignores stale Vercel environment values", () => {
  assert.equal(isProductionCleanupRuntime("preview", "production", true), true);
  assert.equal(isProductionCleanupRuntime("production", "preview", true), false);
  assert.equal(isProductionCleanupRuntime("production", undefined, true), false);
});

test("Vercel cleanup remains authoritative over the app fallback", () => {
  assert.equal(isProductionCleanupRuntime("production", "preview"), true);
  assert.equal(isProductionCleanupRuntime("preview", "production"), false);
});

test("allows real reconciliation only in a Production runtime", async () => {
  const { isCronReconciliationModeAllowed } = await import("../src/lib/cron-auth.ts");

  assert.equal(isCronReconciliationModeAllowed(true, false), true);
  assert.equal(isCronReconciliationModeAllowed(true, true), true);
  assert.equal(isCronReconciliationModeAllowed(false, true), true);
  assert.equal(isCronReconciliationModeAllowed(false, false), false);
});
