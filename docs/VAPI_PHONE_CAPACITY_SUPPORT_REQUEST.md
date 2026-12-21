# Vapi support outcome — separate Staging and Production phone numbers

**Last updated:** December 21, 2026  
**Status:** The core entitlement question is answered in writing by Manish at Vapi Support. An imported Twilio number owned by Febily does **not** consume the Usage Only included Vapi-managed phone-number allowance. No number has been purchased or imported, no plan has been upgraded, and no Production phone route has been enabled.

## Written confirmation from Vapi Support — December 21, 2026

The reply was received in the existing thread **“Febily Production – Urgent Twilio Phone Number and Usage Only Clarification”** from support@vapi.ai.

Vapi confirmed:

1. A Twilio number imported using Febily's own Twilio account does **not** count against the one included Vapi phone number. The allowance applies only to numbers purchased through Vapi.
2. A phone number can be associated with only **one Vapi organization at a time**. The Staging number cannot be attached to both Staging and Production simultaneously.
3. Vapi does not charge a monthly fee for an imported number. Calls remain subject to the standard Usage Only per-minute Vapi charges; Twilio bills Febily directly for the number rental and call minutes.
4. Vapi's recommended arrangement is to leave the existing Staging number as-is, obtain a **second Twilio number**, import that second number into the **Production** Vapi organization, and connect it to the Production assistant. No Vapi package upgrade is required.

Vapi also mentioned that a Twilio Elastic SIP Trunk may offer lower carrier charges than its standard Twilio integration. They did not provide a specific SIP Trunk price or implementation steps in this reply; treat that as an optional future cost-optimisation investigation, not a requirement for the first release.

## Decision and cost interpretation

- The lowest-cost supported two-environment arrangement confirmed by Vapi is **existing Staging number unchanged + a separate Twilio-owned number imported into Production**, while retaining Usage Only.
- No additional Vapi monthly number-rental charge applies to that imported number. Usage Only assistant-minute, model, voice, transcription, and other applicable Vapi charges continue.
- Twilio separately bills the number rental and carrier call minutes. Twilio account, number country/type, call direction, and usage determine those charges.
- Vapi's reply did not itemise every inbound/outbound transport rate or explain whether the transport reference rates on its public pricing page are separate from, included in, or otherwise reconciled with the Twilio direct invoice. Do not add public reference rates on top of Twilio's invoice as a second charge without a written call-path breakdown. A detailed per-leg cost comparison can be requested later if needed; it does not change the confirmed number-entitlement decision.
- As a historical planning reference only, the December 20, 2026 check of Twilio's US Voice pricing page showed a US local number at $1.15/month, local inbound at $0.0085/minute, and US/Canada outbound at $0.014/minute. Recheck the account's live price before purchasing; these are not a quote or a purchase approval.
- **Do not buy Core or Pro just to obtain another number.** Vapi explicitly confirmed the imported-number route does not require a package upgrade.

## Febily code compatibility — already implemented

The release branch already supports the imported Twilio flow. No new phone-import feature is needed for this confirmed arrangement.

- The existing POST /api/vapi/phone-number route accepts Vapi phone objects whose provider is 'twilio'.
- The route verifies that the imported phone is active, has a valid E.164 number, belongs to the configured Vapi organization, and is compatible with the business-owned assistant and webhook/credential configuration.
- The mapping is business-scoped. The database and route enforce one active number per business and global uniqueness for the provider phone-number ID and E.164 number. The handler will not silently move a number already associated with a different organization/business.
- **Production implication:** the Twilio number must be imported under the **Febily Production Vapi organization** so its orgId matches Production's configured VAPI_ORG_ID. The existing Staging number and its mapping must remain untouched.
- The import and Febily mapping are two separate steps: first Vapi imports the Twilio number; later, after a separately authorized purchase/import and release approval, Febily's Business Setup flow can link the imported Vapi phone-number ID to the Production business. Do not enable Production phone-launch flags or attach a live customer route as part of this entitlement check.

## Owner action boundary

No owner action is required to record or implement the support answer. The next owner action will be needed only if/when the owner chooses to acquire the second Twilio number and authorizes its import. Until then:

- Do not buy or import a number.
- Do not move, delete, or disconnect the existing Apex Style Studio Staging number.
- Do not upgrade Vapi or purchase a SIP Trunk.
- Do not enable VAPI_PHONE_LAUNCH_ENABLED or VAPI_PRODUCTION_PHONE_LAUNCH_ENABLED.
- Do not place a paid Production test call or connect a customer caller ID.

## Inquiry archive

The December 20 email asked Vapi to confirm whether a customer-owned Twilio import consumes the included Vapi number entitlement, whether it can be used in the separate Production organization while Staging remains connected, what provider charges apply, and the cheapest supported arrangement. The December 21 reply resolves the first three core questions and recommends the separate-number setup. The detailed per-leg telephony rate comparison remains optional follow-up, not a blocker to the basic entitlement decision.

## References

- [Vapi current pricing](https://vapi.ai/pricing)
- [Vapi billing and Success Packages](https://docs.vapi.ai/billing/pricing-and-success-packages)
- [Vapi Twilio import guide](https://docs.vapi.ai/phone-numbers/import-twilio)
- [Twilio US Voice pricing](https://www.twilio.com/en-us/voice/pricing/us)
