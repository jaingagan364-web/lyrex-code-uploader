import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const importRoute = read("../src/routes/api/vapi/import-twilio-number.ts");
const payloadBuilder = read("../src/lib/vapi-twilio-import.ts");

test("Twilio import is owner-authenticated and keeps the existing phone-launch gates", () => {
  assert.ok(importRoute.includes("isVapiPhoneLaunchEnabled("));
  assert.ok(importRoute.includes('process.env["VAPI_PRODUCTION_PHONE_LAUNCH_ENABLED"]'));
  assert.ok(importRoute.includes("requireUser(supabase, request)"));
  assert.ok(importRoute.includes("getSingleOwnedBusiness(supabase, user.id)"));
  assert.ok(importRoute.includes("requireOneActiveSubscription(supabase, user.id, business.id)"));
  assert.ok(importRoute.includes("userHasCurrentLegalAcceptance(supabase, user.id)"));
  assert.ok(importRoute.includes("getCurrentSubscriptionUsage(supabase, user.id, business.id)"));
});

test("Twilio import limits the request body and requires explicit voice-routing acknowledgement", () => {
  assert.ok(importRoute.includes("readRequestTextLimited(request, 4 * 1024)"));
  assert.ok(importRoute.includes('body["confirmVoiceRoutingChange"] !== true'));
  assert.ok(payloadBuilder.includes("smsEnabled: false"));
  assert.ok(importRoute.includes("phoneResourceNumber(imported) !== phoneNumber"));
  assert.ok(importRoute.includes('imported.orgId !== orgId'));
  assert.ok(importRoute.includes('imported.provider !== "twilio"'));
});

test("Twilio credentials are forwarded only to Vapi and are not persisted by Febily", () => {
  assert.ok(importRoute.includes('body["twilioApiKey"]'));
  assert.ok(importRoute.includes('body["twilioApiSecret"]'));
  assert.ok(importRoute.includes('"/phone-number"'));
  assert.ok(importRoute.includes("authorization: \"Bearer \" + privateKey"));
  assert.ok(!importRoute.includes("twilioAuthToken"));
  assert.ok(!importRoute.includes(".insert("));
  assert.ok(!importRoute.includes(".upsert("));
  assert.ok(!importRoute.includes("console.log("));
  assert.ok(!payloadBuilder.includes("twilioAuthToken"));
  assert.ok(payloadBuilder.includes("twilioApiKey: input.apiKey.trim()"));
  assert.ok(payloadBuilder.includes("twilioApiSecret: input.apiSecret"));
});

test("The imported provider resource remains unassigned until the existing connection flow verifies it", () => {
  assert.ok(importRoute.includes("It is not connected to a Febily business yet"));
  assert.ok(importRoute.includes("existing, separately verified Connect action"));
  assert.ok(!importRoute.includes('assistantId: null'));
  assert.ok(importRoute.includes('.from("business_vapi_phone_numbers")'));
  assert.ok(!importRoute.includes('.insert('));
  assert.ok(!importRoute.includes('.upsert('));
  assert.ok(!importRoute.includes('.update('));
});
