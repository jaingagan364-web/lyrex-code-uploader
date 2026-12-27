import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const setup = readFileSync(new URL("../src/routes/setup.tsx", import.meta.url), "utf8");

test("Setup distinguishes a saved phone mapping from activation available on this deployment", () => {
  assert.ok(setup.includes("phoneNumberActivationAvailable?: boolean"));
  assert.ok(setup.includes("setPhoneNumberActivationAvailable(result.phoneNumberActivationAvailable === true)"));
  assert.ok(setup.includes('"Saved · unavailable here"'));
  assert.ok(setup.includes("phone activation is unavailable on this deployment."));
  assert.ok(setup.includes("Your existing Vapi number and saved mapping have not been changed."));
});

test("phone import, connect and repair are disabled when activation is unavailable", () => {
  assert.ok(setup.includes("disabled={!phoneNumberActivationAvailable || legalAcceptanceRequired || vapiPhoneBusy || profileDirty}"));
  assert.ok(setup.includes("disabled={!phoneNumberActivationAvailable || legalAcceptanceRequired || vapiPhoneBusy || profileDirty || !twilioPhoneNumber.trim()"));
  assert.ok(setup.includes("disabled={!phoneNumberActivationAvailable || legalAcceptanceRequired || vapiPhoneBusy || profileDirty || !vapiPhoneNumberId.trim()}"));
});

test("owner disconnect remains available even when activation is unavailable", () => {
  const disconnectIndex = setup.indexOf("onClick={() => void disconnectVapiPhoneNumber()}");
  assert.ok(disconnectIndex >= 0);
  assert.ok(setup.slice(disconnectIndex, disconnectIndex + 180).includes("disabled={vapiPhoneBusy}"));
  assert.ok(!setup.slice(disconnectIndex, disconnectIndex + 180).includes("phoneNumberActivationAvailable"));
});
