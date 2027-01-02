import assert from "node:assert/strict";
import test from "node:test";

import {
  hasConfirmedCallbackStorageConsent,
  isCallbackConsentQuestion,
  isCallbackReadBackQuestion,
  isClearAffirmativeConsent,
  isClearBookingDetailConfirmation,
  verifySpokenCallbackConsent,
} from "../src/lib/callback-consent.ts";

test("accepts the standalone appointment-only callback consent question", () => {
  assert.equal(
    isCallbackConsentQuestion("May I save this number only for appointment-related contact?"),
    true,
  );
  assert.equal(
    isCallbackConsentQuestion("Could we store the callback number only for appointment contact."),
    true,
  );
  for (const wording of [
    "Would it be okay if I saved your phone number for your appointment?",
    "Would you mind if I kept this number to contact you about the booking?",
    "Can I note your callback number so the salon can confirm your visit?",
    "Is it okay for us to use this number for appointment-related contact?",
    "Is it okay if we keep this number only to contact you about this appointment?",
  ]) {
    assert.equal(isCallbackConsentQuestion(wording), true, wording);
  }
});

test("recognizes natural permission questions about calling or contacting the customer", () => {
  for (const wording of [
    "Would you mind if I called you about your appointment?",
    "Would it be okay if I contact you about the booking?",
    "Would you like me to reach out to you if anything changes with your appointment?",
    "Should I call you if there is an update about your visit?",
  ]) {
    assert.equal(isCallbackConsentQuestion(wording), true, wording);
  }

  for (const wording of [
    "Can I call you?",
    "Would you like me to contact you about special offers?",
    "May I call you about future promotions?",
  ]) {
    assert.equal(isCallbackConsentQuestion(wording), false, wording);
  }
});

test("uses a separate staging-only test-number consent question without changing production wording", () => {
  const stagingQuestion =
    "May I save this test number only on the staging appointment record for verification?";

  assert.equal(isCallbackConsentQuestion(stagingQuestion, true), true);
  assert.equal(isCallbackConsentQuestion(stagingQuestion), false);
  assert.equal(
    isCallbackConsentQuestion("May I save this number only for appointment-related contact?", true),
    false,
  );
  assert.equal(
    isCallbackConsentQuestion("May I save this number only for appointment-related contact?"),
    true,
  );
});

test("rejects combined questions and broader or unrelated consent purposes", () => {
  assert.equal(
    isCallbackConsentQuestion("May I save this number only for appointment-related contact, and what time works?"),
    false,
  );
  assert.equal(
    isCallbackConsentQuestion("May I save this number for appointments and promotions?"),
    false,
  );
  assert.equal(
    isCallbackConsentQuestion("Can I keep your phone number for future contact?"),
    false,
  );
});

test("does not infer storage permission from unrelated or compound questions", () => {
  for (const wording of [
    "Your callback number is 415-555-1212, correct? I will save it for this appointment.",
    "May I save this number only for appointment-related contact? Also, what time works best?",
    "May I save this number only for appointment-related contact, and could you confirm your email?",
    "May I save this number only for appointment-related contact and could you confirm your email?",
    "May I save this number only for appointment contact; what time works best?",
    "May I save this number for appointment contact — and could you confirm your email?",
    "May I save this number for appointment contact? Do you also want promotional updates?",
    "May I not save this number for appointment-related contact?",
    "Would you mind if I didn't keep this number for the booking?",
    "Can I avoid storing your callback number for this appointment?",
    "Can I skip saving your callback number for this appointment?",
    "May I refrain from storing this number for the booking?",
    "Could I opt out of retaining the callback number for appointment contact?",
    "May I decline to keep this number for the appointment?",
  ]) {
    assert.equal(isCallbackConsentQuestion(wording), false, wording);
  }

  for (const wording of [
    "May I save this number only for appointment-related contact?",
    "Could we store the callback number only for appointment contact.",
    "Would you mind if I kept this number to contact you about the booking?",
    "Is it okay for us to use this number for appointment-related contact?",
    "Is it okay if we keep this number only to contact you about this appointment?",
  ]) {
    assert.equal(isCallbackConsentQuestion(wording), true, wording);
  }
});

test("a yes to a negative storage question is not treated as permission to retain the number", () => {
  const ordinaryArtifact = transcript(
    ["assistant", "May I not save this number for appointment-related contact?"],
    ["user", "Yes."],
  );
  const stagingArtifact = transcript(
    ["assistant", "May I not save this test number only on the staging appointment record for verification?"],
    ["user", "Yes."],
  );

  assert.equal(hasConfirmedCallbackStorageConsent(ordinaryArtifact), false);
  assert.equal(hasConfirmedCallbackStorageConsent(stagingArtifact, true), false);
});


test("requires the exact callback digits and an explicit read-back confirmation question", () => {
  assert.equal(
    isCallbackReadBackQuestion("I have 415-555-1212. Is that correct?", "4155551212"),
    true,
  );
  assert.equal(
    isCallbackReadBackQuestion("I have 415-555-1213. Is that correct?", "4155551212"),
    false,
  );
  assert.equal(
    isCallbackReadBackQuestion("I have +1 (415) 555-1212. Is that correct?", "4155551212"),
    true,
  );
  assert.equal(
    isCallbackReadBackQuestion("I have 415-555-12120. Is that correct?", "4155551212"),
    false,
  );
  assert.equal(
    isCallbackReadBackQuestion("I have 415-555-1212 ext 9. Is that correct?", "4155551212"),
    false,
  );
  assert.equal(
    isCallbackReadBackQuestion("Your number is 415-555-1212.", "4155551212"),
    false,
  );
  assert.equal(
    isCallbackReadBackQuestion(
      "I have a Test haircut appointment for Friday, December 18 at 9 AM with Jordan Miles, and the callback number is 415-555-1212. Are those details correct?",
      "4155551212",
    ),
    true,
  );
  assert.equal(
    isCallbackReadBackQuestion(
      "I have a Test haircut appointment for Friday, December 18 at 9 AM with Jordan Miles, and the callback number is 415-555-1212 ext 9. Is that correct?",
      "4155551212",
    ),
    false,
  );
});

test("accepts ordinary natural-language affirmative replies without exact keywords", () => {
  for (const reply of [
    "yes", "Yeah!", "yep", "Absolutely", "Of course", "No problem", "No worries",
    "sure thing", "you bet", "sounds good", "looks good to me", "that's fine",
    "that works for me", "go ahead", "please do", "I don't mind", "I'm okay with that",
    "I'm comfortable with that", "yep, that's alright", "correct", "exactly",
    "Yes, you can save it for the appointment.",
    "Sure, keep it with the booking.",
  ]) {
    assert.equal(isClearAffirmativeConsent(reply), true, reply);
  }
});

test("accepts explicit natural-language permission grants", () => {
  for (const reply of [
    "I explicitly consent to Fabry saving my callback number for this appointment.",
    "Yes, I give permission to save this test number for this test appointment.",
    "I give permission to save this number for appointment-related contact.",
    "I grant you permission to store this number for appointment-related contact.",
    "I consent to saving this number for appointment-related contact.",
    "You have my permission to keep this number for appointment-related contact.",
  ]) {
    assert.equal(isClearAffirmativeConsent(reply), true, reply);
  }
});

test("rejects conditional or qualified natural-language permission grants", () => {
  for (const reply of [
    "I give permission to save this test number, but only if you call me first.",
    "I grant you permission to store this number unless I change my mind.",
    "Yes, I give permission to save this number, however not for this appointment.",
  ]) {
    assert.equal(isClearAffirmativeConsent(reply), false, reply);
  }
});

test("rejects negative, hesitant, or qualified replies", () => {
  for (const reply of [
    "no",
    "not really",
    "I don't think so",
    "okay, I guess",
    "yes, but don't save it",
    "sure, maybe",
    "Yeah, I don't mind, but don't save my number.",
    "Yes, I don't mind if you call, but do not keep the number.",
  ]) {
    assert.equal(isClearAffirmativeConsent(reply), false, reply);
  }
});

const callbackNumber = "+14155551212";
const bookingDetails = {
  serviceName: "Test haircut",
  date: "2026-12-18",
  time: "9:00 AM",
  customerName: "Jordan Miles",
};

function transcript(...turns) {
  return { messages: turns.map(([role, message]) => ({ role, message })) };
}

const validReadBack = [
  "assistant",
  "I have a Test haircut appointment for Friday, December 18 at 9 AM with Jordan Miles, and the callback number is 415-555-1212. Are those details correct?",
];
const validNumberReply = ["user", "Yes"];
const validPermissionQuestion = [
  "assistant",
  "May I save this number only for appointment-related contact?",
];
const validPermissionReply = ["user", "Yes"];

test("does not reuse permission granted before an international callback-number correction", () => {
  const internationalNumber = "+919340286449";
  const details = {
    serviceName: "Haircut",
    date: "2027-01-04",
    time: "10:30 AM",
    customerName: "Jackson Vale",
  };
  const earlierPermission = transcript(
    ["assistant", "Your callback number is 934-028-6449. Does that all look correct?"],
    ["user", "Yes, please book it."],
    ["assistant", "Is it okay if we keep this number only to contact you about this appointment?"],
    ["user", "Yes, it's okay."],
    ["assistant", "I couldn't validate that callback number. Is it a US number or from another country?"],
    ["assistant", "If it is from another country, repeat the complete number with its plus sign and country calling code."],
    ["user", "+91 934-028-6449."],
    ["assistant", "To recap, that is a Haircut for January 4 at 10:30 AM for Jackson Vale, callback +91 934-028-6449. Does that all look correct?"],
    ["user", "Yes, just book it."],
    ["assistant", "One moment, please."],
  );

  assert.equal(hasConfirmedCallbackStorageConsent(earlierPermission), true);
  const result = verifySpokenCallbackConsent(earlierPermission, internationalNumber, details);
  assert.equal(result.ok, false);
  assert.match(result.message, /explicitly consented/i);
});

test("accepts a fresh permission exchange after an international callback-number correction", () => {
  const internationalNumber = "+919340286449";
  const details = {
    serviceName: "Haircut",
    date: "2027-01-04",
    time: "10:30 AM",
    customerName: "Jackson Vale",
  };
  const correctedAndReconsented = transcript(
    ["assistant", "Your callback number is 934-028-6449. Does that all look correct?"],
    ["user", "Yes, please book it."],
    ["assistant", "Is it okay if we keep this number only to contact you about this appointment?"],
    ["user", "Yes, it's okay."],
    ["assistant", "I couldn't validate that callback number. Is it a US number or from another country?"],
    ["assistant", "If it is from another country, repeat the complete number with its plus sign and country calling code."],
    ["user", "+91 934-028-6449."],
    ["assistant", "To recap, that is a Haircut for January 4 at 10:30 AM for Jackson Vale, callback +91 934-028-6449. Does that all look correct?"],
    ["user", "Yes, that's correct."],
    ["assistant", "Is it okay if we keep this number only to contact you about this appointment?"],
    ["user", "Yes, it's okay."],
  );

  assert.equal(hasConfirmedCallbackStorageConsent(correctedAndReconsented), true);
  assert.deepEqual(
    verifySpokenCallbackConsent(correctedAndReconsented, internationalNumber, details),
    { ok: true },
  );
});

test("validates the live Vapi artifact bot/user message shape", () => {
  const artifact = {
    messages: [
      {
        role: "bot",
        message: "I have a Test haircut appointment for Friday, December 18 at 9 AM with Jordan Miles, and the callback number is 415-555-1212. Are those details correct?",
      },
      { role: "user", message: "Yes" },
      {
        role: "bot",
        message: "May I save this number only for appointment-related contact?",
      },
      { role: "user", message: "Yes" },
    ],
  };

  assert.equal(hasConfirmedCallbackStorageConsent(artifact), true);
  assert.deepEqual(verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails), { ok: true });
});

test("recognizes a naturally phrased permission question split across assistant transcript fragments", () => {
  const artifact = transcript(
    ["assistant", "Would it be okay if I saved your phone number"],
    ["assistant", "for appointment-related contact?"],
    ["user", "Sounds good to me."],
  );
  assert.equal(hasConfirmedCallbackStorageConsent(artifact), true);
});

test("accepts natural no-mind answers only when the assistant asked whether the caller minds", () => {
  for (const reply of ["Yeah, I don't mind.", "Yes, I don't mind.", "Sure, I don't mind."]) {
    const artifact = transcript(validReadBack, validNumberReply, validPermissionQuestion, ["user", reply]);
    assert.equal(hasConfirmedCallbackStorageConsent(artifact), true, reply);
    assert.deepEqual(
      verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails),
      { ok: true },
      reply,
    );
  }

  const mindQuestion = ["assistant", "Would you mind if I called you about this appointment?"];
  for (const reply of ["No, I don't mind.", "No, not at all."]) {
    const artifact = transcript(validReadBack, validNumberReply, mindQuestion, ["user", reply]);
    assert.equal(hasConfirmedCallbackStorageConsent(artifact), true, reply);
    assert.deepEqual(
      verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails),
      { ok: true },
      reply,
    );
  }

  for (const [question, reply] of [
    [validPermissionQuestion, "No, I don't mind."],
    [validPermissionQuestion, "No, not at all."],
    [mindQuestion, "No, I don't mind, but don't save my number."],
    [mindQuestion, "Sure, I don't mind if you call, but do not keep the number."],
  ]) {
    assert.equal(
      hasConfirmedCallbackStorageConsent(transcript(question, ["user", reply])),
      false,
      reply,
    );
  }

  assert.equal(isClearBookingDetailConfirmation("Yeah, I don't mind."), false);
});

test("early callback-consent gate accepts only an immediate affirmative grant", () => {
  assert.equal(
    hasConfirmedCallbackStorageConsent(
      transcript(validPermissionQuestion, validPermissionReply),
    ),
    true,
  );
  assert.equal(
    hasConfirmedCallbackStorageConsent(
      transcript(validPermissionQuestion, ["user", "No, don't save it."]),
    ),
    false,
  );
  assert.equal(
    hasConfirmedCallbackStorageConsent(
      transcript(validPermissionQuestion, ["user", "What will you use it for?"], validPermissionReply),
    ),
    false,
  );
  assert.equal(
    hasConfirmedCallbackStorageConsent(
      transcript(validPermissionQuestion, validPermissionReply, ["user", "Actually, don't save it."]),
    ),
    false,
  );
  assert.equal(
    hasConfirmedCallbackStorageConsent(transcript(validReadBack, validNumberReply)),
    false,
  );
});

test("early callback-consent gate recognizes the isolated staging permission question", () => {
  const stagingQuestion = [
    "assistant",
    "May I save this test number only on the staging appointment record for verification?",
  ];
  assert.equal(
    hasConfirmedCallbackStorageConsent(
      transcript(stagingQuestion, validPermissionReply),
      true,
    ),
    true,
  );
  assert.equal(
    hasConfirmedCallbackStorageConsent(
      transcript(stagingQuestion, validPermissionReply),
      false,
    ),
    false,
  );
});

test("accepts a natural affirmative with a booking instruction after the separate callback permission question", () => {
  const artifact = transcript(
    validReadBack,
    validNumberReply,
    ["assistant", "May I have your permission to keep your phone number on file just for appointment-related contact?"],
    ["user", "Yes, book it, dude."],
  );

  assert.deepEqual(
    verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails),
    { ok: true },
  );
});

test("does not treat a booking instruction with a refusal as callback-storage consent", () => {
  const artifact = transcript(
    validReadBack,
    validNumberReply,
    validPermissionQuestion,
    ["user", "Yes, book it, dude, but don't save my number."],
  );

  assert.equal(
    verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails).ok,
    false,
  );
});

test("accepts ordinary booking confirmations with polite wording or a conversational address", () => {
  assert.equal(isClearBookingDetailConfirmation("Yes, please book it."), true);
  assert.equal(isClearBookingDetailConfirmation("Yes, book it, dude."), true);
  assert.equal(isClearBookingDetailConfirmation("Yes, book it, but the number is wrong."), false);
});

test("requires the full international country code in the spoken callback-number read-back", () => {
  const internationalPhone = "+919340286449";
  const internationalDetails = {
    serviceName: "Test haircut",
    date: "2026-12-18",
    time: "9:00 AM",
    customerName: "Jordan Miles",
  };
  const completeReadBack = [
    "assistant",
    "I have a Test haircut appointment for Friday, December 18 at 9 AM with Jordan Miles, and the callback number is +91 93402 86449. Are those details correct?",
  ];
  const missingCountryCode = [
    "assistant",
    "I have a Test haircut appointment for Friday, December 18 at 9 AM with Jordan Miles, and the callback number is 93402 86449. Are those details correct?",
  ];

  assert.equal(isCallbackReadBackQuestion(completeReadBack[1], "919340286449"), true);
  assert.equal(
    isCallbackReadBackQuestion(
      "The callback number is plus 91 93402 86449. Is that correct?",
      "919340286449",
    ),
    true,
  );
  assert.equal(isCallbackReadBackQuestion(missingCountryCode[1], "919340286449"), false);
  assert.deepEqual(
    verifySpokenCallbackConsent(
      transcript(
        completeReadBack,
        ["user", "Yes, that's correct."],
        ["assistant", "May I save this number only for appointment-related contact?"],
        ["user", "Yes"],
      ),
      internationalPhone,
      internationalDetails,
    ),
    { ok: true },
  );
});

test("accepts a broad range of everyday, colloquial, indirect, and multilingual affirmative replies in context", () => {
  const naturalAffirmatives = [
    "Yeah, man.",
    "Yeah, I approve. Now what?",
    "Yeah, I approve, what now?",
    "Yes, I do approve. What happens next?",
    "Yes, I approve. What should I do now?",
    "Yup, yup.",
    "Yessir.",
    "Yes ma'am.",
    "Uh-huh.",
    "Mm-hmm.",
    "Mhm.",
    "Well, that's fine.",
    "Honestly, that's totally fine with me.",
    "I reckon that's alright.",
    "I'd say that's fair.",
    "Oh yeah.",
    "Ah, okay.",
    "For sure.",
    "Totally.",
    "Cool.",
    "Awesome.",
    "Brilliant.",
    "Fantastic.",
    "Lovely.",
    "Right on.",
    "Uh-huh.",
    "Mm-hmm.",
    "That's no problem.",
    "It's no problem.",
    "Don't mind at all.",
    "I can work with it.",
    "I can live with it.",
    "You can call me on this number about the appointment.",
    "Have at it.",
    "Fire away.",
    "Do what you gotta do.",
    "I mean, sure.",
    "That's absolutely okay.",
    "It's perfectly fine.",
    "That'll work.",
    "That would work.",
    "Works on my end.",
    "That suits me.",
    "Suits me fine.",
    "Sounds reasonable.",
    "Sounds fair to me.",
    "That sounds ideal.",
    "Looks alright to me.",
    "That seems acceptable.",
    "I'm alright with that.",
    "I'm okay with this.",
    "It's not an issue.",
    "I don't see an issue.",
    "I don't see why not.",
    "I see no reason not to.",
    "I can't think of a reason not to.",
    "I don't have a problem with that.",
    "I wouldn't have a problem with that.",
    "I have no trouble with that.",
    "I have no reservations.",
    "I'm not bothered.",
    "I'm not fussed.",
    "I'm not against that.",
    "That doesn't bother me.",
    "This is no issue.",
    "No harm in that.",
    "No, no problem at all.",
    "No, that's no problem.",
    "I feel good about that.",
    "I give you the go-ahead.",
    "You may use this number for the appointment.",
    "I permit you to keep my number for the booking.",
    "Everything's fine by me.",
    "I'm more than happy to do that.",
    "That's a go from me.",
    "I'd be happy to do that.",
    "I'm good with you keeping my number.",
    "I can sign off on that.",
    "Thumbs up from me.",
    "You're good to go.",
    "I'm happy to proceed.",
    "If you're asking, yes.",
    "That's a green light.",

    "Haan.",
    "Si, claro.",

    "That's not a problem.",
    "It's not an issue.",
    "No problem whatsoever.",
    "No worries at all.",
    "No sweat.",
    "No bother.",
    "No biggie.",
    "No drama.",
    "I have no concerns.",
    "I have no qualms.",
    "I don't see an issue.",
    "I don't see why not.",
    "I can't see why not.",
    "Nothing wrong with that.",
    "Doesn't bother me.",
    "I'm not opposed to that.",
    "I'm not against that.",
    "I'm comfortable with that.",
    "I'm happy with that.",
    "I'm glad to do that.",
    "I'm down.",
    "I'm game.",
    "I'm up for it.",
    "I'm all for it.",
    "I can live with that.",
    "I can work with that.",
    "I can get on board with that.",
    "I can go along with that.",
    "I give you the green light.",
    "You have my permission.",
    "You have my okay.",
    "Consider it approved.",
    "Consider it done.",
    "That's a deal.",
    "Done deal.",
    "That's settled.",
    "Let's do it.",
    "Let's go ahead.",
    "Go right ahead.",
    "Go straight ahead.",
    "Please go ahead.",
    "Please proceed.",
    "Go on then.",
    "Carry on.",
    "Crack on.",
    "Knock yourself out.",
    "You're welcome to.",
    "You are welcome to keep it for this appointment.",
    "I'd be happy for you to do that.",
    "I'm happy for you to keep it for this booking.",
    "I don't mind you doing that.",
    "I don't mind if you do that.",
    "Not fussed.",
    "Not bothered.",
    "No, no problem at all.",
    "No, that's no problem.",
    "No hay problema.",
    "No me importa.",
    "Sin problema.",
    "Claro.",
    "Claro que sí.",
    "Por supuesto.",
    "De acuerdo.",
    "Está bien.",
    "Vale.",
    "Adelante.",
    "Perfecto.",
    "Sí, claro.",
    "Pas de problème.",
    "Pas de souci.",
    "Bien sûr.",
    "D'accord.",
    "Oui.",
    "Allez-y.",
    "Kein Problem.",
    "Ja, natürlich.",
    "Einverstanden.",
    "Sem problema.",
    "Com certeza.",
    "Tudo bem.",
    "Pode fazer.",
    "Haan ji.",
    "Bilkul.",
    "Theek hai.",
    "Koi dikkat nahi.",
    "Koi problem nahi.",
  ];

  for (const reply of naturalAffirmatives) {
    const artifact = transcript(
      validReadBack,
      validNumberReply,
      validPermissionQuestion,
      ["user", reply],
    );
    assert.deepEqual(
      verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails),
      { ok: true },
      reply,
    );
  }
});

test("does not accept hesitant, conditional, sarcastic, unrelated, or refusing replies as consent", () => {
  const nonAffirmatives = [
    "No.",
    "Nope.",
    "No, thanks.",
    "Absolutely not.",
    "Maybe.",
    "Yeah, I approve, but what if I change my mind?",
    "Yes, I approve? Actually, no.",
    "Yeah, I approve, but don't save it. What now?",
    "Perhaps.",
    "I guess so.",
    "I suppose that's fine.",
    "I think so.",
    "Probably.",
    "I'm not sure.",
    "I'm unsure.",
    "It depends.",
    "Whatever.",
    "Fine, whatever.",
    "Yeah, whatever.",
    "Sure, whatever you say.",
    "Whatever you think is best.",
    "Yes, but only if you don't keep it.",
    "Do whatever.",
    "If you say so.",
    "I don't know.",
    "Not really.",
    "I'd rather not.",
    "Only if you delete it tomorrow.",
    "Yes, but don't save it.",
    "Yeah, but not for calls.",
    "Sure, unless I change my mind.",
    "That's fine, however don't keep it.",
    "Sounds okay, but not for marketing.",
    "I agree, but only if you don't store it.",
    "I'm comfortable with that only if you delete it right away.",
    "I don't want you to use my number.",
    "Don't keep my number.",
    "Stop, I changed my mind.",
    "What exactly will you do with it?",
    "Can you explain that first?",
    "Why do you need it?",
    "I can give it to you, but I don't agree to keeping it.",
    "No problem, but don't retain it.",
    "No worries, but don't call me.",
    "No hay problema, pero no guardes mi número.",
    "Pas de problème, mais ne gardez pas mon numéro.",
    "Kein Problem, aber bitte speichern Sie meine Nummer nicht.",
    "Sem problema, mas não guarde meu número.",
    "Maybe later.",
    "Not today.",
    "I'm good, thanks.",
  ];

  for (const reply of nonAffirmatives) {
    const artifact = transcript(
      validReadBack,
      validNumberReply,
      validPermissionQuestion,
      ["user", reply],
    );
    assert.equal(
      verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails).ok,
      false,
      reply,
    );
  }
});

test("accepts ordinary conversational affirmatives after a standalone callback permission question", () => {
  const naturalAffirmatives = [
    "That's fine with me.",
    "That'd be absolutely fine.",
    "Sounds good to me.",
    "That works for me.",
    "All good.",
    "I'm good with that.",
    "I have no issue with that.",
    "I have no objection.",
    "No issues at all.",
    "Go for it.",
    "By all means.",
    "Be my guest.",
    "Do what you need to do.",
    "Do whatever you need to do.",
    "Sure thing.",
    "Absolutely, thanks.",
    "Yeah, that sounds good.",
    "Okay, that's alright.",
    "Yep, you can do that.",
    "Not a problem.",
  ];

  for (const reply of naturalAffirmatives) {
    const artifact = transcript(
      validReadBack,
      validNumberReply,
      validPermissionQuestion,
      ["user", reply],
    );
    assert.deepEqual(
      verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails),
      { ok: true },
      reply,
    );
  }
});

test("does not turn hesitation, conditions, questions, or refusals into natural-language consent", () => {
  const nonAffirmatives = [
    "Maybe.",
    "I guess that's okay.",
    "I think so.",
    "Probably.",
    "Only if you don't retain it.",
    "Yes, but don't keep it.",
    "Yes, that's fine, but not for calls.",
    "I don't want you to use it.",
    "Whatever.",
    "What will you use it for?",
  ];

  for (const reply of nonAffirmatives) {
    const artifact = transcript(
      validReadBack,
      validNumberReply,
      validPermissionQuestion,
      ["user", reply],
    );
    assert.equal(
      verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails).ok,
      false,
      reply,
    );
  }
});

test("accepts the complete read-back and separate appointment-only permission sequence", () => {
  const artifact = transcript(
    validReadBack,
    validNumberReply,
    validPermissionQuestion,
    validPermissionReply,
  );
  assert.deepEqual(verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails), { ok: true });
});

test("accepts natural ordinal dates in the exact booking recap", () => {
  const details = {
    serviceName: "Test haircut",
    date: "2026-12-29",
    time: "9:00 AM",
    customerName: "Jordan Miles",
  };
  for (const recap of [
    "I have a Test haircut appointment for Tuesday, December 29th at 9 AM with Jordan Miles, callback 415-555-1212. Are those details correct?",
    "I have a Test haircut appointment for Tuesday, December twenty ninth at 9 AM with Jordan Miles, callback 415-555-1212. Are those details correct?",
    "I have a Test haircut appointment for Tuesday the 29th of December at 9 AM with Jordan Miles, callback 415-555-1212. Are those details correct?",
    "I have a Test haircut appointment for the twenty ninth of December at 9 AM with Jordan Miles, callback 415-555-1212. Are those details correct?",
  ]) {
    assert.deepEqual(
      verifySpokenCallbackConsent(
        transcript(
          ["assistant", recap],
          validNumberReply,
          validPermissionQuestion,
          validPermissionReply,
        ),
        callbackNumber,
        details,
      ),
      { ok: true },
      recap,
    );
  }
});

test("still rejects an ordinal date for the wrong calendar day", () => {
  const details = {
    serviceName: "Test haircut",
    date: "2026-12-29",
    time: "9:00 AM",
    customerName: "Jordan Miles",
  };
  const artifact = transcript(
    [
      "assistant",
      "I have a Test haircut appointment for Tuesday, December 30th at 9 AM with Jordan Miles, callback 415-555-1212. Are those details correct?",
    ],
    validNumberReply,
    validPermissionQuestion,
    validPermissionReply,
  );
  assert.equal(verifySpokenCallbackConsent(artifact, callbackNumber, details).ok, false);
});

test("accepts natural month abbreviations and spoken ampersand service names", () => {
  const details = {
    serviceName: "Wash & Blow-Dry",
    date: "2026-12-18",
    time: "9:30 AM",
    customerName: "Avery O'Neil",
  };
  const artifact = transcript(
    ["assistant", "For Fri, Dec 18 at 9:30 AM, I've got Wash and Blow-Dry for Avery O'Neil, callback 415-555-1212. Are those details correct?"],
    validNumberReply,
    validPermissionQuestion,
    validPermissionReply,
  );

  assert.deepEqual(verifySpokenCallbackConsent(artifact, callbackNumber, details), { ok: true });
});

test("rejects a callback-number confirmation that omits or changes booking details", () => {
  const incompleteOrChangedRecaps = [
    "I have a Beard trim appointment for Friday, December 18 at 9 AM with Jordan Miles, and the callback number is 415-555-1212. Are those details correct?",
    "I have a Test haircut appointment for Saturday, December 19 at 9 AM with Jordan Miles, and the callback number is 415-555-1212. Are those details correct?",
    "I have a Test haircut appointment for Friday, December 18 at 9:15 AM with Jordan Miles, and the callback number is 415-555-1212. Are those details correct?",
    "I have a Test haircut appointment for Friday, December 18 at 9 AM with Taylor Smith, and the callback number is 415-555-1212. Are those details correct?",
  ];

  for (const recap of incompleteOrChangedRecaps) {
    const artifact = transcript(
      ["assistant", recap],
      validNumberReply,
      validPermissionQuestion,
      validPermissionReply,
    );
    assert.equal(verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails).ok, false, recap);
  }
});

test("accepts the complete isolated staging fixture recap and staging-only consent", () => {
  const stagingPhone = "+12025550143";
  const stagingDetails = {
    serviceName: "Test haircut",
    date: "2026-12-18",
    time: "9:00 AM",
    customerName: "Staging Test Customer",
  };
  const stagingTranscript = transcript(
    [
      "assistant",
      "I have a Test haircut appointment for Friday, December 18 at 9 AM for Staging Test Customer, using the non-routable test number 202-555-0143. Are those details correct?",
    ],
    ["user", "Yes"],
    [
      "assistant",
      "May I save this test number only on the staging appointment record for verification?",
    ],
    ["user", "Yes"],
  );

  assert.deepEqual(
    verifySpokenCallbackConsent(stagingTranscript, stagingPhone, stagingDetails, true),
    { ok: true },
  );
  assert.equal(
    verifySpokenCallbackConsent(stagingTranscript, stagingPhone, stagingDetails).ok,
    false,
  );
});

test("accepts the live staging consent flow when Vapi splits the read-back and the caller gives explicit permission", () => {
  const stagingPhone = "+12025550143";
  const stagingDetails = {
    serviceName: "Haircut - $25 - 30 minutes",
    date: "2026-12-28",
    time: "11:00 AM",
    customerName: "Staging Test Customer",
  };
  const stagingTranscript = transcript(
    [
      "assistant",
      "11 AM is available for the haircut on Monday, December 28. For the staging test, I'll use Staging Test Customer and the callback number 202-555.",
    ],
    [
      "assistant",
      "0143, which is a fictional non-routable number saved only on the isolated staging appointment record and cannot receive calls. Are these details correct?",
    ],
    ["user", "Yeah."],
    [
      "assistant",
      "May I save this test number only on the staging appointment record for verification?",
    ],
    [
      "user",
      "Yes, I give permission to save this test number for this test appointment.",
    ],
  );

  assert.equal(hasConfirmedCallbackStorageConsent(stagingTranscript, true), true);
  assert.deepEqual(
    verifySpokenCallbackConsent(stagingTranscript, stagingPhone, stagingDetails, true),
    { ok: true },
  );
});

test("accepts the explicit consent phrase but rejects the assistant's misread staging test number", () => {
  const stagingPhone = "+12025550143";
  const stagingDetails = {
    serviceName: "Haircut - $25 - 30 minutes",
    date: "2026-12-28",
    time: "11:00 AM",
    customerName: "Staging Test Customer",
  };
  const stagingTranscript = transcript(
    [
      "assistant",
      "11 AM is available for the haircut on Monday, December 28. For the staging test, I'll use Staging Test Customer and the callback number 202-550.",
    ],
    [
      "assistant",
      "0143, which is a fictional non-routable number saved only on the isolated staging appointment record and cannot receive calls. Are these details correct?",
    ],
    ["user", "Yeah."],
    [
      "assistant",
      "May I save this test number only on the staging appointment record for verification?",
    ],
    [
      "user",
      "Yes, I give permission to save this test number for this test appointment.",
    ],
  );

  assert.equal(hasConfirmedCallbackStorageConsent(stagingTranscript, true), true);
  const result = verifySpokenCallbackConsent(
    stagingTranscript,
    stagingPhone,
    stagingDetails,
    true,
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.message, /complete callback number was not read back/i);
  }
});

test("accepts staging booking consent without reciting the server-assigned test number", () => {
  const stagingPhone = "+12025550143";
  const stagingDetails = {
    serviceName: "Haircut - $25 - 30 minutes",
    date: "2026-12-28",
    time: "11:00 AM",
    customerName: "Staging Test Customer",
  };
  const stagingTranscript = transcript(
    [
      "assistant",
      "For the staging test, I'll use Staging Test Customer and our fixed fictional non-routable Staging test number. I have a Haircut for Monday, December 28 at 11 AM. Are those booking details correct?",
    ],
    ["user", "Yeah."],
    [
      "assistant",
      "May I save this test number only on the staging appointment record for verification?",
    ],
    [
      "user",
      "Yes, I give permission to save this test number for this test appointment.",
    ],
  );

  assert.equal(hasConfirmedCallbackStorageConsent(stagingTranscript, true), true);
  assert.deepEqual(
    verifySpokenCallbackConsent(stagingTranscript, stagingPhone, stagingDetails, true),
    { ok: true },
  );
});

test("rejects a spoken staging number that differs from the fixed server fixture", () => {
  const stagingPhone = "+12025550143";
  const stagingDetails = {
    serviceName: "Haircut - $25 - 30 minutes",
    date: "2026-12-28",
    time: "11:00 AM",
    customerName: "Staging Test Customer",
  };
  const wrongNumberTranscript = transcript(
    [
      "assistant",
      "For Staging Test Customer, I have a Haircut for Monday, December 28 at 11 AM and callback number 202-550-0143. Are those details correct?",
    ],
    ["user", "Yes."],
    [
      "assistant",
      "May I save this test number only on the staging appointment record for verification?",
    ],
    ["user", "Yes, I give permission to save this test number for this test appointment."],
  );

  const result = verifySpokenCallbackConsent(
    wrongNumberTranscript,
    stagingPhone,
    stagingDetails,
    true,
  );
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.message, /complete callback number was not read back/i);
});

test("rejects a permission question without a preceding callback-number read-back", () => {
  const artifact = transcript(validPermissionQuestion, validPermissionReply);
  assert.equal(verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails).ok, false);
});

test("rejects a read-back containing a different callback number", () => {
  const artifact = transcript(
    ["assistant", "I have a Test haircut appointment for Friday, December 18 at 9 AM with Jordan Miles, and the callback number is 415-555-1213. Are those details correct?"],
    validNumberReply,
    validPermissionQuestion,
    validPermissionReply,
  );
  assert.equal(verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails).ok, false);
});

test("tolerates benign assistant filler before the caller confirms the number read-back", () => {
  const artifact = transcript(
    validReadBack,
    ["assistant", "I can help with that."],
    validNumberReply,
    validPermissionQuestion,
    validPermissionReply,
  );
  assert.deepEqual(verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails), { ok: true });
});

test("rejects a number confirmation that is later retracted", () => {
  const artifact = transcript(
    validReadBack,
    validNumberReply,
    ["user", "Actually, that number is wrong."],
    validPermissionQuestion,
    validPermissionReply,
  );
  assert.equal(verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails).ok, false);
});

test("requires the first reply after the separate permission question to be affirmative", () => {
  const artifact = transcript(
    validReadBack,
    validNumberReply,
    validPermissionQuestion,
    ["user", "What will you use it for?"],
    validPermissionReply,
  );
  assert.equal(verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails).ok, false);
});

test("rejects a direct refusal to callback-number storage permission", () => {
  const artifact = transcript(
    validReadBack,
    validNumberReply,
    validPermissionQuestion,
    ["user", "No, don't save it."],
  );
  const result = verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails);
  assert.equal(result.ok, false);
  assert.match(result.message, /clear affirmative reply/i);
});

test("rejects a permission that is later retracted", () => {
  const artifact = transcript(
    validReadBack,
    validNumberReply,
    validPermissionQuestion,
    validPermissionReply,
    ["user", "Actually, don't save it."],
  );
  assert.equal(verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails).ok, false);
});

test("accepts natural confirmation wording for booking details without treating it as storage consent", () => {
  for (const reply of [
    "That's correct.",
    "Yeah, correct.",
    "Yes, that's right.",
    "Looks good to me.",
    "Sounds good.",
    "Perfect.",
    "You got it.",
    "That's the one.",
    "Everything looks right.",
  ]) {
    assert.equal(isClearBookingDetailConfirmation(reply), true, reply);
  }
  assert.equal(isClearBookingDetailConfirmation("No, that's not correct."), false);
  assert.equal(isClearAffirmativeConsent("That's correct."), false);
});

test("accepts the actual staging recap and later non-revoking remarks without reopening confirmation", () => {
  const stagingPhone = "+12025550143";
  const stagingDetails = {
    serviceName: "Haircut - $25 - 30 minutes",
    date: "2026-12-28",
    time: "10:00 AM",
    customerName: "Staging Test Customer",
  };
  const artifact = transcript(
    [
      "assistant",
      "I can do 10 AM on Monday, December 28, for a haircut. The callback number will be 202-555-0143. That's a non-working test number. I'll use the synthetic name Staging Test Customer. Please confirm these details are correct.",
    ],
    ["assistant", "Haircut."],
    ["assistant", "Monday, December 28, at 10 AM, Staging Test Customer, 202-555-0143."],
    ["user", "That's correct."],
    [
      "assistant",
      "May I save this test number only on the staging appointment record for verification?",
    ],
    ["user", "Yes."],
    ["assistant", "Thank you. I will place that booking now."],
    ["user", "You said it already."],
    ["user", "Now book."],
  );

  assert.deepEqual(
    verifySpokenCallbackConsent(artifact, stagingPhone, stagingDetails, true),
    { ok: true },
  );
});

test("rejects an earlier refusal even if the assistant repeats the recap and obtains another yes", () => {
  const stagingPhone = "+12025550143";
  const stagingDetails = {
    serviceName: "Haircut - $25 - 30 minutes",
    date: "2026-12-28",
    time: "10:00 AM",
    customerName: "Staging Test Customer",
  };
  const artifact = transcript(
    [
      "assistant",
      "I have a Haircut appointment for Monday, December 28 at 10 AM for Staging Test Customer, and the callback number is 202-555-0143. Are those details correct?",
    ],
    ["user", "No, that's not correct."],
    [
      "assistant",
      "Let me read that back again: Haircut on Monday, December 28 at 10 AM for Staging Test Customer, callback number 202-555-0143. Is that correct?",
    ],
    ["user", "Yes, that's correct."],
    [
      "assistant",
      "May I save this test number only on the staging appointment record for verification?",
    ],
    ["user", "Yes."],
  );

  const result = verifySpokenCallbackConsent(artifact, stagingPhone, stagingDetails, true);
  assert.equal(result.ok, false);
  assert.match(result.message, /caller has not clearly confirmed the callback-number read-back/i);
});

test("rejects a second confirmation question after the caller grants storage permission", () => {
  const stagingPhone = "+12025550143";
  const stagingDetails = {
    serviceName: "Haircut - $25 - 30 minutes",
    date: "2026-12-28",
    time: "10:00 AM",
    customerName: "Staging Test Customer",
  };
  const artifact = transcript(
    [
      "assistant",
      "I have a Haircut appointment for Monday, December 28 at 10 AM for Staging Test Customer, and the callback number is 202-555-0143. Are those details correct?",
    ],
    ["user", "Yes, that's correct."],
    [
      "assistant",
      "May I save this test number only on the staging appointment record for verification?",
    ],
    ["user", "Yes."],
    ["assistant", "I need to confirm the callback number. Is 202-555-0143 correct?"],
    ["user", "Yes, that's correct."],
  );

  const result = verifySpokenCallbackConsent(artifact, stagingPhone, stagingDetails, true);
  assert.equal(result.ok, false);
  assert.match(result.message, /asked another question after the caller granted permission/i);
});

test("treats a later 'No, that's correct' as a terminal refusal after an earlier yes", () => {
  const artifact = transcript(
    [
      "assistant",
      "I can do Haircut at 10 AM on Monday, December 28. The customer name is Staging Test Customer and the callback test number is 202-555-0143. Are those details correct?",
    ],
    ["user", "Yes, that's correct."],
    [
      "assistant",
      "May I save this test number only on the staging appointment record for verification?",
    ],
    ["user", "Yes."],
    ["assistant", "Would you like me to continue with the booking?"],
    ["user", "No, that's correct."],
  );

  assert.deepEqual(
    verifySpokenCallbackConsent(
      artifact,
      "+12025550143",
      {
        serviceName: "Haircut - $25 - 30 minutes",
        date: "2026-12-28",
        time: "10:00 AM",
        customerName: "Staging Test Customer",
      },
      true,
    ),
    {
      ok: false,
      message: "The live conversation does not show a clear affirmative reply after the staging test-number question. Do not create the staging appointment until the caller clearly agrees.",
    },
  );
});

test("rejects missing or malformed transcript artifacts", () => {
  assert.equal(verifySpokenCallbackConsent(null, callbackNumber, bookingDetails).ok, false);
  assert.equal(verifySpokenCallbackConsent({ messages: [{ role: "user", message: "Yes" }] }, callbackNumber, bookingDetails).ok, false);
});


test("accepts explicit caller consent volunteered with the phone number before the booking recap", () => {
  const stagingPhone = "+12025550143";
  const stagingDetails = {
    serviceName: "Haircut - $25 - 30 minutes",
    date: "2026-12-29",
    time: "10 AM",
    customerName: "Staging Test Customer",
  };
  const artifact = transcript(
    [
      "user",
      "My phone number is 202-555-0143. I consent to saving these test details. Please check availability and book the appointment if available.",
    ],
    ["assistant", "That time is available."],
    [
      "assistant",
      "I'll book a haircut for Tuesday, December 29, 2026, at 10 AM, for Staging Test Customer.",
    ],
    ["assistant", "Is that correct?"],
    ["user", "Yes."],
    ["user", "Please book it."],
  );

  assert.equal(hasConfirmedCallbackStorageConsent(artifact, true), true);
  assert.deepEqual(
    verifySpokenCallbackConsent(artifact, stagingPhone, stagingDetails, true),
    { ok: true },
  );
});

test("accepts a caller's natural upfront permission wording for an ordinary appointment", () => {
  const details = {
    serviceName: "Test haircut",
    date: "2026-12-29",
    time: "10 AM",
    customerName: "Jordan Miles",
  };
  const artifact = transcript(
    ["user", "My number is 415-555-1212. I authorize you to keep it for this appointment."],
    [
      "assistant",
      "I have a Test haircut for Tuesday, December 29 at 10 AM with Jordan Miles, callback 415-555-1212. Is that correct?",
    ],
    ["user", "Yep, sounds good."],
    ["user", "Please book it."],
  );

  assert.equal(hasConfirmedCallbackStorageConsent(artifact), true);
  assert.deepEqual(
    verifySpokenCallbackConsent(artifact, callbackNumber, details),
    { ok: true },
  );
});

test("accepts explicit volunteered consent with an adverb and the business name before the read-back", () => {
  const details = {
    serviceName: "Haircut - $25 - 30 minutes",
    date: "2027-01-04",
    time: "10 AM",
    customerName: "Fabry Test Customer",
  };
  const artifact = transcript(
    [
      "user",
      "Yes, please book that 30-minute slot. My name is Fabry Test Customer. My callback number is 415-555-1212.",
    ],
    [
      "user",
      "And yes, I explicitly consent to Fabry saving my callback number for this appointment.",
    ],
    [
      "assistant",
      "That's a Haircut for Fabry Test Customer on Monday, January 4 at 10 AM, and your callback number is 415-555-1212. Does that all look correct?",
    ],
    ["user", "Yes."],
  );

  assert.equal(hasConfirmedCallbackStorageConsent(artifact), true);
  assert.deepEqual(
    verifySpokenCallbackConsent(artifact, callbackNumber, details),
    { ok: true },
  );

  const qualified = transcript(
    [
      "user",
      "My callback number is 415-555-1212. I explicitly consent to Fabry saving my callback number for this appointment, but do not use it for anything else.",
    ],
  );
  assert.equal(hasConfirmedCallbackStorageConsent(qualified), false);
});

test("a later refusal or number correction overrides volunteered upfront consent", () => {
  const stagingPhone = "+12025550143";
  const stagingDetails = {
    serviceName: "Haircut - $25 - 30 minutes",
    date: "2026-12-29",
    time: "10 AM",
    customerName: "Staging Test Customer",
  };
  const artifact = transcript(
    [
      "user",
      "My phone number is 202-555-0143. I consent to saving these test details.",
    ],
    [
      "assistant",
      "I'll book a haircut for Tuesday, December 29, 2026, at 10 AM, for Staging Test Customer. Is that correct?",
    ],
    ["user", "Yes."],
    ["user", "Actually, don't save my details."],
  );

  assert.equal(hasConfirmedCallbackStorageConsent(artifact, true), false);
  assert.equal(
    verifySpokenCallbackConsent(artifact, stagingPhone, stagingDetails, true).ok,
    false,
  );
});

test("does not treat a booking request or an unscoped data-saving statement as callback consent", () => {
  const noConsent = transcript(
    ["user", "My phone number is 415-555-1212. Please book me for Tuesday."],
  );
  const unscoped = transcript(
    ["user", "I consent to saving these details."],
  );

  assert.equal(hasConfirmedCallbackStorageConsent(noConsent), false);
  assert.equal(hasConfirmedCallbackStorageConsent(unscoped), false);
});


test("accepts common natural-language ways callers volunteer scoped storage permission", () => {
  for (const wording of [
    "I agree to saving my phone number for this appointment.",
    "I'm okay with you saving my phone number for this appointment.",
    "I don't mind you saving this number for the booking.",
    "No problem, you can save this number with the appointment.",
    "It's okay to save my phone number for the appointment.",
    "I'm happy for you to save my phone number for the appointment.",
    "I'm happy with you saving my number for the booking.",
    "You can call me on this number about the appointment.",
    "Feel free to contact me at this number if anything changes with the booking.",
    "I'm fine with you using my phone number for appointment updates.",
    "That's fine, you can reach me on this number about my booking.",
    "I don't mind if you call me on this number for the appointment.",
    "I'm happy for you to call me on this number for the appointment.",
    "I agree to you using this number for appointment updates.",
    "I authorize you to call me on this number about the appointment.",
    "I consent to you using this number to contact me about the booking.",
    "I'm happy for you to use this number for the appointment.",
    "I agree, you can use this number for appointment updates.",
    "My cell is 415-555-1212. You can call me on it about my appointment.",
    "My mobile is 415-555-1212. Feel free to contact me about the booking.",
  ]) {
    assert.equal(isClearAffirmativeConsent(wording), true, wording);
    assert.equal(
      hasConfirmedCallbackStorageConsent(
        transcript(["user", "My phone number is 415-555-1212. " + wording]),
      ),
      true,
      wording,
    );
  }
});

test("does not treat appointment-contact permission as consent after the caller limits or refuses storage", () => {
  for (const wording of [
    "You can call me about the appointment, but do not save my number.",
    "I'm fine with you keeping my number only if you don't store it.",
    "I don't mind if you call me on this number, but don't save it.",
    "Feel free to contact me for marketing and promotions.",
  ]) {
    const artifact = transcript([
      "user",
      "My phone number is 415-555-1212. " + wording,
    ]);
    assert.equal(hasConfirmedCallbackStorageConsent(artifact), false, wording);
  }
});

test("a later request not to call, contact, or retain the number overrides earlier permission", () => {
  const details = {
    serviceName: "Test haircut",
    date: "2026-12-29",
    time: "10 AM",
    customerName: "Jordan Miles",
  };
  const withdrawals = [
    "Please don't call me on that number.",
    "Don't contact me about this appointment.",
    "No need to save or use my number.",
    "Stop calling me.",
    "I no longer want you to use this number.",
  ];

  for (const withdrawal of withdrawals) {
    const artifact = transcript(
      ["user", "My phone number is 415-555-1212. You can call me on this number about the appointment."],
      [
        "assistant",
        "I have a Test haircut for Tuesday, December 29 at 10 AM with Jordan Miles, callback 415-555-1212. Is that correct?",
      ],
      ["user", "Yes, that's correct."],
      ["user", withdrawal],
    );

    assert.equal(hasConfirmedCallbackStorageConsent(artifact), false, withdrawal);
    assert.equal(
      verifySpokenCallbackConsent(artifact, callbackNumber, details).ok,
      false,
      withdrawal,
    );
  }
});

test("accepts a natural no-problem response to the separate appointment-contact permission question", () => {
  const details = {
    serviceName: "Test haircut",
    date: "2026-12-29",
    time: "10 AM",
    customerName: "Jordan Miles",
  };
  const artifact = transcript(
    [
      "assistant",
      "I have a Test haircut for Tuesday, December 29 at 10 AM with Jordan Miles, callback 415-555-1212. Is that correct?",
    ],
    ["user", "Yes, that's correct."],
    [
      "assistant",
      "May I keep this number only for appointment-related contact?",
    ],
    ["user", "I have no problem with that."],
    ["assistant", "Thank you."],
  );

  assert.equal(hasConfirmedCallbackStorageConsent(artifact), true);
  assert.deepEqual(
    verifySpokenCallbackConsent(artifact, callbackNumber, details),
    { ok: true },
  );
});



test("accepts natural 'no, that is fine' answers only when the assistant asked whether the caller minds", () => {
  const mindQuestion = [
    "assistant",
    "Would you mind if I called you about this appointment?",
  ];
  for (const reply of ["No, that's fine.", "No, that is fine with me.", "No, it's okay."]) {
    const artifact = transcript(validReadBack, validNumberReply, mindQuestion, ["user", reply]);
    assert.equal(hasConfirmedCallbackStorageConsent(artifact), true, reply);
    assert.deepEqual(
      verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails),
      { ok: true },
      reply,
    );
  }

  for (const reply of ["No, that's fine.", "No, that is fine with me.", "No, it's okay."]) {
    const artifact = transcript(
      validReadBack,
      validNumberReply,
      validPermissionQuestion,
      ["user", reply],
    );
    assert.equal(hasConfirmedCallbackStorageConsent(artifact), false, reply);
  }
});

test("does not accept broad-purpose replies to an appointment-only callback permission question", () => {
  for (const reply of [
    "Yes, you can use this number for marketing and appointment updates.",
    "No problem, feel free to contact me about offers.",
    "Sure, you may keep my number for future contact.",
    "I agree to saving this number for the appointment and promotions.",
  ]) {
    const artifact = transcript(
      validReadBack,
      validNumberReply,
      validPermissionQuestion,
      ["user", reply],
    );
    assert.equal(hasConfirmedCallbackStorageConsent(artifact), false, reply);
    assert.equal(
      verifySpokenCallbackConsent(artifact, callbackNumber, bookingDetails).ok,
      false,
      reply,
    );
  }
});
