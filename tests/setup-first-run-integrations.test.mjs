import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const setup = readFileSync(new URL("../src/routes/setup.tsx", import.meta.url), "utf8");

test("first-time Setup does not query business-scoped integrations before a profile exists", () => {
  const effectStart = setup.indexOf("useEffect(() => {");
  const loadBusinessStart = setup.indexOf("async function loadBusiness()", effectStart);
  const profileBranchStart = setup.indexOf("if (business) {", loadBusinessStart);
  const calendarLoad = setup.indexOf("void loadCalendarConnection().then", profileBranchStart);
  const phoneLoad = setup.indexOf("void loadVapiPhoneNumber();", profileBranchStart);
  const noProfileBranch = setup.indexOf("} else {", profileBranchStart);
  const noProfileEnd = setup.indexOf("} catch (error)", noProfileBranch);

  assert.ok(effectStart >= 0);
  assert.ok(loadBusinessStart > effectStart);
  assert.ok(profileBranchStart > loadBusinessStart);
  assert.ok(calendarLoad > profileBranchStart && calendarLoad < noProfileBranch);
  assert.ok(phoneLoad > calendarLoad && phoneLoad < noProfileBranch);
  assert.ok(noProfileBranch > phoneLoad);
  assert.ok(noProfileEnd > noProfileBranch);

  const initialEffect = setup.slice(effectStart, loadBusinessStart);
  assert.ok(!initialEffect.includes("loadCalendarConnection()"));
  assert.ok(!initialEffect.includes("loadVapiPhoneNumber()"));
});

test("a new owner sees setup guidance instead of a false Google Calendar connection error", () => {
  const profileBranchStart = setup.indexOf("if (business) {");
  const noProfileBranch = setup.indexOf("} else {", profileBranchStart);
  const noProfileEnd = setup.indexOf("} catch (error)", noProfileBranch);
  const noProfile = setup.slice(noProfileBranch, noProfileEnd);

  assert.ok(noProfile.includes('setCalendarStatus("not_connected")'));
  assert.ok(noProfile.includes("Save your business details first, then connect its Google Calendar."));
  assert.ok(noProfile.includes('setPhoneNumberActivationAvailable(false)'));
  assert.ok(noProfile.includes('setVapiPhoneMessage("")'));
  assert.ok(setup.includes('!businessId || legalAcceptanceRequired || calendarBusy'));
  assert.ok(setup.includes('"Setup required"'));
  assert.ok(setup.includes("Save your business details first. Phone-number connection options are checked after the business profile has been created."));
});

test("saving a new business profile refreshes its integration states without a page reload", () => {
  const saveStart = setup.indexOf("async function handleSubmit");
  const saveEnd = setup.indexOf("\n  }", saveStart);
  const saveHandler = setup.slice(saveStart, saveEnd);
  const savedId = saveHandler.indexOf("setBusinessId(result.businessId)");
  const calendarRefresh = saveHandler.indexOf("void loadCalendarConnection()", savedId);
  const phoneRefresh = saveHandler.indexOf("void loadVapiPhoneNumber()", savedId);

  assert.ok(savedId >= 0);
  assert.ok(calendarRefresh > savedId);
  assert.ok(phoneRefresh > calendarRefresh);
  assert.ok(!saveHandler.includes("window.location.reload"));
});
