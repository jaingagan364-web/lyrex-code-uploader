export function isCallbackConsentQuestion(text: string, stagingTestMode = false): boolean {
  const normalized = text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();

  // Classify the intent, not a memorized sentence. The question must be about
  // permission to save or use a phone number for this booking/appointment.
  const asksPermission =
    /\?/.test(normalized) ||
    /\b(?:may|can|could|would|is it okay if|would it be okay if|would you mind if|do you mind if|do i have your permission to|can i get your permission to)\b/.test(normalized);
  const mentionsNumber =
    /\b(?:callback|phone|telephone|contact|mobile)\s+number\b/.test(normalized) ||
    /\b(?:this|your|the)\s+(?:(?:callback|phone|test|contact|mobile)\s+){0,2}number\b/.test(normalized) ||
    /\btest\s+number\b/.test(normalized) ||
    /\b(?:this|your|the)\s+phone\b/.test(normalized);
  const asksToStoreOrUse =
    /\b(?:save|saved|saving|store|stored|storing|keep|kept|keeping|retain|retained|retaining|record|recorded|recording|note|noted|noting|write down|use|used|using|put)\b/.test(normalized);
  const hasBroadPurpose =
    /\b(?:marketing|promotions?|advertising|newsletter|sales|offers|future contact|other purposes?)\b/.test(normalized);
  const addsAnotherQuestion =
    /,\s*and\s+(?:what|when|where|which|who|how|can you|could you|would you|may i|do you)\b/.test(normalized);

  if (
    !asksPermission ||
    !mentionsNumber ||
    !asksToStoreOrUse ||
    hasBroadPurpose ||
    addsAnotherQuestion
  ) {
    return false;
  }

  if (stagingTestMode) {
    return /\btest\s+number\b/.test(normalized) &&
      /\b(?:staging|test appointment|test record|verification)\b/.test(normalized);
  }

  if (/\b(?:staging|test number|test appointment|test record|verification)\b/.test(normalized)) {
    return false;
  }

  return /\b(?:appointment|booking|book|reservation|visit)\b/.test(normalized) ||
    /\bcontact\s+you\b.{0,50}\b(?:about|for)\b.{0,25}\b(?:appointment|booking|visit)\b/.test(normalized);
}

export function isCallbackReadBackQuestion(
  text: string,
  expectedPhoneDigits: string,
): boolean {
  const phonePattern = expectedPhoneDigits.split("").join("[\\s().-]*");
  const includesNumber = new RegExp(
    "(?<!\\d)(?:\\+?1[\\s().-]*)?" + phonePattern + "(?!\\d)",
  ).test(text);
  const includesExtension = new RegExp(
    phonePattern + "\\s*(?:ext\\.?|x)\\s*\\d",
    "i",
  ).test(text);
  const asksForConfirmation =
    /\?|\b(?:correct|right|accurate|okay|ok|good|match|matches|confirm|check|sound|look|did\s+i\s+get|have\s+i\s+got|is\s+that|are\s+those)\b/i.test(text);
  return includesNumber && !includesExtension && asksForConfirmation;
}

export function isClearAffirmativeConsent(text: string): boolean {
  const normalized = text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[.,!?;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) return false;

  // Common spoken affirmative idioms are intentional exceptions to the
  // generic negative-word check ("no problem", "I don't mind").
  if (/^(?:(?:yes|yeah|yep|yup|sure)\s+)?(?:no problem|no worries)(?:\s+(?:at all|thanks|thank you))?$/.test(normalized)) {
    return true;
  }
  if (/^(?:i\s+)?don't mind(?:\s+(?:at all|if you do|you doing that|you saving it|you storing it|you keeping it))?$/.test(normalized) ||
      /^i\s+don't mind\s+(?:if you|you)\s+(?:save|store|keep|record|retain)\b.{0,120}$/.test(normalized)) {
    return true;
  }
  if (/^(?:i'm|i am)\s+(?:okay|fine|comfortable)\s+with you\s+(?:saving|storing|keeping|recording|retaining)\b.{0,150}$/.test(normalized)) {
    return true;
  }
  if (/^(?:i\s+)?(?:have )?no problem with (?:that|it)$/.test(normalized)) {
    return true;
  }

  // Refusals, hesitation, and conditions always win over an affirmative prefix.
  if (/\b(?:no|not|don't|do not|cannot|can't|won't|wouldn't|rather not|not comfortable|not okay|not fine|maybe|perhaps|possibly|i guess|i suppose|not sure|depends|unless|except|only if|as long as|provided that|but|however)\b/.test(normalized)) {
    return false;
  }

  const explicitPermissionGrant =
    /^(?:(?:yes|yeah|yep|yup|sure|absolutely|definitely|of course)[, ]+)?(?:(?:i\s+(?:give|grant)\s+(?:you\s+)?permission|you\s+have\s+my\s+permission)\s+to\s+(?:save|store|keep|record|retain|note)\b.{0,180}|i\s+consent\s+to\s+(?:saving|storing|keeping|recording|retaining)\b.{0,180}|i\s+authorize\s+you\s+to\s+(?:save|store|keep|record|retain)\b.{0,180}|i(?:'m| am)\s+happy\s+for\s+you\s+to\s+(?:save|store|keep|record|retain)\b.{0,180}|(?:you\s+can|you\s+may|please|go ahead and|feel free to)\s+(?:save|store|keep|record|retain|note|use)\b.{0,180})$/.test(normalized);
  if (explicitPermissionGrant) return true;

  const affirmativePhrases =
    /^(?:(?:yes|yeah|yep|yup|sure|absolutely|definitely|certainly|of course|okay|ok|all right|alright|you bet|sure thing|no problem|no worries|perfect|great|fine|correct|right|exactly|agreed)(?:\s+(?:please|thanks|thank you|go ahead|do that|book it|save it|that's fine|that is fine|that's okay|that is okay|that's alright|that is alright|that works|sounds good|looks good|keep it with the booking|you may|you can|by me|with me))?|(?:that's|that is|it's|it is)\s+(?:fine|okay|ok|all right|alright|good|perfect)(?:\s+(?:with me|by me|to me))?|(?:sounds good(?: to me)?|looks good(?: to me)?|that works(?: for me)?|works for me|everything looks right|everything is right|fine by me|good by me|go ahead|please do|i agree|you may|you can|feel free|i am okay with that|i'm okay with that|i am comfortable with that|i'm comfortable with that|i am fine with that|i'm fine with that))$/.test(normalized);
  return affirmativePhrases;
}


export function isClearBookingDetailConfirmation(text: string): boolean {
  const normalized = text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[.,!?;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (/^(?:no|not|don't|do not|cannot|can't|rather not|instead)\b/.test(normalized)) {
    return false;
  }
  if (isClearAffirmativeConsent(text)) return true;

  return /^(?:(?:yes|yeah|yep|yup|sure)\s+)?(?:(?:that's|that is)\s+)?(?:correct|right|exactly|the one)$/.test(normalized) ||
    /^(?:that matches|you got it|you've got it|you got that right|that's the one|all correct|everything is correct|everything looks good|everything looks right|everything is right|all good|looks good to me|sounds good to me)$/.test(normalized);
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
  const question = findAssistantIntent(
    turns,
    0,
    (text) => isCallbackConsentQuestion(text, stagingTestMode),
  );
  if (!question) return false;

  const firstConsentReply = turns[question.endIndex + 1];
  if (
    firstConsentReply?.role !== "user" ||
    !isClearAffirmativeConsent(firstConsentReply.text)
  ) {
    return false;
  }

  return !turns
    .slice(question.endIndex + 2)
    .filter((turn) => turn.role === "user")
    .some((turn) =>
      explicitlyWithdrawsCallbackConsent(turn.text) ||
      explicitlyCorrectsCallbackNumber(turn.text)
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

function assistantInterleavingsStayOnBookingDetails(
  turns: ConversationTurn[],
  readBackIndex: number,
  firstUserIndex: number,
): boolean {
  // The model may add a harmless fragment or filler. Only a new assistant
  // question before the caller's reply makes the previous answer ambiguous.
  return turns
    .slice(readBackIndex + 1, firstUserIndex)
    .every((turn) => turn.role !== "assistant" || !/[?]/.test(turn.text));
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

function findAssistantIntent(
  turns: ConversationTurn[],
  startIndex: number,
  predicate: (text: string) => boolean,
): { startIndex: number; endIndex: number; text: string } | null {
  for (let start = startIndex; start < turns.length; start += 1) {
    if (turns[start].role !== "assistant") continue;

    let combined = "";
    for (let end = start; end < turns.length && turns[end].role === "assistant"; end += 1) {
      combined = combined ? combined + " " + turns[end].text : turns[end].text;
      if (predicate(combined)) return { startIndex: start, endIndex: end, text: combined };
    }
  }
  return null;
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


function isStagingBookingReadBackQuestion(
  text: string,
  expectedPhoneDigits: string,
  details: SpokenBookingDetails,
): boolean {
  if (!bookingDetailsWereReadBack(text, details)) return false;
  if (!/(?:\?|\b(?:correct|right|accurate|confirm|okay|ok|good|look|sound|match|matches|is\s+that|are\s+those)\b)/i.test(text)) {
    return false;
  }

  // Staging's callback number is server-assigned. It need not be spoken, but
  // if any phone-like sequence is spoken it must match the exact fixture.
  const phoneLikeSequence = /(?:\+?1[\s().-]*)?\b\d{3}[\s().-]*\d{3}[\s().-]*\d{4}\b/.test(text);
  return !phoneLikeSequence ||
    isCallbackReadBackQuestion(text, expectedPhoneDigits);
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


  // Use the first complete-number read-back in this call, not the most recent
  // one. A later assistant recap must not erase a caller's earlier refusal and
  // turn "No" into consent after the model restarts the booking sequence.
  const readBack = findAssistantIntent(
    turns,
    0,
    (text) => stagingTestMode
      ? isStagingBookingReadBackQuestion(text, expectedPhoneDigits, bookingDetails)
      : isCallbackReadBackQuestion(text, expectedPhoneDigits),
  );
  const readBackIndex = readBack?.endIndex ?? -1;
  const readBackText = readBack?.text ?? "";

  if (readBackIndex < 0) {
    return {
      ok: false,
      message: "The complete callback number was not read back and explicitly checked with the caller. Read the exact booking details and full callback number together, then ask whether they are correct. Do not book yet.",
    };
  }

  // The first qualifying permission question after the read-back owns the
  // consent sequence. A repeated question later in the call cannot reset it.
  const consentQuestion = findAssistantIntent(
    turns,
    readBackIndex + 1,
    (text) => isCallbackConsentQuestion(text, stagingTestMode),
  );
  const consentQuestionIndex = consentQuestion?.endIndex ?? -1;

  if (consentQuestionIndex < 0) {
    return {
      ok: false,
      message: stagingTestMode
        ? "Before booking this staging test, ask separately: 'May I save this test number only on the staging appointment record for verification?' Wait for the caller's clear yes."
        : "Before booking, ask separately: 'May I save this number only for appointment-related contact?' Wait for the caller's clear yes. Do not combine this permission question with the booking recap.",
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
  const interleavingsStayOnTopic = firstNumberConfirmationIndex >= 0 &&
    assistantInterleavingsStayOnBookingDetails(
      turns,
      readBackIndex,
      firstNumberConfirmationIndex,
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
