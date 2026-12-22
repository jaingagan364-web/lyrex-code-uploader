# Vapi support inquiry — phone-number entitlement and BYO import

**Status:** Vapi Support sent a substantive written reply on December 21, 2026. It confirms that an imported number from Febily's own Twilio account does **not** count against Usage Only's one Vapi-purchased number; the number can be placed in Production while Staging retains its own number; imported numbers have no Vapi monthly rental fee; Vapi Usage Only per-minute charges still apply; and Twilio bills its own number rental and call minutes directly. Vapi recommends a separate Production Twilio number and says no Vapi package upgrade is required. No number has been purchased or imported, and no paid action is authorized.  
**Submission note:** The December 20 email asked the four core entitlement, organization, cost, and low-cost-setup questions. The December 21 reply answered the entitlement and organization questions, but did not give a complete per-minute billing breakdown for the pricing-page transport reference rates.  
**Do not attach:** API keys, Twilio Auth Tokens, account secrets, customer numbers, or screenshots containing credentials.

## Detailed inquiry reference (not a verbatim copy of the sent email)

**Subject:** Clarification: imported Twilio number and Usage Only phone-number entitlement

Hello Vapi Support,

We are building Febily, a multi-business AI receptionist for US salons and barber shops.

Our current Vapi subscription is on Usage Only. The Dashboard currently shows one included Vapi phone number and two organizations at capacity. One Vapi-managed number is already assigned to our Staging business, and we need to preserve that existing Staging route. Our Production organization does not yet have a customer phone number assigned.

Before we choose a production phone-number setup, could you please confirm:

1. Does a phone number imported from our own Twilio account count against the subscription's included **Vapi phone numbers** allowance (currently one on Usage Only), or is that allowance only for Vapi-managed numbers?
2. Are imported Twilio numbers and Vapi-managed numbers counted together across all organizations under the same subscription?
3. Can we keep the existing Staging Vapi-managed number active and add a separate Twilio-imported number for the Production organization under the current Usage Only subscription without changing or interrupting the Staging number?
4. If that is not supported, what is the lowest-cost supported configuration for one Staging number plus one Production number? Please state the required package/add-on and recurring fee, separately from per-minute Vapi and carrier usage.
5. For an imported US local Twilio number, which telephony charges are billed by Twilio directly, which (if any) are passed through Vapi, and what per-minute charges should we expect on each leg of an inbound call?
6. Your current pricing page displays Twilio transport reference rates of $0.008/min inbound and $0.014/min outbound under the provider-charged Transport Fee section. Please confirm exactly how those rates apply to an imported Twilio number, whether they are billed by Twilio or Vapi, and whether they are additional to the normal Twilio number rental and carrier usage charges.

We are trying to avoid upgrading or buying a number until the entitlement and total cost are clear. Please confirm the current plan rules and any limitations for a multi-organization subscription.

Thank you,  
Febily

## Cost and no-wait decision reference — checked December 22, 2026

This section is a planning reference, not an approval to purchase or change the subscription.

### Current Usage Only route

- Vapi's current pricing page lists Usage Only as $0 monthly Success Package fee, with a prepaid **$0.05 per assistant minute** Vapi hosting charge. Model, voice, transcriber, and telephony costs are additional and depend on the selected providers.
- The documented Usage Only entitlements are **2 organizations, 1 Vapi phone number, and 4 concurrent call lines**. The current account screenshot showed two organizations in use and the one included Vapi-managed number assigned to Staging.
- Usage Only email support has no response-time SLA. Do not budget around a same-day provider answer.

### Lowest-cost possible separate Production number

- Vapi documents importing an existing or new Twilio number and assigning it to an assistant. Its current pricing page lists Twilio transport at approximately **$0.008/min inbound** and **$0.014/min outbound**, labelled as provider-charged transport.
- Twilio's current US voice page lists a US local number at **$1.15/month**, local inbound voice at **$0.0085/min**, and US/Canada outbound voice at **$0.014/min**. Exact charges can depend on the call path and any other Twilio services enabled.
- **Written quota answer — December 21, 2026:** Vapi Support explicitly confirmed that a number imported from Febily's own Twilio account does **not** count against the one included Usage Only Vapi number; that limit applies only to numbers purchased through Vapi. Support also confirmed that the Production organization can hold the separate imported number, provided the same number is not simultaneously assigned to Staging. A single phone number can belong to only one Vapi organization at a time. This resolves the previous entitlement uncertainty; do not continue treating the imported-number exemption as merely likely.
- Illustrative usage estimate only: the live Vapi calculator's example provider combination (Deepgram transcription, OpenAI model, ElevenLabs voice) works out to roughly **$0.0818–$0.1289/min** for Vapi hosting plus those three AI components. For 100 inbound minutes on a new US local Twilio number, adding Twilio's listed $0.0085/min inbound local voice and $1.15 number rental gives approximately **$10.18–$14.89 total for that month**. Vapi separately displays an indicative $0.008/min Twilio inbound transport fee as provider-charged; do **not** automatically add it as a second telephony charge on top of Twilio's invoice until Vapi confirms how it is billed. This is not Febily's guaranteed per-minute cost; the exact assistant providers, token/audio use, call direction, taxes, and number configuration can change it.

### SIP trunk option mentioned by Vapi Support

- Vapi Support recommends keeping the current Staging number and using a separate Twilio number for Production; it also says a Twilio Elastic SIP Trunk may offer lower carrier charges than the standard Twilio integration. This is an optional architecture path, not a requirement or an authorization to buy anything.
- Twilio's published US pricing lists local inbound Programmable Voice at **$0.0085/minute**, while local SIP origination on an Elastic SIP Trunk is listed at **$0.0045/minute**; local number rental is listed at **$1.15/month** in either case. The headline difference is $0.004/minute (about $0.60 at 150 inbound minutes, $2.40 at 600, or $4.80 at 1,200). These comparisons apply only to the listed inbound local-US rates and exclude taxes, call-path details, outbound termination, other services, and any Vapi transport charge. SIP trunking also needs additional Twilio/Vapi gateway configuration and has not been tested end-to-end in Febily.
- The simpler direct Twilio import is the lower-complexity route. Choose between direct import and SIP only after the actual number type, call directions, expected minutes, and complete carrier/Vapi billing are known. Do not add Vapi's displayed $0.008/min provider-charged transport line on top of Twilio's direct invoice without confirming how that specific call path is billed.
- No plan upgrade, Twilio number purchase/import, SIP trunk, payment-method change, or Staging phone change has been made.

Official references:
- Vapi pricing and limits: https://vapi.ai/pricing
- Vapi billing and Success Packages: https://docs.vapi.ai/billing/pricing-and-success-packages
- Vapi Twilio import guide: https://docs.vapi.ai/phone-numbers/import-twilio/
- Twilio US Voice pricing: https://www.twilio.com/en-us/voice/pricing/us

### Febily code compatibility check — verified on the release branch, December 20, 2026

- The existing `POST /api/vapi/phone-number` route already accepts Vapi phone objects whose `provider` is `twilio`; no new application feature is required just to recognise an imported Twilio number.
- Before saving a mapping, the route verifies the number's `orgId` matches the deployment's configured `VAPI_ORG_ID`, the number is active, the E.164 phone number is valid, the business owns its provisioned assistant, and any existing assistant-level webhook/credential is compatible.
- The route and database enforce one active phone mapping per Febily business and globally unique phone-number IDs and E.164 numbers. It will not silently move a number already linked to another business.
- **Production implication:** the Twilio number must be imported into the Febily Production Vapi organization (not the Staging organization) so it matches Production's configured `VAPI_ORG_ID`. The existing Staging Vapi-managed number and its mapping must remain untouched.
- The import and Febily mapping are two separate steps: first Vapi imports the Twilio number; later, after entitlement is confirmed and release gates are approved, Febily's Business Setup flow links the imported Vapi phone-number ID to the Production salon. Do not enable the Production phone-launch flags or attach a live customer route as part of this entitlement check.

### Owner escalation and provider response — December 21, 2026

- Vapi Support replied in the existing email thread on December 21, 2026 and answered the four core questions. The reply confirms the imported-number exemption, one-organization-at-a-time rule, direct Twilio rental/usage billing, and that no Vapi upgrade is required.
- Do not resend the inquiry as a new email. The remaining pricing-page transport-rate detail is not fully itemized in the reply; ask a narrow follow-up in the same thread only if that exact distinction is needed before choosing a carrier route.

## What the written answer resolves

Vapi's public plan table still lists one Vapi-purchased phone number on Usage Only, but the December 21 written reply clarifies that an imported number from Febily's own Twilio account is excluded from that one-number allowance. Support also confirms that the imported Production number can live in the second Vapi organization as long as it is not simultaneously attached to Staging. The quota and organization questions are therefore closed; the remaining decision is the carrier route and its total cost.

The current public pricing page lists Core at $29/month and Pro at 10% of Vapi hosting fees with a $999/month minimum; usage-based costs continue under either package. The same page currently displays Twilio transport reference rates of $0.008/min inbound and $0.014/min outbound under a section labelled as provider-charged transport fees. Do not assume how these interact with Twilio's direct invoice; ask Vapi to clarify. All prices are reference values and must be reconfirmed before purchase.

## Evidence / references

- [Vapi current pricing](https://vapi.ai/pricing)
- [Vapi package limits and subscription capacity](https://docs.vapi.ai/billing/pricing-and-success-packages)
- [Vapi organization capacity and shared entitlements](https://docs.vapi.ai/billing/manage-organizations-and-capacity)
- [Vapi Twilio import guide](https://docs.vapi.ai/phone-numbers/import-twilio)
- [Twilio US Voice pricing](https://www.twilio.com/en-us/voice/pricing/us)

## Guardrails after the written answer

- The written entitlement answer does not authorize a purchase, import, subscription change, or phone-routing activation. The existing Apex Staging number and mapping must remain untouched.
- Keep the current Usage Only arrangement; do not buy Core, Pro, or an add-on. Febily has not approved a new Twilio number or SIP trunk.
- Do not enable Production phone routing. A number must first be purchased/imported into the Production Vapi organization and mapped only after explicit owner approval and the separate Production release gates.
- The provider's reply says Twilio bills its number rental and call minutes directly, while Vapi Usage Only per-minute charges still apply. It does not itemize how the public pricing page's $0.008/min inbound transport reference is applied to this imported-number call path. Do not double-count that reference as a second carrier invoice; obtain a narrow written clarification before relying on a precise total.
- Save the provider response in the internal release evidence. Do not resend the same inquiry as a new email.

## Additional official-document check — updated December 22, 2026

A fresh check of Vapi's current public documentation confirms the separate carrier-number path; Vapi Support's December 21 written reply now closes the imported-number entitlement question:

- Vapi's [Phone Calling guide](https://docs.vapi.ai/phone-calling) says free Vapi numbers use US area codes and support inbound calls only; for outbound, international, or custom use, import a number from Twilio, Telnyx, or DIDWW. It describes one free Vapi number and says Success Packages may include more.
- Vapi's [Twilio import guide](https://docs.vapi.ai/phone-numbers/import-twilio) supports importing a new or existing Twilio number using a Twilio account, number, Account SID, and Auth Token. It states that the imported number can then be assigned to an assistant for inbound calls or used for outbound calls.
- The [current pricing page](https://vapi.ai/pricing) still lists Usage Only at $0 for the Success Package with one included Vapi phone number, two organizations, and four concurrent calls; Core is $29/month with five included Vapi phone numbers, two organizations, and ten concurrent calls. Usage-based hosting and model/provider costs continue.
- The [organization-capacity guide](https://docs.vapi.ai/billing/manage-organizations-and-capacity) says subscriptions can contain multiple organizations, some entitlements are subscription-wide (concurrent call lines are the example), and other entitlements may be per-organization. It instructs customers to confirm the treatment of a specific entitlement in the package summary/agreement. It does not identify the phone-number allowance as shared or per-organization; the provider's December 21 email separately confirms imported numbers are excluded from the Vapi-purchased-number count.
- The current [Twilio US voice pricing page](https://www.twilio.com/en-us/voice/pricing/us) lists $1.15/month for a US local number, $0.0085/minute for local inbound calls, and $0.014/minute for US/Canada outbound calls. Vapi's pricing page separately displays provider-charged Twilio transport reference rates ($0.008 inbound and $0.014 outbound). Do not add both sets of minute rates as separate invoices without written confirmation of the call path and billing.

**Decision:** Vapi's written reply has resolved the imported-number entitlement. A separate Twilio number can be imported into the Production organization under Usage Only without consuming the included Vapi-purchased number, provided the number is not assigned to Staging at the same time. The standard direct import is the simpler route; Elastic SIP Trunking may reduce Twilio's inbound carrier rate but introduces extra setup and has not been tested with Febily. This remains a documented option, not an approved purchase or Production launch. Preserve the Apex Staging number; do not upgrade, buy/import a number, add payment details, or enable Production phone routing without explicit approval.
