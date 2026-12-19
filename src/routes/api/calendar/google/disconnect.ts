import { createFileRoute } from "@tanstack/react-router";
import { isGoogleTokenAlreadyRevoked, shouldRevokeGoogleGrant } from "@/lib/google-calendar-disconnect";
import {
  createServerSupabase,
  decryptRefreshToken,
  getSingleOwnedBusiness,
  requireUser,
} from "@/lib/google-calendar-server";

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

type GoogleRevocationError = {
  error?: string;
};

export const Route = createFileRoute("/api/calendar/google/disconnect")({
  server: {
    handlers: {
      DELETE: async ({ request }) => {
        try {
          const supabase = createServerSupabase();
          const user = await requireUser(supabase, request);
          if (!user) return json({ error: "Sign in to disconnect Google Calendar." }, 401);

          // Disconnect must remain available even after a subscription expires.
          const { business } = await getSingleOwnedBusiness(supabase, user.id);
          if (!business) return json({ error: "A single business profile is required." }, 409);

          const { data: connection, error: connectionError } = await supabase
            .from("business_calendar_connections")
            .select("refresh_token_encrypted,connection_status,account_email")
            .eq("business_id", business.id)
            .maybeSingle();

          if (connectionError) throw connectionError;
          if (!connection) return json({ success: true, disconnected: true });

          // Fail closed before calling Google so a transient revocation outage
          // cannot leave Febily continuing to use the stored authorization.
          const { data: markedRevoked, error: markError } = await supabase
            .from("business_calendar_connections")
            .update({
              connection_status: "revoked",
              updated_at: new Date().toISOString(),
            })
            .eq("business_id", business.id)
            .select("business_id")
            .maybeSingle();

          if (markError) throw markError;
          if (!markedRevoked) return json({ success: true, disconnected: true });

          // Google token revocation can remove the OAuth grant for this Google
          // account and Febily OAuth client, not just one business record. Do
          // not revoke it while another Febily business still uses this account.
          const accountEmail = typeof connection.account_email === "string"
            ? connection.account_email.trim()
            : "";
          if (!accountEmail) {
            return json({
              error: "Febily access is disabled, but the connected Google account could not be verified. Contact support to finish disconnecting.",
              disconnected: false,
              cleanupPending: true,
            }, 503);
          }

          const { data: sharedConnections, error: sharedLookupError } = await supabase
            .from("business_calendar_connections")
            .select("business_id")
            .ilike("account_email", accountEmail)
            .eq("connection_status", "connected")
            .neq("business_id", business.id)
            .limit(1);

          if (sharedLookupError) {
            console.error("[google-calendar-disconnect] Could not check shared Google account usage", sharedLookupError.code ?? "unknown");
            return json({
              error: "Febily access is disabled, but shared Google-account usage could not be checked. Retry disconnecting.",
              disconnected: false,
              cleanupPending: true,
            }, 503);
          }

          if (!shouldRevokeGoogleGrant(Boolean(sharedConnections && sharedConnections.length > 0))) {
            const { error: sharedDeleteError } = await supabase
              .from("business_calendar_connections")
              .delete()
              .eq("business_id", business.id);

            if (sharedDeleteError) {
              console.error("[google-calendar-disconnect] Shared-account connection record could not be deleted", sharedDeleteError.code ?? "unknown");
              return json({
                error: "Febily access is disabled, but the saved connection could not be removed. Retry disconnecting.",
                disconnected: false,
                cleanupPending: true,
              }, 503);
            }

            return json({
              success: true,
              disconnected: true,
              googleGrantRevoked: false,
              message: "Febily stopped using this business's calendar and removed its saved connection. This Google account is also used by another Febily business, so its shared Google permission was left in place for that business.",
            });
          }

          let refreshToken: string;
          try {
            refreshToken = decryptRefreshToken(connection.refresh_token_encrypted);
          } catch {
            console.error("[google-calendar-disconnect] Stored refresh token could not be decrypted; connection remains disabled");
            return json({
              error: "Febily access is disabled, but Google access could not be automatically revoked. Contact support to finish disconnecting.",
              disconnected: false,
              cleanupPending: true,
            }, 503);
          }

          let revokeResponse: Response;
          try {
            revokeResponse = await fetch("https://oauth2.googleapis.com/revoke", {
              method: "POST",
              headers: { "content-type": "application/x-www-form-urlencoded" },
              body: new URLSearchParams({ token: refreshToken }),
              signal: AbortSignal.timeout(12000),
            });
          } catch {
            console.error("[google-calendar-disconnect] Google token revocation request failed; connection remains disabled");
            return json({
              error: "Febily access is disabled, but Google could not be reached to revoke access. Retry disconnecting.",
              disconnected: false,
              cleanupPending: true,
            }, 502);
          }

          const revokeError = await revokeResponse.json().catch(() => null) as GoogleRevocationError | null;
          // Google returns invalid_token when the saved token has already
          // expired or been revoked. That is safe to treat as revoked.
          const alreadyRevoked = isGoogleTokenAlreadyRevoked(
            revokeResponse.status,
            revokeError?.error,
          );
          if (!revokeResponse.ok && !alreadyRevoked) {
            console.error("[google-calendar-disconnect] Google rejected token revocation", {
              status: revokeResponse.status,
              error: revokeError?.error ?? "unknown",
            });
            return json({
              error: "Febily access is disabled, but Google did not confirm token revocation. Retry disconnecting.",
              disconnected: false,
              cleanupPending: true,
            }, 502);
          }

          const { error: deleteError } = await supabase
            .from("business_calendar_connections")
            .delete()
            .eq("business_id", business.id);

          if (deleteError) {
            console.error("[google-calendar-disconnect] Revoked connection record could not be deleted", deleteError.code ?? "unknown");
            return json({
              error: "Google access was revoked, but Febily could not finish removing the saved connection. Retry disconnecting.",
              disconnected: false,
              cleanupPending: true,
            }, 503);
          }

          return json({ success: true, disconnected: true });
        } catch (error) {
          console.error(
            "[google-calendar-disconnect] Could not disconnect Google Calendar",
            error instanceof Error ? error.message : "Unknown error",
          );
          return json({ error: "Could not disconnect Google Calendar. Please try again." }, 500);
        }
      },
    },
  },
});
