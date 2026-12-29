import { createFileRoute } from "@tanstack/react-router";
import {
  createServerSupabase,
  getSingleOwnedBusiness,
  isGoogleCalendarIntegrationAvailable,
  requireUser,
} from "@/lib/google-calendar-server";
import { getVapiAssistantRequestWebhookConfiguration } from "@/lib/vapi-calendar-tools";
import { isVapiPhoneLaunchEnabled } from "@/lib/vapi-phone-launch";

type JsonRecord = Record<string, unknown>;

const RESPONSE_HEADERS = { "cache-control": "no-store" };

function json(body: JsonRecord, status = 200) {
  return Response.json(body, { status, headers: RESPONSE_HEADERS });
}

function safeErrorDetails(error: unknown): Record<string, string> {
  if (error instanceof Error) {
    return { name: error.name, message: error.message.slice(0, 300) };
  }
  if (typeof error !== "object" || error === null) {
    return { type: typeof error };
  }

  const record = error as Record<string, unknown>;
  const details: Record<string, string> = {};
  for (const key of ["name", "code", "message", "hint", "details"]) {
    const value = record[key];
    if (typeof value === "string" && value.length > 0) {
      details[key] = value.slice(0, 300);
    }
  }
  return details;
}

function planForPrice(priceId: string | null) {
  if (!priceId) return null;
  const plans = [
    {
      name: "Starter",
      minutes: 150,
      priceId: process.env["VITE_PADDLE_PRICE_STARTER"] ?? process.env["PADDLE_PRICE_STARTER"],
    },
    {
      name: "Growth",
      minutes: 600,
      priceId: process.env["VITE_PADDLE_PRICE_GROWTH"] ?? process.env["PADDLE_PRICE_GROWTH"],
    },
    {
      name: "Premium",
      minutes: 1200,
      priceId: process.env["VITE_PADDLE_PRICE_PREMIUM"] ?? process.env["PADDLE_PRICE_PREMIUM"],
    },
  ];
  return plans.find((plan) => plan.priceId && plan.priceId === priceId) ?? null;
}

function safeSeconds(value: unknown) {
  const seconds = Number(value ?? 0);
  return Number.isSafeInteger(seconds) && seconds >= 0 ? seconds : 0;
}

export const Route = createFileRoute("/api/business/dashboard")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const supabase = createServerSupabase();
          const user = await requireUser(supabase, request);
          if (!user) return json({ error: "Sign in to view your business dashboard." }, 401);

          const { business, reason } = await getSingleOwnedBusiness(supabase, user.id);
          if (!business) {
            return json(
              {
                error: reason === "multiple"
                  ? "More than one business profile is linked to this account. Contact support before continuing."
                  : "Complete your business setup before opening the dashboard.",
              },
              reason === "multiple" ? 409 : 404,
            );
          }

          const now = new Date();
          const nowIso = now.toISOString();

          const [
            subscriptionResult,
            billingSubscriptionResult,
            phoneResult,
            callsResult,
            appointmentsResult,
            uncertainAppointmentsResult,
            receptionistReadinessResult,
            calendarReadinessResult,
          ] = await Promise.all([
            supabase
              .from("subscriptions")
              .select("id,price_id,status,current_period_start,current_period_end")
              .eq("user_id", user.id)
              .eq("business_id", business.id)
              .in("status", ["active", "trialing", "past_due", "paused"])
              .not("paddle_subscription_id", "is", null)
              .limit(2),
            supabase
              .from("subscriptions")
              .select("id")
              .eq("user_id", user.id)
              .eq("business_id", business.id)
              .in("status", ["active", "trialing", "past_due", "paused"])
              .not("paddle_customer_id", "is", null)
              .not("paddle_subscription_id", "is", null)
              .limit(2),
            supabase
              .from("business_vapi_phone_numbers")
              .select("phone_number,provider,status")
              .eq("business_id", business.id)
              .eq("status", "active")
              .limit(2),
            supabase.rpc("get_vapi_recent_call_history", {
              p_business_id: business.id,
              p_owner_id: user.id,
              p_limit: 8,
            }),
            supabase
              .from("business_calendar_booking_holds")
              .select("id,customer_name,starts_at,ends_at")
              .eq("business_id", business.id)
              .eq("status", "confirmed")
              .gte("starts_at", nowIso)
              .order("starts_at", { ascending: true })
              .limit(8),
            supabase.rpc("list_business_uncertain_calendar_bookings", {
              p_business_id: business.id,
              p_owner_id: user.id,
            }),
            supabase
              .from("businesses")
              .select("vapi_assistant_id,vapi_provisioning_status")
              .eq("id", business.id)
              .eq("owner_id", user.id)
              .maybeSingle(),
            supabase
              .from("business_calendar_connections")
              .select("calendar_id,connection_status")
              .eq("business_id", business.id)
              .maybeSingle(),
          ]);

          if (subscriptionResult.error) throw subscriptionResult.error;
          if (billingSubscriptionResult.error) throw billingSubscriptionResult.error;
          if (phoneResult.error) throw phoneResult.error;
          if (callsResult.error) throw callsResult.error;
          if (appointmentsResult.error) throw appointmentsResult.error;
          if (uncertainAppointmentsResult.error) throw uncertainAppointmentsResult.error;
          if (receptionistReadinessResult.error) throw receptionistReadinessResult.error;
          if (calendarReadinessResult.error) throw calendarReadinessResult.error;

          const subscriptions = subscriptionResult.data ?? [];
          const subscription = subscriptions.length === 1 ? subscriptions[0] : null;
          const plan = subscription ? planForPrice(subscription.price_id) : null;
          const currentPeriodStart = subscription?.current_period_start
            ? Date.parse(subscription.current_period_start)
            : Number.NaN;
          const currentPeriodEnd = subscription?.current_period_end
            ? Date.parse(subscription.current_period_end)
            : Number.NaN;
          const subscriptionPeriodIsCurrent =
            Number.isFinite(currentPeriodStart) &&
            Number.isFinite(currentPeriodEnd) &&
            currentPeriodStart <= now.getTime() &&
            currentPeriodEnd > now.getTime();

          let usage: {
            includedMinutes: number;
            usedSeconds: number;
            reservedSeconds: number;
            remainingSeconds: number;
            currentPeriodStart: string;
            currentPeriodEnd: string;
          } | null = null;

          if (subscription && subscription.status === "active" && subscriptionPeriodIsCurrent && plan) {
            // Read both totals from one SQL statement snapshot. Separate
            // usage/reservation queries can straddle an atomic settlement
            // commit and briefly double-count or omit the call.
            const snapshotResult = await supabase.rpc(
              "get_vapi_subscription_usage_snapshot",
              {
                p_subscription_id: subscription.id,
                p_billing_period_start: subscription.current_period_start,
              },
            );

            if (snapshotResult.error) throw snapshotResult.error;

            const snapshot = snapshotResult.data && typeof snapshotResult.data === "object"
              ? snapshotResult.data as Record<string, unknown>
              : {};
            const usedSeconds = safeSeconds(snapshot["used_seconds"]);
            const reservedSeconds = safeSeconds(snapshot["reserved_seconds"]);

            usage = {
              includedMinutes: plan.minutes,
              usedSeconds,
              reservedSeconds,
              remainingSeconds: Math.max(0, plan.minutes * 60 - usedSeconds - reservedSeconds),
              currentPeriodStart: subscription.current_period_start,
              currentPeriodEnd: subscription.current_period_end,
            };
          }

          return json({
            business: {
              name: business.business_name,
              timezone: business.timezone,
            },
            subscription: {
              state: subscriptions.length === 0
                ? "missing"
                : subscriptions.length > 1
                  ? "ambiguous"
                  : !plan
                    ? "unrecognized_plan"
                    : subscription?.status === "active"
                      ? subscriptionPeriodIsCurrent ? "active" : "needs_attention"
                      : subscription?.status === "trialing"
                        ? subscriptionPeriodIsCurrent ? "trialing" : "needs_attention"
                        : subscription?.status === "past_due"
                          ? "past_due"
                          : "paused",
              planName: plan?.name ?? null,
              periodEnd: subscription?.current_period_end ?? null,
            },
            usage,
            billingManagementAvailable: (billingSubscriptionResult.data ?? []).length === 1,
            readiness: {
              receptionistProvisioningStatus: receptionistReadinessResult.data?.vapi_provisioning_status ?? "not_started",
              receptionistProvisioned:
                receptionistReadinessResult.data?.vapi_provisioning_status === "provisioned" &&
                typeof receptionistReadinessResult.data?.vapi_assistant_id === "string" &&
                receptionistReadinessResult.data.vapi_assistant_id.trim().length > 0,
              calendarStatus: calendarReadinessResult.data?.connection_status ?? "not_connected",
              calendarSelected:
                calendarReadinessResult.data?.connection_status === "connected" &&
                Boolean(calendarReadinessResult.data?.calendar_id),
              calendarIntegrationAvailable: isGoogleCalendarIntegrationAvailable(),
              phoneNumberActivationAvailable:
                isVapiPhoneLaunchEnabled(
                  process.env["VERCEL_ENV"],
                  process.env["VAPI_PHONE_LAUNCH_ENABLED"],
                  process.env["VAPI_PRODUCTION_PHONE_LAUNCH_ENABLED"],
                  process.env["APP_DEPLOYMENT_ENV"],
                  Boolean(process.env["SITE_ID"]?.trim()),
                ) &&
                Boolean(
                  process.env["VAPI_PRIVATE_KEY"] &&
                  process.env["VAPI_ORG_ID"] &&
                  getVapiAssistantRequestWebhookConfiguration(),
                ),
            },
            phoneNumber: (phoneResult.data ?? []).length === 1
              ? phoneResult.data![0]
              : null,
            phoneNumberNeedsReview: (phoneResult.data ?? []).length > 1,
            calls: ((callsResult.data ?? []) as Array<{
              started_at: string;
              duration_seconds: number;
              call_type: string | null;
            }>).map((call) => ({
              startedAt: call.started_at,
              durationSeconds: safeSeconds(call.duration_seconds),
              callType: call.call_type,
            })),
            appointments: (appointmentsResult.data ?? []).map((appointment) => ({
              id: appointment.id,
              customerName: appointment.customer_name,
              startsAt: appointment.starts_at,
              endsAt: appointment.ends_at,
            })),
            uncertainAppointments: (uncertainAppointmentsResult.data ?? []).map((appointment: {
              id: string;
              customer_name: string | null;
              starts_at: string;
              ends_at: string;
            }) => ({
              id: appointment.id,
              customerName: appointment.customer_name,
              startsAt: appointment.starts_at,
              endsAt: appointment.ends_at,
            })),
          });
        } catch (error) {
          console.error(
            "[business-dashboard] Could not load owner dashboard",
            safeErrorDetails(error),
          );
          return json({ error: "Your business dashboard is temporarily unavailable." }, 500);
        }
      },
    },
  },
});
