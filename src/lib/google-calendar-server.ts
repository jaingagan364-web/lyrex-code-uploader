import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { getDeploymentEnvironment } from "./deployment-environment.ts";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export type ServerSupabase = SupabaseClient;

// Availability checks request only the event fields needed to detect time
// conflicts. They do not retrieve event titles or private metadata.
export const GOOGLE_CALENDAR_EVENTS_FIELDS =
  "items(id,start,end,status,transparency),nextPageToken";

// A separate, exact Febily booking-key lookup may retrieve the title and
// Febily-owned private markers for the matching event so ambiguous/retried
// booking writes can be reconciled without creating a duplicate.
export const GOOGLE_CALENDAR_BOOKING_RECONCILIATION_FIELDS =
  "items(id,start,end,status,transparency,extendedProperties(private)),nextPageToken";
export const GOOGLE_CALENDAR_LIST_FIELDS =
  "items(id,summary,description,primary,timeZone,accessRole),nextPageToken";
export const GOOGLE_CALENDAR_SELECT_FIELDS =
  "items(id,description,accessRole,primary),nextPageToken";

export function createServerSupabase(): ServerSupabase {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_SECRET_KEY"];
  if (!url || !key) throw new Error("Supabase server configuration is incomplete.");
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export function getBearerToken(request: Request): string | null {
  return request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;
}

export async function requireUser(supabase: ServerSupabase, request: Request) {
  const token = getBearerToken(request);
  if (!token) return null;
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
}

export async function getSingleOwnedBusiness(supabase: ServerSupabase, ownerId: string) {
  const { data, error } = await supabase
    .from("businesses")
    .select("id,owner_id,business_name,timezone")
    .eq("owner_id", ownerId)
    .limit(2);
  if (error) throw error;
  if (!data?.length) return { business: null, reason: "not_found" as const };
  if (data.length !== 1) return { business: null, reason: "multiple" as const };
  return { business: data[0], reason: null };
}

export async function requireOneActiveSubscription(
  supabase: ServerSupabase,
  ownerId: string,
  businessId: string,
) {
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("subscriptions")
    .select("id")
    .eq("user_id", ownerId)
    .eq("business_id", businessId)
    .eq("status", "active")
    .not("paddle_subscription_id", "is", null)
    .lte("current_period_start", now)
    .gt("current_period_end", now)
    .limit(2);
  if (error) throw error;
  return data?.length === 1;
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function isValidGoogleTokenEncryptionKey(encoded: unknown): encoded is string {
  if (typeof encoded !== "string" || !encoded.trim()) return false;
  const normalized = encoded.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) return false;
  const key = Buffer.from(normalized, "base64");
  return key.length === 32 && key.toString("base64") === normalized;
}

/**
 * Netlify can share Staging Supabase data without owning the compatible
 * Google OAuth callback and token-encryption configuration. Do not attempt
 * to decrypt credentials on that host unless the complete integration is
 * deliberately enabled. Vercel and local runtimes retain existing behavior.
 */
export function isGoogleCalendarIntegrationAvailable(
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (!env["SITE_ID"]?.trim()) return true;
  return env["GOOGLE_CALENDAR_CONNECT_ENABLED"] === "true"
    && env["GOOGLE_NETLIFY_CALLBACKS_ENABLED"] === "true"
    && isValidGoogleTokenEncryptionKey(env["GOOGLE_TOKEN_ENCRYPTION_KEY"])
    && Boolean(env["GOOGLE_OAUTH_CLIENT_ID"]?.trim())
    && Boolean(env["GOOGLE_OAUTH_CLIENT_SECRET"]?.trim())
    && Boolean(env["GOOGLE_OAUTH_REDIRECT_URI"]?.trim());
}

function encryptionKey(): Buffer {
  const encoded = process.env["GOOGLE_TOKEN_ENCRYPTION_KEY"];
  if (!isValidGoogleTokenEncryptionKey(encoded)) {
    throw new Error("GOOGLE_TOKEN_ENCRYPTION_KEY must be a valid base64-encoded 32-byte key.");
  }
  return Buffer.from(encoded.trim(), "base64");
}

export function encryptRefreshToken(refreshToken: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(refreshToken, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    "v1",
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

export function decryptRefreshToken(payload: string): string {
  const [version, ivText, tagText, dataText] = payload.split(".");
  if (version !== "v1" || !ivText || !tagText || !dataText) {
    throw new Error("Stored Google Calendar credential has an unsupported format.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(ivText, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(dataText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

export function googleOAuthConfig() {
  const clientId = process.env["GOOGLE_OAUTH_CLIENT_ID"];
  const clientSecret = process.env["GOOGLE_OAUTH_CLIENT_SECRET"];
  const redirectUri = process.env["GOOGLE_OAUTH_REDIRECT_URI"];
  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error("Google Calendar OAuth is not configured.");
  }
  const parsed = new URL(redirectUri);
  const deploymentEnvironment = getDeploymentEnvironment(
    process.env["VERCEL_ENV"],
    process.env["APP_DEPLOYMENT_ENV"],
  );
  if (parsed.protocol !== "https:" && deploymentEnvironment !== "development") {
    throw new Error("Google Calendar OAuth redirect URI must use HTTPS.");
  }
  return { clientId, clientSecret, redirectUri };
}

export function validateIanaTimezone(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}


export async function refreshGoogleAccessToken(refreshToken: string) {
  const { clientId, clientSecret } = googleOAuthConfig();
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(15000),
  });
  const payload = await response.json().catch(() => null) as
    | { access_token?: string; expires_in?: number; error?: string }
    | null;
  if (!response.ok || !payload?.access_token) {
    const errorCode = payload?.error === "invalid_grant" ? "reconnect_required" : "token_refresh_failed";
    throw Object.assign(new Error("Google Calendar authorization must be renewed."), { code: errorCode });
  }
  return payload.access_token;
}

export async function googleCalendarRequest<T>(
  path: string,
  accessToken: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
    signal: init?.signal ?? AbortSignal.timeout(15000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const code = response.status === 401 ? "reconnect_required" : "calendar_api_error";
    throw Object.assign(new Error("Google Calendar request failed."), { code, status: response.status });
  }
  return payload as T;
}

const GOOGLE_CALENDAR_LIST_MAX_PAGES = 20;

type GoogleCalendarListPage<T> = {
  items?: T[];
  nextPageToken?: string;
};

/**
 * Read every page of the connected account's calendar list.
 *
 * Google returns at most 250 calendars per page. Truncating this response can
 * hide a writable calendar from the owner or incorrectly reject its selection.
 * Fail closed if pagination repeats a token or exceeds the bounded page limit.
 */
export async function listGoogleCalendarItems<T>(
  accessToken: string,
  fields: string,
): Promise<T[]> {
  const items: T[] = [];
  const seenPageTokens = new Set<string>();
  let pageToken: string | undefined;

  for (let pageNumber = 0; pageNumber < GOOGLE_CALENDAR_LIST_MAX_PAGES; pageNumber += 1) {
    const params = new URLSearchParams({
      maxResults: "250",
      fields,
    });
    if (pageToken) params.set("pageToken", pageToken);

    const result = await googleCalendarRequest<GoogleCalendarListPage<T>>(
      "/users/me/calendarList?" + params.toString(),
      accessToken,
    );
    items.push(...(result.items ?? []));

    const nextPageToken = result.nextPageToken;
    if (!nextPageToken) return items;
    if (seenPageTokens.has(nextPageToken)) {
      throw Object.assign(
        new Error("Google Calendar returned a repeated calendar-list page token."),
        { code: "calendar_list_pagination_invalid" },
      );
    }

    seenPageTokens.add(nextPageToken);
    pageToken = nextPageToken;
  }

  throw Object.assign(
    new Error("Google Calendar returned too many calendar-list pages."),
    { code: "calendar_list_too_large" },
  );
}

/**
 * Febily writes appointments to a secondary calendar created by this app.
 * The stable description marker lets reconnects find and reuse the same
 * calendar without creating a new one for every OAuth refresh.
 */
export async function findOrCreateFebilyAppointmentsCalendar(
  accessToken: string,
  businessId: string,
  businessName: string,
  timeZone: string,
): Promise<string> {
  const marker = "febily:appointments-calendar:" + businessId;
  const existing = await listGoogleCalendarItems<{
    id: string;
    description?: string;
  }>(accessToken, "items(id,description),nextPageToken");
  const found = existing.find((calendar) => calendar.description === marker);
  if (found?.id) return found.id;

  const created = await googleCalendarRequest<{ id?: string }>(
    "/calendars",
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({
        summary: businessName + " — Febily Appointments",
        description: marker,
        timeZone,
      }),
    },
  );
  if (typeof created.id !== "string" || !created.id) {
    throw new Error("Google did not return the new Febily appointments calendar ID.");
  }
  return created.id;
}

export function canUseCalendarForFreeBusy(accessRole: unknown): boolean {
  return ["freeBusyReader", "reader", "writer", "owner"].includes(
    typeof accessRole === "string" ? accessRole : "",
  );
}

export function isFebilyAppointmentsCalendar(description: unknown): boolean {
  return typeof description === "string"
    && description.startsWith("febily:appointments-calendar:");
}

async function getBusinessCalendarAccessInternal(
  supabase: ServerSupabase,
  businessId: string,
  requireAppointmentsCalendar: boolean,
) {
  // Read the persistent fence first. If disconnect/reconnect happens after
  // this read, the later release RPC rejects this stale generation even when
  // Google returns the same account and calendar IDs.
  const { data: generationRecord, error: generationError } = await supabase
    .from("business_calendar_connection_generations")
    .select("generation")
    .eq("business_id", businessId)
    .maybeSingle();
  if (generationError) throw generationError;
  const connectionGeneration = Number(generationRecord?.generation);
  if (!Number.isSafeInteger(connectionGeneration) || connectionGeneration < 0) {
    throw Object.assign(
      new Error("The Google Calendar connection generation could not be verified."),
      { code: "connection_generation_unavailable" },
    );
  }

  const { data: connection, error } = await supabase
    .from("business_calendar_connections")
    .select("refresh_token_encrypted,calendar_id,appointments_calendar_id,connection_status,account_email")
    .eq("business_id", businessId)
    .maybeSingle();
  if (error) throw error;
  if (!connection || connection.connection_status !== "connected") {
    throw Object.assign(new Error("A Google Calendar must be connected first."), { code: "not_connected" });
  }
  if (
    requireAppointmentsCalendar &&
    (typeof connection.appointments_calendar_id !== "string" || !connection.appointments_calendar_id)
  ) {
    throw Object.assign(
      new Error("The Febily appointments calendar has not been initialized. Reconnect Google Calendar to finish setup."),
      { code: "appointments_calendar_not_ready" },
    );
  }

  const refreshToken = decryptRefreshToken(connection.refresh_token_encrypted);
  try {
    const accessToken = await refreshGoogleAccessToken(refreshToken);
    const { data: refreshResultRecorded, error: refreshResultError } = await supabase.rpc(
      "record_business_google_calendar_refresh_result",
      {
        p_business_id: businessId,
        p_expected_generation: connectionGeneration,
        p_reconnect_required: false,
      },
    );
    if (refreshResultError) throw refreshResultError;
    if (refreshResultRecorded !== true) {
      throw Object.assign(
        new Error("The Google Calendar connection changed while access was being refreshed."),
        { code: "connection_attempt_superseded" },
      );
    }
    return {
      accessToken,
      // The selected salon calendar is used only for free/busy checks.
      calendarId: connection.calendar_id,
      // Appointment events live in the separate calendar created and managed by Febily.
      appointmentsCalendarId: connection.appointments_calendar_id,
      accountEmail: connection.account_email,
      connectionGeneration,
    };
  } catch (error) {
    const code = error instanceof Error && "code" in error ? String(error.code) : "token_refresh_failed";
    if (code === "reconnect_required") {
      const { data: refreshFailureRecorded, error: refreshFailureError } = await supabase.rpc(
        "record_business_google_calendar_refresh_result",
        {
          p_business_id: businessId,
          p_expected_generation: connectionGeneration,
          p_reconnect_required: true,
        },
      );
      if (refreshFailureError) throw refreshFailureError;
      if (refreshFailureRecorded !== true) {
        throw Object.assign(
          new Error("The Google Calendar connection changed while access was being refreshed."),
          { code: "connection_attempt_superseded" },
        );
      }
    }
    throw error;
  }
}

export async function getBusinessCalendarAccess(
  supabase: ServerSupabase,
  businessId: string,
) {
  const access = await getBusinessCalendarAccessInternal(supabase, businessId, true);
  if (!access.appointmentsCalendarId) {
    throw Object.assign(
      new Error("The Febily appointments calendar has not been initialized."),
      { code: "appointments_calendar_not_ready" },
    );
  }
  return { ...access, appointmentsCalendarId: access.appointmentsCalendarId };
}

/**
 * Allows an existing connection to reach calendar selection and reconnect
 * after the migration even when its app-managed appointments calendar has not
 * yet been initialized. Booking APIs must use getBusinessCalendarAccess.
 */
export async function getBusinessCalendarSelectionAccess(
  supabase: ServerSupabase,
  businessId: string,
) {
  return getBusinessCalendarAccessInternal(supabase, businessId, false);
}

export const GOOGLE_CALENDAR_REQUIRED_SCOPES = [
  "https://www.googleapis.com/auth/calendar.events.freebusy",
  "https://www.googleapis.com/auth/calendar.app.created",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
];

export const GOOGLE_CALENDAR_SCOPES = [
  "openid",
  "email",
  ...GOOGLE_CALENDAR_REQUIRED_SCOPES,
];

/**
 * OAuth 2.0 permits the token response to omit `scope` when it is identical
 * to the scope requested by the client. If Google explicitly returns a scope
 * string, honour that exact grant so partial consent still fails closed.
 */
export function resolveGoogleGrantedScopes(scopeResponse: unknown): string[] {
  if (scopeResponse === undefined) return [...GOOGLE_CALENDAR_SCOPES];
  if (typeof scopeResponse !== "string") return [];
  return scopeResponse.split(/\s+/).filter(Boolean);
}
