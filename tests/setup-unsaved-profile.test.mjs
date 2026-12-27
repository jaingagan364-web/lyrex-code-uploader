import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const setup = readFileSync(new URL("../src/routes/setup.tsx", import.meta.url), "utf8");
const setupApi = readFileSync(new URL("../src/routes/api/business/setup.ts", import.meta.url), "utf8");

test("editing any business profile field marks Setup as dirty", () => {
  for (const field of [
    "setBusinessName(e.target.value)",
    "setBusinessType(e.target.value)",
    "setPhone(e.target.value)",
    "setEmail(e.target.value)",
    "setAddress(e.target.value)",
    "setTimezone(e.target.value)",
    "setInstructions(e.target.value)",
    "setOpeningHours(e.target.value)",
    "setServices(e.target.value)",
    "setStaff(e.target.value)",
    "setFaqs(e.target.value)",
  ]) {
    const i = setup.indexOf(field);
    assert.ok(i >= 0, "missing profile field handler: " + field);
    assert.ok(setup.slice(i, i + 120).includes("setProfileDirty(true)"), "field does not mark profile dirty: " + field);
  }
});

test("Setup warns before unload and locks owner navigation while profile edits are unsaved", () => {
  assert.ok(setup.includes("if (!profileDirty) return;"));
  assert.ok(setup.includes('window.addEventListener("beforeunload", warnBeforeLeaving)'));
  assert.ok(setup.includes('window.removeEventListener("beforeunload", warnBeforeLeaving)'));
  assert.ok(setup.includes("navigationDisabled={saving || vapiPhoneBusy || calendarBusy || profileDirty}"));
  assert.ok(setup.includes("Save your business details before leaving Setup."));
  assert.ok(setup.includes("Save changes"));
  assert.ok(setup.includes('businessId ? "No changes to save" : "Enter details to enable save"'));
});

test("all business profile fields are locked while the save request is in flight", () => {
  for (const field of [
    "setBusinessName(e.target.value)",
    "setBusinessType(e.target.value)",
    "setPhone(e.target.value)",
    "setEmail(e.target.value)",
    "setAddress(e.target.value)",
    "setTimezone(e.target.value)",
    "setInstructions(e.target.value)",
    "setOpeningHours(e.target.value)",
    "setServices(e.target.value)",
    "setStaff(e.target.value)",
    "setFaqs(e.target.value)",
  ]) {
    const i = setup.indexOf(field);
    assert.ok(i >= 0, "missing profile field handler: " + field);
    assert.ok(
      setup.slice(i, i + 200).includes("disabled={saving}"),
      "field remains editable while the save request is in flight: " + field,
    );
  }
});

test("saving clears the unsaved state only after the API confirms success", () => {
  const responseCheck = setup.indexOf("if (!response.ok)");
  const clearDirty = setup.indexOf("setProfileDirty(false)");
  assert.ok(responseCheck >= 0);
  assert.ok(clearDirty > responseCheck);
  assert.ok(setup.includes("if (!profileDirty || saving) return;"));
});

test("Google OAuth connect is disabled until unsaved profile edits are saved", () => {
  assert.ok(setup.includes("|| !calendarConsentAcknowledged || profileDirty"));
  assert.ok(setup.includes("Save your business details before connecting or reconnecting Google Calendar."));
});

test("the bottom receptionist link cannot bypass the unsaved-profile guard", () => {
  assert.ok(setup.includes("aria-disabled={profileDirty || saving || undefined}"));
  assert.ok(setup.includes("if (profileDirty || saving) event.preventDefault()"));
});

test("phone import, connect and route repair wait until profile edits are saved", () => {
  assert.ok(setup.includes("disabled={!phoneNumberActivationAvailable || legalAcceptanceRequired || vapiPhoneBusy || profileDirty}"));
  assert.ok(setup.includes("disabled={!phoneNumberActivationAvailable || legalAcceptanceRequired || vapiPhoneBusy || profileDirty || !twilioPhoneNumber.trim()"));
  assert.ok(setup.includes("disabled={!phoneNumberActivationAvailable || legalAcceptanceRequired || vapiPhoneBusy || profileDirty || !vapiPhoneNumberId.trim()}"));
  assert.ok(setup.includes("Save your business details before importing, connecting or repairing phone routing. Disconnect remains available."));
});
test("business time zone offers common US choices while allowing custom IANA zones", () => {
  assert.ok(setup.includes('list="febily-business-timezones"'));
  assert.ok(setup.includes('<datalist id="febily-business-timezones">'));
  for (const zone of [
    "America/New_York",
    "America/Chicago",
    "America/Denver",
    "America/Phoenix",
    "America/Los_Angeles",
    "America/Anchorage",
    "Pacific/Honolulu",
  ]) {
    assert.ok(setup.includes(`value="${zone}"`), "missing suggested business time zone: " + zone);
  }
  assert.ok(setup.includes("Choose the time zone where your business operates."));
  assert.ok(setup.includes("another valid IANA time zone"));
});

test("Setup announces save success and exposes save/load failures as errors", () => {
  assert.ok(setup.includes('const [messageTone, setMessageTone] = useState<"success" | "error">("success")'));
  assert.ok(setup.includes('setMessageTone("error")'));
  assert.ok(setup.includes('setMessageTone("success")'));
  assert.ok(setup.includes('role={messageTone === "error" ? "alert" : "status"}'));
  assert.ok(setup.includes('aria-live={messageTone === "error" ? "assertive" : "polite"}'));
  assert.ok(setup.includes('messageTone === "error" ? "text-rose-300" : "text-emerald-300"'));
});

test("Setup blocks edits and saving when the existing business profile could not be loaded", () => {
  assert.ok(setup.includes('const [businessProfileLoadFailed, setBusinessProfileLoadFailed] = useState(false)'));
  assert.ok(setup.includes("setBusinessProfileLoadFailed(true)"));
  assert.ok(setup.includes("} : businessProfileLoadFailed ? ("));
  assert.ok(setup.includes("Business details could not be loaded"));
  assert.ok(setup.includes("Your existing profile has not been changed."));
  assert.ok(setup.includes("Retry loading profile"));
  assert.ok(setup.includes("onClick={() => window.location.reload()}"));
  const failedState = setup.indexOf("businessProfileLoadFailed ? (");
  const formStart = setup.indexOf("<form onSubmit={handleSubmit}", failedState);
  assert.ok(failedState >= 0 && formStart > failedState);
  assert.ok(setup.slice(failedState, formStart).includes("Retry loading profile"));
});


test("Setup detects multiple owned profiles and does not open an arbitrary one for editing", () => {
  const lookupStart = setup.indexOf('.from("businesses")');
  const lookupEnd = setup.indexOf("if (error) throw error;", lookupStart);
  const lookup = setup.slice(lookupStart, lookupEnd);
  assert.ok(lookup.includes(".limit(2)"));
  assert.ok(!lookup.includes(".maybeSingle()"));
  assert.ok(setup.includes("if ((data?.length ?? 0) > 1)"));
  assert.ok(setup.includes("setBusinessProfileConflict(true)"));
  assert.ok(setup.includes('businessProfileConflict ? ('));
  assert.ok(setup.includes('role="alert"'));
  assert.ok(setup.includes("Business profile needs support"));
  assert.ok(setup.includes('mailto:febilysupport@gmail.com?subject=Febily%20business%20profile%20review'));
});

test("the save API independently refuses to update when multiple owned profiles exist", () => {
  assert.ok(setupApi.includes(".limit(2)"));
  assert.ok(setupApi.includes("(existingBusinesses?.length ?? 0) > 1"));
  assert.ok(setupApi.includes("}, 409)"));
  assert.ok(setupApi.includes(".eq(\"owner_id\", userId)"));
});

test("Setup title matches the selected business type and customer onboarding is grouped into clear sections", () => {
  assert.ok(setup.includes('businessType === "barbershop"'));
  assert.ok(setup.includes('"Set up your barbershop"'));
  assert.ok(setup.includes('"Set up your salon"'));
  assert.ok(setup.includes('"Set up your business"'));
  assert.ok(setup.includes("<h2 className=\"text-base font-semibold\">Business profile</h2>"));
  assert.ok(setup.includes("<h2 className=\"text-base font-semibold\">Receptionist knowledge</h2>"));
  assert.ok(setup.includes("<h2 className=\"text-base font-semibold\">Connections</h2>"));
});
