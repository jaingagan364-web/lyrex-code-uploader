export type BusinessLocalClock = {
  date: string;
  dateTime: string;
};

/**
 * Produce an authoritative business-local date/time from a server timestamp.
 * This avoids asking a voice model to infer the current year or timezone from
 * a spoken month/day. Intl applies the IANA timezone and daylight-saving rules.
 */
export function formatBusinessLocalClock(
  now: Date,
  timeZone: string,
): BusinessLocalClock {
  if (!Number.isFinite(now.getTime())) {
    throw new Error("A valid server timestamp is required.");
  }

  const normalizedTimeZone = timeZone.trim();
  if (!normalizedTimeZone) {
    throw new Error("The business timezone is not configured.");
  }

  const dateParts = new Intl.DateTimeFormat("en-US", {
    timeZone: normalizedTimeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const dateValues = Object.fromEntries(
    dateParts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  const year = dateValues["year"];
  const month = dateValues["month"];
  const day = dateValues["day"];

  if (
    typeof year !== "string" ||
    typeof month !== "string" ||
    typeof day !== "string"
  ) {
    throw new Error("The business-local calendar date could not be determined.");
  }

  const date = `${year}-${month}-${day}`;
  const dateLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: normalizedTimeZone,
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(now);
  const timeLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: normalizedTimeZone,
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h12",
  }).format(now);

  return {
    date,
    dateTime: `${dateLabel}, ${timeLabel}`,
  };
}
