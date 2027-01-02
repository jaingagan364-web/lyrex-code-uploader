import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const account = readFileSync(
  new URL("../src/routes/account.tsx", import.meta.url),
  "utf8",
);

test("email change requires an existing authenticated account", () => {
  assert.ok(account.includes('searchParams.get("changeEmail") === "1"'));
  assert.ok(account.includes('searchParams.get("emailChange") === "1"'));
  assert.ok(account.includes("await supabase.auth.getSession()"));
  assert.ok(account.includes("Sign in to your existing Febily account before changing its email address."));
});

test("email change updates the current Supabase user instead of creating a second account", () => {
  const start = account.indexOf('if (mode === "change-email")');
  const end = account.indexOf('if (mode === "reset")', start);
  assert.ok(start >= 0 && end > start, "existing-user email change branch should be present");
  const change = account.slice(start, end);

  assert.ok(change.includes("supabase.auth.updateUser("));
  assert.ok(change.includes("{ email: newEmail }"));
  assert.ok(change.includes("emailRedirectTo: emailChangeUrl.toString()"));
  assert.ok(change.includes("await supabase.auth.getSession()"));
  assert.ok(change.includes("Enter a different email address for this account."));
  assert.ok(!change.includes("supabase.auth.signUp("));
});

test("email change callback stays on the account page and explains inbox confirmation", () => {
  assert.ok(account.includes('emailChangeUrl.searchParams.set("emailChange", "1")'));
  assert.ok(account.includes("If Supabase sent confirmations to both addresses"));
  assert.ok(account.includes("Your business remains on this same Febily account."));
});

test("email-change screen is separate from password reset and new-account signup", () => {
  assert.ok(account.includes('mode === "change-email" ? "New email address" : "Email"'));
  assert.ok(account.includes('mode !== "reset" && mode !== "change-email"'));
  assert.ok(account.includes('mode !== "update-password" && mode !== "change-email"'));
  assert.ok(account.includes("hmmshut+febily@gmail.com"));
});
