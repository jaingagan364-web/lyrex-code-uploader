import { STAGING_TEST_CALLBACK_PHONE } from "./staging-test-phone.ts";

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

  // Accept an explicit natural-language permission grant, not just a one-word
  // "yes". A caller may answer the purpose-limited question in a complete
  // sentence (for example, "Yes, I give permission to save this test number
  // for this test appointment."). Keep conditional or qualified grants closed.
  const explicitPermissionGrant =
    /^(?:(?:yes|yeah|yep|yup|sure)\s+)?(?:(?:i\s+(?:give|grant)\s+(?:you\s+)?permission|you\s+have\s+my\s+permission)\s+to\s+(?:save|store|keep)\b.{0,180}|i\s+consent\s+to\s+(?:saving|storing|keeping)\b.{0,180}|i\s+authorize\s+you\s+to\s+(?:save|store|keep)\b.{0,180})$/.test(normalized);
  if (
    explicitPermissionGrant &&
    !/\b(?:but|however|unless|except|only if|as long as|provided that)\b/.test(normalized)
  ) {
    return true;
  }

  // Require a complete, unambiguous affirmative reply. Do not accept a
  // positive prefix such as "okay" in hesitant or qualified answers like
  // "okay, I guess" or "yes, but don't save it".
  return /^(?:(?:yes|yeah|yep|yup|sure|absolutely|of course|okay|ok)(?:\s+(?:please|thanks|thank you|go ahead|do that|book it|save it|that's fine|that is fine|that's okay|that is okay|you may|you can))?|(?:that's fine|that is fine|that's okay|that is okay|go ahead|please do|i agree|you may|you can))$/.test(normalized);
}


/**
 * A booking-detail read-back asks whether the details are correct, so natural
 * replies such as "That's correct" are affirmative for that question. Keep
 * this broader wording separate from storage consent, which still requires an
 * unambiguous permission response such as "Yes".
 */
export function isClearBookingDetailConfirmation(text: string): boolean {
  const normalized = text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[.,!?;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (/\b(?:no|not|don't|do not|cannot|can't|rather not|without|instead)\b/.test(normalized)) {
    return false;
  }

  if (isClearAffirmativeConsent(text)) return true;

  return /^(?:(?:yes|yeah|yep|yup|sure)\s+)?(?:(?:that's|that is)\s+)?(?:correct|right|exactly)$/.test(normalized);
}

function explicitlyWithdrawsCallbackConsent(text: string): boolean {
  const normalized = text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[.,!?;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (isClearAffirmativeConsent(text)) return false;

  // A reply beginning with "no" is a refusal even when followed by a
  // clarification such as "No, that's correct." Once declined, do not
  // reinterpret the rest of that turn as affirmative consent.
  if (normalized === "no" || normalized.startsWith("no ")) return true;

  return (
    /^(?:no|no thanks|no thank you|stop|cancel|actually no|i changed my mind|i do not consent|i don't consent|don't save it|do not save it|please don't save it|please do not save it|withdraw my consent|revoke my consent)$/.test(normalized) ||
    /\b(?:don't save|do not save|don't store|do not store|don't keep|do not keep|i withdraw consent|i revoke consent|i changed my mind)\b/.test(normalized)
  );
}


/**
 * Cheap, fail-closed check used before availability or Calendar lookups.
 * The first reply to the first callback-storage permission question must be an
 * immediate affirmative, and no later user turn may withdraw or correct it.
 * Full booking-detail/read-back verification remains in
 * verifySpokenCallbackConsent.
 */
export function hasConfirmedCallbackStorageConsent(
  artifact: unknown,
  stagingTestMode = false,
): boolean {
  const turns = conversationTurnsFromArtifact(artifact);
  const consentQuestionIndex = turns.findIndex(
    (turn) =>
      turn.role === "assistant" &&
      isCallbackConsentQuestion(turn.text, stagingTestMode),
  );
  if (consentQuestionIndex < 0) return false;

  const firstConsentReply = turns[consentQuestionIndex + 1];
  if (
    firstConsentReply?.role !== "user" ||
    !isClearAffirmativeConsent(firstConsentReply.text)
  ) {
    return false;
  }

  return !turns
    .slice(consentQuestionIndex + 2)
    .filter((turn) => turn.role === "user")
    .some(
      (turn) =>
        explicitlyWithdrawsCallbackConsent(turn.text) ||
        explicitlyCorrectsCallbackNumber(turn.text),
    );
}

function explicitlyCorrectsCallbackNumber(text: string): boolean {
  const normalized = text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[.,!?;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return (
    /\b(?:number|phone)\b.{0,40}\b(?:wrong|incorrect|not correct|not right|a mistake)\b/.test(normalized) ||
    /\b(?:wrong|incorrect)\s+(?:callback\s+)?(?:number|phone)\b/.test(normalized)
  );
}

function containsExpectedCallbackDigits(text: string, expectedPhoneDigits: string): boolean {
  const phonePattern = expectedPhoneDigits.split("").join("[\\s().-]*");
  return new RegExp(
    "(?<!\\d)(?:\\+?1[\\s().-]*)?" + phonePattern + "(?!\\d)",
  ).test(text);
}

function assistantInterleavingsStayOnBookingDetails(
  turns: ConversationTurn[],
  readBackIndex: number,
  firstUserIndex: number,
  details: SpokenBookingDetails,
  expectedPhoneDigits: string,
): boolean {
  const timeWithoutZeroMinutes = details.time.replace(/:00(?=\s)/, "");
  return turns.slice(readBackIndex + 1, firstUserIndex).every((turn) => {
    if (turn.role !== "assistant") return true;
    const text = turn.text;
    const neutralFiller = /^(?:one moment|hold on|just a second|give me a moment)[.!…]*$/i.test(text.trim());
    if (neutralFiller) return true;

    return (
      spokenServiceNamePhrases(details.serviceName).some((phrase) => containsSpokenPhrase(text, phrase)) ||
      expectedDatePhrases(details.date).some((phrase) => containsSpokenPhrase(text, phrase)) ||
      containsSpokenPhrase(text, details.time) ||
      containsSpokenPhrase(text, timeWithoutZeroMinutes) ||
      containsSpokenPhrase(text, details.customerName) ||
      containsExpectedCallbackDigits(text, expectedPhoneDigits)
    );
  });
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

function spokenServiceNamePhrases(serviceName: string): string[] {
  const fullName = serviceName.trim();
  // Business service labels commonly include price and duration metadata,
  // while a natural spoken recap may use the unique service name only.
  // The calendar tool still receives and resolves the exact configured name.
  const conciseName = fullName
    .replace(/\s*[-–—]\s*\$\s*\d+(?:\.\d{1,2})?(?:\s*[-–—]\s*\d+\s*(?:minutes?|mins?|hours?|hrs?))?\s*$/i, "")
    .trim();
  return [...new Set([fullName, conciseName].filter(Boolean))];
}

function bookingDetailsWereReadBack(text: string, details: SpokenBookingDetails) {
  const timeWithoutZeroMinutes = details.time.replace(/:00(?=\s)/, "");
  return (
    spokenServiceNamePhrases(details.serviceName).some((phrase) => containsSpokenPhrase(text, phrase)) &&
    expectedDatePhrases(details.date).some((phrase) => containsSpokenPhrase(text, phrase)) &&
    (
      containsSpokenPhrase(text, details.time) ||
      containsSpokenPhrase(text, timeWithoutZeroMinutes)
    ) &&
    containsSpokenPhrase(text, details.customerName)
  );
}

function verifyStagingSpokenCallbackConsent(
  turns: ConversationTurn[],
  customerPhoneE164: string,
  bookingDetails: SpokenBookingDetails,
): { ok: true } | { ok: false; message: string } {
  if (
    customerPhoneE164.replace(/\D/g, "") !==
    STAGING_TEST_CALLBACK_PHONE.replace(/\D/g, "")
  ) {
    return {
      ok: false,
      message: "The Staging callback number did not match Febily's fixed non-routable test fixture. Do not book.",
    };
  }

  // Staging uses a server-assigned fictional number, not a caller-provided
  // phone number. The assistant should identify it as the fixed test fixture
  // without reciting digits; the server already knows the exact number.
  // Still accept a digit read-back only when it matches the exact fixture.
  let readBackIndex = -1;
  let readBackText = "";
  for (let index = 0; index < turns.length; index += 1) {
    if (turns[index].role !== "assistant") continue;

    let candidateText = turns[index].text;
    if (
      bookingDetailsWereReadBack(candidateText, bookingDetails) &&
      /\b(?:correct|right|accurate|confirm|did\s+i\s+get|does\s+that\s+sound)\b/i.test(candidateText)
    ) {
      readBackIndex = index;
      readBackText = candidateText;
      break;
    }

    for (
      let fragmentIndex = index + 1;
      fragmentIndex < turns.length && turns[fragmentIndex].role === "assistant";
      fragmentIndex += 1
    ) {
      candidateText += " " + turns[fragmentIndex].text;
      if (
        bookingDetailsWereReadBack(candidateText, bookingDetails) &&
        /\b(?:correct|right|accurate|confirm|did\s+i\s+get|does\s+that\s+sound)\b/i.test(candidateText)
      ) {
        readBackIndex = fragmentIndex;
        readBackText = candidateText;
        break;
      }
    }

    if (readBackIndex >= 0) break;
  }

  if (readBackIndex < 0) {
    return {
      ok: false,
      message: "The exact Staging service, date, time, and test customer were not read back and confirmed. Do not book.",
    };
  }

  const phoneLikeSequence = /(?:\+?1[\s().-]*)?\b\d{3}[\s().-]*\d{3}[\s().-]*\d{4}\b/.test(readBackText);
  if (phoneLikeSequence && !isCallbackReadBackQuestion(readBackText, "2025550143")) {
    return {
      ok: false,
      message: "The spoken Staging test number did not match the fixed non-routable fixture. Do not book.",
    };
  }

  const numberConfirmation = turns[readBackIndex + 1];
  if (
    numberConfirmation?.role !== "user" ||
    !isClearBookingDetailConfirmation(numberConfirmation.text)
  ) {
    return {
      ok: false,
      message: "The caller did not clearly confirm the Staging booking details. Do not book.",
    };
  }

  const consentQuestionIndex = readBackIndex + 2;
  const consentQuestion = turns[consentQuestionIndex];
  if (
    consentQuestion?.role !== "assistant" ||
    !isCallbackConsentQuestion(consentQuestion.text, true)
  ) {
    return {
      ok: false,
      message: "Ask separately: 'May I save this test number only on the staging appointment record for verification?' Wait for a clear yes.",
    };
  }

  const consentReply = turns[consentQuestionIndex + 1];
  if (
    consentReply?.role !== "user" ||
    !isClearAffirmativeConsent(consentReply.text)
  ) {
    return {
      ok: false,
      message: "The caller did not clearly grant permission to save the Staging test number. Do not book.",
    };
  }

  const laterRetraction = turns
    .slice(consentQuestionIndex + 2)
    .filter((turn) => turn.role === "user")
    .some((turn) =>
      explicitlyWithdrawsCallbackConsent(turn.text) ||
      explicitlyCorrectsCallbackNumber(turn.text)
    );
  if (laterRetraction) {
    return {
      ok: false,
      message: "The caller later withdrew Staging test-number permission or corrected the number. Do not book.",
    };
  }

  const assistantReopenedConfirmation = turns
    .slice(consentQuestionIndex + 2)
    .some((turn) => turn.role === "assistant" && /\?/.test(turn.text));
  if (assistantReopenedConfirmation) {
    return {
      ok: false,
      message: "The assistant asked another question after the caller granted Staging permission. Do not book from this conversation.",
    };
  }

  return { ok: true };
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

  const expectedPhoneDigits = customerPhoneE164.replace(/\D/g, "").slice(-10);

  if (stagingTestMode) {
    return verifyStagingSpokenCallbackConsent(turns, customerPhoneE164, bookingDetails);
  }

  // Use the first complete-number read-back in this call, not the most recent
  // one. A later assistant recap must not erase a caller's earlier refusal and
  // turn "No" into consent after the model restarts the booking sequence.
  let readBackIndex = -1;
  let readBackText = "";
  for (let index = 0; index < turns.length; index += 1) {
    if (turns[index].role !== "assistant") continue;

    let candidateText = turns[index].text;
    if (isCallbackReadBackQuestion(candidateText, expectedPhoneDigits)) {
      readBackIndex = index;
      readBackText = candidateText;
      break;
    }

    // Vapi may split one uninterrupted spoken read-back across adjacent
    // assistant message fragments. Join only until the first complete
    // number-and-confirmation question is found. Later assistant turns remain
    // separate so unrelated interleavings still fail closed.
    for (
      let fragmentIndex = index + 1;
      fragmentIndex < turns.length && turns[fragmentIndex].role === "assistant";
      fragmentIndex += 1
    ) {
      candidateText += " " + turns[fragmentIndex].text;
      if (isCallbackReadBackQuestion(candidateText, expectedPhoneDigits)) {
        readBackIndex = fragmentIndex;
        readBackText = candidateText;
        break;
      }
    }

    if (readBackIndex >= 0) break;
  }

  if (readBackIndex < 0) {
    return {
      ok: false,
      message: "The complete callback number was not read back and explicitly checked with the caller. Read the exact booking details and full callback number together, then ask whether they are correct. Do not book yet.",
    };
  }

  // The first qualifying permission question after the read-back owns the
  // consent sequence. A repeated question later in the call cannot reset it.
  let consentQuestionIndex = -1;
  for (let index = readBackIndex + 1; index < turns.length; index += 1) {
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

  if (consentQuestionIndex - readBackIndex > 8) {
    return {
      ok: false,
      message: "The complete callback number was not read back and explicitly checked with the caller before permission was requested. Read the number back in natural US grouping, ask whether it is correct, wait for the caller's clear yes, then ask separately for permission to save it. Do not book yet.",
    };
  }

  if (!bookingDetailsWereReadBack(readBackText, bookingDetails)) {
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
  const firstNumberConfirmation = numberReplies[0];
  const firstNumberConfirmationIndex = turns.findIndex(
    (turn, index) =>
      index > readBackIndex &&
      index < consentQuestionIndex &&
      turn.role === "user",
  );
  const assistantAskedAnotherQuestion = turns
    .slice(readBackIndex + 1, firstNumberConfirmationIndex)
    .some((turn) => turn.role === "assistant" && /\?/.test(turn.text));
  const interleavingsStayOnTopic = firstNumberConfirmationIndex >= 0 &&
    !assistantAskedAnotherQuestion &&
    assistantInterleavingsStayOnBookingDetails(
      turns,
      readBackIndex,
      firstNumberConfirmationIndex,
      bookingDetails,
      expectedPhoneDigits,
    );
  const laterNumberRetraction = numberReplies
    .slice(1)
    .some((turn) =>
      explicitlyWithdrawsCallbackConsent(turn.text) ||
      explicitlyCorrectsCallbackNumber(turn.text)
    );

  // The caller may answer after the assistant briefly repeats the same
  // booking details, but unrelated assistant turns or a new question break
  // the confirmation sequence. Actual later corrections still fail closed.
  if (
    !firstNumberConfirmation ||
    !isClearBookingDetailConfirmation(firstNumberConfirmation.text) ||
    !interleavingsStayOnTopic ||
    laterNumberRetraction
  ) {
    return {
      ok: false,
      message: "The caller has not clearly confirmed the callback-number read-back. Ask whether the full number is correct and wait for a clear yes before asking permission to save it.",
    };
  }

  // The first reply after the permission question must be a clear yes.
  // Later remarks are allowed unless they explicitly revoke permission or correct the number.ffirmative as well so an
  // explicit later retraction fails closed.
  const consentReplies = turns
    .slice(consentQuestionIndex + 1)
    .filter((turn) => turn.role === "user");
  const firstConsentConfirmation = turns[consentQuestionIndex + 1];
  const laterConsentRetraction = consentReplies
    .slice(1)
    .some((turn) =>
      explicitlyWithdrawsCallbackConsent(turn.text) ||
      explicitlyCorrectsCallbackNumber(turn.text)
    );

  // The first reply must explicitly grant permission. Later non-retraction
  // remarks (for example, "You already said that" or "Now book") do not erase
  // consent; an explicit later refusal still fails closed.
  if (
    firstConsentConfirmation?.role !== "user" ||
    !isClearAffirmativeConsent(firstConsentConfirmation.text) ||
    laterConsentRetraction
  ) {
    return {
      ok: false,
      message: stagingTestMode
        ? "The live conversation does not show a clear affirmative reply after the staging test-number question. Do not create the staging appointment until the caller clearly agrees."
        : "The live conversation does not show a clear affirmative reply after the callback-number permission question. Do not book or save the number. Wait for the caller to clearly agree.",
    };
  }

  // Once consent is granted, the next assistant action should be the booking
  // tool call. A new question/re-read-back can confuse the caller and create a
  // second yes/no sequence; never allow the model to reopen the transaction.
  const assistantReopenedConfirmation = turns
    .slice(consentQuestionIndex + 2)
    .some((turn) => turn.role === "assistant" && /\?/.test(turn.text));
  if (assistantReopenedConfirmation) {
    return {
      ok: false,
      message: "The assistant asked another question after the caller granted permission. Do not reopen confirmation or book from this conversation; end this booking attempt.",
    };
  }

  return { ok: true };
}
