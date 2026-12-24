import { createFileRoute } from "@tanstack/react-router";
import { buildAccountDataExport, type AccountExportRecords } from "@/lib/account-data-export";
import { createServerSupabase, requireUser } from "@/lib/google-calendar-server";
type QueryResult = { data: unknown[] | null; error: { message: string } | null };
const MAX_EXPORT_ROWS_PER_CATEGORY = 1000;
const CACHE_HEADERS = { "cache-control": "private, no-store" };
class ExportLimitError extends Error {
  constructor() {
    super("This account has more than 1,000 records in at least one export category.");
    this.name = "ExportLimitError";
  }
}
async function readRows(query: unknown): Promise<Record<string, unknown>[]> {
  const result = await (query as PromiseLike<QueryResult>);
  if (result.error) throw result.error;
  const rows = (result.data ?? []) as Record<string, unknown>[];
  if (rows.length > MAX_EXPORT_ROWS_PER_CATEGORY) throw new ExportLimitError();
  return rows;
}
function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: CACHE_HEADERS });
}
export const Route = createFileRoute("/api/account/data-export")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const supabase = createServerSupabase();
          const user = await requireUser(supabase, request);
          if (!user) return jsonError("Sign in again to download your account data.", 401);
          const [businesses, subscriptions, legalPolicyAcceptances] = await Promise.all([
            readRows(
              supabase.from("businesses")
                .select("id,owner_id,business_name,business_type,phone,email,address,timezone,opening_hours,services,staff,faqs,receptionist_instructions,vapi_assistant_id,vapi_provisioning_status,vapi_provisioned_at,created_at,updated_at")
                .eq("owner_id", user.id).order("created_at", { ascending: true })
                .limit(MAX_EXPORT_ROWS_PER_CATEGORY + 1),
            ),
            readRows(
              supabase.from("subscriptions")
                .select("id,user_id,business_id,paddle_customer_id,paddle_subscription_id,paddle_transaction_id,status,price_id,current_period_start,current_period_end,paddle_subscription_event_occurred_at,created_at,updated_at")
                .eq("user_id", user.id).order("created_at", { ascending: true })
                .limit(MAX_EXPORT_ROWS_PER_CATEGORY + 1),
            ),
            readRows(
              supabase.from("legal_policy_acceptances")
                .select("terms_version,privacy_version,accepted_at")
                .eq("user_id", user.id).order("accepted_at", { ascending: true })
                .limit(MAX_EXPORT_ROWS_PER_CATEGORY + 1),
            ),
          ]);
          const businessIds = businesses.map((business) => business["id"])
            .filter((id): id is string => typeof id === "string" && id.length > 0);
          let bookingHolds: Record<string, unknown>[] = [];
          let calendarConnections: Record<string, unknown>[] = [];
          let phoneNumbers: Record<string, unknown>[] = [];
          let callUsage: Record<string, unknown>[] = [];
          let callReservations: Record<string, unknown>[] = [];
          if (businessIds.length > 0) {
            const results = await Promise.all([
              readRows(
                supabase.from("business_calendar_booking_holds")
                  .select("id,business_id,starts_at,ends_at,status,google_event_id,customer_name,customer_phone_e164,customer_contact_consent_at,created_at,updated_at")
                  .in("business_id", businessIds).order("starts_at", { ascending: true })
                  .limit(MAX_EXPORT_ROWS_PER_CATEGORY + 1),
              ),
              // Never select refresh_token_encrypted. The allowlist is a second safeguard.
              readRows(
                supabase.from("business_calendar_connections")
                  .select("business_id,provider,calendar_id,account_email,granted_scopes,connection_status,connected_at,last_verified_at,created_at,updated_at")
                  .in("business_id", businessIds).order("created_at", { ascending: true })
                  .limit(MAX_EXPORT_ROWS_PER_CATEGORY + 1),
              ),
              readRows(
                supabase.from("business_vapi_phone_numbers")
                  .select("id,business_id,vapi_phone_number_id,phone_number,provider,status,created_at,updated_at")
                  .in("business_id", businessIds).order("created_at", { ascending: true })
                  .limit(MAX_EXPORT_ROWS_PER_CATEGORY + 1),
              ),
              readRows(
                supabase.from("vapi_call_usage")
                  .select("vapi_call_id,business_id,subscription_id,billing_period_start,billing_period_end,started_at,ended_at,duration_seconds,provider_cost_usd,call_type,created_at")
                  .in("business_id", businessIds).order("started_at", { ascending: true })
                  .limit(MAX_EXPORT_ROWS_PER_CATEGORY + 1),
              ),
              readRows(
                supabase.from("vapi_call_reservations")
                  .select("id,vapi_call_id,business_id,subscription_id,billing_period_start,billing_period_end,reserved_seconds,status,started_at,expires_at,created_at,updated_at")
                  .in("business_id", businessIds).order("created_at", { ascending: true })
                  .limit(MAX_EXPORT_ROWS_PER_CATEGORY + 1),
              ),
            ]);
            bookingHolds = results[0];
            calendarConnections = results[1];
            phoneNumbers = results[2];
            callUsage = results[3];
            callReservations = results[4];
          }
          const records: AccountExportRecords = {
            businesses, subscriptions, bookingHolds, calendarConnections, phoneNumbers,
            callUsage, callReservations, legalPolicyAcceptances,
          };
          const exported = buildAccountDataExport(user, records);
          const fileDate = new Date().toISOString().slice(0, 10);
          return new Response(JSON.stringify(exported, null, 2), {
            status: 200,
            headers: {
              ...CACHE_HEADERS,
              "content-type": "application/json; charset=utf-8",
              "content-disposition": `attachment; filename="febily-account-data-${fileDate}.json"`,
              "x-content-type-options": "nosniff",
            },
          });
        } catch (error) {
          if (error instanceof ExportLimitError) {
            return jsonError("This account has too many records for an automatic export. Email febilysupport@gmail.com so the request can be reviewed.", 413);
          }
          console.error("[account-data-export] Could not prepare owner data export",
            error instanceof Error ? error.message : "Unknown error");
          return jsonError("Your data export could not be prepared. Please try again or contact support.", 500);
        }
      },
    },
  },
});
