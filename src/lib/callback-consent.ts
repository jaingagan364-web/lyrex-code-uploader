export function isCallbackConsentQuestion(text: string, stagingTestMode = false): boolean {
  const normalized = text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();

  // Classify the intent, not a memorized sentence. The question must be about
  // permission to save or use a phone number for this booking/appointment.
  // Require an actual permission construction. A question mark elsewhere in
  // the same transcript fragment (for example, a phone-number read-back)
  // must never turn a declarative storage statement into a consent prompt.
  const asksPermission =
    /\b(?:may|can|could|should)\s+(?:i|we)\b/.test(normalized) ||
    /\bwould\s+(?:you\s+mind|it\s+be\s+(?:okay|ok|fine|all\s+right|alright))\b/.test(normalized) ||
    /\bdo\s+you\s+mind\s+if\b/.test(normalized) ||
    /\bdo\s+you\s+want\s+me\s+to\b/.test(normalized) ||
    /\bwould\s+you\s+like\s+me\s+to\b/.test(normalized) ||
    /\bis\s+it\s+(?:okay|ok|fine)\s+(?:if|for)\s+(?:i|we|us)\b/.test(normalized) ||
    /\bdo\s+i\s+have\s+your\s+permission\s+to\b/.test(normalized) ||
    /\bcan\s+i\s+get\s+your\s+permission\s+to\b/.test(normalized) ||
    /\bare\s+you\s+comfortable\s+with\s+(?:me|us)\b/.test(normalized);
  const mentionsNumber =
    /\b(?:callback|phone|telephone|contact|mobile)\s+number\b/.test(normalized) ||
    /\b(?:this|your|the)\s+(?:(?:callback|phone|test|contact|mobile)\s+){0,2}number\b/.test(normalized) ||
    /\btest\s+number\b/.test(normalized) ||
    /\b(?:this|your|the)\s+phone\b/.test(normalized) ||
    /\b(?:call(?:ed)?|contact(?:ed)?|reach(?:ed)?)\s+you\b|\breach\s+out\s+to\s+you\b/.test(normalized);
  const asksToStoreOrUse =
    /\b(?:save|saved|saving|store|stored|storing|keep|kept|keeping|retain|retained|retaining|record|recorded|recording|note|noted|noting|write down|use|used|using|put|call|called|calling|contact|contacted|contacting|reach|reached|reaching)\b/.test(normalized);
  const hasBroadPurpose =
    /\b(?:marketing|promotions?|advertising|newsletter|sales|offers|future contact|other purposes?)\b/.test(normalized);
  const negatesStorageAction =
    /\b(?:not|never|don't|do not|didn't|did not|won't|wouldn't|can't|cannot|avoid|without)\s+(?:ever\s+)?(?:to\s+)?(?:save|saving|store|storing|keep|keeping|retain|retaining|record|recording|note|noting)\b/.test(normalized) ||
    /\b(?:skip|refrain\s+from|opt\s+out\s+of|decline\s+to)\s+(?:ever\s+)?(?:save|saving|store|storing|keep|keeping|retain|retaining|record|recording|note|noting)\b/.test(normalized);
  const questionMarkCount = (normalized.match(/\?/g) ?? []).length;
  const addsAnotherQuestion =
    questionMarkCount > 1 ||
    /,\s*(?:and\s+)?(?:what|when|where|which|who|how|can|could|would|may|do|does|did|is|are|will|should)\b/.test(normalized) ||
    /\b(?:and|but|also)\s+(?:what|when|where|which|who|how|can|could|would|may|do|does|did|is|are|will|should)\b/.test(normalized) ||
    /[;—–]\s*(?:and\s+)?(?:what|when|where|which|who|how|can|could|would|may|do|does|did|is|are|will|should)\b/.test(normalized) ||
    /\?[\s\S]*\b(?:and\s+)?(?:what|when|where|which|who|how|can|could|would|may|do|does|did|is|are|will|should)\b/.test(normalized);

  if (
    !asksPermission ||
    !mentionsNumber ||
    !asksToStoreOrUse ||
    hasBroadPurpose ||
    negatesStorageAction ||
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
  const expectedDigits = expectedPhoneDigits.replace(/\D/g, "");
  const isNanpNumber = expectedDigits.length === 11 && expectedDigits.startsWith("1");
  const nationalDigits = isNanpNumber ? expectedDigits.slice(1) : expectedDigits;
  const phonePattern = nationalDigits.split("").join("[\\s().-]*");
  const includesNumber = isNanpNumber
    ? new RegExp("(?<!\\d)(?:\\+?1[\\s().-]*)?" + phonePattern + "(?!\\d)").test(text)
    : new RegExp("(?<!\\d)(?:\\+|plus\\s*)?" + expectedDigits.split("").join("[\\s().-]*") + "(?!\\d)", "i").test(text);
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

  // Spoken idioms such as "no problem" and "I don't mind" are affirmative
  // only when the rest of the same turn contains no refusal or condition.
  // Strip the idiom itself before checking so its own "no"/"don't" does not
  // accidentally override the affirmative meaning.
  const hasConditionalOrRefusal = (value: string) =>
    /\b(?:no|not|don't|do not|cannot|can't|won't|wouldn't|rather not|maybe|perhaps|possibly|i guess|i suppose|not sure|depends|unless|except|only if|as long as|provided that|but|however)\b/.test(value);

  const noProblem = /^(?:(?:yes|yeah|yep|yup|sure)\s+)?(?:no problem|no worries)\b/.test(normalized);
  if (
    noProblem &&
    !hasConditionalOrRefusal(normalized.replace(/^(?:(?:yes|yeah|yep|yup|sure)\s+)?(?:no problem|no worries)\b[\s,]*/, ""))
  ) {
    return true;
  }

  const dontMind = /^(?:i\s+)?don't mind\b/.test(normalized);
  if (
    dontMind &&
    !hasConditionalOrRefusal(normalized.replace(/^(?:i\s+)?don't mind\b[\s,]*/, ""))
  ) {
    return true;
  }

  if (/^(?:i\s+)?(?:have )?no problem with (?:that|it)$/.test(normalized)) {
    return true;
  }

  // A caller may state their number and immediately grant permission in the
  // same turn ("My cell is ... You can call me on it about the appointment").
  // The advance-consent verifier separately checks that the purpose is an
  // appointment, and later refusals still override this statement.
  if (
    /^(?:my|your|this)\s+(?:cell|mobile|phone|callback number)\s+is\s+[\d+()\s.-]{7,}\s+(?:you can|you may|please|feel free to|go ahead and)\s+(?:use|call|contact|reach)\b.{0,180}$/.test(normalized) &&
    !hasConditionalOrRefusal(normalized)
  ) {
    return true;
  }

  if (
    /^(?:i'm|i am)\s+(?:okay|fine|comfortable)\s+with you\s+(?:saving|storing|keeping|recording|retaining|using|calling|contacting|reaching)\b.{0,150}$/.test(normalized) &&
    !hasConditionalOrRefusal(normalized)
  ) {
    return true;
  }

  // Refusals, hesitation, and conditions always win over an affirmative prefix.
  if (/\b(?:no|not|don't|do not|cannot|can't|won't|wouldn't|rather not|not comfortable|not okay|not fine|maybe|perhaps|possibly|i guess|i suppose|not sure|depends|unless|except|only if|as long as|provided that|but|however)\b/.test(normalized)) {
    return false;
  }

  const explicitPermissionGrant =
    /^(?:(?:yes|yeah|yep|yup|sure|absolutely|definitely|of course)[, ]+)?(?:(?:i\s+(?:give|grant)\s+(?:you\s+)?permission|you\s+have\s+my\s+permission)\s+to\s+(?:save|store|keep|record|retain|note|use|call|contact|reach)\b.{0,180}|i\s+(?:(?:explicitly|expressly|knowingly|voluntarily)\s+)?consent\s+to\s+(?:(?:febily|fabry|the\s+business|you)\s+)?(?:save|saving|store|storing|keep|keeping|record|recording|retain|retaining|note|noting|use|using|call|calling|contact|contacting|reach|reaching)\b.{0,180}|i\s+authorize\s+you\s+to\s+(?:save|store|keep|record|retain|use|call|contact|reach)\b.{0,180}|i(?:'m| am)\s+happy\s+for\s+you\s+to\s+(?:save|store|keep|record|retain|use|call|contact|reach)\b.{0,180}|i(?:'m| am)\s+happy\s+with\s+you\s+(?:saving|storing|keeping|recording|retaining|using|calling|contacting|reaching)\b.{0,180}|i\s+agree(?:\s+to\s+(?:you\s+)?|[, ]+)(?:(?:you\s+can|you\s+may|please|go ahead and)\s+)?(?:use|using|call|calling|contact|contacting|reach|reaching)\b.{0,180}|(?:that's|that is|it's|it is)\s+(?:fine|okay|ok)[, ]+(?:(?:you\s+can|you\s+may|please|go ahead and)\s+)?(?:use|call|contact|reach)\b.{0,180}|(?:you\s+can|you\s+may|please|feel free to|go ahead and)\s+(?:use|call|contact|reach)\b.{0,180}|i\s+don't\s+mind\s+(?:(?:if\s+)?you\s+)?(?:call|calling|contact|contacting|reach|reaching)\b.{0,180}|i\s+agree\s+to\s+(?:save|saving|store|storing|keep|keeping|record|recording|retain|retaining|note|noting)\b.{0,180}|(?:it's|it is)\s+(?:okay|fine)\s+to\s+(?:save|store|keep|record|retain|note)\b.{0,180}|(?:you\s+can|you\s+may|please|go ahead and|feel free to)\s+(?:save|store|keep|record|retain|note|use)\b.{0,180})$/.test(normalized);
  if (explicitPermissionGrant) return true;

  const affirmativePhrases =
    /^(?:(?:yes|yeah|yep|yup|sure|absolutely|definitely|certainly|of course|okay|ok|all right|alright|you bet|sure thing|no problem|no worries|perfect|great|fine|correct|right|exactly|agreed)(?:\s+(?:please|thanks|thank you|go ahead|do that|book it|save it|that's fine|that is fine|that's okay|that is okay|that's alright|that is alright|that works|sounds good|looks good|keep it with the booking|you may|you can|by me|with me))?|(?:that's|that is|it's|it is)\s+(?:fine|okay|ok|all right|alright|good|perfect)(?:\s+(?:with me|by me|to me))?|(?:sounds good(?: to me)?|looks good(?: to me)?|that works(?: for me)?|works for me|everything looks right|everything is right|fine by me|good by me|go ahead|please do|i agree|you may|you can|feel free|i am okay with that|i'm okay with that|i am comfortable with that|i'm comfortable with that|i am fine with that|i'm fine with that))$/.test(normalized);
  return affirmativePhrases;
}


function isAffirmativeBookingInstruction(normalized: string): boolean {
  // A caller may answer a direct, standalone permission question with
  // "Yes, book it, dude." The leading yes answers the permission question;
  // the booking instruction and conversational address must not invalidate it.
  // This helper is used only after an explicit permission question or booking
  // detail read-back has already been identified in the transcript.
  return /^(?:yes|yeah|yep|yup|sure|absolutely|definitely|of course)\s+(?:(?:please|go ahead and)\s+)?(?:book|reserve|schedule)(?:\s+(?:it|that|this appointment))?(?:\s+(?:dude|bro|mate|man|sir|ma'am))?$/.test(normalized);
}

function isClearNaturalAffirmativeReply(text: string): boolean {
  const normalized = text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[-–—]/g, " ")
    .replace(/[.,!;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // A clear affirmative may be followed by a harmless short question such
  // as "Yeah, I approve. Now what?" Do not let that follow-up erase consent.
  // Only strip a small, explicit set of conversational follow-up questions;
  // other questions and any refusal/condition still fail closed.
  const trailingFollowUpQuestion =
    /(?:^|\s+)(?:and\s+)?(?:now what|what now|what next|what happens next|what happens now|what do i do now|what should i do now)\?$/;
  const hasShortFollowUpQuestion =
    (text.match(/\?/g) ?? []).length === 1 &&
    trailingFollowUpQuestion.test(normalized);

  if (!normalized || (text.includes("?") && !hasShortFollowUpQuestion)) return false;

  // Strip conversational lead-ins, not hesitation. "Well, that's fine" and
  // "Honestly, go ahead" are affirmative; "I guess that's fine" is not.
  const reply = (hasShortFollowUpQuestion
    ? normalized.replace(trailingFollowUpQuestion, "").trim()
    : normalized)
    .replace(/^(?:(?:well|so|um|erm|oh|ah|i mean|honestly|to be honest|i reckon|i'd say|i would say|look|listen)\b[\s,.-]*)+/i, "")
    .trim();
  if (!reply) return false;

  const hasConditionalOrRefusal = (value: string) =>
    /\b(?:no|not|don't|do not|didn't|did not|cannot|can't|won't|wouldn't|shouldn't|should not|rather not|maybe|perhaps|possibly|probably|likely|i think|i believe|i guess|i suppose|not sure|unsure|depends|unless|except|only if|as long as|provided that|but|however|instead|rather than|pero|mas|mais|aber|nicht|ne|pas|nunca|nao|não|lekin|magar|warna)\b/.test(value);

  // Negative-looking idioms that are affirmative in ordinary conversation.
  // Only the idiom itself is exempted: "no problem, but don't keep it" still
  // fails because the remainder contains a limitation/refusal.
  const affirmativeNoIdioms =
    /^(?:no\s*,?\s+no\s+(?:problem|problems|worries?|issue|issues)|no\s*,?\s+that's\s+no\s+problem|that(?:'s| is)\s+no\s+problem|it(?:'s| is)\s+no\s+problem|no\s+(?:problem|problems|worries?|issue|issues|objection|objections|qualm|qualms|complaint|complaints|concern|concerns|sweat|bother|drama|big\s+deal|biggie|brainer|trouble|harm\s+in\s+that)|not\s+(?:a\s+problem|an?\s+issue|a\s+bother|bad|too\s+bad|opposed|against\s+that|against\s+it|bothered|fussed)|that(?:'s| is)\s+not\s+a\s+problem|it(?:'s| is)\s+not\s+(?:a\s+problem|an?\s+issue)|that(?:'s| is)\s+not\s+an?\s+issue|i\s+(?:have\s+)?no\s+(?:problem|problems|issue|issues|objection|objections|qualms|concerns|trouble|reservations|hesitation)|i\s+(?:don't|do\s+not)\s+mind|(?:don't|do\s+not)\s+mind|i\s+(?:can't|cannot|don't|do\s+not)\s+see\s+why\s+not|i\s+don't\s+see\s+(?:any\s+)?(?:(?:a|an)\s+)?(?:problem|issue|reason\s+not\s+to)|i\s+do\s+not\s+see\s+(?:any\s+)?(?:(?:a|an)\s+)?(?:problem|issue|reason\s+not\s+to)|i\s+see\s+no\s+(?:problem|issue|reason\s+not\s+to)|i\s+don't\s+have\s+a\s+problem|i\s+do\s+not\s+have\s+a\s+problem|i\s+wouldn't\s+have\s+a\s+problem|i\s+would\s+not\s+have\s+a\s+problem|i\s+can't\s+think\s+of\s+a\s+reason\s+not\s+to|there(?:'s| is| are)\s+no\s+(?:problem|problems|issue|issues)|this\s+is\s+no\s+issue|that\s+is\s+no\s+issue|nothing\s+(?:wrong|bad)\s+with\s+(?:that|it)|no\s+harm\s+in\s+that|does(?:n't| not)\s+bother\s+me|that\s+does(?:n't| not)\s+bother\s+me|it\s+does(?:n't| not)\s+bother\s+me|i(?:'m| am)\s+not\s+(?:bothered|fussed|opposed|against\s+(?:that|it))|i\s+wouldn't\s+object|i\s+would\s+not\s+object|i\s+wouldn't\s+be\s+opposed|i\s+would\s+not\s+be\s+opposed|no\s+hay\s+problema|no\s+me\s+importa|sin\s+problema|pas\s+de\s+probleme|pas\s+de\s+souci|kein\s+problem|sem\s+problema|koi\s+(?:problem|dikkat)\s+nahi)\b/;
  const noIdiomMatch = reply.match(affirmativeNoIdioms);
  if (noIdiomMatch) {
    return !hasConditionalOrRefusal(
      reply.slice(noIdiomMatch[0].length).trim(),
    );
  }

  // "Whatever" on its own is dismissive or ambiguous, not permission.
  // Keep only the explicit, scoped "do whatever you need to do" construction.
  if (
    /\bwhatever\b/.test(reply) &&
    !/^(?:do whatever you need to do|whatever you need to do is fine)\b/.test(reply)
  ) {
    return false;
  }

  if (hasConditionalOrRefusal(reply)) return false;

  // Short conversational affirmatives and common automatic-transcription
  // spellings. These are evaluated only as answers to a known permission or
  // booking-confirmation question, never as free-floating words.
  if (/^uh+\\s*huh\\b/.test(reply)) return true;

  const affirmativeLead =
    /^(?:uh\s+)?(?:yes|yeah|yea|yep|yep\s+yep|yup|yup\s+yup|for\s+sure|totally|cool|awesome|brilliant|fantastic|lovely|right\s+on|yess?ir|yes\s+ma'?am|yeah\s+man|yeah\s+sure|sure|sure\s+thing|absolutely|definitely|certainly|decidedly|of\s+course|course|okay|ok(?:ay)?|all\s+right|alright|alrighty|right\s+then|right|great|perfect|fine|correct|exactly|agreed|affirmative|indeed|you\s+bet(?:cha)?|you\s+got\s+it|you\s+know\s+it|most\s+certainly|without\s+a\s+doubt|100\s*(?:percent|per\s+cent)|one\s+hundred\s+percent|uh\s*huh|mm+\s*hmm+|mhm|mmhm|mmm?\s*hm|yuh|si|claro|por\s+supuesto|de\s+acuerdo|esta\s+bien|vale|adelante|perfecto|oui|bien\s+sur|d'accord|allez-y|ja|ja\s+wohl|naturlich|einverstanden|sim|com\s+certeza|tudo\s+bem|pode\s+fazer|haan(?:\s+ji)?|hanji|bilkul|theek\s+hai|thik\s+hai)\b/;
  if (affirmativeLead.test(reply)) return true;

  // Direct agreement, comfort, approval, or permission. This runs only after
  // the transcript verifier has established that the caller is answering a
  // standalone, appointment-only callback permission question or read-back.
  const naturalAgreementPatterns: RegExp[] = [
    /^(?:that(?:'s| is|'d be| will be| would be)|it(?:'s| is| would be)|this is)\s+(?:(?:really|totally|absolutely|perfectly|completely|pretty|quite|more than)\s+)?(?:fine|okay|ok|all right|alright|good|great|perfect|cool|acceptable|reasonable|fair|no problem|no issue|not a problem|not an issue|not bad)\b/,
    /^(?:(?:it|that)\s+)?(?:sounds?|looks?|seems?|feels?)\s+(?:(?:really|pretty|totally|absolutely|quite|very)\s+)?(?:fine|okay|ok|good|great|perfect|right|reasonable|fair|ideal|acceptable|alright|all right)(?:\s+to\s+me)?\b/,
    /^(?:that\s+)?works(?:\s+(?:for me|on my end|for you|out))?\b/,
    /^(?:(?:i'm|i am)\s+(?:down|game|up for it|all for it|on board)|count me in|sounds like a plan|happy days)\b/,
    /^(?:works\s+on\s+my\s+end|fine\s+(?:by|with|for)\s+me|good\s+(?:by|with)\s+me|all\s+good|it's\s+all\s+good|it\s+is\s+all\s+good|no\s+biggie|no\s+sweat|no\s+bother|no\s+drama|no\s+concerns?|no\s+qualms|no\s+objections?|nothing\s+to\s+worry\s+about)\b/,
    /^(?:everything(?:'s| is)?|all of that|the whole thing)\s+(?:(?:looks?|sounds?|seems?)\s+)?(?:fine|okay|ok|alright|good|great|perfect|right|correct|acceptable)(?:\s+(?:by|with|to)\s+me)?\b/,
    /^(?:(?:i'm|i am|i'd be|i would be|i feel)\s+(?:(?:really|totally|absolutely|perfectly|quite|very|more than)\s+)?(?:fine|okay|ok|alright|good|great|happy|glad|comfortable|cool|down|game|up for it|all for it)\s+(?:with that|with it|with this|with you doing that|with you doing this|with you keeping it|with you using it|with you retaining it|with you keeping my number|with you using my number|with you saving my number|with you keeping this number|for you to do that|for you to keep it|for that|to that))\b/,
    /^(?:i'm|i am|i'd be|i would be)\s+(?:(?:more than|very|really|totally)\s+)?(?:happy|glad|comfortable|fine|okay|cool)\s+(?:to do that|for you to do that|for you to keep|for you to use|for you to save|for you to keep it|for you to use it)\b/,
    /^(?:i'm|i am)\s+(?:happy|comfortable|fine|okay|cool)\s+for you to\s+(?:keep|use|save|retain|contact|call)\b/,
    /^i\s+(?:can|could)\s+(?:work with (?:that|it)|live with (?:that|it)|get on board with that|go along with (?:that|it))\b/,
    /^(?:i feel\s+(?:good|great|fine|comfortable)\s+about that|i give you the go[-\s]+ahead|i give you the green light|i have no trouble with that|i have no reservations|i have no hesitation|that's a go from me|you're free to|you are free to|you may (?:keep|use|save|call|contact) (?:it|this number|my number)|you can (?:keep|use|save|call|contact) (?:it|this number|my number)|you can (?:call|contact|reach) me on (?:it|this number|that number)|i permit you to (?:keep|use|save|retain) (?:it|this number|my number))\b/,
    /^(?:i'm good with you (?:keeping|using|saving) (?:it|this number|my number)|i am good with you (?:keeping|using|saving) (?:it|this number|my number)|i can sign off on that|i give that the thumbs up|thumbs up from me|that's approved|you are good to go|you're good to go|i'm good to go|i am good to go|i'm okay to proceed|i am okay to proceed|i'm happy to proceed|i am happy to proceed|proceed with it|that's a green light|that gets a green light|if you're asking[,]? (?:yes|yeah|sure)|if you need a yes[,]? (?:yes|yeah))\b/,
    /^(?:that'll work|that will work|that makes sense|makes sense to me|fair enough|sounds fair|that's fair|that's reasonable|reasonable enough|i see your point|i see no issue|i don't see an issue|i don't see why not|i can't see why not|can't see why not|not an issue for me|not a problem for me|not an inconvenience|doesn't bother me|does not bother me|no objection from me|no concerns on my end|fine on my end|good on my end|works on my end|that'll do|that will do|that should work|that'd work|that would work|that suits me|suits me fine|that is acceptable|that's acceptable|i accept that|i agree|i approve|i authorize|i consent|you have my permission|you have my okay|you have my go ahead|i give you the green light|green light)\b/,
    /^(?:consider it approved|consider it done|that's a deal|it's a deal|it is a deal|deal|done deal|done|settled|that's settled|all settled|let's do it|lets do it|let's go ahead|lets go ahead|go ahead|go right ahead|go straight ahead|go for it|go on then|please do|please go ahead|please proceed|feel free|be my guest|by all means|knock yourself out|carry on|crack on|proceed|you can go ahead|you can do that|you may do that|you're welcome to|you are welcome to|you have the green light)\b/,
    /^(?:do what you need to do|do what you gotta do|do whatever you need to do|whatever you need to do is fine|do as you please|have at it|fire away|happy for you to do that|i'm okay with you doing that|i am okay with you doing that|i'm fine with you doing that|i am fine with you doing that|i'm comfortable with you doing that|i am comfortable with you doing that|i don't mind if you do that|i do not mind if you do that|not fussed|not bothered)\b/,
    /^(?:allez[-\s]+y|no hay problema|no me importa|sin problema|claro que si|esta bien|de acuerdo|por supuesto|pas de probleme|pas de souci|bien sur|d'accord|kein problem|einverstanden|sem problema|com certeza|tudo bem|pode fazer|koi dikkat nahi|koi problem nahi|theek hai|thik hai|haan ji|bilkul)\b/,
  ];
  return naturalAgreementPatterns.some((pattern) => pattern.test(reply));
}

function isClearConsentPermissionReply(text: string, questionText: string): boolean {
  const normalized = text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[.,!?;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // The assistant's permission prompt is limited to appointment-related use.
  // A reply that expands the purpose to marketing, promotions, or unrelated
  // future contact must not be treated as consent to that narrower request.
  if (/\b(?:marketing|promotions?|advertising|newsletter|sales|offers|future contact|other purposes?)\b/.test(normalized)) {
    return false;
  }
  if (isClearAffirmativeConsent(text) || isAffirmativeBookingInstruction(normalized) || isClearNaturalAffirmativeReply(text)) return true;

  const normalizedQuestion = questionText
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  const asksWhetherTheCallerMinds = /\b(?:would|do)\s+you\s+mind\b/.test(normalizedQuestion);
  const conditionalOrRefusal = /\b(?:no|not|don't|do not|cannot|can't|won't|wouldn't|rather not|maybe|perhaps|possibly|not sure|depends|unless|except|only if|as long as|provided that|but|however)\b/;
  const yesDontMindReply = /^(?:yes|yeah|yep|yup|sure)[, ]+(?:i\s+)?don't mind\b/;
  const noMindReply = /^(?:no[, ]+)?(?:i\s+)?don't mind\b/;
  const noNotAtAllReply = /^(?:no[, ]+)?not at all$/;
  const noFineReply = /^no[, ]+(?:(?:that's|that is|it's|it is)\s+)?(?:fine|okay|ok|all right|alright)(?:\s+(?:with me|by me))?$/;

  if (yesDontMindReply.test(normalized)) {
    const remainder = normalized.replace(yesDontMindReply, "").trim();
    return !conditionalOrRefusal.test(remainder);
  }
  if (
    asksWhetherTheCallerMinds &&
    (noNotAtAllReply.test(normalized) || noFineReply.test(normalized))
  ) {
    return true;
  }
  if (!asksWhetherTheCallerMinds || !noMindReply.test(normalized)) return false;

  const remainder = normalized.replace(noMindReply, "").trim();
  return !conditionalOrRefusal.test(remainder);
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
  if (isClearAffirmativeConsent(text) || isAffirmativeBookingInstruction(normalized) || isClearNaturalAffirmativeReply(text)) return true;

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
    /\b(?:don't save|do not save|don't store|do not store|don't keep|do not keep|i withdraw consent|i revoke consent|i changed my mind)\b/.test(normalized) ||
    /\b(?:don't|do not|cannot|can't|won't|wouldn't|rather not|prefer not to)\s+(?:save|store|keep|retain|use|call|contact|reach|phone)\b.{0,100}/.test(normalized) ||
    /\b(?:no need to|you don't have to|you do not have to)\s+(?:save|store|keep|retain|use|call|contact|reach)\b.{0,100}/.test(normalized) ||
    /\b(?:don't|do not|cannot|can't|won't|wouldn't|stop|stop calling|stop contacting)\s+(?:call|contact|reach|phone|calling|contacting|using)\b.{0,100}/.test(normalized) ||
    /\b(?:i don't want|i do not want|i'd rather you didn't|i would rather you did not|i no longer want)\s+(?:you\s+to\s+)?(?:save|store|keep|retain|use|call|contact|reach|phone)\b/.test(normalized)
  );
}


function isExplicitAdvanceCallbackStorageConsent(
  text: string,
  context: string,
  stagingTestMode = false,
): boolean {
  const normalized = text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  const contextual = (context + " " + normalized)
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();

  // A caller may volunteer consent before the assistant asks. Look for a
  // complete, explicit grant clause rather than requiring a memorized answer
  // to one exact assistant question.
  const grantStart = normalized.search(
    /\b(?:i\s+(?:(?:explicitly|expressly|knowingly|voluntarily)\s+)?consent\s+to\s+(?:(?:febily|fabry|the\s+business|you)\s+)?(?:save|saving|store|storing|keep|keeping|record|recording|retain|retaining|note|noting|use|using|call|calling|contact|contacting|reach|reaching)|i\s+authorize(?:\s+you)?\s+to|i\s+(?:give|grant)\s+(?:you\s+)?permission\s+to|you\s+have\s+my\s+permission\s+to|i\s+agree\s+to\s+(?:save|saving|store|storing|keep|keeping|record|recording|retain|retaining|note|noting)|i(?:'m|\s+am)\s+happy\s+for\s+you\s+to\s+(?:save|store|keep|record|retain|use|call|contact|reach)|i\s+agree[, ]+(?:(?:you\s+can|you\s+may|please|go\s+ahead\s+and)\s+)?(?:use|call|contact|reach)|i(?:'m|\s+am)\s+happy\s+with\s+you\s+(?:saving|storing|keeping|recording|retaining|using|calling|contacting|reaching)|i\s+agree\s+to\s+(?:you\s+)?(?:use|using|call|calling|contact|contacting|reach|reaching)|(?:that's|that\s+is|it's|it\s+is)\s+(?:fine|okay|ok)[, ]+(?:(?:you\s+can|you\s+may|please|go\s+ahead\s+and)\s+)?(?:use|call|contact|reach)|(?:you\s+can|you\s+may|please|feel\s+free\s+to|go\s+ahead\s+and)\s+(?:use|call|contact|reach)|i\s+don't\s+mind\s+(?:(?:if\s+)?you\s+)?(?:call|calling|contact|contacting|reach|reaching)|i(?:'m|\s+am)\s+(?:okay|fine|comfortable)\s+with\s+you\s+(?:save|saving|store|storing|keep|keeping|record|recording|retain|retaining|use|using|call|calling|contact|contacting|reach|reaching)|i\s+don't\s+mind\s+(?:(?:if\s+)?you\s+)?(?:save|saving|store|storing|keep|keeping|record|recording|retain|retaining)|(?:it's|it\s+is)\s+(?:okay|fine)\s+to\s+(?:save|store|keep|record|retain|note)|no\s+problem\s+(?:you\s+can\s+)?(?:save|store|keep|record|retain|note)|you\s+can\s+(?:save|store|keep|record|retain|note)|you\s+may\s+(?:save|store|keep|record|retain|note)|please\s+(?:save|store|keep|record|retain|note)|feel\s+free\s+to\s+(?:save|store|keep|record|retain|note)|go\s+ahead\s+and\s+(?:save|store|keep|record|retain|note))\b/,
  );
  if (grantStart < 0) return false;

  const grantClause = normalized.slice(grantStart);
  if (!isClearAffirmativeConsent(grantClause)) return false;

  const hasSaveAction = /\b(?:save|saving|store|storing|keep|keeping|record|recording|retain|retaining|note|noting|use|using|call|calling|contact|contacting|reach|reaching)\b/.test(grantClause);
  const hasCallbackReference =
    /\b(?:callback|phone|telephone|mobile)\s+number\b/.test(contextual) ||
    /\b(?:my|your|this|that|the|these)\s+(?:(?:test|contact|callback|phone|mobile|cell)\s+)?(?:number|details|information|info)\b/.test(contextual) ||
    /\b(?:my|your|this|that|the)\s+(?:phone|mobile|cell|callback)\b/.test(contextual) ||
    /\btest\s+details\b/.test(contextual) ||
    /\bcontact\s+details\b/.test(contextual);
  const hasBroadPurpose =
    /\b(?:marketing|promotions?|advertising|newsletter|sales|offers|future contact|other purposes?)\b/.test(grantClause);
  if (!hasSaveAction || !hasCallbackReference || hasBroadPurpose) return false;

  if (stagingTestMode) {
    return /\b(?:staging|test|verification)\b/.test(contextual);
  }

  if (/\b(?:staging|test number|test appointment|test record|test details|verification)\b/.test(contextual)) {
    return false;
  }

  return /\b(?:appointment|booking|book|reservation|visit)\b/.test(contextual) ||
    /\bcontact\s+you\b.{0,50}\b(?:about|for)\b.{0,25}\b(?:appointment|booking|visit)\b/.test(contextual);
}

function findAdvanceCallbackConsentIndex(
  turns: ConversationTurn[],
  stagingTestMode = false,
): number {
  for (let index = 0; index < turns.length; index += 1) {
    const turn = turns[index];
    if (turn.role !== "user") continue;

    // Permit a caller to give the number in one turn and consent in the next,
    // without carrying consent across unrelated assistant-led exchanges.
    const precedingUserContext = turns
      .slice(Math.max(0, index - 4), index)
      .filter((candidate) => candidate.role === "user")
      .map((candidate) => candidate.text)
      .join(" ");
    if (isExplicitAdvanceCallbackStorageConsent(turn.text, precedingUserContext, stagingTestMode)) {
      return index;
    }
  }
  return -1;
}

function hasCallbackConsentBeenWithdrawn(turns: ConversationTurn[], consentIndex: number): boolean {
  return turns
    .slice(consentIndex + 1)
    .filter((turn) => turn.role === "user")
    .some((turn) =>
      explicitlyWithdrawsCallbackConsent(turn.text) ||
      explicitlyCorrectsCallbackNumber(turn.text)
    );
}

/**
 * Cheap, fail-closed check used before availability or Calendar lookups.
 * Accept either a clear caller-volunteered, purpose-limited consent statement
 * or an immediate affirmative to the assistant's separate permission question.
 * Full booking-detail/read-back verification remains in verifySpokenCallbackConsent.
 */
export function hasConfirmedCallbackStorageConsent(
  artifact: unknown,
  stagingTestMode = false,
): boolean {
  const turns = conversationTurnsFromArtifact(artifact);
  const advanceConsentIndex = findAdvanceCallbackConsentIndex(turns, stagingTestMode);
  const question = findAssistantIntent(
    turns,
    0,
    (text) => isCallbackConsentQuestion(text, stagingTestMode),
  );

  if (
    advanceConsentIndex >= 0 &&
    (!question || advanceConsentIndex < question.startIndex)
  ) {
    return !hasCallbackConsentBeenWithdrawn(turns, advanceConsentIndex);
  }

  if (!question) return false;

  const firstConsentReply = turns[question.endIndex + 1];
  if (
    firstConsentReply?.role !== "user" ||
    !isClearConsentPermissionReply(firstConsentReply.text, question.text)
  ) {
    return false;
  }

  return !hasCallbackConsentBeenWithdrawn(turns, question.endIndex + 1);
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
  const ordinalSuffix = day % 100 >= 11 && day % 100 <= 13
    ? "th"
    : day % 10 === 1
      ? "st"
      : day % 10 === 2
        ? "nd"
        : day % 10 === 3
          ? "rd"
          : "th";
  const ordinalDay = String(day) + ordinalSuffix;
  const ordinalWords = [
    "",
    "first",
    "second",
    "third",
    "fourth",
    "fifth",
    "sixth",
    "seventh",
    "eighth",
    "ninth",
    "tenth",
    "eleventh",
    "twelfth",
    "thirteenth",
    "fourteenth",
    "fifteenth",
    "sixteenth",
    "seventeenth",
    "eighteenth",
    "nineteenth",
    "twentieth",
    "twenty first",
    "twenty second",
    "twenty third",
    "twenty fourth",
    "twenty fifth",
    "twenty sixth",
    "twenty seventh",
    "twenty eighth",
    "twenty ninth",
    "thirtieth",
    "thirty first",
  ][day];
  const ordinalDatePhrases = [
    weekday + ", " + monthName + " " + ordinalDay,
    weekdayAbbreviation + ", " + monthAbbreviation + " " + ordinalDay,
    monthName + " " + ordinalDay,
    monthAbbreviation + " " + ordinalDay,
    monthName + " " + ordinalDay + ", " + year,
    monthAbbreviation + " " + ordinalDay + ", " + year,
    weekday + " the " + ordinalDay + " of " + monthName,
    weekday + " the " + ordinalWords + " of " + monthName,
    weekday + ", " + monthName + " " + ordinalWords,
    weekdayAbbreviation + ", " + monthAbbreviation + " " + ordinalWords,
    monthName + " " + ordinalWords,
    monthAbbreviation + " " + ordinalWords,
    weekday + " the " + ordinalWords + " of " + monthName,
    "the " + ordinalWords + " of " + monthName,
  ];
  return [
    weekday + ", " + monthDay,
    weekdayAbbreviation + ", " + abbreviatedMonthDay,
    monthDay,
    abbreviatedMonthDay,
    monthDay + ", " + year,
    abbreviatedMonthDay + ", " + year,
    ...ordinalDatePhrases,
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

  // Preserve the complete country code so international read-backs cannot
  // pass by matching only the last ten digits.
  const expectedPhoneDigits = customerPhoneE164.replace(/\D/g, "");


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

  // Consent may be volunteered earlier in the conversation. Only ask a
  // separate question when no explicit, scoped caller grant already exists.
  const consentQuestion = findAssistantIntent(
    turns,
    readBackIndex + 1,
    (text) => isCallbackConsentQuestion(text, stagingTestMode),
  );
  const consentQuestionIndex = consentQuestion?.endIndex ?? -1;
  const advanceConsentIndex = findAdvanceCallbackConsentIndex(turns, stagingTestMode);
  const hasAdvanceConsent =
    advanceConsentIndex >= 0 &&
    (!consentQuestion || advanceConsentIndex < consentQuestion.startIndex);

  if (consentQuestionIndex < 0 && !hasAdvanceConsent) {
    return {
      ok: false,
      message: stagingTestMode
        ? "The caller has not yet explicitly consented to saving the test details. Ask one simple, separate question in natural language and wait for a clear affirmative."
        : "The caller has not yet explicitly consented to saving the callback number for this appointment. Ask one simple, separate question in natural language and wait for a clear affirmative.",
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
    .slice(readBackIndex + 1, consentQuestionIndex >= 0 ? consentQuestionIndex : turns.length)
    .filter((turn) => turn.role === "user");
  const firstNumberConfirmation = numberReplies[0];
  const firstNumberConfirmationIndex = turns.findIndex(
    (turn, index) =>
      index > readBackIndex &&
      index < (consentQuestionIndex >= 0 ? consentQuestionIndex : turns.length) &&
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

  if (!hasAdvanceConsent) {
    // The first reply after the separate permission question must be a clear
    // yes. Later remarks are allowed unless they explicitly revoke permission
    // or correct the number.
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

    if (
      firstConsentConfirmation?.role !== "user" ||
      !isClearConsentPermissionReply(firstConsentConfirmation.text, consentQuestion?.text ?? "") ||
      laterConsentRetraction
    ) {
      return {
        ok: false,
        message: stagingTestMode
          ? "The live conversation does not show a clear affirmative reply after the staging test-number question. Do not create the staging appointment until the caller clearly agrees."
          : "The live conversation does not show a clear affirmative reply after the callback-number permission question. Do not book or save the number. Wait for the caller to clearly agree.",
      };
    }

    // After a newly asked permission question, do not let the model reopen the
    // transaction with another question before the tool call.
    const assistantReopenedConfirmation = turns
      .slice(consentQuestionIndex + 2)
      .some((turn) => turn.role === "assistant" && /\?/.test(turn.text));
    if (assistantReopenedConfirmation) {
      return {
        ok: false,
        message: "The assistant asked another question after the caller granted permission. Do not reopen confirmation or book from this conversation; end this booking attempt.",
      };
    }
  } else if (hasCallbackConsentBeenWithdrawn(turns, advanceConsentIndex)) {
    return {
      ok: false,
      message: "The caller withdrew or corrected the previously granted callback-storage consent. Do not book or save the number.",
    };
  }

  return { ok: true };
}
