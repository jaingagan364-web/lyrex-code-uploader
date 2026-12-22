import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const landingPage = readFileSync(
  new URL("../src/components/FebilyLandingPage.tsx", import.meta.url),
  "utf8",
);

test("public plan tiers advertise the implemented monthly minute allowances", () => {
  assert.match(landingPage, /Up to 150 AI minutes per month/);
  assert.match(landingPage, /Up to 600 AI minutes per month/);
  assert.match(landingPage, /Up to 1,200 AI minutes per month/);
});

test("public marketing does not promise unimplemented plan-only features", () => {
  for (const unsupportedClaim of [
    "AI Receptionist (business hours)",
    "24/7 Call Handling",
    "SMS Booking Confirmations",
    "Priority Support",
    "Multi-Location Support",
    "Fully Custom AI Voice",
    "Dedicated Onboarding Specialist",
    "Priority Feature Requests",
    "Fast 24-hour onboarding",
  ]) {
    assert.ok(
      !landingPage.includes(unsupportedClaim),
      `Landing page must not advertise unsupported claim: ${unsupportedClaim}`,
    );
  }
});

test("public copy does not promise message forwarding or appointment rescheduling", () => {
  assert.doesNotMatch(landingPage, /schedules, reschedules, and confirms/i);
  assert.match(
    landingPage,
    /does not take, save, or forward a separate message/i,
  );
});

test("public copy explains that phone routing determines when calls reach Febily", () => {
  assert.match(landingPage, /Your phone routing determines when calls reach Febily/);
  assert.match(
    landingPage,
    /does not enforce separate business-hours and 24\/7 schedules by plan/i,
  );
});
