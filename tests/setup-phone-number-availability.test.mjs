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
test("Setup explains phone-number activation limits without implying calls can start on a disabled deployment", () => {
  assert.ok(setup.includes("Phone-number import, connection and routing repair are unavailable on this deployment."));
  assert.ok(setup.includes("Your saved number and mapping remain unchanged unless you choose to disconnect the Febily mapping."));
  assert.ok(setup.includes("When activation is enabled, Febily verifies number ownership and routing before it activates the connection."));
  assert.ok(setup.includes("A connected call can use up to 10 minutes"));
});
