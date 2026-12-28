import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const landingPage = readFileSync(
  new URL("../src/components/FebilyLandingPage.tsx", import.meta.url),
  "utf8",
);

const rootRoute = readFileSync(
  new URL("../src/routes/__root.tsx", import.meta.url),
  "utf8",
);

const indexRoute = readFileSync(
  new URL("../src/routes/index.tsx", import.meta.url),
  "utf8",
);

const thankYouPage = readFileSync(
  new URL("../src/routes/thank-you.tsx", import.meta.url),
  "utf8",
);

const usageMetering = readFileSync(
  new URL("../src/lib/vapi-usage.ts", import.meta.url),
  "utf8",
);

const globalStyles = readFileSync(
  new URL("../src/styles.css", import.meta.url),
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

test("pricing discloses that phone-provider charges may be separate", () => {
  assert.match(landingPage, /phone provider may charge separately for number rental, forwarding, or calls/i);
  assert.match(landingPage, /Are phone-provider charges included in the monthly plan/);
});

test("pricing does not use unsupported booking-payback or absolute privacy claims", () => {
  assert.doesNotMatch(landingPage, /Most shops cover their plan with just 1–2 saved bookings/i);
  assert.doesNotMatch(landingPage, /Your info stays private/i);
});

test("contact form fallback uses the active Febily support inbox for errors and missing replies", () => {
  assert.match(landingPage, /https:\/\/formspree\.io\/f\/myejnegg/);
  assert.match(landingPage, /Please try again or email febilysupport@gmail\.com/);
  assert.match(landingPage, /For a time-sensitive enquiry or if you do not receive a reply, email/);
  assert.match(landingPage, /mailto:febilysupport@gmail\.com/);
  assert.doesNotMatch(landingPage, /support@febily\.com/);
});

test("Contact Sales forwards Formspree's hidden honeypot field for server-side spam filtering", () => {
  assert.match(landingPage, /name="_gotcha"/);
  assert.match(landingPage, /tabIndex=\{?-1\}?/);
  assert.match(landingPage, /aria-hidden="true"/);
  assert.match(landingPage, /formData\.get\("_gotcha"\)/);
  assert.match(landingPage, /_gotcha:\s*gotcha/);
});

test("hero copy does not guarantee that no bookings will be missed", () => {
  assert.match(landingPage, /Turn More Calls Into Bookings\./);
  assert.doesNotMatch(landingPage, /Never Miss Another Booking/i);
  assert.match(
    landingPage,
    /checks appointment availability, and adds confirmed bookings to your connected Google Calendar/i,
  );
});

test("pricing clearly discloses the billing-period minute reset and no-rollover behavior", () => {
  assert.match(landingPage, /Do unused AI minutes roll over\?/);
  assert.match(landingPage, /do not roll over/i);
  assert.match(landingPage, /allowance resets when the next billing period begins/i);
  assert.match(landingPage, /new receptionist sessions are unavailable until the allowance renews/i);
  assert.match(landingPage, /does not automatically charge overage fees or upgrade your plan/i);
});

test("public copy discloses the 10-minute per-session limit", () => {
  assert.match(landingPage, /Each AI receptionist session is limited to 10 minutes/);
  assert.match(landingPage, /After confirmation, the appointment is added to your selected Google Calendar/);
  assert.doesNotMatch(landingPage, /Booking appears in your calendar instantly/);
});

test("public monthly plan prices stay aligned with the verified Paddle catalog", () => {
  assert.match(landingPage, /name: "Starter",\s*price: "\$29",\s*period: "\/month"/);
  assert.match(landingPage, /name: "Growth",\s*price: "\$79",\s*period: "\/month"/);
  assert.match(landingPage, /name: "Premium",\s*price: "\$149",\s*period: "\/month"/);
  assert.match(landingPage, /Monthly subscription renews automatically at the displayed plan price until cancelled/);
  assert.match(landingPage, /subscription-management link in your Paddle receipt or at paddle\.net/);
  assert.match(landingPage, /Cancellation normally takes effect at the end of the current billing period/);
  assert.match(landingPage, /Applicable taxes, if any, are shown at checkout/);
});

test("server-side included minutes match the public Starter, Growth, and Premium tiers", () => {
  assert.match(usageMetering, /VITE_PADDLE_PRICE_STARTER[^\n]*150/);
  assert.match(usageMetering, /VITE_PADDLE_PRICE_GROWTH[^\n]*600/);
  assert.match(usageMetering, /VITE_PADDLE_PRICE_PREMIUM[^\n]*1200/);
});


test("SEO descriptions do not promise plan-based business-hours or 24/7 coverage", () => {
  for (const routeMetadata of [rootRoute, indexRoute]) {
    assert.doesNotMatch(routeMetadata, /24\/7/i);
    assert.doesNotMatch(routeMetadata, /business.hours.*plan/i);
    assert.match(routeMetadata, /call coverage determined by (your )?phone routing/i);
  }
});


test("Get Started CTAs scroll directly to the visible pricing heading", () => {
  const getStartedLinks = [
    ...landingPage.matchAll(/<a href="#pricing"[\s\S]*?>[\s\S]*?Get Started[\s\S]*?<\/a>/g),
  ];
  assert.equal(getStartedLinks.length, 3);
  for (const [link] of getStartedLinks) {
    assert.match(link, /scrollTo\("pricing"\)/, "Get Started must use the shared sticky-header-aware scroll handler");
  }
  assert.doesNotMatch(landingPage, /scrollToPricing|pricing-heading/);
  assert.match(landingPage, /<div id="pricing" className="mx-auto max-w-2xl text-center">/);
  assert.doesNotMatch(landingPage, /<section id="pricing"/);
  assert.match(globalStyles, /html\s*\{\s*scroll-behavior:\s*smooth;/);
  assert.match(globalStyles, /@media \(prefers-reduced-motion:\s*reduce\)[\s\S]*?scroll-behavior:\s*auto;/);
});


test("existing customers can reach account sign-in from desktop and mobile navigation", () => {
  const signInHref = 'href="/account?mode=signin&returnTo=%2Fdashboard"';
  assert.equal(
    landingPage.split(signInHref).length - 1,
    2,
    "desktop and mobile navigation should each expose sign-in",
  );

  const desktopIndex = landingPage.indexOf(signInHref);
  const mobileIndex = landingPage.indexOf(signInHref, desktopIndex + signInHref.length);
  const desktopStart = landingPage.lastIndexOf("<a", desktopIndex);
  const mobileStart = landingPage.lastIndexOf("<a", mobileIndex);
  const desktopLink = landingPage.slice(desktopStart, landingPage.indexOf("</a>", desktopIndex) + 4);
  const mobileLink = landingPage.slice(mobileStart, landingPage.indexOf("</a>", mobileIndex) + 4);

  assert.ok(desktopLink.includes("sm:inline-flex"), "desktop sign-in should appear from small screens upward");
  assert.ok(mobileLink.includes("setMobileMenuOpen(false)"), "mobile sign-in should close the menu");
});

test("pricing checkout prevents parallel identity requests and exposes a busy state", () => {
  const start = landingPage.indexOf("const checkout = async");
  const end = landingPage.indexOf("const handleRequestDemo", start);
  const checkout = landingPage.slice(start, end);
  assert.ok(checkout.includes("if (checkoutInFlight.current) return;"));
  assert.ok(checkout.includes("checkoutInFlight.current = true;"));
  assert.ok(checkout.includes("checkoutInFlight.current = false;"));
  assert.ok(checkout.includes("setCheckoutInProgressPlan(null);"));
  assert.ok(landingPage.includes("disabled={checkoutInProgressPlan !== null}"));
  assert.ok(landingPage.includes("aria-busy={checkoutInProgressPlan === plan.name}"));
  assert.ok(landingPage.includes('"Verifying..."'));
});

test("Contact Sales exposes an accessible submission state and announcement", () => {
  assert.ok(landingPage.includes('aria-busy={formStatus === "submitting"}'));
  assert.ok(landingPage.includes('role="status"'));
  assert.ok(landingPage.includes('aria-live="polite"'));
  assert.ok(landingPage.includes('role="alert"'));
});

test("legacy thank-you route no longer promises an unverified onboarding timeline", () => {
  assert.match(thankYouPage, /Continue with Febily/);
  assert.match(thankYouPage, /Sign in or create account/);
  assert.match(thankYouPage, /business profile and receptionist instructions/);
  assert.doesNotMatch(thankYouPage, /within 24 hours|Live in under 24 hours|Confirmation email on its way/i);
});

test("existing subscribers are routed to Dashboard from pricing checkout", () => {
  const start = landingPage.indexOf("const checkout = async");
  const end = landingPage.indexOf("const handleRequestDemo", start);
  const checkout = landingPage.slice(start, end);
  const existingSubscription = checkout.indexOf('if (identity.code === "subscription_already_exists")');

  assert.notEqual(existingSubscription, -1);
  const branchEnd = checkout.indexOf("return;", existingSubscription) + "return;".length;
  const branch = checkout.slice(existingSubscription, branchEnd);
  assert.match(branch, /Open the Dashboard to manage it/);
  assert.match(branch, /window\\.location\\.assign\\("\/dashboard"\)/);
  assert.doesNotMatch(branch, /window\\.location\\.assign\\("\/setup"\)/);
});
