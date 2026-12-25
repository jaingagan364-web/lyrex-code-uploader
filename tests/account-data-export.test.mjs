import assert from "node:assert/strict";
import testCase from "node:test";
import { readFileSync } from "node:fs";
import { AccountExportLimitError, buildAccountDataExport, validateAccountExportQueryResult } from "../src/lib/account-data-export.ts";

const emptyRecords = {
  businesses: [], subscriptions: [], bookingHolds: [], calendarConnections: [],
  phoneNumbers: [], callUsage: [], callReservations: [], legalPolicyAcceptances: [],
};

testCase("rejects categories above the supported export limit using the exact filtered count", () => {
  assert.throws(
    () => validateAccountExportQueryResult({ data: [], error: null, count: 1001 }),
    AccountExportLimitError,
  );
});

testCase("fails closed when an export query returns fewer rows than its exact count", () => {
  assert.throws(
    () => validateAccountExportQueryResult({ data: [{ id: "row-1" }], error: null, count: 2 }),
    /did not return every matching record/i,
  );
  assert.throws(
    () => validateAccountExportQueryResult({ data: [], error: null, count: null }),
    /could not verify the complete record count/i,
  );
});

testCase("accepts a complete category at the exact export limit", () => {
  const rows = Array.from({ length: 1000 }, (_, index) => ({ id: String(index) }));
  assert.equal(validateAccountExportQueryResult({ data: rows, error: null, count: 1000 }).length, 1000);
});

testCase("builds a versioned export with account fields and record counts", () => {
  const exported = buildAccountDataExport(
    { id: "owner-1", email: "owner@example.com", phone: null, created_at: "2026-01-01T00:00:00.000Z", user_metadata: { privateProfileValue: "must not export" } },
    { ...emptyRecords, businesses: [{ id: "business-1", business_name: "Example Salon" }],
      subscriptions: [{ id: "subscription-1", status: "active" }],
      legalPolicyAcceptances: [{ terms_version: "terms-v1", privacy_version: "privacy-v1", accepted_at: "2026-01-02T00:00:00.000Z" }] },
    "2026-12-24T00:00:00.000Z",
  );
  assert.equal(exported.format, "febily-account-data-export");
  assert.equal(exported.formatVersion, 1);
  assert.equal(exported.exportedAt, "2026-12-24T00:00:00.000Z");
  assert.deepEqual(exported.account, {
    id: "owner-1", email: "owner@example.com", phone: null, createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: null, lastSignInAt: null, emailConfirmedAt: null,
  });
  assert.equal(exported.recordCounts.businessProfiles, 1);
  assert.equal(exported.recordCounts.subscriptions, 1);
  assert.equal(exported.recordCounts.legalPolicyAcceptances, 1);
  assert.equal("user_metadata" in exported.account, false);
});

testCase("uses field allowlists and never exports encrypted Google credentials", () => {
  const exported = buildAccountDataExport({ id: "owner-1" }, {
    ...emptyRecords,
    businesses: [{ id: "business-1", business_name: "Example Salon", service_role_secret: "never" }],
    calendarConnections: [{
      business_id: "business-1", account_email: "calendar@example.com", calendar_id: "primary",
      connection_status: "connected", refresh_token_encrypted: "encrypted-secret", access_token: "provider-token",
    }],
    phoneNumbers: [{ id: "phone-1", phone_number: "+14155550123", auth_token: "never" }],
  }, "2026-12-24T00:00:00.000Z");
  const serialised = JSON.stringify(exported);
  for (const secret of ["refresh_token_encrypted", "encrypted-secret", "provider-token", "service_role_secret", "never", "auth_token"]) {
    assert.equal(serialised.includes(secret), false, secret);
  }
  assert.equal(exported.records.googleCalendarConnections[0].account_email, "calendar@example.com");
  assert.equal(exported.records.businessProfiles[0].business_name, "Example Salon");
});

testCase("explains external provider records outside this app export", () => {
  const exported = buildAccountDataExport({ id: "owner-1" }, emptyRecords);
  assert.match(exported.coverage.description, /application database/i);
  assert.ok(exported.coverage.notIncluded.some((item) => /Paddle invoices/i.test(item)));
  assert.ok(exported.coverage.notIncluded.some((item) => /Vapi-held call\/chat history/i.test(item)));
  assert.ok(exported.coverage.notIncluded.some((item) => /Formspree/i.test(item)));
  assert.match(exported.coverage.note, /does not mean/i);
});

testCase("account export route authenticates and scopes account/business queries", () => {
  const route = readFileSync(new URL("../src/routes/api/account/data-export.ts", import.meta.url), "utf8");
  assert.match(route, /requireUser\(supabase, request\)/);
  assert.match(route, /\.eq\("owner_id", user\.id\)/);
  assert.match(route, /\.eq\("user_id", user\.id\)/);
  assert.match(route, /\.in\("business_id", businessIds\)/);
  assert.match(route, /refresh_token_encrypted/);
  assert.match(route, /Never select refresh_token_encrypted/);
  assert.match(route, /content-disposition/);
  assert.equal([...route.matchAll(/\.select\("[^"]+", \{ count: "exact" \}\)/g)].length, 7);
  assert.match(route, /rpc\(\s*"export_vapi_call_usage_for_owner"/);
  assert.match(route, /p_owner_id:\s*user\.id/);
  assert.match(route, /\{ count: "exact" \}/);
  assert.doesNotMatch(route, /\.from\("vapi_call_usage"\)/);
  assert.match(route, /ACCOUNT_EXPORT_MAX_ROWS_PER_CATEGORY \+ 1/);
});
