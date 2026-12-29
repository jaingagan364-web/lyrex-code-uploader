import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const checkoutIdentityRoute = readFileSync(
  new URL("../src/routes/api/paddle/checkout-identity.ts", import.meta.url),
  "utf8",
);

const landingPage = readFileSync(
  new URL("../src/components/FebilyLandingPage.tsx", import.meta.url),
  "utf8",
);

test("checkout identity returns only the authenticated Supabase account email", () => {
  assert.match(checkoutIdentityRoute, /const customerEmail = data\.user\.email\?\.trim\(\)/);
  assert.match(checkoutIdentityRoute, /if \(!customerEmail\)/);
  assert.match(checkoutIdentityRoute, /return json\(\{ userId, signature, customerEmail \}\)/);
  assert.doesNotMatch(checkoutIdentityRoute, /request\.json\(|body\[.email.\]/);
});

test("Paddle checkout prefills the authenticated account email", () => {
  assert.match(landingPage, /customerEmail\?: string/);
  assert.match(landingPage, /!identity\.customerEmail/);
  assert.match(landingPage, /customer:\s*\{\s*email:\s*identity\.customerEmail\s*\}/);
  assert.match(landingPage, /customData:\s*\{\s*user_id:\s*identity\.userId/);
});
