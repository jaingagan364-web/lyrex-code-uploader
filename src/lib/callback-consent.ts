export function isCallbackConsentQuestion(text: string, stagingTestMode = false): boolean {
  // Require the purpose-limited standalone question the assistant is
  // instructed to ask. Merely mentioning "save", "phone", and "appointment"
  // somewhere in a longer sentence could otherwise accept combined questions
  // or consent that also covers marketing/unrelated contact.
  const normalized = text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();

  if (stagingTestMode) {
    return /^(?:may|can|could)\s+(?:i|we)\s+save\s+(?:this\s+)?test\s+number\s+only\s+on\s+the\s+staging\s+appointment\s+record\s+for\s+verification[?.!]*$/.test(normalized);
  }

  return /^(?:may|can|could)\s+(?:i|we)\s+(?:save|store|keep)\s+(?:(?:this|the)\s+)?(?:(?:callback|phone)\s+)?number\s+only\s+for\s+appointment(?:[- ]related)?\s+contact[?.!]*$/.test(normalized);
}

export function isCallbackReadBackQuestion(
  text: string,
  expectedPhoneDigits: string,
): boolean {
  // The booking recap also contains numeric date/time details, so match the
  // exact callback number as a contiguous digit sequence with common grouping.
  const phonePattern = expectedPhoneDigits.split("").join("[\\s().-]*");
  const includesNumber = new RegExp(
    "(?<!\\d)(?:\\+?1[\\s().-]*)?" + phonePattern + "(?!\\d)",
  ).test(text);
  const includesExtension = new RegExp(
    phonePattern + "\\s*(?:ext\\.?|x)\\s*\\d",
    "i",
  ).test(text);
  const asksForConfirmation =
    /\b(?:correct|right|accurate|confirm|did\s+i\s+get|does\s+that\s+sound)\b/i.test(text);
  return includesNumber && !includesExtension && asksForConfirmation;
}

export function isClearAffirmativeConsent(text: string): boolean {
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

type ConversationTurn = {
  role: "assistant" | "user";
  text: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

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
    const text = typeof rawText === "string" ? rawText.trim() : "";

    return role && text.length > 0 && text.length <= 4000
      ? [{ role, text }]
      : [];
  });
}

export type SpokenBookingDetails = {
  serviceName: string;
  date: string;
  time: string;
  customerName: string;
};

function normalizeSpokenPhrase(value: string) {
  return value
    .toLocaleLowerCase("en-US")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’]/g, "'")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function containsSpokenPhrase(text: string, phrase: string) {
  const normalizedText = " " + normalizeSpokenPhrase(text) + " ";
  const normalizedPhrase = normalizeSpokenPhrase(phrase);
  return Boolean(normalizedPhrase && normalizedText.includes(" " + normalizedPhrase + " "));
}

function expectedDatePhrases(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const parsed = new Date(date + "T12:00:00.000Z");
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return [];
  const year = parsed.getUTCFullYear();
  const month = parsed.getUTCMonth() + 1;
  const day = parsed.getUTCDate();
  const monthName = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(parsed);
  const monthAbbreviation = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(parsed);
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(parsed);
  const weekdayAbbreviation = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(parsed);
  const monthDay = monthName + " " + day;
  const abbreviatedMonthDay = monthAbbreviation + " " + day;
  return [
    weekday + ", " + monthDay,
    weekdayAbbreviation + ", " + abbreviatedMonthDay,
    monthDay,
    abbreviatedMonthDay,
    monthDay + ", " + year,
    abbreviatedMonthDay + ", " + year,
    month + "/" + day + "/" + year,
    year + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0"),
  ];
}

function bookingDetailsWereReadBack(text: string, details: SpokenBookingDetails) {
  const timeWithoutZeroMinutes = details.time.replace(/:00(?=\s)/, "");
  return (
    containsSpokenPhrase(text, details.serviceName) &&
    expectedDatePhrases(details.date).some((phrase) => containsSpokenPhrase(text, phrase)) &&
    (
      containsSpokenPhrase(text, details.time) ||
      containsSpokenPhrase(text, timeWithoutZeroMinutes)
    ) &&
    containsSpokenPhrase(text, details.customerName)
  );
}

export function verifySpokenCallbackConsent(
  artifact: unknown,
  customerPhoneE164: string,
  bookingDetails: SpokenBookingDetails,
  stagingTestMode = false,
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
    if (turn.role === "assistant" && isCallbackConsentQuestion(turn.text, stagingTestMode)) {
      consentQuestionIndex = index;
      break;
    }
  }

  if (consentQuestionIndex < 0) {
    return {
      ok: false,
      message: stagingTestMode
        ? "Before booking this staging test, ask separately: 'May I save this test number only on the staging appointment record for verification?' Wait for the caller's clear yes."
        : "Before booking, ask separately: 'May I save this number only for appointment-related contact?' Wait for the caller's clear yes. Do not combine this permission question with the booking recap.",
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

  if (!bookingDetailsWereReadBack(turns[readBackIndex].text, bookingDetails)) {
    return {
      ok: false,
      message: "The exact service, date, time, and customer name were not all read back with the callback number. Recap those exact booking details and ask the caller to confirm before proceeding.",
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
      message: stagingTestMode
        ? "The live conversation does not show a clear affirmative reply after the staging test-number question. Do not create the staging appointment until the caller clearly agrees."
        : "The live conversation does not show a clear affirmative reply after the callback-number permission question. Do not book or save the number. Wait for the caller to clearly agree.",
    };
  }

  return { ok: true };
}
