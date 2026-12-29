import { createFileRoute } from "@tanstack/react-router";
import { revokeGoogleRefreshToken } from "@/lib/google-calendar-disconnect";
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

          // This RPC fences the business callback and obtains the normalized
          // account-wide revocation lease, while serializing against all saves
          // or disconnects for the same Google account.
          const { data: disconnectResult, error: disconnectError } = await supabase.rpc(
            "begin_business_google_calendar_disconnect",
            { p_business_id: business.id, p_owner_id: user.id },
          );
          if (disconnectError) throw disconnectError;
          if (!disconnectResult || typeof disconnectResult !== "object" || Array.isArray(disconnectResult)) {
            throw new Error("Google disconnect fencing returned an invalid result.");
          }
          const result = disconnectResult as Record<string, unknown>;
          if (result.result === "business_ownership_check_failed") {
            return json({ error: "The business ownership changed. Refresh Setup and try again." }, 409);
          }
          if (result.result === "booking_operation_in_progress") {
            return json({
              error: "A customer appointment is currently being created. Let that booking finish before disconnecting Google Calendar. No connection change was made.",
            }, 409);
          }
          if (result.result !== "disconnected") {
            throw new Error("Google disconnect fencing could not disable the connection.");
          }
          if (result.connection_status === null) {
            return json({ success: true, disconnected: true });
          }

          const accountEmail = typeof result.account_email === "string"
            ? result.account_email.trim()
            : "";
          if (!accountEmail) {
            return json({
              error: "Febily access is disabled, but the connected Google account could not be verified. Contact support to finish disconnecting.",
              disconnected: false,
              cleanupPending: true,
            }, 503);
          }

          if (result.google_grant_revocation_pending === true) {
            return json({
              error: "Google account revocation is already being processed. Retry Google disconnect if it remains pending.",
              disconnected: false,
              cleanupPending: true,
            }, 503);
          }

          if (typeof result.google_grant_revocation_required !== "boolean") {
            console.error("[google-calendar-disconnect] Account revocation decision is missing");
            return json({
              error: "Febily access is disabled, but Google account revocation could not be safely determined. Retry disconnecting.",
              disconnected: false,
              cleanupPending: true,
            }, 503);
          }

          if (result.google_grant_revocation_required === false) {
            // Another business still uses this account-wide Google grant. Only
            // this business's local connection is removed; the shared grant stays.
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

          const grantGeneration = Number(result.google_grant_revocation_generation);
          if (!Number.isSafeInteger(grantGeneration) || grantGeneration < 1) {
            console.error("[google-calendar-disconnect] Account revocation lease is missing a valid generation");
            return json({
              error: "Febily access is disabled, but Google account revocation could not be safely completed. Retry disconnecting.",
              disconnected: false,
              cleanupPending: true,
            }, 503);
          }

          let refreshToken: string;
          try {
            const encryptedToken = result.refresh_token_encrypted;
            if (typeof encryptedToken !== "string" || encryptedToken.length === 0) {
              throw new Error("Encrypted refresh token is missing.");
            }
            refreshToken = decryptRefreshToken(encryptedToken);
          } catch {
            console.error("[google-calendar-disconnect] Stored refresh token could not be decrypted; account revocation remains pending");
            return json({
              error: "Febily access is disabled, but Google access could not be automatically revoked. Contact support to finish disconnecting.",
              disconnected: false,
              cleanupPending: true,
            }, 503);
          }

          const revocation = await revokeGoogleRefreshToken(refreshToken);
          if (!revocation.ok) {
            if (revocation.status === 0) {
              console.error("[google-calendar-disconnect] Google token revocation request failed; account revocation remains pending");
              return json({
                error: "Febily access is disabled, but Google could not be reached to revoke access. Retry disconnecting.",
                disconnected: false,
                cleanupPending: true,
              }, 502);
            }

            console.error("[google-calendar-disconnect] Google rejected token revocation", {
              status: revocation.status,
              error: revocation.error ?? "unknown",
            });
            return json({
              error: "Febily access is disabled, but Google did not confirm token revocation. Retry disconnecting.",
              disconnected: false,
              cleanupPending: true,
            }, 502);
          }

          // Complete the provider-revocation lease before removing the local
          // row. The database rechecks that no business remains connected and
          // fences callbacks created before/during the provider operation.
          const { data: completionResult, error: completionError } = await supabase.rpc(
            "complete_business_google_calendar_grant_revocation",
            {
              p_account_email: accountEmail,
              p_expected_generation: grantGeneration,
            },
          );
          if (completionError) throw completionError;
          const completionStatus = completionResult && typeof completionResult === "object" && !Array.isArray(completionResult)
            ? (completionResult as Record<string, unknown>).result
            : null;
          if (completionStatus !== "completed" && completionStatus !== "already_completed") {
            console.error("[google-calendar-disconnect] Account-wide revocation completion was rejected", completionStatus ?? "unknown");
            return json({
              error: "Google may have revoked access, but Febily could not safely finalize the shared account state. Retry Google disconnect.",
              disconnected: false,
              cleanupPending: true,
            }, 503);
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

