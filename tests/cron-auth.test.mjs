import assert from "node:assert/strict";
import test from "node:test";

import { isCronRequestAuthorized } from "../src/lib/cron-auth.ts";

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
