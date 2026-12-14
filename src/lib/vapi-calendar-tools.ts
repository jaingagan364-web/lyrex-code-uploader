import { createHash, timingSafeEqual } from "node:crypto";
import {
  getBusinessCalendarAccess,
  googleCalendarRequest,
  type ServerSupabase,
} from "@/lib/google-calendar-server";

type JsonRecord = Record<string, unknown>;

type BusinessCalendarProfile = {
  id: string;
  owner_id: string;
  business_name: string;
  timezone: string | null;
  opening_hours: unknown;
  services: unknown;
  vapi_assistant_id: string | null;
  vapi_provisioning_status: string | null;
};

type CalendarEvent = {
  id?: string;
  summary?: string;
  status?: string;
  transparency?: string;
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  extendedProperties?: { private?: Record<string, string> };
};

type CalendarEventsResponse = {
  items?: CalendarEvent[];
  nextPageToken?: string;
};

type CalendarFunctionCall = {
  id?: string;
  name?: string;
  arguments?: unknown;
};

const GOOGLE_EVENTS_BASE = "/calendars/";
const VAPI_API_BASE = "https://api.vapi.ai";
const SLOT_STEP_MINUTES = 15;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeString(value: unknown, maxLength = 200): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

function jsonError(message: string) {
  return { ok: false as const, message };
}

/**
 * Validate a caller-confirmed US/NANP callback number and normalize it to E.164.
 * Numeric JSON values are accepted defensively, although the Vapi schema is string.
 * This checks numbering-plan structure and known reserved fictional ranges, not
 * whether a subscriber has actually been assigned the number.
 */
function normalizeCustomerPhone(
  value: unknown,
): { ok: true; phone: string } | { ok: false; reason: "invalid" | "reserved_example" } {
  const raw = typeof value === "string"
    ? value.trim()
    : typeof value === "number" && Number.isSafeInteger(value) && value >= 0
      ? String(value)
      : "";
  if (!raw || raw.length > 40) return { ok: false, reason: "invalid" };

  const compact = raw.replace(/[().\s-]/g, "");
  if (!/^\+?\d+$/.test(compact)) return { ok: false, reason: "invalid" };

  let nationalNumber: string;
  if (compact.startsWith("+")) {
    if (!compact.startsWith("+1")) return { ok: false, reason: "invalid" };
    nationalNumber = compact.slice(2);
  } else if (compact.length === 11 && compact.startsWith("1")) {
    nationalNumber = compact.slice(1);
  } else {
    nationalNumber = compact;
  }

  if (nationalNumber.length !== 10) return { ok: false, reason: "invalid" };

  const areaCode = nationalNumber.slice(0, 3);
  const exchangeCode = nationalNumber.slice(3, 6);
  const lineNumber = nationalNumber.slice(6);
  const isValidNanpCode = (code: string) => /^[2-9](?!11)\d{2}$/.test(code);

  if (!isValidNanpCode(areaCode) || !isValidNanpCode(exchangeCode) || areaCode === "555") {
    return { ok: false, reason: "invalid" };
  }

  // NANPA reserves 555-0100 through 555-0199 as non-working fictional numbers.
  if (exchangeCode === "555" && lineNumber >= "0100" && lineNumber <= "0199") {
    return { ok: false, reason: "reserved_example" };
  }

  return { ok: true, phone: "+1" + nationalNumber };
}

type ConversationTurn = {
  role: "assistant" | "user";
  text: string;
};

function conversationTurnsFromArtifact(artifact: unknown): ConversationTurn[] {
  if (!isRecord(artifact)) return [];

  const candidates = [
    artifact["messages"],
    artifact["transcript"],
    artifact["messagesOpenAIFormatted"],
  ];
  const rawMessages = candidates.find(
    (candidate) => Array.isArray(candidate) && candidate.length > 0,
  );

  if (!Array.isArray(rawMessages)) return [];

  return rawMessages.flatMap((entry): ConversationTurn[] => {
    if (!isRecord(entry)) return [];

    const rawRole = typeof entry["role"] === "string"
      ? entry["role"].toLowerCase()
      : "";
    const role = rawRole === "assistant" || rawRole === "bot"
      ? "assistant"
      : rawRole === "user"
        ? "user"
        : null;
    const rawText = entry["message"] ?? entry["content"] ?? entry["transcript"];
    const text = safeString(rawText, 4000);

    return role && text ? [{ role, text }] : [];
  });
}

function isCallbackConsentQuestion(text: string) {
  // Require the purpose-limited standalone question the assistant is
  // instructed to ask. Merely mentioning "save", "phone", and "appointment"
  // somewhere in a longer sentence could otherwise accept combined questions
  // or consent that also covers marketing/unrelated contact.
  const normalized = text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();

  return /^(?:may|can|could)\s+(?:i|we)\s+(?:save|store|keep)\s+(?:(?:this|the)\s+)?(?:(?:callback|phone)\s+)?number\s+only\s+for\s+appointment(?:[- ]related)?\s+contact[?.!]*$/.test(normalized);
}

function isCallbackReadBackQuestion(text: string, expectedPhoneDigits: string) {
  const includesNumber = text.replace(/\D/g, "").includes(expectedPhoneDigits);
  const asksForConfirmation =
    /\b(?:correct|right|accurate|confirm|did\s+i\s+get|does\s+that\s+sound)\b/i.test(text);
  return includesNumber && asksForConfirmation;
}

function isClearAffirmativeConsent(text: string) {
  const normalized = text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[.,!?;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // "No problem" and "No worries" are affirmative idioms in response to a
  // permission question; accept them only as complete, non-negated replies.
  if (/^(?:(?:yes|yeah|yep|yup|sure)\s+)?(?:no problem|no worries)(?:\s+(?:thanks|thank you))?$/.test(normalized)) {
    return true;
  }

  if (/\b(?:no|not|don't|do not|cannot|can't|rather not|without|instead)\b/.test(normalized)) {
    return false;
  }

  // Require a complete, unambiguous affirmative reply. Do not accept a
  // positive prefix such as "okay" in hesitant or qualified answers like
  // "okay, I guess" or "yes, but don't save it".
  return /^(?:(?:yes|yeah|yep|yup|sure|absolutely|of course|okay|ok)(?:\s+(?:please|thanks|thank you|go ahead|do that|book it|save it|that's fine|that is fine|that's okay|that is okay|you may|you can))?|(?:that's fine|that is fine|that's okay|that is okay|go ahead|please do|i agree|you may|you can))$/.test(normalized);
}

function verifySpokenCallbackConsent(
  artifact: unknown,
  customerPhoneE164: string,
): { ok: true } | { ok: false; message: string } {
  const turns = conversationTurnsFromArtifact(artifact);
  if (!turns.length) {
    return {
      ok: false,
      message: "The live conversation transcript was unavailable, so Febily could not verify permission to save the callback number. Do not book. Ask the caller to confirm the callback number and permission again.",
    };
  }

  let consentQuestionIndex = -1;
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index];
    if (turn.role === "assistant" && isCallbackConsentQuestion(turn.text)) {
      consentQuestionIndex = index;
      break;
    }
  }

  if (consentQuestionIndex < 0) {
    return {
      ok: false,
      message: "Before booking, ask separately: 'May I save this number only for appointment-related contact?' Wait for the caller's clear yes. Do not combine this permission question with the booking recap.",
    };
  }

  const expectedPhoneDigits = customerPhoneE164.replace(/\D/g, "").slice(-10);
  let readBackIndex = -1;
  for (let index = consentQuestionIndex - 1; index >= 0; index -= 1) {
    const turn = turns[index];
    if (
      turn.role === "assistant" &&
      isCallbackReadBackQuestion(turn.text, expectedPhoneDigits)
    ) {
      readBackIndex = index;
      break;
    }
  }

  if (readBackIndex < 0 || consentQuestionIndex - readBackIndex > 8) {
    return {
      ok: false,
      message: "The complete callback number was not read back and explicitly checked with the caller before permission was requested. Read the number back in natural US grouping, ask whether it is correct, wait for the caller's clear yes, then ask separately for permission to save it. Do not book yet.",
    };
  }

  // The caller's first reply must directly answer the read-back question.
  // Also require the last reply before the separate consent question to remain
  // affirmative, so a later correction or retraction cannot be ignored.
  const numberReplies = turns
    .slice(readBackIndex + 1, consentQuestionIndex)
    .filter((turn) => turn.role === "user");
  const firstNumberConfirmation = turns[readBackIndex + 1];
  const lastNumberConfirmation = numberReplies.at(-1);

  if (
    firstNumberConfirmation?.role !== "user" ||
    !isClearAffirmativeConsent(firstNumberConfirmation.text) ||
    !lastNumberConfirmation ||
    !isClearAffirmativeConsent(lastNumberConfirmation.text)
  ) {
    return {
      ok: false,
      message: "The caller has not clearly confirmed the callback-number read-back. Ask whether the full number is correct and wait for a clear yes before asking permission to save it.",
    };
  }

  // Match the first user reply directly to the standalone permission
  // question, while keeping the last user reply affirmative as well so an
  // explicit later retraction fails closed.
  const consentReplies = turns
    .slice(consentQuestionIndex + 1)
    .filter((turn) => turn.role === "user");
  const firstConsentConfirmation = turns[consentQuestionIndex + 1];
  const lastConsentConfirmation = consentReplies.at(-1);

  if (
    firstConsentConfirmation?.role !== "user" ||
    !isClearAffirmativeConsent(firstConsentConfirmation.text) ||
    !lastConsentConfirmation ||
    !isClearAffirmativeConsent(lastConsentConfirmation.text)
  ) {
    return {
      ok: false,
      message: "The live conversation does not show a clear affirmative reply after the callback-number permission question. Do not book or save the number. Wait for the caller to clearly agree.",
    };
  }

  return { ok: true };
}

function localParts(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const values: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") values[part.type] = part.value;
  }
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

function sameLocalMinute(
  instant: Date,
  date: string,
  time: string,
  timeZone: string,
) {
  const parts = localParts(instant, timeZone);
  const expectedDate = date.split("-").map(Number);
  const expectedTime = time.split(":").map(Number);
  return (
    parts.year === expectedDate[0] &&
    parts.month === expectedDate[1] &&
    parts.day === expectedDate[2] &&
    parts.hour === expectedTime[0] &&
    parts.minute === expectedTime[1] &&
    parts.second === 0
  );
}

/**
 * Resolve a wall-clock time in an IANA timezone. DST gaps and folds are
 * rejected rather than silently shifting an appointment to another time.
 */
function resolveLocalDateTime(date: string, time: string, timeZone: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
    return { instant: null, reason: "invalid_format" as const };
  }

  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  if (
    !year || !month || !day ||
    month < 1 || month > 12 ||
    day < 1 || day > 31 ||
    hour < 0 || hour > 23 ||
    minute < 0 || minute > 59
  ) {
    return { instant: null, reason: "invalid_format" as const };
  }

  const desiredUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  const normalized = new Date(desiredUtc);
  if (
    normalized.getUTCFullYear() !== year ||
    normalized.getUTCMonth() !== month - 1 ||
    normalized.getUTCDate() !== day
  ) {
    return { instant: null, reason: "invalid_format" as const };
  }

  let guess = desiredUtc;
  try {
    for (let i = 0; i < 5; i += 1) {
      const seen = localParts(new Date(guess), timeZone);
      const seenAsUtc = Date.UTC(
        seen.year,
        seen.month - 1,
        seen.day,
        seen.hour,
        seen.minute,
        seen.second,
      );
      const adjustment = desiredUtc - seenAsUtc;
      if (adjustment === 0) break;
      guess += adjustment;
    }

    const candidates: number[] = [];
    // Searching around the converged instant detects repeated wall-clock
    // times during DST fall-back without assuming a one-hour transition.
    for (let offset = -180; offset <= 180; offset += 15) {
      const candidate = guess + offset * 60_000;
      if (sameLocalMinute(new Date(candidate), date, time, timeZone)) {
        candidates.push(candidate);
      }
    }

    const unique = [...new Set(candidates)];
    if (unique.length === 0) {
      return { instant: null, reason: "nonexistent_local_time" as const };
    }
    if (unique.length > 1) {
      return { instant: null, reason: "ambiguous_local_time" as const };
    }
    return { instant: new Date(unique[0]), reason: null };
  } catch {
    return { instant: null, reason: "invalid_timezone" as const };
  }
}

function parseClock(value: string): number | null {
  const text = value.trim();
  const match = text.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? "0");
  const suffix = match[3]?.toLowerCase();
  if (minute > 59 || hour > 23) return null;
  if (suffix) {
    if (hour < 1 || hour > 12) return null;
    if (suffix === "am" && hour === 12) hour = 0;
    if (suffix === "pm" && hour !== 12) hour += 12;
  }
  return hour * 60 + minute;
}

function parseHoursRange(value: unknown): { open: number; close: number } | null {
  if (typeof value !== "string") return null;
  if (/^\s*(closed|off|none)\s*$/i.test(value)) return null;
  const match = value.match(
    /(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:-|to|until)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i,
  );
  if (!match) return null;
  const open = parseClock(match[1]);
  const close = parseClock(match[2]);
  if (open === null || close === null || close <= open) return null;
  return { open, close };
}

function openingHoursForDate(openingHours: unknown, date: string, timeZone: string) {
  if (!isRecord(openingHours)) return null;
  const dayName = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "long",
  }).format(new Date(date + "T12:00:00Z"));
  const key = Object.keys(openingHours).find(
    (item) => item.toLowerCase() === dayName.toLowerCase(),
  );
  if (!key) return null;
  return parseHoursRange(openingHours[key]);
}

type ServiceInfo = {
  name: string;
  durationMinutes: number;
};

function serviceFromObject(value: unknown): ServiceInfo | null {
  if (!isRecord(value)) return null;
  const name =
    safeString(value.name) ??
    safeString(value.service) ??
    safeString(value.title);
  const durationValue =
    value.durationMinutes ??
    value.duration_minutes ??
    value.duration;
  const duration = typeof durationValue === "number"
    ? durationValue
    : typeof durationValue === "string" && /^\d+$/.test(durationValue)
      ? Number(durationValue)
      : null;
  if (!name || duration === null || !Number.isInteger(duration) || duration < 5 || duration > 480) {
    return null;
  }
  return { name, durationMinutes: duration };
}

function serviceFromText(value: string): ServiceInfo | null {
  const durationMatch = value.match(/(\d{1,3})\s*(?:min|mins|minutes)\b/i);
  if (!durationMatch) return null;
  const durationMinutes = Number(durationMatch[1]);
  if (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 480) {
    return null;
  }
  // Business owners commonly paste service lists using typographic
  // dashes (en/em dashes) as separators. Normalize those as separators too,
  // so "Haircut — $25 — 30 minutes" resolves to the configured name "Haircut".
  const name = value
    .split(/\s*[-‐‑‒–—―|]\s*/u)
    .map((item) => item.trim())
    .find(Boolean);
  if (!name) return null;
  return { name, durationMinutes };
}

function findService(services: unknown, requestedName: string): ServiceInfo | null {
  const entries = Array.isArray(services)
    ? services
    : typeof services === "string"
      ? services.split(/\r?\n/).filter(Boolean)
      : [];
  const found: ServiceInfo[] = [];
  for (const entry of entries) {
    const info = typeof entry === "string"
      ? serviceFromText(entry)
      : serviceFromObject(entry);
    if (info) found.push(info);
  }
  const normalized = requestedName.trim().toLocaleLowerCase("en-US");
  return found.find((item) => item.name.trim().toLocaleLowerCase("en-US") === normalized) ?? null;
}

function localDateAtOffset(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + days, 12, 0, 0));
  return value.toISOString().slice(0, 10);
}

function formatLocalTime(instant: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(instant);
}

async function listEvents(
  accessToken: string,
  calendarId: string,
  timeMin: Date,
  timeMax: Date,
  extraParams: Record<string, string> = {},
) {
  const events: CalendarEvent[] = [];
  let pageToken: string | undefined;
  let pageCount = 0;

  do {
    pageCount += 1;
    if (pageCount > 20) {
      // Never treat a partially listed day as free. A heavily booked calendar
      // must fail closed rather than silently omit later pages.
      throw new Error("Google Calendar returned too many pages for this date.");
    }

    const params = new URLSearchParams({
      timeMin: timeMin.toISOString(),
      timeMax: timeMax.toISOString(),
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "250",
      ...extraParams,
    });
    if (pageToken) params.set("pageToken", pageToken);

    const response = await googleCalendarRequest<CalendarEventsResponse>(
      GOOGLE_EVENTS_BASE + encodeURIComponent(calendarId) + "/events?" + params.toString(),
      accessToken,
    );
    events.push(...(response.items ?? []));
    pageToken = response.nextPageToken;
  } while (pageToken);

  return events.filter((event) => event.status !== "cancelled");
}

function eventRange(event: CalendarEvent, timeZone: string) {
  // Cancelled events no longer occupy the calendar. Google also represents
  // explicitly free events with transparency="transparent"; they must not
  // hide appointment slots from Febily availability checks.
  if (event.status === "cancelled" || event.transparency === "transparent") {
    return null;
  }

  if (event.start?.dateTime && event.end?.dateTime) {
    const start = new Date(event.start.dateTime);
    const end = new Date(event.end.dateTime);
    if (Number.isFinite(start.getTime()) && Number.isFinite(end.getTime())) {
      return { start, end };
    }
  }
  if (event.start?.date && event.end?.date) {
    const start = resolveLocalDateTime(event.start.date, "00:00", timeZone).instant;
    const end = resolveLocalDateTime(event.end.date, "00:00", timeZone).instant;
    if (start && end) return { start, end };
  }
  return null;
}

function hasOverlap(
  events: CalendarEvent[],
  start: Date,
  end: Date,
  timeZone: string,
) {
  return events.some((event) => {
    const range = eventRange(event, timeZone);
    return Boolean(range && range.start < end && range.end > start);
  });
}

function dayBounds(date: string, timeZone: string) {
  const nextDate = localDateAtOffset(date, 1);
  const start = resolveLocalDateTime(date, "00:00", timeZone);
  const end = resolveLocalDateTime(nextDate, "00:00", timeZone);
  if (!start.instant || !end.instant) throw new Error("Could not resolve this business-local date.");
  return { start: start.instant, end: end.instant };
}

function slotFitsOpeningHours(
  date: string,
  time: string,
  durationMinutes: number,
  timeZone: string,
  openingHours: unknown,
) {
  const hours = openingHoursForDate(openingHours, date, timeZone);
  if (!hours) return false;
  const minute = parseClock(time);
  if (minute === null) return false;
  return minute >= hours.open && minute + durationMinutes <= hours.close;
}

function formatSlots(slots: Array<{ time: string; label: string }>) {
  if (slots.length === 0) return "No available appointment times were found for that date and service.";
  return "Available times: " + slots.map((slot) => slot.label).join(", ") + ".";
}

export function calendarToolConfiguration() {
  if (process.env["VAPI_CALENDAR_TOOLS_ENABLED"] !== "true") return null;
  const credentialId = safeString(process.env["VAPI_CALENDAR_TOOL_CREDENTIAL_ID"], 200);
  const appBaseUrl = safeString(
    process.env["APP_BASE_URL"],
    500,
  );
  const token = safeString(process.env["VAPI_CALENDAR_TOOL_TOKEN"], 500);
  if (!credentialId || !token) return null;

  let baseUrl = appBaseUrl;
  if (process.env["VERCEL_ENV"] === "preview") {
    // Prefer the stable branch alias so a later deployment does not leave
    // Vapi tools pinned to a one-off deployment hostname.
    const runtimeHost =
      process.env["VERCEL_BRANCH_URL"] ??
      process.env["VERCEL_URL"];
    if (runtimeHost && runtimeHost.endsWith(".vercel.app")) {
      baseUrl = "https://" + runtimeHost;
    }
  }
  if (!baseUrl) return null;

  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== "https:" || !parsed.hostname.endsWith(".vercel.app") && parsed.hostname !== "febily.com" && parsed.hostname !== "www.febily.com") {
      return null;
    }

    const webhookUrl = new URL("/api/vapi/calendar-tools", parsed.origin);
    if (process.env["VERCEL_ENV"] === "preview") {
      // Vapi calls this endpoint server-to-server, so it cannot carry the
      // browser's Vercel-auth cookie. Use Vercel's dedicated automation
      // bypass secret only on Preview deployments. The route still checks
      // the separate VAPI_CALENDAR_TOOL_TOKEN bearer credential.
      const bypassSecret = safeString(
        process.env["VERCEL_AUTOMATION_BYPASS_SECRET"],
        500,
      );
      if (!bypassSecret) return null;
      webhookUrl.searchParams.set("x-vercel-protection-bypass", bypassSecret);
    }

    return { credentialId, webhookUrl: webhookUrl.toString(), token };
  } catch {
    return null;
  }
}

export function buildCalendarFunctionDefinitions(): JsonRecord[] {
  return [
    {
      type: "function",
      function: {
        name: "calendar_availability",
        description: "Check whether a specific business-local appointment time is free. Use the exact service name from the saved services list. The date must be YYYY-MM-DD and time must be 24-hour HH:mm in the business timezone.",
        parameters: {
          type: "object",
          additionalProperties: false,
          properties: {
            date: { type: "string", description: "Requested business-local date, YYYY-MM-DD." },
            time: { type: "string", description: "Requested business-local start time, HH:mm in 24-hour format." },
            service_name: { type: "string", description: "Exact service name as configured by the business." },
          },
          required: ["date", "time", "service_name"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "calendar_slots",
        description: "Find real available appointment start times for one service on a business-local date. Use this when a caller asks what times are available. Never invent slots; report only the returned times.",
        parameters: {
          type: "object",
          additionalProperties: false,
          properties: {
            date: { type: "string", description: "Requested business-local date, YYYY-MM-DD." },
            service_name: { type: "string", description: "Exact service name as configured by the business." },
          },
          required: ["date", "service_name"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "calendar_set_appointment",
        description: "Book a confirmed appointment in the business's selected Google Calendar. Only call after the caller has confirmed the service, date, time, name, and a complete read-back of the callback number, then answered yes to a separate question asking permission to save that number only for appointment-related contact. The server independently checks the live Vapi conversation transcript for the read-back, permission question, and later affirmative reply; the boolean argument alone is not sufficient. Accept a US 10-digit phone number with common punctuation or an optional +1 prefix; the server normalizes it to E.164. Use an exact configured service name. The function rechecks availability and may refuse a time that has just been taken.",
        parameters: {
          type: "object",
          additionalProperties: false,
          properties: {
            date: { type: "string", description: "Agreed business-local date, YYYY-MM-DD." },
            time: { type: "string", description: "Agreed business-local start time, HH:mm in 24-hour format." },
            service_name: { type: "string", description: "Exact service name as configured by the business." },
            customer_name: { type: "string", description: "Customer name to identify the calendar appointment." },
            customer_phone: { type: "string", description: "Caller-confirmed US 10-digit phone number, optionally with +1 and common punctuation. Never require the caller to say +1 or dictate digits one at a time. Do not use reserved fictional 555-0100 through 555-0199 numbers." },
            customer_contact_consent: { type: "boolean", description: "Must be true only after the caller clearly says yes to a separate permission question asked after the full callback number was read back. The server verifies this sequence from the live Vapi conversation transcript; never infer consent." },
          },
          required: ["date", "time", "service_name", "customer_name", "customer_phone", "customer_contact_consent"],
        },
      },
    },

  ] as JsonRecord[];
}

export function buildCalendarFunctionTools() {
  const config = calendarToolConfiguration();
  if (!config) return null;

  const server = {
    url: config.webhookUrl,
    credentialId: config.credentialId,
  };

  // Reuse the pure schemas for both initial provisioning and safe profile sync.
  return buildCalendarFunctionDefinitions().map((tool) => ({
    ...tool,
    server,
  }));
}

export function getVapiUsageWebhookConfiguration() {
  const config = calendarToolConfiguration();
  if (!config) return null;

  const webhookUrl = new URL(config.webhookUrl);
  webhookUrl.pathname = "/api/vapi/usage";
  return {
    url: webhookUrl.toString(),
    credentialId: config.credentialId,
    timeoutSeconds: 20,
    backoffPlan: {
      type: "exponential",
      maxRetries: 3,
      baseDelaySeconds: 1,
      // Validation/identity conflicts cannot be repaired by delivery retry.
      // Keep 5xx and network timeouts retryable for transient infrastructure faults.
      excludedStatusCodes: [400, 401, 403, 404, 409],
    },
  };
}

export function getVapiAssistantRequestWebhookConfiguration() {
  // Provisioned assistants already use /api/vapi/usage for assistant.started
  // and end-of-call-report. Vapi gives an assistant-level server URL precedence
  // over a phone-number URL, so both resources must target the same dispatcher.
  // The dispatcher handles assistant-request before falling through to usage.
  return getVapiUsageWebhookConfiguration();
}

function sameSecret(received: string, expected: string) {
  const left = Buffer.from(received);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function authorizeCalendarToolRequest(request: Request) {
  const expected = process.env["VAPI_CALENDAR_TOOL_TOKEN"];
  const authorization = request.headers.get("authorization") ?? "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  return Boolean(expected && match?.[1] && sameSecret(match[1], expected));
}

export async function fetchVapiAssistant(assistantId: string) {
  const privateKey = process.env["VAPI_PRIVATE_KEY"];
  const orgId = process.env["VAPI_ORG_ID"];
  if (!privateKey || !orgId) throw new Error("Vapi server configuration is incomplete.");

  const response = await fetch(VAPI_API_BASE + "/assistant/" + encodeURIComponent(assistantId), {
    headers: { authorization: "Bearer " + privateKey },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error("Could not verify the Vapi assistant.");
  const assistant = await response.json() as JsonRecord;
  if (assistant.id !== assistantId || assistant.orgId !== orgId) {
    throw new Error("The Vapi assistant organization check failed.");
  }
  const metadata = isRecord(assistant.metadata) ? assistant.metadata : {};
  const businessId = safeString(metadata["febilyBusinessId"], 80);
  if (!businessId) throw new Error("The Vapi assistant is not linked to a Febily business.");
  return { assistant, businessId };
}

/**
 * Fetch the authoritative call record when a server event includes an
 * intentionally abbreviated call object. End-of-call reports may omit
 * assistantId/orgId from message.call, so never infer tenant identity from
 * caller-controlled or unverified webhook fields.
 */
export async function fetchVapiCall(callId: string) {
  const privateKey = process.env["VAPI_PRIVATE_KEY"];
  const orgId = process.env["VAPI_ORG_ID"];
  if (!privateKey || !orgId) throw new Error("Vapi server configuration is incomplete.");

  const response = await fetch(VAPI_API_BASE + "/call/" + encodeURIComponent(callId), {
    headers: { authorization: "Bearer " + privateKey },
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error("Could not verify the full Vapi call record.");

  const call = await response.json() as unknown;
  if (!isRecord(call) || call.id !== callId || call.orgId !== orgId) {
    throw new Error("The Vapi call organization check failed.");
  }

  const assistantId = safeString(call["assistantId"], 200);
  if (!assistantId) throw new Error("The Vapi call has no saved assistant ID.");
  return { call, assistantId, orgId };
}

export async function getCalendarBusiness(
  supabase: ServerSupabase,
  businessId: string,
  assistantId: string,
) {
  const { data: businesses, error } = await supabase
    .from("businesses")
    .select("id,owner_id,business_name,timezone,opening_hours,services,vapi_assistant_id,vapi_provisioning_status")
    .eq("id", businessId)
    .eq("vapi_assistant_id", assistantId)
    .eq("vapi_provisioning_status", "provisioned")
    .limit(2);
  if (error) throw error;
  if (!businesses || businesses.length !== 1) {
    throw new Error("This assistant is not linked to exactly one active Febily business.");
  }

  const business = businesses[0] as BusinessCalendarProfile;
  const now = new Date().toISOString();
  const { data: subscriptions, error: subscriptionError } = await supabase
    .from("subscriptions")
    .select("id")
    .eq("user_id", business.owner_id)
    .eq("business_id", business.id)
    .eq("status", "active")
    .not("paddle_subscription_id", "is", null)
    .lte("current_period_start", now)
    .gt("current_period_end", now)
    .limit(2);
  if (subscriptionError) throw subscriptionError;
  if (subscriptions?.length !== 1) {
    throw new Error("Exactly one verified and unexpired subscription linked to this business is required.");
  }

  if (!business.timezone) throw new Error("The business timezone is not configured.");
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: business.timezone }).format();
  } catch {
    throw new Error("The saved business timezone is invalid. Update the business profile.");
  }

  return business;
}

export async function dispatchCalendarTool(
  supabase: ServerSupabase,
  business: BusinessCalendarProfile,
  call: CalendarFunctionCall,
  callId: string,
  conversationArtifact?: unknown,
) {
  const name = safeString(call.name, 100);
  const callToolId = safeString(call.id, 200);
  if (!name || !callToolId) return jsonError("This calendar request is missing its tool identifier.");
  if (!isRecord(call.arguments)) return jsonError("The calendar request arguments were invalid.");

  const args = call.arguments;
  const date = safeString(args["date"], 10);
  const serviceName = safeString(args["service_name"], 100);
  if (!date || !serviceName || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return jsonError("Please provide a valid date and an exact configured service name.");
  }

  const service = findService(business.services, serviceName);
  if (!service) {
    return jsonError("That service or its appointment duration is not configured. Ask the business owner to add the exact service and its duration in minutes.");
  }

  let calendarAccess: Awaited<ReturnType<typeof getBusinessCalendarAccess>>;
  try {
    calendarAccess = await getBusinessCalendarAccess(supabase, business.id);
  } catch {
    return jsonError("This business's Google Calendar connection needs attention. The owner must reconnect it before checking appointments.");
  }

  let day: { start: Date; end: Date };
  try {
    day = dayBounds(date, business.timezone as string);
  } catch {
    return jsonError("That business-local date could not be resolved.");
  }

  if (name === "calendar_slots") {
    const hours = openingHoursForDate(business.opening_hours, date, business.timezone as string);
    if (!hours) return { ok: true as const, message: "The business is closed or its opening hours are not configured for that date." };

    let events: CalendarEvent[];
    try {
      events = await listEvents(calendarAccess.accessToken, calendarAccess.calendarId, day.start, day.end);
    } catch {
      return jsonError("Google Calendar could not be checked right now. Please try again.");
    }

    const slots: Array<{ time: string; label: string }> = [];
    for (
      let minute = hours.open;
      minute + service.durationMinutes <= hours.close;
      minute += SLOT_STEP_MINUTES
    ) {
      const time = String(Math.floor(minute / 60)).padStart(2, "0") + ":" + String(minute % 60).padStart(2, "0");
      const resolved = resolveLocalDateTime(date, time, business.timezone as string);
      if (!resolved.instant || resolved.instant <= new Date()) continue;
      const end = new Date(resolved.instant.getTime() + service.durationMinutes * 60_000);
      if (!hasOverlap(events, resolved.instant, end, business.timezone as string)) {
        slots.push({ time, label: formatLocalTime(resolved.instant, business.timezone as string) });
      }
    }
    return {
      ok: true as const,
      message: formatSlots(slots),
      data: { date, service: service.name, slots: slots.slice(0, 16).map((slot) => slot.label) },
    };
  }

  const time = safeString(args["time"], 5);
  if (!time || !/^\d{2}:\d{2}$/.test(time)) {
    return jsonError("Please provide a valid business-local time in 24-hour HH:mm format.");
  }
  const resolved = resolveLocalDateTime(date, time, business.timezone as string);
  if (!resolved.instant) {
    if (resolved.reason === "ambiguous_local_time") return jsonError("That time occurs twice because of a daylight-saving clock change. Please offer a different time.");
    if (resolved.reason === "nonexistent_local_time") return jsonError("That local time does not exist because of a daylight-saving clock change. Please offer a different time.");
    return jsonError("That date and time could not be interpreted in the business timezone.");
  }

  const start = resolved.instant;
  const end = new Date(start.getTime() + service.durationMinutes * 60_000);
  if (start <= new Date()) return jsonError("That appointment time is in the past.");
  if (start > new Date(Date.now() + 120 * 24 * 60 * 60_000)) {
    return jsonError("Appointments can only be scheduled up to 120 days ahead.");
  }
  if (!slotFitsOpeningHours(date, time, service.durationMinutes, business.timezone as string, business.opening_hours)) {
    return jsonError("That service does not fit within the business's configured opening hours.");
  }

  if (name === "calendar_availability") {
    try {
      const events = await listEvents(calendarAccess.accessToken, calendarAccess.calendarId, day.start, day.end);
      const available = !hasOverlap(events, start, end, business.timezone as string);
      return {
        ok: true as const,
        message: available
          ? "That time is currently available. Do not say it is booked until the booking function confirms it."
          : "That time is not available. Offer another time returned by the slots function.",
        data: { available, date, time, durationMinutes: service.durationMinutes },
      };
    } catch {
      return jsonError("Google Calendar could not be checked right now. Please try again.");
    }
  }

  if (name !== "calendar_set_appointment") {
    return jsonError("Unknown calendar function.");
  }

  const customerName = safeString(args["customer_name"], 100);
  if (!customerName) return jsonError("A customer name is required before booking.");

  if (args["customer_contact_consent"] !== true) {
    return jsonError("The caller has not explicitly consented to saving the callback number. Ask once for clear permission; do not book unless the caller agrees.");
  }

  const phoneValidation = normalizeCustomerPhone(args["customer_phone"]);
  if (!phoneValidation.ok) {
    return jsonError(
      phoneValidation.reason === "reserved_example"
        ? "That is a reserved fictional example number and cannot receive calls. Kindly ask the caller for a real 10-digit US callback number they control. Do not ask for +1 or dictate digits one at a time."
        : "I may have misheard the callback number. Kindly ask the caller to repeat their 10-digit US number once in their usual way. Do not ask for +1 or dictate digits one at a time. If it is still invalid, stop and offer human assistance.",
    );
  }
  const customerPhone = phoneValidation.phone;

  // Never trust a model-generated consent boolean on its own. Verify the live
  // Vapi conversation shows the number read-back, a separate permission
  // question, and a later affirmative caller reply before any database or
  // Google Calendar side effect occurs.
  const consentEvidence = verifySpokenCallbackConsent(conversationArtifact, customerPhone);
  if (!consentEvidence.ok) return jsonError(consentEvidence.message);

  const idempotencyKey = createHash("sha256")
    .update(callId + ":" + callToolId)
    .digest("hex");

  try {
    const dayEvents = await listEvents(calendarAccess.accessToken, calendarAccess.calendarId, day.start, day.end, {
      privateExtendedProperty: "febilyBookingKey=" + idempotencyKey,
    });
    const existingEvent = dayEvents.find(
      (event) => event.extendedProperties?.private?.["febilyBookingKey"] === idempotencyKey,
    );
    if (existingEvent) {
      const privateProperties = existingEvent.extendedProperties?.private;
      const existingBookingId = privateProperties?.["febilyBookingId"];
      const existingStart = existingEvent.start?.dateTime
        ? new Date(existingEvent.start.dateTime).getTime()
        : Number.NaN;
      const existingEnd = existingEvent.end?.dateTime
        ? new Date(existingEvent.end.dateTime).getTime()
        : Number.NaN;
      if (
        existingEvent.id !== idempotencyKey ||
        existingEvent.status !== "confirmed" ||
        existingStart !== start.getTime() ||
        existingEnd !== end.getTime() ||
        existingEvent.summary !== service.name + " appointment — " + customerName ||
        privateProperties?.["febilyBookingKey"] !== idempotencyKey ||
        privateProperties?.["febilyBusinessId"] !== business.id ||
        privateProperties?.["customerName"] !== customerName ||
        privateProperties?.["customerPhoneE164"] !== customerPhone ||
        typeof existingBookingId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(existingBookingId)
      ) {
        return jsonError(
          "Google Calendar has an event matching this request, but Febily could not verify its business and booking ownership. Do not create another appointment; ask the business owner to review it.",
        );
      }

      // A previous create request may have reached Google Calendar even if
      // its response was lost. Verify the exact private event markers and
      // reconcile the same database hold before reporting the booking as
      // confirmed. Never turn an unverified calendar event into a success.
      const { data: existingHold, error: existingHoldError } = await supabase
        .from("business_calendar_booking_holds")
        .select("id,status,google_event_id")
        .eq("id", existingBookingId)
        .eq("business_id", business.id)
        .maybeSingle();

      if (existingHoldError || !existingHold) {
        return jsonError(
          "The calendar event exists, but its Febily booking record could not be found. Do not create another appointment; ask the business owner to reconcile the booking.",
        );
      }

      if (
        existingHold.status === "confirmed" &&
        existingHold.google_event_id === existingEvent.id
      ) {
        return {
          ok: true as const,
          message: "This appointment is already confirmed in the business calendar. Do not create another booking.",
          data: {
            confirmed: true,
            date,
            time: formatLocalTime(start, business.timezone as string),
            service: service.name,
            durationMinutes: service.durationMinutes,
          },
        };
      }

      if (existingHold.status !== "creating") {
        return jsonError(
          "The calendar event exists, but its Febily booking record is in an unexpected state. Do not create another appointment; ask the business owner to review it.",
        );
      }

      const { data: reconciled, error: reconciliationError } = await supabase.rpc(
        "complete_business_calendar_booking",
        {
          p_business_id: business.id,
          p_owner_id: business.owner_id,
          p_booking_id: existingHold.id,
          p_google_event_id: existingEvent.id,
        },
      );

      if (reconciliationError || reconciled !== true) {
        return jsonError(
          "The calendar event exists, but Febily could not reconcile its confirmation record. Do not create another appointment; ask the business owner to review it.",
        );
      }

      return {
        ok: true as const,
        message: "This appointment is already confirmed in the business calendar. Do not create another booking.",
        data: {
          confirmed: true,
          date,
          time: formatLocalTime(start, business.timezone as string),
          service: service.name,
          durationMinutes: service.durationMinutes,
        },
      };
    }
  } catch {
    return jsonError("Google Calendar could not be checked before booking. No appointment was created.");
  }

  const initialEvents = await listEvents(calendarAccess.accessToken, calendarAccess.calendarId, day.start, day.end).catch(() => null);
  if (!initialEvents) return jsonError("Google Calendar could not be checked before booking. No appointment was created.");
  if (hasOverlap(initialEvents, start, end, business.timezone as string)) {
    return jsonError("That time has just become unavailable. Please offer another time.");
  }

  const { data: reservation, error: reservationError } = await supabase.rpc(
    "reserve_business_calendar_booking",
    {
      p_business_id: business.id,
      p_owner_id: business.owner_id,
      p_idempotency_key: idempotencyKey,
      p_starts_at: start.toISOString(),
      p_ends_at: end.toISOString(),
      p_lease_seconds: 180,
    },
  );

  if (reservationError || !isRecord(reservation)) {
    return jsonError("The booking could not be reserved safely. No appointment was created.");
  }

  const reservationState = reservation["state"];
  if (reservationState === "already_booked") {
    // The Calendar lookup above did not find the deterministic event. A
    // confirmed database hold alone is not proof that the event still exists:
    // an owner may have deleted or moved it in Google Calendar. Fail closed
    // rather than telling the caller this time is booked without verification.
    return jsonError(
      "Febily has a booking record for this request, but the matching Google Calendar event could not be verified. Do not create another appointment; ask the business owner to review the calendar.",
    );
  }
  if (reservationState === "in_progress") {
    return {
      ok: true as const,
      message: "This appointment request is already being processed. Do not submit it again; check the result before speaking to the caller.",
    };
  }
  if (reservationState === "time_conflict") {
    return jsonError("That time conflicts with another Febily booking. Please offer another time.");
  }
  if (reservationState !== "claimed" || typeof reservation["bookingId"] !== "string") {
    return jsonError("The booking was not reserved. No appointment was created.");
  }

  const bookingId = reservation["bookingId"];

  // Persist the caller-confirmed contact details in the server-only booking
  // ledger before creating the external calendar event. Never create an event
  // when the customer contact record could not be saved.
  const { data: contactSaved, error: contactSaveError } = await supabase.rpc(
    "set_business_calendar_booking_contact",
    {
      p_business_id: business.id,
      p_booking_id: bookingId,
      p_customer_name: customerName,
      p_customer_phone_e164: customerPhone,
      p_customer_contact_consent: true,
    },
  );

  if (contactSaveError || contactSaved !== true) {
    await supabase.rpc("release_business_calendar_booking", {
      p_business_id: business.id,
      p_booking_id: bookingId,
    });
    return jsonError("Customer contact details could not be saved securely. No appointment was created.");
  }

  // Re-read Google Calendar after the database hold is secured. This narrows
  // the race with appointments created outside Febily.
  const latestEvents = await listEvents(calendarAccess.accessToken, calendarAccess.calendarId, day.start, day.end).catch(() => null);
  if (!latestEvents) {
    await supabase.rpc("release_business_calendar_booking", {
      p_business_id: business.id,
      p_booking_id: bookingId,
    });
    return jsonError("Google Calendar could not be rechecked. No appointment was created.");
  }
  if (hasOverlap(latestEvents, start, end, business.timezone as string)) {
    await supabase.rpc("release_business_calendar_booking", {
      p_business_id: business.id,
      p_booking_id: bookingId,
    });
    return jsonError("That time has just become unavailable. Please offer another time.");
  }

  const event = {
    // Google Calendar accepts caller-supplied base32hex event IDs. The
    // SHA-256 idempotency key is lowercase hexadecimal, so retries after a
    // lost POST response resolve to the same event instead of creating a
    // second appointment.
    id: idempotencyKey,
    summary: service.name + " appointment — " + customerName,
    description:
      "Appointment booked through the business's Febily receptionist.\n" +
      "Customer phone: " + customerPhone,
    start: { dateTime: start.toISOString(), timeZone: business.timezone },
    end: { dateTime: end.toISOString(), timeZone: business.timezone },
    extendedProperties: {
      private: {
        febilyBookingKey: idempotencyKey,
        febilyBusinessId: business.id,
        febilyBookingId: bookingId,
        customerName,
        customerPhoneE164: customerPhone,
      },
    },
  };

  let createdEvent: CalendarEvent;
  try {
    createdEvent = await googleCalendarRequest<CalendarEvent>(
      GOOGLE_EVENTS_BASE + encodeURIComponent(calendarAccess.calendarId) + "/events",
      calendarAccess.accessToken,
      { method: "POST", body: JSON.stringify(event) },
    );
  } catch (error) {
    const responseStatus = isRecord(error) ? Number(error["status"]) : 0;
    if (responseStatus !== 409) {
      // A definitive client rejection (for example invalid request, revoked
      // authorization, or missing calendar) means Google did not create this
      // event, so the hold can be released safely. A timeout, network failure,
      // rate limit, or 5xx response is ambiguous: Google may have committed the
      // event before the response was lost. Keep the hold so another booking
      // cannot take this slot while the deterministic event ID is reconciled.
      const definitiveRejection =
        responseStatus >= 400 &&
        responseStatus < 500 &&
        ![408, 425, 429].includes(responseStatus);

      if (definitiveRejection) {
        await supabase.rpc("release_business_calendar_booking", {
          p_business_id: business.id,
          p_booking_id: bookingId,
        });
        return jsonError("Google Calendar rejected the appointment request. No confirmation was issued.");
      }

      console.error("[vapi-calendar-tools] Calendar create outcome is ambiguous; keeping booking hold", {
        businessId: business.id,
        bookingId,
        responseStatus: responseStatus || null,
        error: error instanceof Error ? error.message : "Unknown error",
      });
      return jsonError(
        "Google Calendar may have accepted this appointment, but its response could not be verified. Keep this time reserved; do not submit a new booking. The owner must verify the calendar before retrying.",
      );
    }

    // A 409 for our deterministic event ID means a prior attempt may already
    // have created the appointment. Fetch that exact ID and verify its private
    // Febily markers before completing the same database hold.
    try {
      const existingEvent = await googleCalendarRequest<CalendarEvent>(
        GOOGLE_EVENTS_BASE +
          encodeURIComponent(calendarAccess.calendarId) +
          "/events/" +
          encodeURIComponent(idempotencyKey),
        calendarAccess.accessToken,
      );
      const privateProperties = existingEvent.extendedProperties?.private;
      const existingStart = existingEvent.start?.dateTime
        ? new Date(existingEvent.start.dateTime).getTime()
        : Number.NaN;
      const existingEnd = existingEvent.end?.dateTime
        ? new Date(existingEvent.end.dateTime).getTime()
        : Number.NaN;
      if (
        existingEvent.id !== idempotencyKey ||
        existingEvent.status !== "confirmed" ||
        existingStart !== start.getTime() ||
        existingEnd !== end.getTime() ||
        existingEvent.summary !== service.name + " appointment — " + customerName ||
        privateProperties?.["febilyBookingKey"] !== idempotencyKey ||
        privateProperties?.["febilyBusinessId"] !== business.id ||
        privateProperties?.["febilyBookingId"] !== bookingId ||
        privateProperties?.["customerName"] !== customerName ||
        privateProperties?.["customerPhoneE164"] !== customerPhone
      ) {
        return jsonError(
          "Google Calendar already has this event ID, but Febily could not verify that it belongs to this booking. Keep the slot reserved and ask the owner to review the calendar.",
        );
      }
      createdEvent = existingEvent;
    } catch {
      // Keep the creating hold until its lease expires. Releasing it here could
      // allow another booking while the first event's state remains uncertain.
      return jsonError(
        "Google Calendar may already have accepted this appointment. Febily could not verify it yet; do not create another booking until the owner checks the calendar.",
      );
    }
  }

  const createdProperties = createdEvent.extendedProperties?.private;
  const createdStart = createdEvent.start?.dateTime
    ? new Date(createdEvent.start.dateTime).getTime()
    : Number.NaN;
  const createdEnd = createdEvent.end?.dateTime
    ? new Date(createdEvent.end.dateTime).getTime()
    : Number.NaN;
  if (
    createdEvent.id !== idempotencyKey ||
    createdEvent.status !== "confirmed" ||
    createdStart !== start.getTime() ||
    createdEnd !== end.getTime() ||
    createdEvent.summary !== service.name + " appointment — " + customerName ||
    createdProperties?.["febilyBookingKey"] !== idempotencyKey ||
    createdProperties?.["febilyBusinessId"] !== business.id ||
    createdProperties?.["febilyBookingId"] !== bookingId ||
    createdProperties?.["customerName"] !== customerName ||
    createdProperties?.["customerPhoneE164"] !== customerPhone
  ) {
    // Keep the overlap hold if Google may have created the event but returned
    // an incomplete or inconsistent response. A retry can reconcile the
    // deterministic event ID; do not confirm an unverified external event.
    console.error("[vapi-calendar-tools] Calendar create response failed event verification", {
      businessId: business.id,
      bookingId,
      eventId: createdEvent.id ?? null,
      eventStatus: createdEvent.status ?? null,
    });
    return jsonError(
      "Google Calendar may have accepted the appointment, but Febily could not verify the exact event details. Keep this time reserved and ask the owner to review the calendar.",
    );
  }

  const { data: completed, error: completionError } = await supabase.rpc(
    "complete_business_calendar_booking",
    {
      p_business_id: business.id,
      p_owner_id: business.owner_id,
      p_booking_id: bookingId,
      p_google_event_id: createdEvent.id,
    },
  );

  if (completionError || completed !== true) {
    // Do not release the hold: the event may already exist. A retry with the
    // same toolCallId will discover the private extended property above.
    return jsonError("The calendar event may have been created but Febily could not finish its confirmation record. Do not promise a confirmed booking; the owner must verify the calendar.");
  }

  return {
    ok: true as const,
    message: "The appointment is confirmed in the business's Google Calendar for " +
      formatLocalTime(start, business.timezone as string) + " on " + date + ".",
    data: {
      confirmed: true,
      date,
      time: formatLocalTime(start, business.timezone as string),
      service: service.name,
      durationMinutes: service.durationMinutes,
    },
  };
}

export function vapiToolCallIdempotency(callId: unknown, toolCallId: unknown) {
  const call = safeString(callId, 200);
  const tool = safeString(toolCallId, 200);
  if (!call || !tool) return null;
  return createHash("sha256").update(call + ":" + tool).digest("hex");
}
