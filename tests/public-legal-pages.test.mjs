import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

const privacy = read("../src/routes/privacy.tsx");
const terms = read("../src/routes/terms.tsx");
const refund = read("../src/routes/refund.tsx");

test("public legal pages use the Febily brand without personal or home-location disclosure", () => {
  for (const [name, content] of [
    ["Privacy Policy", privacy],
    ["Terms", terms],
    ["Refund Policy", refund],
  ]) {
    assert.match(content, /Febily/);
    assert.doesNotMatch(content, /Chandan Jain|Madhya Pradesh|India|mother'?s name/i, name);
  }
});

test("Privacy Policy matches the booking flow's name and callback-number consent scope", () => {
  const normalizedPrivacy = privacy.replace(/\s+/g, " ");
  assert.match(normalizedPrivacy, /The name is used as an appointment detail in Febily's booking record and the Febily Appointments event/);
  assert.match(normalizedPrivacy, /separately asks whether the callback number may be saved for appointment-related contact/);
  assert.match(normalizedPrivacy, /if the caller does not agree, the current flow does not create the appointment or save the contact details/);
  assert.doesNotMatch(normalizedPrivacy, /separately asks whether the caller's name and callback number may be saved/);
});

test("Privacy Policy distinguishes assistant artifacts from Vapi call and request-log retention", () => {
  const normalizedPrivacy = privacy.replace(/\s+/g, " ");
  assert.match(normalizedPrivacy, /call and chat\/session history is available in Vapi for a 14-day history window/);
  assert.match(normalizedPrivacy, /webhook and API request logs independently of the assistant's artifact settings/);
  assert.match(normalizedPrivacy, /follow the longer of the call and chat history windows/);
  assert.match(normalizedPrivacy, /history-availability window is not a promise that every related provider record is deleted/);
});

test("Privacy Policy discloses Vapi's published service-improvement use and provider distinction", () => {
  const normalizedPrivacy = privacy.replace(/\s+/g, " ");
  assert.match(normalizedPrivacy, /Vapi's published Terms of Service state that Vapi uses content handled through its platform to improve service performance and call-improvement features/);
  assert.match(normalizedPrivacy, /does not identify the business or caller or disclose the business's proprietary information/);
  assert.match(normalizedPrivacy, /does not share such content with third-party services for their independent model-training purposes/);
  assert.match(normalizedPrivacy, /configured model, speech-to-text, voice, and telephony providers can vary and may have their own terms and data practices/);
});

test("Privacy Policy exposes only the established Febily privacy contact", () => {
  assert.match(privacy, /mailto:febilysupport@gmail\.com/);
  assert.match(privacy, /Febily Privacy Contact/);
});

test("Terms describe the explicit account acceptance process rather than implied acceptance by use", () => {
  assert.match(terms, /required\s+acceptance checkbox during account creation/i);
  assert.match(terms, /when Febily asks you to accept an updated\s+version/i);
  assert.doesNotMatch(terms, /or using the Service, you agree to these Terms/i);
});

test("Terms accurately describe inbound AI receptionist service and recurring monthly billing", () => {
  assert.match(terms, /answers inbound calls/i);
  assert.match(terms, /does not place outbound AI marketing or telemarketing calls/i);
  assert.match(terms, /automatically renew each month until cancelled/i);
  assert.match(terms, /Starter: \$29 USD\/month/);
  assert.match(terms, /Growth: \$79 USD\/month/);
  assert.match(terms, /Premium: \$149 USD\/month/);
  assert.match(terms, /Starter: \$29 USD\/month with 120 AI minutes/);
  assert.match(terms, /Growth: \$79 USD\/month with 450 AI minutes/);
  assert.match(terms, /Premium: \$149 USD\/month with 900 AI minutes/);
});

test("Terms distinguish Paddle order support from Febily technical support", () => {
  const normalizedTerms = terms.replace(/\s+/g, " ");
  assert.match(normalizedTerms, /Paddle\.com, which is the Merchant of Record and seller to the Buyer for transactions made through Paddle/);
  assert.match(normalizedTerms, /Paddle handles order and payment support through the support link in your receipt or its buyer portal/);
  assert.match(normalizedTerms, /Febily provides product, setup, and technical support/);
  assert.match(normalizedTerms, /Paddle's published Buyer Refund Policy asks you to contact Febily first/);
  assert.doesNotMatch(normalizedTerms, /Paddle provides all customer service inquiries/);
});

test("Terms cancellation instructions use the verified Paddle buyer channels", () => {
  const termination = terms.split('<h2>10. Suspension & Termination</h2>')[1]?.split('<h2>11. Applicable Law</h2>')[0] ?? "";
  assert.match(termination, /subscription-management link in your Paddle receipt/i);
  assert.match(termination, /Paddle's buyer portal at\s+paddle\.net/i);
  assert.doesNotMatch(termination, /Billing section/i);
});

test("Refund Policy follows Paddle's supplier-first path for persistent product defects", () => {
  const normalizedRefund = refund.replace(/\s+/g, " ");
  assert.match(normalizedRefund, /Paddle reviews and handles refund requests/i);
  assert.match(normalizedRefund, /Paddle's published Buyer Refund Policy asks you to contact Febily first/);
  assert.match(normalizedRefund, /if unresolved, contact Paddle/);
  assert.match(normalizedRefund, /does not limit non-waivable rights/);
  assert.match(normalizedRefund, /paddle\.net/);
});

test("Privacy Policy explains the scope and limits of the signed-in account export", () => {
  const normalizedPrivacy = privacy.replace(/\s+/g, " ");
  assert.match(normalizedPrivacy, /A signed-in account owner can download a JSON copy of selected account and business records/);
  assert.match(normalizedPrivacy, /does not retrieve Google Calendar event content, Paddle invoices or payment methods, Vapi-held call\/chat history or recordings/);
  assert.match(normalizedPrivacy, /Downloading an export does not delete your account or erase provider-held records/);
  assert.match(normalizedPrivacy, /A request does not itself confirm that deletion from Febily or a third-party provider has been completed/);
  assert.doesNotMatch(normalizedPrivacy, /This inbox must be monitored/);
});
