import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CURRENT_PRIVACY_VERSION,
  CURRENT_TERMS_VERSION,
  currentLegalAcceptanceMetadata,
  hasCurrentLegalAcceptance,
} from "../src/lib/legal-acceptance.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const accountRoute = read("../src/routes/account.tsx");
const privacyPolicy = read("../src/routes/privacy.tsx");
const termsPage = read("../src/routes/terms.tsx");

test("new signups must actively agree to the Terms and acknowledge the Privacy Policy", () => {
  assert.ok(accountRoute.includes('(mode === "signup" || legalAcceptancePending)'));
  assert.match(accountRoute, /type="checkbox"[\s\S]*required/);
  assert.ok(accountRoute.includes('href="/terms"'));
  assert.ok(accountRoute.includes('href="/privacy"'));
  assert.ok(accountRoute.includes("I agree to the"));
  assert.ok(accountRoute.includes("and acknowledge the"));
  assert.ok(accountRoute.includes("before creating an account"));
});

test("signup stores the policy versions that were shown at acceptance", () => {
  assert.ok(accountRoute.includes("currentLegalAcceptanceMetadata()"));
  assert.ok(accountRoute.includes("hasCurrentLegalAcceptance("));
  assert.equal(CURRENT_TERMS_VERSION, "2026-12-22");
  assert.equal(CURRENT_PRIVACY_VERSION, "2026-12-22");
  assert.ok(accountRoute.includes("data: currentLegalAcceptanceMetadata()"));
  assert.ok(privacyPolicy.includes('updated="December 22, 2026"'));
  assert.ok(termsPage.includes('updated="December 22, 2026"'));
  assert.ok(privacyPolicy.includes("versions of the Terms of Service and Privacy Policy acknowledged in the account flow"));
});

test("existing accounts missing the current policy versions must accept before continuing", () => {
  assert.ok(accountRoute.includes("hasCurrentLegalAcceptance(data.user?.user_metadata)"));
  assert.ok(accountRoute.includes("setLegalAcceptancePending(true)"));
  assert.ok(accountRoute.includes('data: currentLegalAcceptanceMetadata()'));
  assert.ok(accountRoute.includes('Accept and continue'));
  assert.ok(accountRoute.includes("Please review and accept the current Terms of Service"));
});


test("shared legal acceptance helper records a timestamp and both current policy versions", () => {
  const metadata = currentLegalAcceptanceMetadata("2026-12-22T00:00:00.000Z");
  assert.deepEqual(metadata, {
    febily_terms_version: "2026-12-22",
    febily_privacy_version: "2026-12-22",
    febily_legal_accepted_at: "2026-12-22T00:00:00.000Z",
  });
  assert.equal(hasCurrentLegalAcceptance(metadata), true);
});

test("legal acceptance helper fails closed for partial, stale, malformed, or array metadata", () => {
  assert.equal(hasCurrentLegalAcceptance(null), false);
  assert.equal(hasCurrentLegalAcceptance([]), false);
  assert.equal(hasCurrentLegalAcceptance("accepted"), false);
  assert.equal(hasCurrentLegalAcceptance({ febily_terms_version: "2026-12-22" }), false);
  assert.equal(hasCurrentLegalAcceptance({
    febily_terms_version: "2026-12-21",
    febily_privacy_version: "2026-12-22",
  }), false);
  assert.equal(hasCurrentLegalAcceptance({
    febily_terms_version: "2026-12-22",
    febily_privacy_version: "2026-12-21",
  }), false);
});
