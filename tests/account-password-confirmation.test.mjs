import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const account = readFileSync(
  new URL("../src/routes/account.tsx", import.meta.url),
  "utf8",
);

test("signup and password recovery require matching password confirmation", () => {
  assert.ok(account.includes('const [confirmPassword, setConfirmPassword] = useState("");'));
  assert.ok(account.includes('(mode === "signup" || mode === "update-password") && password !== confirmPassword'));
  assert.ok(account.includes("Your passwords do not match."));
  assert.ok(account.includes('mode === "signup" || mode === "update-password"'));
});

test("password confirmation is a required new-password field with a matching state value", () => {
  assert.ok(account.includes('Confirm {mode === "update-password" ? "new password" : "password"}'));
  assert.ok(account.includes('autoComplete="new-password"'));
  assert.ok(account.includes("minLength={6}"));
  assert.ok(account.includes("required"));
  assert.ok(account.includes("value={confirmPassword}"));
  assert.ok(account.includes("onChange={(event) => setConfirmPassword(event.target.value)}"));
});

test("switching account modes clears both password fields", () => {
  assert.ok(account.includes('setMode(mode === "signin" ? "signup" : "signin");\n                  setAcceptedCurrentPolicies(false);\n                  setPassword("");\n                  setConfirmPassword("");'));
  assert.ok(account.includes('setMode("reset");\n                  setPassword("");\n                  setConfirmPassword("");'));
});
