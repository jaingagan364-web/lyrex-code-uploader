import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const accountRoute = readFileSync(
  new URL("../src/routes/account.tsx", import.meta.url),
  "utf8",
);

test("successful sign-in sends the customer directly to business setup", () => {
  assert.match(
    accountRoute,
    /signInWithPassword[\s\S]*?window\.location\.assign\("\/setup"\)/,
  );
});

test("signup sends immediately verified customers to setup", () => {
  assert.match(
    accountRoute,
    /if \(data\.session\) \{\s*window\.location\.assign\("\/setup"\)/,
  );
});

test("signup requiring email confirmation keeps the confirmation instructions", () => {
  assert.match(
    accountRoute,
    /Account created\. Check your email for a confirmation link, then sign in\./,
  );
});
