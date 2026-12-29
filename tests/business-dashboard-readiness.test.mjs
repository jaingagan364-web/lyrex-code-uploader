import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const dashboardApi = read("../src/routes/api/business/dashboard.ts");
const dashboardPage = read("../src/routes/dashboard.tsx");

test("dashboard readiness reads receptionist state only for the signed-in owner's business", () => {
  assert.ok(dashboardApi.includes('.from("businesses")'));
  assert.ok(dashboardApi.includes('.select("vapi_assistant_id,vapi_provisioning_status")'));
  assert.ok(dashboardApi.includes('.eq("id", business.id)'));
  assert.ok(dashboardApi.includes('.eq("owner_id", user.id)'));
  assert.ok(dashboardApi.includes("receptionistReadinessResult.data?.vapi_provisioning_status"));
  assert.ok(dashboardApi.includes("receptionistProvisioned:"));
  assert.ok(!dashboardApi.includes("vapi_assistant_id: receptionistReadinessResult.data"));
});

test("dashboard readiness reports selected calendar state without exposing OAuth credentials", () => {
  assert.ok(dashboardApi.includes('.from("business_calendar_connections")'));
  assert.ok(dashboardApi.includes('.select("calendar_id,connection_status")'));
  assert.ok(dashboardApi.includes('.eq("business_id", business.id)'));
  assert.ok(dashboardApi.includes("calendarSelected:"));
  assert.ok(dashboardApi.includes("calendarIntegrationAvailable: isGoogleCalendarIntegrationAvailable()"));
  assert.ok(dashboardApi.includes("phoneNumberActivationAvailable:"));
  assert.ok(dashboardApi.includes('connection_status === "connected"'));
  assert.ok(!dashboardApi.includes("refresh_token"));
  assert.ok(!dashboardApi.includes("refresh_token_encrypted"));
});

test("a signed-in owner without a business profile is guided to Setup instead of a generic error", () => {
  assert.ok(dashboardPage.includes('"needs-setup"'));
  assert.ok(dashboardPage.includes('if (response.status === 404)'));
  assert.ok(dashboardPage.includes('setState("needs-setup")'));
  assert.ok(dashboardPage.includes('state === "needs-setup"'));
  assert.ok(dashboardPage.includes("Finish setting up your business"));
  assert.ok(dashboardPage.includes('href="/setup"'));
  assert.ok(dashboardPage.includes("Complete business setup"));
  assert.ok(dashboardPage.includes('if (response.status === 401)'));
  assert.ok(dashboardPage.includes('if (response.status === 404)'));
});

test("ambiguous owned business profiles stop Dashboard and expose a support path", () => {
  assert.ok(dashboardPage.includes('if (response.status === 409)'));
  assert.ok(dashboardPage.includes('setState("needs-review")'));
  assert.ok(dashboardPage.includes('state === "needs-review"'));
  assert.ok(dashboardPage.includes("Business profiles need support review"));
  assert.ok(dashboardPage.includes("Febily will not guess which profile to use"));
  assert.ok(dashboardPage.includes('mailto:febilysupport@gmail.com?subject=Febily%20business%20profile%20review'));
});

test("dashboard gives an owner without an active plan a direct pricing path", () => {
  assert.ok(dashboardPage.includes('planState === "missing" ?'));
  assert.ok(dashboardPage.includes('href="/#pricing"'));
  assert.ok(dashboardPage.includes("Choose a plan"));
  assert.ok(dashboardPage.includes('mailto:febilysupport@gmail.com?subject=Febily%20subscription%20review'));
  assert.ok(dashboardPage.includes("Contact Febily Support"));
});

test("dashboard reflects trial, past-due and paused subscriptions without offering a duplicate plan", () => {
  assert.ok(dashboardApi.includes('.in("status", ["active", "trialing", "past_due", "paused"])'));
  assert.ok(dashboardApi.includes("const subscriptionPeriodIsCurrent"));
  assert.ok(dashboardApi.includes('subscription.status === "active" && subscriptionPeriodIsCurrent && plan'));
  assert.ok(dashboardPage.includes('"trialing"'));
  assert.ok(dashboardPage.includes('"past_due"'));
  assert.ok(dashboardPage.includes('"paused"'));
  assert.ok(dashboardPage.includes('"needs_attention"'));
  assert.ok(dashboardPage.includes('"Trial"'));
  assert.ok(dashboardPage.includes('"Past due"'));
  assert.ok(dashboardPage.includes('"Paused"'));
  assert.ok(dashboardPage.includes("Use Manage billing above to review your payment method."));
  assert.ok(dashboardPage.includes("Use Manage billing above to review its status."));
});

test("dashboard only directs paused or past-due owners to billing when the portal is available", () => {
  assert.ok(dashboardPage.includes('(planState === "past_due" || planState === "paused") && data.billingManagementAvailable'));
  assert.ok(dashboardPage.includes("Use the Manage billing action at the top of this page."));
  assert.ok(dashboardPage.includes('mailto:febilysupport@gmail.com?subject=Febily%20subscription%20review'));
});


test("owner dashboard presents subscription, receptionist, calendar and phone next steps", () => {
  assert.ok(dashboardPage.includes("Receptionist readiness"));
  assert.ok(dashboardPage.includes("Subscription"));
  assert.ok(dashboardPage.includes("AI receptionist"));
  assert.ok(dashboardPage.includes("Google Calendar"));
  assert.ok(dashboardPage.includes("Phone number"));
  assert.ok(dashboardPage.includes('href="/receptionist"'));
  assert.ok(dashboardPage.includes('href="/setup"'));
  assert.ok(dashboardPage.includes("Not created"));
  assert.ok(dashboardPage.includes("Reconnect"));
});

test("dashboard distinguishes a saved calendar connection from an integration unavailable on this deployment", () => {
  assert.ok(dashboardPage.includes("calendarIntegrationAvailable: boolean"));
  assert.ok(dashboardPage.includes('"Saved · unavailable here"'));
  assert.ok(dashboardPage.includes("Google Calendar access is disabled on this deployment."));
  assert.ok(dashboardPage.includes("Your saved connection is unchanged."));
  assert.ok(dashboardPage.includes('"Connected"'));
});

test("dashboard distinguishes a saved phone mapping from activation unavailable on this deployment", () => {
  assert.ok(dashboardPage.includes("phoneNumberActivationAvailable: boolean"));
  assert.ok(dashboardPage.includes('"Saved · unavailable here"'));
  assert.ok(dashboardPage.includes("saved mapping; phone activation is unavailable on this deployment."));
  assert.ok(dashboardPage.includes('"Activation unavailable here"'));
});
