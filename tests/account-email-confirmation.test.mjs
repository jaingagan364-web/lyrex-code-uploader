import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const account = readFileSync(
  new URL("../src/routes/account.tsx", import.meta.url),
  "utf8",
);

test("signup confirmation redirects preserve the requested checkout plan and return path", () => {
  assert.ok(account.includes("function getAccountConfirmationUrl()"));
  assert.ok(account.includes('new URL("/account", window.location.origin)'));
  assert.ok(account.includes('confirmationUrl.searchParams.set("plan", requestedPlan)'));
  assert.ok(account.includes('confirmationUrl.searchParams.set("returnTo", returnTo)'));
  assert.ok(account.includes("emailRedirectTo: getAccountConfirmationUrl()"));
});

test("a signup without an immediate session offers a resend confirmation action", () => {
  assert.ok(account.includes("setSignupConfirmationPending(true)"));
  assert.ok(account.includes("signupConfirmationPending &&"));
  assert.ok(account.includes("Resend confirmation email"));
  assert.ok(account.includes('type: "signup"'));
  assert.ok(account.includes("supabase.auth.resend({"));
  assert.ok(account.includes("getAccountConfirmationUrl()"));
});

test("resend confirmation does not disclose whether the email has an account", () => {
  assert.ok(account.includes("If an unconfirmed Febily account exists for this email, a new confirmation link has been sent."));
  assert.ok(!account.includes("User not found"));
  assert.ok(!account.includes("email already registered"));
  assert.ok(account.includes("Could not resend the confirmation email. Check the address and try again."));
});
