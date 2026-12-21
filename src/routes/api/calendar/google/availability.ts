import { createFileRoute } from "@tanstack/react-router";
import {
  createServerSupabase,
  requireOneActiveSubscription,
  requireUser,
} from "@/lib/google-calendar-server";
import { getDeploymentEnvironment } from "@/lib/deployment-environment";
import { readRequestTextLimited, RequestBodyTooLargeError } from "@/lib/request-body";
import {
  dispatchCalendarTool,
  type BusinessCalendarProfile,
} from "@/lib/vapi-calendar-tools";

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

/**
 * Owner-triggered Preview check of the same calendar_slots implementation
 * used by the Vapi receptionist. This route is deliberately read-only:
 * it never creates a booking, changes calendar events, or calls Vapi.
 */
export const Route = createFileRoute("/api/calendar/google/availability")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (
          getDeploymentEnvironment(
            process.env["VERCEL_ENV"],
            process.env["APP_DEPLOYMENT_ENV"],
          ) !== "preview"
        ) {
          return json({ error: "This verification check is available only in Preview." }, 404);
        }

        try {
          const supabase = createServerSupabase();
          const user = await requireUser(supabase, request);
          if (!user) return json({ error: "Sign in to verify calendar availability." }, 401);

          let rawBody: string;
          try {
            rawBody = await readRequestTextLimited(request, 8 * 1024);
          } catch (error) {
            return json(
              { error: error instanceof RequestBodyTooLargeError ? "Availability request is too large." : "Could not read the availability request." },
              error instanceof RequestBodyTooLargeError ? 413 : 400,
            );
          }

          let body: unknown;
          try {
            body = JSON.parse(rawBody) as unknown;
          } catch {
            return json({ error: "Enter a valid date and service." }, 400);
          }

          if (
            typeof body !== "object" ||
            body === null ||
            Array.isArray(body) ||
            typeof (body as Record<string, unknown>)["date"] !== "string" ||
            typeof (body as Record<string, unknown>)["serviceName"] !== "string"
          ) {
            return json({ error: "Enter a valid date and exact configured service name." }, 400);
          }

          const date = (body as Record<string, string>)["date"].trim();
          const serviceName = (body as Record<string, string>)["serviceName"].trim();
          if (
            !/^\\d{4}-\\d{2}-\\d{2}$/.test(date) ||
            !serviceName ||
            serviceName.length > 100
          ) {
            return json({ error: "Enter a valid date and exact configured service name." }, 400);
          }

          const { data: businesses, error: businessError } = await supabase
            .from("businesses")
            .select("id,owner_id,business_name,timezone,opening_hours,services,receptionist_instructions,vapi_assistant_id,vapi_provisioning_status")
            .eq("owner_id", user.id)
            .limit(2);

          if (businessError) throw businessError;
          if (!businesses || businesses.length !== 1) {
            return json({ error: "A single business profile is required for this check." }, 409);
          }

          const business = businesses[0] as BusinessCalendarProfile;
          if (!(await requireOneActiveSubscription(supabase, user.id, business.id))) {
            return json({ error: "An active subscription linked to this business is required." }, 403);
          }

          // Hard-code the existing read-only calendar_slots tool. Do not accept
          // a tool name or arbitrary operation from the browser.
          const result = await dispatchCalendarTool(
            supabase,
            business,
            {
              id: "owner-preview-availability-check",
              name: "calendar_slots",
              arguments: { date, service_name: serviceName },
            },
            "owner-preview-availability-check",
          );

          if (!result.ok) return json({ success: false, message: result.message }, 422);
          return json({
            success: true,
            message: result.message,
            data: result.data ?? null,
            readOnly: true,
          });
        } catch (error) {
          console.error(
            "[google-calendar-availability-check] Failed",
            error instanceof Error ? error.message : "unknown",
          );
          return json({ error: "Could not check calendar availability. No appointment was created." }, 503);
        }
      },
    },
  },
});
