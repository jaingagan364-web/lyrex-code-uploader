type JsonRecord = Record<string, unknown>;

export const ACCOUNT_EXPORT_MAX_ROWS_PER_CATEGORY = 1000;

export class AccountExportLimitError extends Error {
  constructor() {
    super("This account has more than 1,000 records in at least one export category.");
    this.name = "AccountExportLimitError";
  }
}

export type AccountExportQueryResult = {
  data: unknown[] | null;
  error: { message: string } | null;
  count?: number | null;
};

export function validateAccountExportQueryResult(
  result: AccountExportQueryResult,
): JsonRecord[] {
  if (result.error) throw result.error;
  if (typeof result.count !== "number" || !Number.isSafeInteger(result.count) || result.count < 0) {
    throw new Error("The account export could not verify the complete record count.");
  }
  if (result.count > ACCOUNT_EXPORT_MAX_ROWS_PER_CATEGORY) {
    throw new AccountExportLimitError();
  }
  const rows = (result.data ?? []) as JsonRecord[];
  if (rows.length !== result.count) {
    throw new Error("The account export query did not return every matching record.");
  }
  return rows;
}
export type AccountExportUser = {
  id: string; email?: string | null; phone?: string | null;
  created_at?: string | null; updated_at?: string | null;
  last_sign_in_at?: string | null; email_confirmed_at?: string | null;
};
export type AccountExportRecords = {
  businesses: JsonRecord[]; subscriptions: JsonRecord[]; bookingHolds: JsonRecord[];
  calendarConnections: JsonRecord[]; phoneNumbers: JsonRecord[];
  callUsage: JsonRecord[]; callReservations: JsonRecord[]; legalPolicyAcceptances: JsonRecord[];
};
const BUSINESS_FIELDS = [
  "id","owner_id","business_name","business_type","phone","email","address","timezone",
  "opening_hours","services","staff","faqs","receptionist_instructions","vapi_assistant_id",
  "vapi_provisioning_status","vapi_provisioned_at","created_at","updated_at",
] as const;
const SUBSCRIPTION_FIELDS = [
  "id","user_id","business_id","paddle_customer_id","paddle_subscription_id","paddle_transaction_id",
  "status","price_id","current_period_start","current_period_end","paddle_subscription_event_occurred_at",
  "created_at","updated_at",
] as const;
const BOOKING_FIELDS = [
  "id","business_id","starts_at","ends_at","status","google_event_id","customer_name",
  "customer_phone_e164","customer_contact_consent_at","created_at","updated_at",
] as const;
const CALENDAR_CONNECTION_FIELDS = [
  "business_id","provider","calendar_id","account_email","granted_scopes","connection_status",
  "connected_at","last_verified_at","created_at","updated_at",
] as const;
const PHONE_NUMBER_FIELDS = [
  "id","business_id","vapi_phone_number_id","phone_number","provider","status","created_at","updated_at",
] as const;
const CALL_USAGE_FIELDS = [
  "vapi_call_id","business_id","subscription_id","billing_period_start","billing_period_end",
  "started_at","ended_at","duration_seconds","provider_cost_usd","call_type","created_at",
] as const;
const CALL_RESERVATION_FIELDS = [
  "id","vapi_call_id","business_id","subscription_id","billing_period_start","billing_period_end",
  "reserved_seconds","status","started_at","expires_at","created_at","updated_at",
] as const;
const LEGAL_ACCEPTANCE_FIELDS = ["terms_version","privacy_version","accepted_at"] as const;
function pickFields(rows: JsonRecord[], fields: readonly string[]): JsonRecord[] {
  return rows.map((row) => {
    const selected: JsonRecord = {};
    for (const field of fields) if (Object.hasOwn(row, field)) selected[field] = row[field];
    return selected;
  });
}
export function buildAccountDataExport(
  user: AccountExportUser,
  records: AccountExportRecords,
  exportedAt = new Date().toISOString(),
) {
  const businesses = pickFields(records.businesses, BUSINESS_FIELDS);
  const subscriptions = pickFields(records.subscriptions, SUBSCRIPTION_FIELDS);
  const bookingHolds = pickFields(records.bookingHolds, BOOKING_FIELDS);
  const calendarConnections = pickFields(records.calendarConnections, CALENDAR_CONNECTION_FIELDS);
  const phoneNumbers = pickFields(records.phoneNumbers, PHONE_NUMBER_FIELDS);
  const callUsage = pickFields(records.callUsage, CALL_USAGE_FIELDS);
  const callReservations = pickFields(records.callReservations, CALL_RESERVATION_FIELDS);
  const legalPolicyAcceptances = pickFields(records.legalPolicyAcceptances, LEGAL_ACCEPTANCE_FIELDS);
  return {
    format: "febily-account-data-export",
    formatVersion: 1,
    exportedAt,
    account: {
      id: user.id, email: user.email ?? null, phone: user.phone ?? null,
      createdAt: user.created_at ?? null, updatedAt: user.updated_at ?? null,
      lastSignInAt: user.last_sign_in_at ?? null, emailConfirmedAt: user.email_confirmed_at ?? null,
    },
    records: {
      businessProfiles: businesses, subscriptions, appointments: bookingHolds,
      googleCalendarConnections: calendarConnections, receptionistPhoneNumbers: phoneNumbers,
      receptionistCallUsage: callUsage, receptionistCallReservations: callReservations,
      legalPolicyAcceptances,
    },
    recordCounts: {
      businessProfiles: businesses.length, subscriptions: subscriptions.length,
      appointments: bookingHolds.length, googleCalendarConnections: calendarConnections.length,
      receptionistPhoneNumbers: phoneNumbers.length, receptionistCallUsage: callUsage.length,
      receptionistCallReservations: callReservations.length, legalPolicyAcceptances: legalPolicyAcceptances.length,
    },
    coverage: {
      description: "This file contains the account and business records held in Febily's application database at the time of export.",
      included: [
        "Febily account contact fields returned by Supabase Auth.",
        "Business profile, receptionist configuration, and business contact fields.",
        "Paddle customer, subscription, transaction reference, plan, and billing-period linkage stored by Febily.",
        "Appointment details and caller contact details stored in Febily booking records, including the recorded contact-consent timestamp.",
        "Google Calendar connection metadata and selected calendar identifiers; encrypted refresh tokens are excluded.",
        "Receptionist phone-number mappings and Vapi call usage/reservation metadata.",
        "Terms and Privacy Policy version-acceptance records.",
      ],
      notIncluded: [
        "Google Calendar event content held in the connected Google account; this export includes only appointment data stored by Febily and any Google event ID saved with it.",
        "Google OAuth refresh tokens, provider API credentials, signing secrets, and other authentication secrets.",
        "Paddle invoices, receipts, payment methods, card details, tax records, and other records held only by Paddle.",
        "Vapi-held call/chat history, recordings, transcripts, provider logs, and downstream model or telephony provider records. Febily call usage metadata stored in its own database is included.",
        "Contact Sales submissions held by Formspree and support messages held in Gmail or Google Groups.",
        "Provider backups, infrastructure logs, and records that Febily cannot retrieve through this account export.",
      ],
      note: "A record appearing in this export does not mean that deleting the Febily account will automatically delete the same record from Google, Paddle, Vapi, Formspree, Gmail, or provider backups.",
    },
  };
}
