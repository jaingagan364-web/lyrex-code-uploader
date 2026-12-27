import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const provisionRoute = readFileSync(
  new URL("../src/routes/api/vapi/provision.ts", import.meta.url),
  "utf8",
);
const receptionistPage = readFileSync(
  new URL("../src/routes/receptionist.tsx", import.meta.url),
  "utf8",
);

test("receptionist capability status is authenticated and reads only server-side rollout flags", () => {
  assert.match(provisionRoute, /GET:\s*async\s*\(\{ request \}\)/);
  assert.match(provisionRoute, /supabase\.auth\.getUser\(bearer\)/);
  assert.match(provisionRoute, /userHasCurrentLegalAcceptance/);
  assert.match(provisionRoute, /voiceSessionEnabled:\s*process\.env\["VAPI_LAUNCH_ENABLED"\]/);
  assert.match(provisionRoute, /receptionistProvisioningEnabled:/);
  assert.match(provisionRoute, /receptionistProfileSyncEnabled:\s*provisioningEnabled/);
  assert.doesNotMatch(
    provisionRoute.slice(provisionRoute.indexOf("GET: async"), provisionRoute.indexOf("POST: async")),
    /api\.vapi\.ai|VAPI_PRIVATE_KEY.*json/,
    "the capability check must not call Vapi or expose credentials",
  );
});

test("receptionist page loads its capabilities before enabling paid or provider-backed actions", () => {
  assert.match(receptionistPage, /fetch\("\/api\/vapi\/provision",\s*\{\s*method:\s*"GET"/);
  assert.match(receptionistPage, /setVoiceSessionEnabled\(capabilities\.voiceSessionEnabled === true\)/);
  assert.match(receptionistPage, /setCanSyncProfile\(capabilities\.receptionistProfileSyncEnabled === true\)/);
  assert.match(receptionistPage, /setReceptionistProvisioningEnabled\(capabilities\.receptionistProvisioningEnabled === true\)/);
  assert.match(receptionistPage, /disabled=\{!voiceSessionEnabled \|\| isBusy \|\| phase === "signed-out"\}/);
  assert.match(receptionistPage, /if \(!voiceSessionEnabled\)/);
  assert.match(receptionistPage, /if \(!canSyncProfile\)/);
});

test("disabled Preview features are explained and cannot appear as available actions", () => {
  assert.match(receptionistPage, /Voice sessions are disabled in this environment\./);
  assert.match(receptionistPage, /no AI minutes[\s\S]{0,80}will be reserved/);
  assert.match(receptionistPage, /Assistant profile sync is unavailable in this environment/);
  assert.match(receptionistPage, /canProvision && receptionistProvisioningEnabled/);
});
test("Preview-disabled receptionist controls are neutral static status text and transcript copy is accurate", () => {
  assert.match(receptionistPage, /: !voiceSessionEnabled \\? \\([\\s\\S]*?aria-disabled="true"/);
  assert.match(receptionistPage, /Checking availability/);
  assert.match(receptionistPage, /Unavailable in this Preview/);
  assert.match(receptionistPage, /no conversation can be started here/);
  assert.match(receptionistPage, /will not start[\\s\\S]{0,100}reserve AI minutes/);
  assert.doesNotMatch(receptionistPage, /Your conversation will appear here after the receptionist starts[\\s\\S]{0,40}speaking/);
});
