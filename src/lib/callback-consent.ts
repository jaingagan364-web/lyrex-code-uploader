export function isCallbackConsentQuestion(text: string): boolean {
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

export function isCallbackReadBackQuestion(
  text: string,
  expectedPhoneDigits: string,
): boolean {
  const includesNumber = text.replace(/\D/g, "").includes(expectedPhoneDigits);
  const asksForConfirmation =
    /\b(?:correct|right|accurate|confirm|did\s+i\s+get|does\s+that\s+sound)\b/i.test(text);
  return includesNumber && asksForConfirmation;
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
