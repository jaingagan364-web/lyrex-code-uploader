# Vapi support inquiry — phone-number entitlement and BYO import

**Status:** Core inquiry sent to Vapi Support on December 20, 2026; written response pending. A follow-up clarification was sent the same day to identify the Vapi account and explain that the initial message accidentally included internal drafting notes. No subscription upgrade, phone-number purchase, or additional paid action has been authorized.  
**Submission note:** The sent email asked the four core questions about imported Twilio-number entitlement, connecting it to Production, additional charges, and the lowest-cost supported two-number setup. The detailed transport-rate questions below are retained as follow-up prompts if Vapi's reply does not answer total telephony cost.  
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

## Cost and no-wait decision reference — checked December 20, 2026

This section is a planning reference, not an approval to purchase or change the subscription.

### Current Usage Only route

- Vapi's current pricing page lists Usage Only as $0 monthly Success Package fee, with a prepaid **$0.05 per assistant minute** Vapi hosting charge. Model, voice, transcriber, and telephony costs are additional and depend on the selected providers.
- The documented Usage Only entitlements are **2 organizations, 1 Vapi phone number, and 4 concurrent call lines**. The current account screenshot showed two organizations in use and the one included Vapi-managed number assigned to Staging.
- Usage Only email support has no response-time SLA. Do not budget around a same-day provider answer.

### Lowest-cost possible separate Production number

- Vapi documents importing an existing or new Twilio number and assigning it to an assistant. Its current pricing page lists Twilio transport at approximately **$0.008/min inbound** and **$0.014/min outbound**, labelled as provider-charged transport.
- Twilio's current US voice page lists a US local number at **$1.15/month**, local inbound voice at **$0.0085/min**, and US/Canada outbound voice at **$0.014/min**. Exact charges can depend on the call path and any other Twilio services enabled.
- Vapi's public documentation separates the one free Vapi-managed number from the Twilio import workflow. This makes the import route plausible as a way to use a Twilio-owned carrier number without consuming a Vapi-provisioned free number, but the published docs do not explicitly confirm quota treatment. Separately, Vapi says some entitlements are subscription-wide (it gives concurrent call lines as an example) while other entitlements can be per-organization; its capacity guide says to check the package summary or account agreement for the scope of each entitlement. The docs do not explicitly classify the Vapi phone-number allowance. Two questions therefore remain: whether the number allowance applies across the subscription or per organization, and whether an imported Twilio number consumes that allowance. Do not infer either from the dashboard's `1/1` count.
- Illustrative usage estimate only: the live Vapi calculator's example provider combination (Deepgram transcription, OpenAI model, ElevenLabs voice) works out to roughly **$0.0818–$0.1289/min** for Vapi hosting plus those three AI components. For 100 inbound minutes on a new US local Twilio number, adding Twilio's listed $0.0085/min inbound local voice and $1.15 number rental gives approximately **$10.18–$14.89 total for that month**. Vapi separately displays an indicative $0.008/min Twilio inbound transport fee as provider-charged; do **not** automatically add it as a second telephony charge on top of Twilio's invoice until Vapi confirms how it is billed. This is not Febily's guaranteed per-minute cost; the exact assistant providers, token/audio use, call direction, taxes, and number configuration can change it.

### Documented no-wait capacity route

- Vapi Core is currently listed at **$29/month**, in addition to the same usage-based charges. It includes 2 organizations, **5 Vapi phone numbers**, 10 concurrent lines, 30-day raw data retention, ZDR, and a two-business-day email-support response SLA.
- Core is the documented capacity route if Febily must keep the Staging number and have a second Vapi-managed number for Production without relying on an unconfirmed imported-number entitlement. It is an optional recurring cost, not an automatic requirement. Do not purchase it without the owner's explicit approval.
- No plan upgrade, Twilio number purchase/import, or change to the existing Staging number has been made.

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

### Owner escalation — December 20, 2026

- The owner posted the entitlement question in Vapi Discord `#general-english` on December 20, 2026. The post is visible in the owner's screenshot. No provider answer is shown yet.
- The initial Vapi support email and same-day clarification were also sent. Do not send another separate copy; follow up in the same email thread or reply to the Discord post if Vapi asks for details.

## Why we are asking

Current official Vapi documentation lists one included Vapi phone number for Usage Only, five for Core, and ten for Pro. A separate Vapi guide explains that the one free Vapi-managed number is US/inbound-only and directs users to import a number from another provider for other carrier needs; another guide documents importing Twilio numbers and assigning them to assistants. This makes it plausible that an imported Twilio number is outside the included Vapi-provisioned-number allowance. However, Vapi's capacity guide says some entitlements (for example, concurrent call lines) are shared across a subscription while other entitlements can be per-organization; it tells customers to check the package summary or agreement for each entitlement. The docs do not explicitly classify the Vapi phone-number allowance or state whether imported Twilio numbers are excluded. Treat both the number-limit scope and import exemption as unresolved until Vapi answers.

The current public pricing page lists Core at $29/month and Pro at 10% of Vapi hosting fees with a $999/month minimum; usage-based costs continue under either package. The same page currently displays Twilio transport reference rates of $0.008/min inbound and $0.014/min outbound under a section labelled as provider-charged transport fees. Do not assume how these interact with Twilio's direct invoice; ask Vapi to clarify. All prices are reference values and must be reconfirmed before purchase.

## Evidence / references

- [Vapi current pricing](https://vapi.ai/pricing)
- [Vapi package limits and subscription capacity](https://docs.vapi.ai/billing/pricing-and-success-packages)
- [Vapi organization capacity and shared entitlements](https://docs.vapi.ai/billing/manage-organizations-and-capacity)
- [Vapi Twilio import guide](https://docs.vapi.ai/phone-numbers/import-twilio)
- [Twilio US Voice pricing](https://www.twilio.com/en-us/voice/pricing/us)

## Do not do until a written answer is received

- Do not resend the same inquiry as a new email. Keep any necessary follow-up in the existing Vapi support thread.
- Do not purchase Core, Pro, or any add-on.
- Do not buy/import a Twilio number.
- Do not move, delete, or disconnect the existing Apex Style Studio Staging number.
- Do not enable Production phone routing.
- Save Vapi's written answer in the internal release evidence and update `docs/RELEASE_READINESS.md` before the phone-number model is selected.


## Additional official-document check — December 20, 2026

A fresh check of Vapi's current public documentation confirms the separate carrier-number path, but does not close the entitlement question:

- Vapi's [Phone Calling guide](https://docs.vapi.ai/phone-calling) says free Vapi numbers use US area codes and support inbound calls only; for outbound, international, or custom use, import a number from Twilio, Telnyx, or DIDWW. It describes one free Vapi number and says Success Packages may include more.
- Vapi's [Twilio import guide](https://docs.vapi.ai/phone-numbers/import-twilio) supports importing a new or existing Twilio number using a Twilio account, number, Account SID, and Auth Token. It states that the imported number can then be assigned to an assistant for inbound calls or used for outbound calls.
- The [current pricing page](https://vapi.ai/pricing) still lists Usage Only at $0 for the Success Package with one included Vapi phone number, two organizations, and four concurrent calls; Core is $29/month with five included Vapi phone numbers, two organizations, and ten concurrent calls. Usage-based hosting and model/provider costs continue.
- The [organization-capacity guide](https://docs.vapi.ai/billing/manage-organizations-and-capacity) says subscriptions can contain multiple organizations, some entitlements are subscription-wide (concurrent call lines are the example), and other entitlements may be per-organization. It instructs customers to confirm the treatment of a specific entitlement in the package summary/agreement. It does not identify the phone-number allowance as shared or per-organization, and does not state whether imported Twilio numbers consume that allowance.
- The current [Twilio US voice pricing page](https://www.twilio.com/en-us/voice/pricing/us) lists $1.15/month for a US local number, $0.0085/minute for local inbound calls, and $0.014/minute for US/Canada outbound calls. Vapi's pricing page separately displays provider-charged Twilio transport reference rates ($0.008 inbound and $0.014 outbound). Do not add both sets of minute rates as separate invoices without written confirmation of the call path and billing.

**Decision unchanged:** the imported-Twilio path remains the preferred low-cost candidate, not an approved purchase or a proven quota exemption. Wait for Vapi's written answer to the existing support inquiry before importing. Preserve the Apex Staging number and do not upgrade, buy/import a number, add payment details, or enable Production phone routing as part of this research.
