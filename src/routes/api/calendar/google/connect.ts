import { randomBytes } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { userHasCurrentLegalAcceptance } from "@/lib/legal-acceptance-server";
import { isNetlifyExternalCallbackAllowed } from "@/lib/deployment-environment";
import {
  createServerSupabase,
  getSingleOwnedBusiness,
  googleOAuthConfig,
  GOOGLE_CALENDAR_SCOPES,
  requireOneActiveSubscription,
  requireUser,
  isValidGoogleTokenEncryptionKey,
  sha256,
} from "@/lib/google-calendar-server";

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

export const Route = createFileRoute("/api/calendar/google/connect")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!isNetlifyExternalCallbackAllowed(process.env, "GOOGLE_NETLIFY_CALLBACKS_ENABLED")) {
          return json({ error: "Google Calendar OAuth is not enabled for this Netlify deployment." }, 503);
        }
        const bearer = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
        if (!bearer) return json({ error: "Sign in to connect a business calendar." }, 401);
        if (process.env["GOOGLE_CALENDAR_CONNECT_ENABLED"] !== "true") {
          return json({ error: "Google Calendar connection is not enabled for this Preview." }, 503);
        }
        if (!isValidGoogleTokenEncryptionKey(process.env["GOOGLE_TOKEN_ENCRYPTION_KEY"])) {
          return json({ error: "Google Calendar connection is unavailable because token encryption is not configured for this environment." }, 503);
        }

        try {
          const supabase = createServerSupabase();
          const user = await requireUser(supabase, request);
          if (!user || user.id === "") return json({ error: "Your sign-in session has expired." }, 401);
          if (!(await userHasCurrentLegalAcceptance(supabase, user.id))) {
            return json({ error: "Review and accept the current Terms of Service and Privacy Policy before connecting Google Calendar." }, 403);
          }

          const { business, reason } = await getSingleOwnedBusiness(supabase, user.id);
          if (!business) {
            return json({
              error: reason === "multiple"
                ? "Multiple businesses are linked to this account. Contact support."
                : "Save your business profile before connecting a calendar.",
            }, 409);
          }

          const eligible = await requireOneActiveSubscription(supabase, user.id, business.id);
          if (!eligible) return json({ error: "An active subscription linked to this business is required." }, 403);

          // A revoked row means provider revocation or local cleanup is still
          // pending. Finish Retry Google disconnect before creating a new grant.
          const { data: existingConnection, error: existingConnectionError } = await supabase
            .from("business_calendar_connections")
            .select("connection_status")
            .eq("business_id", business.id)
            .maybeSingle();
          if (existingConnectionError) throw existingConnectionError;
          if (existingConnection?.connection_status === "revoked") {
            return json({
              error: "Finish retrying Google disconnect before reconnecting this calendar.",
              cleanupPending: true,
            }, 409);
          }

          const { error: generationEnsureError } = await supabase
            .from("business_calendar_connection_generations")
            .upsert({ business_id: business.id, generation: 0 }, {
              onConflict: "business_id", ignoreDuplicates: true,
            });
          if (generationEnsureError) throw generationEnsureError;

          const { data: generationRecord, error: generationReadError } = await supabase
            .from("business_calendar_connection_generations")
            .select("generation")
            .eq("business_id", business.id)
            .maybeSingle();
          if (generationReadError || !generationRecord) {
            throw generationReadError ?? new Error("Google Calendar connection generation is missing.");
          }

          const config = googleOAuthConfig();
          const state = randomBytes(32).toString("base64url");
          const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

          const { error: stateError } = await supabase
            .from("business_calendar_oauth_states")
            .insert({
              state_hash: sha256(state),
              business_id: business.id,
              owner_id: user.id,
              connection_generation: generationRecord.generation,
              expires_at: expiresAt,
            });
          if (stateError) throw stateError;

          const authorization = new URL("https://accounts.google.com/o/oauth2/v2/auth");
          authorization.searchParams.set("client_id", config.clientId);
          authorization.searchParams.set("redirect_uri", config.redirectUri);
          authorization.searchParams.set("response_type", "code");
          authorization.searchParams.set("scope", GOOGLE_CALENDAR_SCOPES.join(" "));
          authorization.searchParams.set("access_type", "offline");
          authorization.searchParams.set("prompt", "consent");
          authorization.searchParams.set("include_granted_scopes", "false");
          authorization.searchParams.set("state", state);

          return json({ authorizationUrl: authorization.toString() });
        } catch (error) {
          console.error("[google-calendar-connect] Failed to create OAuth request", error instanceof Error ? error.message : "unknown");
          return json({ error: "Could not start Google Calendar connection. Check the server configuration." }, 503);
        }
      },
    },
  },
});
