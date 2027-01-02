import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const accountRoute = readFileSync(new URL("../src/routes/account.tsx", import.meta.url), "utf8");
const landingPage = readFileSync(new URL("../src/components/FebilyLandingPage.tsx", import.meta.url), "utf8");
const setupPage = readFileSync(new URL("../src/routes/setup.tsx", import.meta.url), "utf8");

test("pricing checkout preserves the selected plan when sign-in is required", () => {
  assert.ok(landingPage.includes("/account?plan=${encodeURIComponent(plan)}"));
});

test("successful signup or sign-in returns the customer to a validated selected plan", () => {
  assert.ok(accountRoute.includes("getPostAuthDestination()"));
  assert.ok(accountRoute.includes('requestedPlan === "Starter" || requestedPlan === "Growth" || requestedPlan === "Premium"'));
  assert.ok(accountRoute.includes("\"/?resumePlan=\" + encodeURIComponent(requestedPlan) + \"#pricing\""));
  assert.ok(accountRoute.includes('confirmationUrl.searchParams.set("plan", requestedPlan)'));
  assert.ok(accountRoute.includes("getRequestedReturnTo()"));
  assert.ok(accountRoute.includes('confirmationUrl.searchParams.set("returnTo", returnTo)'));
  assert.ok(accountRoute.includes('returnTo === "/setup" || returnTo === "/dashboard" || returnTo === "/receptionist"'));
  assert.ok(accountRoute.includes("supabase.auth.getSession()"));
});

test("signup and confirmation resend return to the active app origin through the email-confirmation route", () => {
  const helperStart = accountRoute.indexOf("function getAccountConfirmationUrl()");
  const helperEnd = accountRoute.indexOf("\n}\n\nfunction AccountPage", helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart, "confirmation URL helper should be present");

  const confirmationHelper = accountRoute.slice(helperStart, helperEnd);
  assert.ok(confirmationHelper.includes('new URL("/account", window.location.origin)'));
  assert.ok(confirmationHelper.includes('confirmationUrl.searchParams.set("emailConfirmation", "1")'));

  const confirmationRedirects = accountRoute.match(/emailRedirectTo:\s*getAccountConfirmationUrl\(\)/g) ?? [];
  assert.equal(confirmationRedirects.length, 2, "signup and resend must use the same current-origin confirmation URL");
  assert.ok(accountRoute.includes('searchParams.get("emailConfirmation") === "1"'));
  assert.ok(accountRoute.includes("setSignupConfirmationPending(true)"));
});

test("email confirmation without an active session leaves a usable confirmation-resend path", () => {
  const firstNoSessionBranch = accountRoute.indexOf("if (error || !data.session) {");
  const start = accountRoute.indexOf("if (error || !data.session) {", firstNoSessionBranch + 1);
  const end = accountRoute.indexOf("\n      }\n      if (changeEmailRequested || emailChangeCallback)", start);
  assert.ok(start >= 0 && end > start, "confirmation callback no-session branch should be present");
  const noSessionBranch = accountRoute.slice(start, end);

  assert.ok(noSessionBranch.includes("if (emailConfirmationRequested)"));
  assert.ok(noSessionBranch.includes('setMode("signin")'));
  assert.ok(noSessionBranch.includes("setSignupConfirmationPending(true)"));
  assert.ok(accountRoute.includes("{signupConfirmationPending && ("));
  assert.ok(accountRoute.includes('onClick={() => void resendSignupConfirmation()}'));
  assert.ok(accountRoute.includes("disabled={loading || resendingConfirmation || !email.trim()}"));
});

test("email confirmation with a session still runs the current legal gate before post-auth navigation", () => {
  const confirmationStart = accountRoute.indexOf('const emailConfirmationRequested = searchParams.get("emailConfirmation") === "1";');
  const navigationStart = accountRoute.indexOf("window.location.assign(getPostAuthDestination())", confirmationStart);
  const legalCheckStart = accountRoute.indexOf("getCurrentLegalAcceptance(data.session.access_token)", confirmationStart);

  assert.ok(confirmationStart >= 0 && legalCheckStart > confirmationStart);
  assert.ok(navigationStart > legalCheckStart);
  assert.ok(accountRoute.includes("!emailConfirmationRequested &&"));
  assert.ok(accountRoute.includes("setLegalAcceptancePending(true)"));
  assert.ok(accountRoute.includes('searchParams.get("emailConfirmation") === "1"'));
});

test("account access without a pending checkout plan resumes only an allowed protected page or setup", () => {
  assert.ok(accountRoute.includes("getRequestedReturnTo() ?? \"/setup\""));
});

test("pricing clearly resumes the selected plan after authentication", () => {
  assert.ok(landingPage.includes("Your account is ready. Continue with your {resumePlan} plan below to finish checkout."));
  assert.ok(landingPage.includes('resumePlan === plan.name ? "Continue to checkout" : plan.cta'));
});


test("a signed-in user with stale policy acceptance returns to account with the selected plan", () => {
  const landingPage = readFileSync(new URL("../src/components/FebilyLandingPage.tsx", import.meta.url), "utf8");
  assert.ok(landingPage.includes('identityResponse.status === 403'));
  assert.ok(landingPage.includes('`/account?plan=${encodeURIComponent(plan)}`'));
});

test("pricing cards list the same core features and differ only by monthly AI-minute allowance", () => {
  for (const feature of [
    "AI Receptionist for inbound calls",
    "Automatic Appointment Booking",
    "Google Calendar Integration",
  ]) {
    assert.equal(landingPage.split(JSON.stringify(feature)).length - 1, 3);
  }
  assert.ok(landingPage.includes("Up to 120 AI minutes per month"));
  assert.ok(landingPage.includes("Up to 450 AI minutes per month"));
  assert.ok(landingPage.includes("Up to 900 AI minutes per month"));
  assert.ok(!landingPage.includes("Everything in Starter"));
  assert.ok(!landingPage.includes("Everything in Growth"));
});

test("Google Calendar connection has an in-context disclosure and separate affirmative consent", () => {
  const normalizedSetupPage = setupPage.replace(/\s+/g, " ");
  assert.ok(normalizedSetupPage.includes("Google Calendar access"));
  assert.ok(normalizedSetupPage.includes("<code>calendar.events.freebusy</code>"));
  assert.ok(normalizedSetupPage.includes("<code>calendar.app.created</code>"));
  assert.ok(!normalizedSetupPage.includes("<code>calendar.events</code> permission can view and edit events across all"));
  assert.ok(!normalizedSetupPage.includes("across all calendars"));
  assert.ok(normalizedSetupPage.includes("Vapi and its configured voice service"));
  assert.ok(normalizedSetupPage.includes("encrypted refresh token"));
  assert.ok(normalizedSetupPage.includes("not used for advertising, sale, credit or lending decisions"));
  assert.ok(normalizedSetupPage.includes("checked={calendarConsentAcknowledged}"));
  assert.ok(normalizedSetupPage.includes("!calendarConsentAcknowledged"));
});

test("homepage sign-in opens the validated sign-in mode and returns existing customers to Dashboard", () => {
  assert.ok(accountRoute.includes('mode: search.mode === "signin"'));
  assert.ok(accountRoute.includes('const requestedMode = Route.useSearch().mode;'));
  assert.ok(landingPage.includes('href="/account?mode=signin&returnTo=%2Fdashboard"'));
  assert.ok(accountRoute.includes('returnTo === "/setup" || returnTo === "/dashboard" || returnTo === "/receptionist"'));
});

test("Paddle checkout returns customers to the real Setup flow after payment", () => {
  assert.ok(landingPage.includes('successUrl: `${window.location.origin}/setup`'));
});

test("account mode comes from validated route search so SSR and hydration render the same mode", () => {
  assert.ok(accountRoute.includes('validateSearch: (search: Record<string, unknown>) => ({'));
  assert.ok(accountRoute.includes('mode: search.mode === "signin" ? ("signin" as const) : ("signup" as const)'));
  assert.ok(accountRoute.includes("const requestedMode = Route.useSearch().mode;"));
  assert.ok(accountRoute.includes('useState<"signup" | "signin" | "reset" | "update-password" | "change-email">(requestedMode)'));
  assert.ok(accountRoute.includes("setMode(requestedMode);"));
  assert.ok(!accountRoute.includes("getRequestedAccountMode"));
});

test("Production checkout origin blocks show a clear error instead of redirecting to sign-in", () => {
  assert.ok(landingPage.includes('identity.code === "checkout_origin_not_allowed"'));
  assert.ok(landingPage.includes("Live checkout is available only on the official Febily website."));
});
