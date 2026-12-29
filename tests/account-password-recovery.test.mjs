import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const account = readFileSync(
  new URL("../src/routes/account.tsx", import.meta.url),
  "utf8",
);

test("the sign-in screen exposes a dedicated forgot-password action", () => {
  assert.ok(account.includes('onClick={() => {\n                  setMode("reset")'));
  assert.ok(account.includes("Forgot password?"));
  assert.ok(account.includes('mode === "reset" ? "Back to sign in"'));
  assert.ok(account.includes('setMode(mode === "signin" ? "signup" : "signin")'));
});

test("password reset emails return to the account page and preserve the requested destination", () => {
  assert.ok(account.includes("supabase.auth.resetPasswordForEmail(email.trim()"));
  assert.ok(account.includes("redirectTo: recoveryUrl.toString()"));
  assert.ok(account.includes('new URL("/account", window.location.origin)'));
  assert.ok(account.includes('recoveryUrl.searchParams.set("recovery", "1")'));
  assert.ok(account.includes('recoveryUrl.searchParams.set("plan", requestedPlan)'));
  assert.ok(account.includes('recoveryUrl.searchParams.set("returnTo", returnTo)'));
  assert.ok(account.includes("If an account exists for this email"));
});

test("the recovery callback handles the password-recovery auth event and requires a new password", () => {
  assert.ok(account.includes('event === "PASSWORD_RECOVERY"'));
  assert.ok(account.includes('mode === "update-password"'));
  assert.ok(account.includes('recoveryRequested'));
  assert.ok(account.includes('searchParams.get("recovery") === "1"'));
  assert.ok(account.includes("supabase.auth.updateUser({ password })"));
  assert.ok(account.includes('"new-password"'));
  assert.ok(account.includes('mode === "signup" || mode === "update-password"'));
  assert.ok(account.includes("authListener.data.subscription.unsubscribe()"));
});

test("password recovery does not bypass the existing post-auth legal acceptance gates", () => {
  assert.ok(account.includes("window.location.assign(getPostAuthDestination())"));
  assert.ok(account.includes("acceptCurrentLegalPolicies("));
  assert.ok(account.includes("getCurrentLegalAcceptance("));
});

test("password recovery enforces the current legal acceptance gate before redirecting", () => {
  const start = account.indexOf('if (mode === "update-password")');
  const end = account.indexOf("if (legalAcceptancePending)", start);
  assert.ok(start >= 0 && end > start, "password update branch should be present");
  const recovery = account.slice(start, end);

  assert.ok(recovery.includes("supabase.auth.updateUser({ password })"));
  assert.ok(recovery.includes("await supabase.auth.getSession()"));
  assert.ok(recovery.includes("getCurrentLegalAcceptance(sessionData.session.access_token)"));
  assert.ok(recovery.includes("if (!accepted)"));
  assert.ok(recovery.includes("setLegalAcceptancePending(true)"));
  assert.ok(recovery.includes("setAcceptedCurrentPolicies(false)"));
  assert.ok(
    recovery.indexOf("if (!accepted)") < recovery.indexOf("window.location.assign(getPostAuthDestination())"),
    "the current-policy check must happen before leaving the recovery page",
  );
});
