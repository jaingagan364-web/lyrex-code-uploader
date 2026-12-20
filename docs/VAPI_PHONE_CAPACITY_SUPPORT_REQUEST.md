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

## Why we are asking

Current official Vapi documentation lists one included Vapi phone number for Usage Only, five for Core, and ten for Pro. It documents importing Twilio numbers but does not explicitly state whether imported carrier numbers consume the included Vapi-number allowance. The subscription-level capacity is shared across organizations. Therefore, we will not assume that a Twilio import bypasses the one-number limit.

The current public pricing page lists Core at $29/month and Pro at 10% of Vapi hosting fees with a $999/month minimum; usage-based costs continue under either package. The same page currently displays Twilio transport reference rates of $0.008/min inbound and $0.014/min outbound under a section labelled as provider-charged transport fees. Do not assume how these interact with Twilio's direct invoice; ask Vapi to clarify. All prices are reference values and must be reconfirmed before purchase.

## Evidence / references

- [Vapi current pricing](https://vapi.ai/pricing)
- [Vapi package limits and subscription capacity](https://docs.vapi.ai/billing/pricing-and-success-packages)
- [Vapi organization capacity](https://docs.vapi.ai/billing/manage-organizations-and-capacity)
- [Vapi Twilio import guide](https://docs.vapi.ai/phone-numbers/import-twilio)
- [Twilio US Voice pricing](https://www.twilio.com/en-us/voice/pricing/us)

## Do not do until a written answer is received

- Do not resend the same inquiry as a new email. Keep any necessary follow-up in the existing Vapi support thread.
- Do not purchase Core, Pro, or any add-on.
- Do not buy/import a Twilio number.
- Do not move, delete, or disconnect the existing Apex Style Studio Staging number.
- Do not enable Production phone routing.
- Save Vapi's written answer in the internal release evidence and update `docs/RELEASE_READINESS.md` before the phone-number model is selected.
