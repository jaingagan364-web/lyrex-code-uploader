export type JsonRecord = Record<string, unknown>;

export type CalendarEvent = {
  id?: string;
  summary?: string;
  status?: string;
  transparency?: string;
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  extendedProperties?: { private?: Record<string, string> };
};

export type ServiceInfo = {
  name: string;
  durationMinutes: number;
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeString(value: unknown, maxLength = 200): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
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
export function resolveLocalDateTime(date: string, time: string, timeZone: string) {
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

export function parseClock(value: string): number | null {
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

export function parseHoursRange(value: unknown): { open: number; close: number } | null {
  if (typeof value !== "string") return null;
  if (/^\s*(closed|off|none)\s*$/i.test(value)) return null;
  const match = value.match(
    /(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:[-‐‑‒–—―−]|to|until)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i,
  );
  if (!match) return null;
  const open = parseClock(match[1]);
  const close = parseClock(match[2]);
  if (open === null || close === null || close <= open) return null;
  return { open, close };
}

export function openingHoursForDate(openingHours: unknown, date: string) {
  if (!isRecord(openingHours)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsedDate = new Date(date + "T12:00:00Z");
  if (!Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) return null;
  const dayName = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "long",
  }).format(parsedDate);
  const weekdayNames = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
  ];
  const currentDay = weekdayNames.indexOf(dayName.toLowerCase());
  const weekdayIndex = (value: string) => {
    const normalized = value.toLowerCase();
    const fullName = weekdayNames.indexOf(normalized);
    if (fullName >= 0) return fullName;
    return weekdayNames.findIndex((name) => name.slice(0, 3) === normalized);
  };

  // Prefer an explicit per-day entry. If the saved setup form uses a common
  // weekday range such as "Monday–Friday", resolve that range inclusively.
  const keys = Object.keys(openingHours);
  const key = keys.find((item) => item.trim().toLowerCase() === dayName.toLowerCase())
    ?? keys.find((item) => {
      const match = item.trim().toLowerCase().replace(/\s+/g, "")
        .match(/^([a-z]+)[-‐‑‒–—―−]([a-z]+)$/);
      if (!match || currentDay < 0) return false;
      const startDay = weekdayIndex(match[1]);
      const endDay = weekdayIndex(match[2]);
      if (startDay < 0 || endDay < 0) return false;
      return startDay <= endDay
        ? currentDay >= startDay && currentDay <= endDay
        : currentDay >= startDay || currentDay <= endDay;
    });
  if (!key) return null;
  return parseHoursRange(openingHours[key]);
}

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

/**
 * Read the final duration, then remove only a trailing price segment.
 * Do not split on every hyphen: legitimate service names such as
 * "Wash & Blow-Dry" and "Men's Cut - Long Hair" may contain hyphens.
 */
export function serviceFromText(value: string): ServiceInfo | null {
  const text = value.trim();
  const durationMatch = text.match(/(?:^|\s)(\d{1,3})\s*(?:min|mins|minutes)\s*$/i);
  if (!durationMatch || durationMatch.index === undefined) return null;

  const durationMinutes = Number(durationMatch[1]);
  if (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 480) {
    return null;
  }

  let name = text
    .slice(0, durationMatch.index)
    .trim()
    .replace(/[\s\-‐‑‒–—―|]+$/u, "");

  // A price is optional. When present, strip only the final separator and
  // numeric/currency amount, preserving punctuation inside the service name.
  name = name.replace(
    /\s*[-‐‑‒–—―|]\s*(?:[$₹€£]\s*)?\d+(?:[.,]\d{1,2})?(?:\s*(?:USD|INR|EUR|GBP|dollars?|rupees?))?$/i,
    "",
  ).trim();

  if (!name || name.length > 100) return null;
  return { name, durationMinutes };
}

export type ServiceResolution =
  | { service: ServiceInfo; ambiguous: [] }
  | { service: null; ambiguous: ServiceInfo[] };

function normalizeServiceMatch(value: string) {
  return value
    .trim()
    .replace(/^[\s"'“”‘’]+|[\s"'“”‘’]+$/gu, "")
    .replace(/[.,!?;:]+$/u, "")
    .replace(/\s+/gu, " ")
    .toLocaleLowerCase("en-US");
}

function containsWholePhrase(text: string, phrase: string) {
  return (" " + text + " ").includes(" " + phrase + " ");
}

/**
 * Resolve a service conservatively. Exact names are preferred; a caller's
 * shorter or longer spoken form is accepted only when it identifies exactly
 * one configured service. Multiple possible matches must be clarified.
 */
export function resolveService(services: unknown, requestedName: string): ServiceResolution {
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

  // Vapi may return the full visible service line (name + price + duration),
  // while saved entries are parsed to their canonical service name. Normalize
  // both sides identically, and reject a spoken duration that conflicts with
  // the duration saved by the business.
  const requestedDetails = serviceFromText(requestedName);
  const requested = normalizeServiceMatch(requestedDetails?.name ?? requestedName);
  if (!requested) return { service: null, ambiguous: [] };
  const durationMatches = (item: ServiceInfo) =>
    !requestedDetails || item.durationMinutes === requestedDetails.durationMinutes;

  const exact = found.filter((item) => normalizeServiceMatch(item.name) === requested);
  if (exact.length === 1) {
    return durationMatches(exact[0])
      ? { service: exact[0], ambiguous: [] }
      : { service: null, ambiguous: [] };
  }
  if (exact.length > 1) return { service: null, ambiguous: exact };

  const partial = found.filter((item) => {
    const configured = normalizeServiceMatch(item.name);
    if (!configured) return false;
    return containsWholePhrase(configured, requested) || containsWholePhrase(requested, configured);
  });

  if (partial.length === 1) {
    return durationMatches(partial[0])
      ? { service: partial[0], ambiguous: [] }
      : { service: null, ambiguous: [] };
  }
  return { service: null, ambiguous: partial };
}

/** Backwards-compatible exact-or-unique service lookup for existing callers. */
export function findService(services: unknown, requestedName: string): ServiceInfo | null {
  return resolveService(services, requestedName).service;
}

function localDateAtOffset(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + days, 12, 0, 0));
  return value.toISOString().slice(0, 10);
}

/**
 * Return the current calendar date in a business's IANA timezone.
 * The caller may pass a fixed instant in tests to avoid clock-dependent cases.
 */
export function businessLocalDate(instant: Date, timeZone: string) {
  if (!Number.isFinite(instant.getTime())) throw new Error("A valid instant is required.");
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const values: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") values[part.type] = part.value;
  }
  if (!values.year || !values.month || !values.day) {
    throw new Error("Could not resolve the business-local date.");
  }
  return `${values.year.padStart(4, "0")}-${values.month}-${values.day}`;
}

export function isPastBusinessLocalDate(date: string, timeZone: string, now = new Date()) {
  return date < businessLocalDate(now, timeZone);
}

/** Maximum appointment lead time shared by availability, slot listing, and booking. */
export const MAX_BOOKING_DAYS_AHEAD = 120;

export function isWithinBookingHorizon(instant: Date, now = new Date()) {
  const instantTime = instant.getTime();
  const nowTime = now.getTime();
  return (
    Number.isFinite(instantTime) &&
    Number.isFinite(nowTime) &&
    instantTime > nowTime &&
    instantTime <= nowTime + MAX_BOOKING_DAYS_AHEAD * 24 * 60 * 60_000
  );
}

export function dayBounds(date: string, timeZone: string) {
  const nextDate = localDateAtOffset(date, 1);
  const start = resolveLocalDateTime(date, "00:00", timeZone);
  const end = resolveLocalDateTime(nextDate, "00:00", timeZone);
  if (!start.instant || !end.instant) throw new Error("Could not resolve this business-local date.");
  return { start: start.instant, end: end.instant };
}

export function formatLocalTime(instant: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(instant);
}

/** Format one complete slot list for both model-readable text and structured data. */
export function formatAvailableSlotLabels(labels: string[]) {
  const slots = [...labels];
  return {
    message: slots.length === 0
      ? "No available appointment times were found for that date and service."
      : "Available times: " + slots.join(", ") + ".",
    slots,
  };
}

export function slotFitsOpeningHours(
  date: string,
  time: string,
  durationMinutes: number,
  timeZone: string,
  openingHours: unknown,
) {
  const hours = openingHoursForDate(openingHours, date);
  if (!hours) return false;
  const minute = parseClock(time);
  if (minute === null) return false;
  return minute >= hours.open && minute + durationMinutes <= hours.close;
}
