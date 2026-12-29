import assert from "node:assert/strict";
import test from "node:test";

import { shouldSkipAutomaticVercelSchedule } from "../src/lib/cron-auth.ts";

test("skips automatic Vercel Schedule deliveries outside Production", () => {
  for (const environment of ["preview", "development", undefined]) {
    assert.equal(
      shouldSkipAutomaticVercelSchedule(
        new Headers({ "ce-type": "com.vercel.schedule.v1beta" }),
        environment,
      ),
      true,
    );
  }
});

test("allows automatic Vercel Schedule deliveries in Production", () => {
  assert.equal(
    shouldSkipAutomaticVercelSchedule(
      new Headers({ "ce-type": "com.vercel.schedule.v1beta" }),
      "production",
    ),
    false,
  );
});

test("keeps manually authenticated Preview dry-runs available", () => {
  assert.equal(
    shouldSkipAutomaticVercelSchedule(
      new Headers({ authorization: "Bearer preview-cron-secret" }),
      "preview",
    ),
    false,
  );
});

test("does not classify ordinary requests as scheduled deliveries", () => {
  assert.equal(
    shouldSkipAutomaticVercelSchedule(new Headers(), "production"),
    false,
  );
});
