import {
  createServerSupabase,
  encryptRefreshToken,
  findOrCreateFebilyAppointmentsCalendar,
  googleOAuthConfig,
  GOOGLE_CALENDAR_REQUIRED_SCOPES,
  resolveGoogleGrantedScopes,
  requireOneActiveSubscription,
  sha256,
} from "@/lib/google-calendar-server";
import { createFileRoute } from "@tanstack/react-router";
import { userHasCurrentLegalAcceptance } from "@/lib/legal-acceptance-server";
import { isNetlifyExternalCallbackAllowed } from "@/lib/deployment-environment";
import {
  canReuseStoredGoogleRefreshToken,
  requiresGoogleAccountDisconnectBeforeSwitch,
} from "@/lib/google-calendar-disconnect";

type GoogleTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  error?: string;
};

type CalendarErrorReason =
  | "missing_state"
  | "state_database_error"
  | "state_invalid_or_expired"
  | "legal_acceptance_required"
  | "google_consent_denied"
  | "missing_authorization_code"
  | "business_ownership_check_failed"
  | "subscription_not_eligible"
  | "oauth_configuration_error"
  | "token_exchange_failed"
  | "google_identity_verification_failed"
  | "required_calendar_scope_missing"
  | "refresh_token_missing"
  | "connection_record_lookup_failed"
  | "existing_google_account_must_be_disconnected"
  | "google_disconnect_cleanup_pending"
  | "google_connection_attempt_superseded"
  | "google_account_grant_revocation_pending"
  | "google_account_grant_attempt_superseded"
  | "refresh_token_decryption_failed"
  | "token_encryption_failed"
  | "connection_save_failed"
  | "calendar_already_assigned"
  | "booking_operation_in_progress"
  | "unexpected_callback_error";

function appRedirect(
  status: "connected" | "choose" | "cancelled" | "error",
  reason?: CalendarErrorReason,
) {
  const base = process.env["APP_BASE_URL"];
  if (!base) {
    return new Response("Calendar connection completed. Configure APP_BASE_URL to return to Febily.", {
      status: 503,
      headers: { "cache-control": "no-store" },
    });
  }
  const url = new URL("/setup", base);
  url.searchParams.set("calendar", status);
  // A short, non-sensitive diagnostic makes Preview failures actionable without
  // exposing OAuth codes, access/refresh tokens, client secrets, or state values.
  if (reason) url.searchParams.set("calendar_reason", reason);
  return Response.redirect(url, 303);
}

export const Route = createFileRoute("/api/calendar/google/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!isNetlifyExternalCallbackAllowed(process.env, "GOOGLE_NETLIFY_CALLBACKS_ENABLED")) {
          return appRedirect("error", "oauth_configuration_error");
        }
        const requestUrl = new URL(request.url);
        const state = requestUrl.searchParams.get("state");
        const code = requestUrl.searchParams.get("code");
        const googleError = requestUrl.searchParams.get("error");

        if (!state || state.length > 256) {
          console.error("[google-calendar-callback] Missing or invalid OAuth state");
          return appRedirect("error", "missing_state");
        }

        try {
          const supabase = createServerSupabase();
          const now = new Date().toISOString();
          const { data: stateRecord, error: stateError } = await supabase
            .from("business_calendar_oauth_states")
            .update({ consumed_at: now })
            .eq("state_hash", sha256(state))
            .is("consumed_at", null)
            .gt("expires_at", now)
            .select("business_id,owner_id,connection_generation,created_at")
            .maybeSingle();

          if (stateError) {
            console.error("[google-calendar-callback] OAuth state database operation failed", stateError.code ?? "unknown");
            return appRedirect("error", "state_database_error");
          }
          if (!stateRecord) {
            console.error("[google-calendar-callback] OAuth state was not found, was expired, or was already consumed");
            return appRedirect("error", "state_invalid_or_expired");
          }
          if (!(await userHasCurrentLegalAcceptance(supabase, stateRecord.owner_id))) {
            console.error("[google-calendar-callback] Current Terms and Privacy acceptance is required");
            return appRedirect("error", "legal_acceptance_required");
          }
          if (googleError) {
            console.error("[google-calendar-callback] Google consent returned an error", googleError);
            return appRedirect("cancelled", "google_consent_denied");
          }
          if (!code || code.length > 4096) {
            console.error("[google-calendar-callback] Google callback did not include a valid authorization code");
            return appRedirect("error", "missing_authorization_code");
          }

          // The business owner or subscription may have changed while the
          // customer was on Google's consent screen. Re-check both before
          // storing any refresh token.
          const { data: ownedBusiness, error: ownershipError } = await supabase
            .from("businesses")
            .select("id,business_name,timezone")
            .eq("id", stateRecord.business_id)
            .eq("owner_id", stateRecord.owner_id)
            .maybeSingle();
          if (ownershipError || !ownedBusiness) {
            console.error("[google-calendar-callback] Business ownership re-check failed", ownershipError?.code ?? "no_matching_business");
            return appRedirect("error", "business_ownership_check_failed");
          }

          let stillSubscribed = false;
          try {
            stillSubscribed = await requireOneActiveSubscription(
              supabase,
              stateRecord.owner_id,
              stateRecord.business_id,
            );
          } catch (error) {
            console.error("[google-calendar-callback] Subscription re-check failed", error instanceof Error ? error.message : "unknown");
            return appRedirect("error", "subscription_not_eligible");
          }
          if (!stillSubscribed) {
            console.error("[google-calendar-callback] Exactly one eligible active subscription was not found");
            return appRedirect("error", "subscription_not_eligible");
          }

          let config: ReturnType<typeof googleOAuthConfig>;
          try {
            config = googleOAuthConfig();
          } catch (error) {
            console.error("[google-calendar-callback] OAuth configuration is incomplete or invalid", error instanceof Error ? error.message : "unknown");
            return appRedirect("error", "oauth_configuration_error");
          }

          const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              code,
              client_id: config.clientId,
              client_secret: config.clientSecret,
              redirect_uri: config.redirectUri,
              grant_type: "authorization_code",
            }),
            signal: AbortSignal.timeout(15000),
          });
          const tokens = await tokenResponse.json().catch(() => null) as GoogleTokenResponse | null;
          if (!tokenResponse.ok || !tokens?.access_token) {
            console.error("[google-calendar-callback] Authorization code exchange failed", tokens?.error ?? tokenResponse.status);
            return appRedirect("error", "token_exchange_failed");
          }

          const identityResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
            headers: { authorization: `Bearer ${tokens.access_token}` },
            signal: AbortSignal.timeout(10000),
          });
          const identity = await identityResponse.json().catch(() => null) as { email?: string; email_verified?: boolean } | null;
          if (!identityResponse.ok || !identity?.email || identity.email_verified !== true) {
            console.error("[google-calendar-callback] Google account identity could not be verified", identityResponse.status);
            return appRedirect("error", "google_identity_verification_failed");
          }

          const grantedScopes = resolveGoogleGrantedScopes(tokens.scope);
          const missingScopes = GOOGLE_CALENDAR_REQUIRED_SCOPES.filter((scope) => !grantedScopes.includes(scope));
          if (missingScopes.length > 0) {
            console.error("[google-calendar-callback] Google did not grant all required Calendar scopes", missingScopes);
            return appRedirect("error", "required_calendar_scope_missing");
          }

          const { data: existingConnection, error: existingError } = await supabase
            .from("business_calendar_connections")
            .select("refresh_token_encrypted,calendar_id,appointments_calendar_id,account_email,connection_status,granted_scopes")
            .eq("business_id", stateRecord.business_id)
            .maybeSingle();
          if (existingError) {
            console.error("[google-calendar-callback] Existing calendar connection lookup failed", existingError.code ?? "unknown");
            return appRedirect("error", "connection_record_lookup_failed");
          }
          if (existingConnection?.connection_status === "revoked") {
            console.error("[google-calendar-callback] Revoked Google connection cleanup is still pending; refusing to replace the stored credential");
            return appRedirect("error", "google_disconnect_cleanup_pending");
          }

          const hasStoredRefreshToken = typeof existingConnection?.refresh_token_encrypted === "string" &&
            existingConnection.refresh_token_encrypted.length > 0;
          const storedGrantScopes = Array.isArray(existingConnection?.granted_scopes)
            ? existingConnection.granted_scopes.filter((scope): scope is string => typeof scope === "string")
            : [];
          const storedGrantHasRequiredScopes = GOOGLE_CALENDAR_REQUIRED_SCOPES.every(
            (scope) => storedGrantScopes.includes(scope),
          );
          if (requiresGoogleAccountDisconnectBeforeSwitch(
            existingConnection?.account_email,
            identity.email,
            hasStoredRefreshToken,
          )) {
            console.error("[google-calendar-callback] A different Google account is already connected; disconnect it before switching accounts");
            return appRedirect("error", "existing_google_account_must_be_disconnected");
          }

          let refreshToken = tokens.refresh_token;
          const sameGoogleAccount = existingConnection?.account_email?.trim().toLowerCase() === identity.email.trim().toLowerCase();
          if (!refreshToken && canReuseStoredGoogleRefreshToken(
            existingConnection?.connection_status,
            sameGoogleAccount,
            hasStoredRefreshToken,
          ) && storedGrantHasRequiredScopes && existingConnection?.refresh_token_encrypted) {
            try {
              const helper = await import("@/lib/google-calendar-server");
              refreshToken = helper.decryptRefreshToken(existingConnection.refresh_token_encrypted);
            } catch (error) {
              console.error("[google-calendar-callback] Existing refresh token could not be decrypted", error instanceof Error ? error.message : "unknown");
              return appRedirect("error", "refresh_token_decryption_failed");
            }
          }
          if (!refreshToken) {
            console.error("[google-calendar-callback] Google did not return an offline refresh token for this account");
            return appRedirect("error", "refresh_token_missing");
          }
          let encryptedRefreshToken: string;
          try {
            encryptedRefreshToken = encryptRefreshToken(refreshToken);
          } catch (error) {
            console.error("[google-calendar-callback] Refresh-token encryption failed", error instanceof Error ? error.message : "unknown");
            return appRedirect("error", "token_encryption_failed");
          }

          // First-time connections stage the encrypted credential until the
          // owner selects a writable Calendar. Never silently assume Primary.
          if (!existingConnection) {
            const { data: currentGeneration, error: generationError } = await supabase
              .from("business_calendar_connection_generations")
              .select("generation")
              .eq("business_id", stateRecord.business_id)
              .maybeSingle();
            if (generationError || currentGeneration?.generation !== stateRecord.connection_generation) {
              return appRedirect("error", "google_connection_attempt_superseded");
            }

            const { data: accountGrant, error: grantError } = await supabase
              .from("google_calendar_account_grant_states")
              .select("revocation_status,last_revocation_completed_at")
              .eq("account_email_normalized", identity.email.trim().toLowerCase())
              .maybeSingle();
            if (grantError) return appRedirect("error", "connection_save_failed");
            if (accountGrant?.revocation_status === "pending") {
              return appRedirect("error", "google_account_grant_revocation_pending");
            }
            if (
              accountGrant?.last_revocation_completed_at &&
              new Date(accountGrant.last_revocation_completed_at).getTime() >= new Date(stateRecord.created_at).getTime()
            ) {
              return appRedirect("error", "google_account_grant_attempt_superseded");
            }

            const { error: pendingSaveError } = await supabase
              .from("business_calendar_pending_connections")
              .upsert({
                business_id: stateRecord.business_id,
                owner_id: stateRecord.owner_id,
                connection_generation: stateRecord.connection_generation,
                oauth_state_created_at: stateRecord.created_at,
                account_email: identity.email,
                refresh_token_encrypted: encryptedRefreshToken,
                granted_scopes: grantedScopes,
                expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
              }, { onConflict: "business_id" });
            if (pendingSaveError) {
              console.error("[google-calendar-callback] Pending Calendar selection could not be saved", pendingSaveError.code ?? "unknown");
              return appRedirect("error", "connection_save_failed");
            }
            return appRedirect("choose");
          }

          const selectedCalendarId = existingConnection.calendar_id;
          let appointmentsCalendarId = existingConnection.appointments_calendar_id;
          if (!appointmentsCalendarId) {
            try {
              appointmentsCalendarId = await findOrCreateFebilyAppointmentsCalendar(
                tokens.access_token,
                stateRecord.business_id,
                ownedBusiness.business_name,
                ownedBusiness.timezone ?? "UTC",
              );
            } catch (error) {
              console.error("[google-calendar-callback] Febily appointments calendar could not be created", error instanceof Error ? error.message : "unknown");
              return appRedirect("error", "connection_save_failed");
            }
          }
          const { data: saveResult, error: saveError } = await supabase.rpc(
            "save_business_google_calendar_connection_with_appointments_calendar",
            {
              p_business_id: stateRecord.business_id,
              p_owner_id: stateRecord.owner_id,
              p_expected_generation: stateRecord.connection_generation,
              p_oauth_state_created_at: stateRecord.created_at,
              p_calendar_id: selectedCalendarId,
              p_appointments_calendar_id: appointmentsCalendarId,
              p_account_email: identity.email,
              p_refresh_token_encrypted: encryptedRefreshToken,
              p_granted_scopes: grantedScopes,
            },
          );

          if (saveError) {
            console.error("[google-calendar-callback] Atomic calendar connection save failed", saveError.code ?? "unknown");
            return appRedirect("error", "connection_save_failed");
          }
          const saveStatus = saveResult && typeof saveResult === "object" && !Array.isArray(saveResult)
            ? (saveResult as Record<string, unknown>).result
            : null;
          if (saveStatus === "saved") return appRedirect("connected");
          if (saveStatus === "booking_operation_in_progress") {
            console.info("[google-calendar-callback] Reauthorization deferred while a booking write is in progress");
            return appRedirect("error", "booking_operation_in_progress");
          }
          if (saveStatus === "calendar_already_assigned") {
            console.error("[google-calendar-callback] This Google Calendar is already assigned to another Febily business");
            return appRedirect("error", "calendar_already_assigned");
          }
          if (saveStatus === "google_disconnect_cleanup_pending") {
            console.error("[google-calendar-callback] Google disconnect cleanup is still pending; refusing to save the new credential");
            return appRedirect("error", "google_disconnect_cleanup_pending");
          }
          if (saveStatus === "google_connection_attempt_superseded") {
            console.error("[google-calendar-callback] Disconnect superseded this in-flight Google OAuth attempt");
            return appRedirect("error", "google_connection_attempt_superseded");
          }
          if (saveStatus === "google_account_grant_revocation_pending") {
            console.error("[google-calendar-callback] The shared Google account grant is being revoked; refusing to save a new credential");
            return appRedirect("error", "google_account_grant_revocation_pending");
          }
          if (saveStatus === "google_account_grant_attempt_superseded") {
            console.error("[google-calendar-callback] This OAuth flow began before a completed account-wide Google grant revocation");
            return appRedirect("error", "google_account_grant_attempt_superseded");
          }
          if (saveStatus === "existing_google_account_must_be_disconnected") {
            console.error("[google-calendar-callback] A different Google account is already connected; it must be disconnected first");
            return appRedirect("error", "existing_google_account_must_be_disconnected");
          }
          console.error("[google-calendar-callback] Atomic calendar save rejected the request", saveStatus ?? "unknown");
          return appRedirect("error", "connection_save_failed");
        } catch (error) {
          console.error("[google-calendar-callback] Unexpected callback failure", error instanceof Error ? error.message : "unknown");
          return appRedirect("error", "unexpected_callback_error");
        }
      },
    },
  },
});
