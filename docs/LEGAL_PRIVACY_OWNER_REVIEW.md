# Febily legal and privacy owner-review checklist

**Status:** Draft for internal review. This is not legal advice and is not approved customer-facing policy text.  
**Release boundary:** Do not publish these drafts, mark Google's OAuth app ready for public use, or merge PR #1 until the owner has verified the facts below and obtained any legal/privacy review needed for the markets served.

## Current documents in the release branch

- Privacy Policy: `src/routes/privacy.tsx`
- Terms of Service: `src/routes/terms.tsx`
- Refund Policy: `src/routes/refund.tsx`

The current `main` branch still contains the older Privacy Policy. These release-branch drafts are not live merely because they exist in GitHub.

## Owner decisions and factual checks

## Public brand and operator-identity decision — December 22, 2026

The owner does not want a personal name, a family member's name, or a home location displayed in the public Privacy Policy or Terms. The customer-facing service name is **Febily**. The public legal-page drafts therefore identify the service by the Febily brand and use `febilysupport@gmail.com` as the privacy and support contact.

Paddle's published Seller Handbook says a seller may use the company name or a sole proprietor's brand in its Terms and Conditions, while noting that the legal name is preferred for sole proprietors. This supports the brand-led format as a Paddle website-review choice; it does not override local law. A new internal assessment, `docs/INDIA_ECOMMERCE_IDENTITY_REVIEW.md`, records the Indian Consumer Protection (E-Commerce) Rules, including the January 1, 2027 amendment requiring an e-commerce entity to display its legal name and principal geographic address if the Rules apply to Febily or its Supplier URL. Paddle's reseller status is relevant but does not by itself resolve that classification because Paddle's current public Master Services Agreement also requires Supplier URLs to comply with applicable law. The brand-only public wording is therefore a privacy-preserving draft, not yet a legal clearance. The private seller/contracting identity, authority, address, tax classification, and provider-account verification details must remain accurate in Paddle and any required private legal/provider records. Never insert a made-up person, family member, US entity, or false address. Do not publish a personal or family name unless a specific applicable requirement makes it necessary and the person concerned has agreed.

The owner has asked not to display the operator's country/location in the public policy. The current public draft therefore does not state a home country. This does not permit withholding accurate information from Paddle, regulators, courts, or a customer where applicable law requires it, and does not remove the need to disclose actual provider processing or international transfers where required. A qualified adviser must assess whether brand-only public identification is sufficient for each target market.

The owner previously confirmed being an adult, but has since clarified that some private provider/account setup may be configured under an older family member's identity. This means the earlier age confirmation does **not** by itself establish who is the actual Paddle Supplier, who owns the seller account, who is authorised to accept the Paddle agreement, or who is the legal contracting party for customer subscriptions. These roles must be reconciled privately against the actual Paddle account, any related Google/developer records, tax/banking records, and the true business ownership/authority. If a family member is the real seller/contracting party, that person must understand and authorise the arrangement; do not use their identity as a nominal placeholder. If the user is the true seller/contracting party, the private provider records must reflect that accurately. Keep names and identity evidence out of the public policy drafts unless a specific law requires public disclosure.

The Terms draft no longer contains the earlier US/state-headquarters placeholder. It now avoids selecting an exclusive governing law or forum; this is a cautious drafting choice, not a legal determination that no specific law applies. Counsel should advise whether a choice-of-law/forum clause is needed.

### India e-commerce public-identity review — December 22, 2026

The Indian Consumer Protection (E-Commerce) Rules cover digital/electronic sales of services and define platform to include websites/software interfaces. Rule 2(1) is broad, with a narrow exception for personal-capacity activity; Rule 2(2) separately addresses foreign entities systematically offering to Indian consumers. The 2021 amendment narrowed Rule 4(1): it conditionally requires a nodal officer where the e-commerce entity is a company/foreign company or specified office/branch/agency; it does not itself say every entity must be incorporated. The 2026 amendment effective January 1, 2027 replaces Rule 4(2), requiring every covered e-commerce entity to prominently disclose its legal name, principal geographic address of headquarters/branches, website details and customer-care/grievance contacts; it also adds Rule 4(14) invoice seller-name display and updates marketplace seller details in Rule 5(3)(a). Whether Febily's Supplier URL is covered, whether Paddle's reseller role changes the relevant entity/seller, and whether Febily's B2B salon customers are consumers (commercial-purpose exclusion versus self-employment livelihood exception) remain unresolved. The Supreme Court's November 13, 2025 decision in *Poly Medicure v. Brillio* is relevant to the buyer analysis but does not classify Febily's transactions. Do not claim brand-only identification is legally sufficient in India until the classification and any address solution are reviewed. See `docs/INDIA_ECOMMERCE_IDENTITY_REVIEW.md` and `docs/LEGAL_REVIEW_EXTERNAL_REFERENCES.md`.

### DPDP Act and Rules commencement note — verified against the official Gazette, December 20, 2026

The Digital Personal Data Protection Act, 2023 and Digital Personal Data Protection Rules, 2025 have phased commencement dates. Under G.S.R. 843(E), dated November 13, 2025, the Act's one-year provisions (Section 6(9) and Section 27(1)(d)) took effect on November 13, 2026; the remaining substantive sections listed in that notification are scheduled for May 13, 2027. Under G.S.R. 846(E), Rules 1, 2 and 17–21 took effect on November 13, 2025; Rule 4 took effect on November 13, 2026; and Rules 3, 5–16, 22 and 23 are scheduled for May 13, 2027.

For the May 13, 2027 milestone, the enacted Rules include requirements concerning a clear, itemised privacy notice and purposes, a usable consent-withdrawal route, security safeguards/logging, personal-data-breach notices, specified retention/deletion periods, and publication of business contact information for a Data Protection Officer, if applicable, or a person able to answer data-processing questions. Rule 9 does not itself say that the person's personal name must be published; a monitored business contact route can be used if it genuinely reaches someone able to answer. The exact application to Febily, including cross-border and US-customer considerations, must be confirmed by a qualified privacy adviser; this note is a planning flag, not a legal conclusion. The Gmail support contact needs an assigned, reliable owner and request-handling process before launch.

Official sources: [MeitY Gazette G.S.R. 843(E), DPDP Act commencement](https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf); [MeitY Gazette G.S.R. 846(E), DPDP Rules, 2025](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf).


### 1. Contracting business and governing law

- Keep **Febily** as the public service/brand name. Paddle's published Seller Handbook permits a sole proprietor's brand in the Terms and Conditions (although it says the legal name is preferred); this supports avoiding a personal/family name in the public-facing draft unless a specific applicable rule requires disclosure.
- Verify privately that the actual person/entity accepting customer contracts, owning the Paddle seller account, and approving provider agreements is real, legally authorised, and correctly recorded. The private contracting/seller details must be truthful even when they are not displayed on the public Privacy Policy. Never use an invented person, a family member who has not agreed, a false US business, or a false address.
- [ ] Verify privately that the person/entity recorded as the Paddle seller and customer-contracting party is the actual authorised party, satisfies applicable age/capacity rules, knowingly accepts the provider/customer agreements, and matches the actual business ownership and tax/bank records. The user's adult status alone does not establish the authority of an account configured under a family member's identity. Do not publish either person's name merely to complete this verification.
- Confirm privately what address, tax/business registrations, and jurisdiction must be supplied to Paddle, banks, regulators, or customers under the actual applicable rules. Do not put a home address on the public website unless legally required; use a genuine business/contact address or other lawful alternative where the law/provider accepts it.
- The Terms draft no longer selects a governing law or forum. Counsel should advise whether to add a clause for the actual customer markets; do not name a US state or claim a US headquarters without factual support.

### 2. Data inventory and provider disclosures

Confirm that the public policy accurately describes each category Febily actually processes:

- Salon owner account, business-profile, contact, and billing information.
- Caller phone numbers, appointment details, timestamps, usage/billing records, and technical/security metadata.
- Google account and calendar connection data, including OAuth tokens and appointment/calendar details.
- Website/device/IP/cookie data, where collected.
- Audio and speech processed in real time by telephony and AI providers to deliver calls.

Confirm the actual providers used in Production and what each receives, for example hosting/deployment, database, payment, calendar, AI/voice, telephony, and customer-support providers. Name or describe them as required by the applicable privacy rules and contracts. Do not add a provider to the public policy solely because it is a possible future integration.

### Source-code integration inventory — internal working list, December 19, 2026

The release branch source and existing account setup establish these platform integrations; the owner must still verify the exact Production account, data received, contractual terms, and provider retention settings before publication:

- **Supabase:** salon-owner authentication and the application PostgreSQL database, including business profiles, subscriptions/usage references, calendar connection metadata, encrypted Google refresh tokens, booking holds, and operational records.
- **Vercel:** website/server deployment and server-side API routes/scheduled reconciliation. Vercel environment variables contain server integration credentials.
- **Paddle:** checkout, subscriptions, billing webhooks, customer identity/subscription linkage, and customer billing portal sessions.
- **Google Calendar / Google OAuth:** calendar-list selection, availability reads, event creation/updates, and OAuth refresh-token authorization for each connected salon account.
- **Vapi:** receptionist assistants, voice-call orchestration, inbound call delivery, assistant webhooks, call/usage metadata, and phone-number management. The actual Production template's model, voice, transcriber, and telephony subproviders must be checked in the Vapi Production organization; the code inherits those provider choices from the configured template rather than hard-coding all model vendors.
- **Contact form — Formspree:** The Draft release branch in `src/components/FebilyLandingPage.tsx` sends `name`, `business`, `email`, and `phone` by POST to the new endpoint `https://formspree.io/f/myejnegg`. On December 20, 2026, the owner created the Formspree account using `febilysupport@gmail.com`, created `Febily Contact Sales`, and selected that support inbox as the notification recipient. One synthetic Preview submission appeared in the Formspree dashboard and its notification email arrived in the support inbox; Preview end-to-end delivery is verified. Production still uses the old endpoint `https://formspree.io/f/mzdlrbbr` because PR #1 remains Draft and unmerged. The website draft's inline notice and Privacy Policy identify Formspree and the four collected fields, but the Privacy Policy still needs legal review for Formspree's US/international processing and actual retention/deletion disclosures. Official Formspree documentation reviewed December 20, 2026: its published Free plan lists 50 monthly submissions, a 30-day dashboard archive, one team member and two linked emails. Formspree's account-limits documentation (updated November 9, 2026) explicitly says submissions older than 30 days are not deleted and remain available after upgrading; therefore the dashboard archive window is not a deletion period. The actual account plan is not yet verified. Formspree's Privacy Policy says information may be processed in the United States and other countries, describes retention for the account/service period and legal exceptions, and was last updated April 24, 2022. Its Security page says services are hosted on AWS in the US, uses AES-256 at-rest encryption and TLS 1.2 minimum, reports SOC 2 Type II, and states that Formspree relies on Standard Contractual Clauses as a processor; these remain provider statements, not Febily's independent verification or a contract signed by Febily. Separately, the US Department of Commerce Data Privacy Framework participant register currently lists Formspree, Inc.'s EU-US and Swiss-US DPF participation as inactive/withdrawn from April 26, 2022. Do not rely on an active DPF certification; ask privacy counsel to inspect the current controller/processor terms and any available DPA/SCCs and assess the actual transfer mechanism applicable to Febily and its US salon/caller data. The actual Formspree account plan, settings, deletion procedure, access list, processor terms and any DPA have not been privately inspected. Confirm these before approving public legal copy. Sources: https://formspree.io/plans/ ; https://help.formspree.io/articles/account-management/account-limits ; https://formspree.io/legal/privacy-policy/ ; https://formspree.io/security/ ; https://www.dataprivacyframework.gov/participant/7240.
- **Diagnostic/error reporting — verify runtime provider:** `src/lib/lovable-error-reporting.ts` calls an optional `window.__lovableEvents.captureException` hook from the React error boundary with the route and error context. The source does not identify the runtime provider or prove whether the hook is injected/enabled in Production. The Vercel project Web Analytics setting was inspected and is disabled; no separate analytics SDK was identified in `package.json`. Confirm whether the optional error-reporting hook is active, what fields it receives, who processes them, and retention before publishing the provider disclosures. The Privacy Policy has been adjusted to stop naming a general analytics provider while this check is pending.
- **External telephony providers:** the code supports imported BYO numbers and providers including Twilio, Vonage, and Telnyx, but no Production phone mapping is currently confirmed. Treat these as conditional integrations until the first Production salon number/provider is chosen and verified.
- **Support contact:** the owner chose the existing free Gmail inbox `febilysupport@gmail.com` rather than renewing the expired custom-domain mailbox. On December 20, 2026, the owner verified direct inbound/outbound Gmail delivery. The owner then created the Google Groups alias `febily-support@googlegroups.com`, invited `febilysupport@gmail.com`, and selected the Groups alias as Google Auth Platform's user-support email. On December 20, the owner sent an external test message to the Groups alias and confirmed that it arrived in the subscribed support Gmail inbox; a reply sent from the support Gmail inbox also arrived in the external personal Gmail inbox. Thus the alias-to-inbox delivery and support-inbox reply path are verified. The screenshot does not establish that the outbound From address is the Groups alias; confirm the exact From identity and choose whether public replies should use the Gmail address or alias. The website/legal drafts currently display the Gmail address; align the live website, consent screen, Paddle communications, and approved policy pages before publication. Ongoing monitoring, named response ownership, and the process for handling privacy/deletion and billing requests remain to be confirmed. Do not claim a staffed response time or formal deletion workflow until it is actually staffed and approved.

Do not automatically list every supported or possible provider as an active subprocessor. In particular, do not name a model/voice/transcription vendor or a third-party analytics service in the public policy until its actual Production use is confirmed. This code inventory is a starting point for provider review, not a substitute for checking account settings, provider contracts, and data-processing terms.

### 3. Call artifacts and retention

The release branch's standard assistant policy sets these persistent assistant artifacts to disabled and verifies the saved Vapi configuration:

- Saved call recordings.
- Generated transcript artifacts.
- Detailed pipeline/call logs.
- Full retained message-history artifacts.
- SIP packet captures.
- Video recordings.

This does **not** mean audio/speech is not processed, or that all provider-side records and delivery/API logs are disabled.

The reviewed Vapi Usage-only account showed a 14-day call/chat history window. The current Vapi package table lists 14 days for Usage Only, 30 days for Core, and 180 days for Pro. Core ($29/month on the current pricing page) and Pro (10% of Vapi hosting fees, $999/month minimum) include ZDR; Usage Only does not. ZDR prevents Vapi from storing call content/artifacts and webhook/API request logs, but call records and limited operational metadata (such as duration, cost, latency, billing, and usage) remain. The separate 60-day Data Retention add-on clears eligible call/chat/session content but does not delete webhook/API logs. These are current provider terms, not evidence that Febily's account has ZDR enabled; the Production account remains Usage Only and ZDR is not enabled. Treat 14 days as a history-availability setting, not proof that every associated record is erased after 14 days. Any future Vapi package/add-on change must trigger a fresh privacy and cost review before updating public statements. Confirm provider-specific webhook/API log retention and the retention of Febily's own account, appointment, billing, operational, backup, and security data before making any more specific public promise.

### 4. Access, deletion, and customer requests

- Identify which Febily systems contain account, appointment, calendar, billing, and operational data.
- Confirm who can receive and action a request sent to `febilysupport@gmail.com`.
- Document how access, correction, export, and deletion requests are verified, routed to providers, completed, and recorded.
- Confirm what must be retained for billing, fraud prevention, security, disputes, and legal obligations.
- Do not promise immediate or complete deletion unless the actual process covers the relevant Febily systems, provider records, logs, and backups.

### 5. Call notices, consent, and salon responsibilities

- Obtain legal/privacy review for the US states and other jurisdictions in which salons and callers may be located, including applicable call-recording, wiretap, AI disclosure, and consumer privacy requirements.
- **Minors / child data:** the Privacy Policy draft now accurately notes that appointment records may contain limited information about minors and that the current booking flow has no separate child/parent-guardian consent process. The current flow only captures customer callback-number consent. The India DPDP Act defines a child as an individual under 18 and section 9 provides for verifiable parental consent before processing a child's personal data, subject to prescribed exceptions. Determine whether salon calls or appointment records may contain minors' data, whether Febily is a Data Fiduciary or processor for each use, and which obligations/exception apply. This DPDP section and its implementing child-data rule are scheduled in the May 13, 2027 phase; do not assume a US under-13 statement is sufficient for India. Confirm any US state child-privacy obligations for target salon markets separately. This section must receive legal approval before launch.
- Decide what the salon must disclose to callers, when notice is required, and who is responsible for providing it.
- The first spoken greeting now identifies the assistant as the salon's AI receptionist and says the caller's voice is processed in real time by AI service providers; a regression test checks the exact wording. This is a transparency improvement only. The greeting occurs after the call connects to the voice service, so it does not prove that a caller receives notice before audio is transmitted or processed. It does not establish compliance with any particular state's notice/consent law. Determine whether the telephony path needs a pre-connection IVR notice or other control for each target market.
- Confirm the intended handling of appointment contact numbers. The booking flow separately asks permission to save a caller's number for appointment-related contact; the Terms should not imply that this replaces any legally required call notice or other consent.
- Confirm the salon's responsibilities when it forwards calls or enables any optional persistent recording/custom provider artifact.

### 6. Billing, cancellation, and refunds

Verify that the documents match the implemented Live product and support process:

- Live plan names, prices, currencies, included minutes, and billing interval.
- The current fail-closed behavior when included minutes are exhausted; no automatic overage charge or automatic plan upgrade is currently implemented.
- Customer-portal availability and the exact cancellation behavior shown to a customer.
- The refund criteria, who reviews requests, and how approved refunds are submitted.
- Any mandatory rights that override a general non-refundable or no-proration statement.

Do not claim that customer-portal billing management is operational until the restricted Production Paddle API key is configured and the portal flow is verified.

### 7. Google Calendar and connected services

- Confirm the policy explains that a salon owner authorizes Google Calendar access and that Febily processes the connected calendar data to check availability and manage bookings.
- The release branch now presents a separate in-context Google data-use disclosure immediately before OAuth consent and requires affirmative checkbox action. The disclosure describes the Google account/calendar metadata accessed, the limited event fields used for availability, the confirmed appointment details written, and availability results sent to Vapi for the receptionist feature.
- Google Calendar API field masks limit availability reads to event ID/start/end/status/transparency and Febily's private booking marker; calendar-list responses are restricted to display/selection metadata. This data-minimisation change still requires exact-head CI and Preview verification.
- The Privacy Policy draft includes Google's required Limited Use statement and commitments against sale, advertising, credit/lending use, and generalized/non-personalized AI/ML training. These are product/operator commitments, not evidence that each provider's account settings or contracts have been inspected.
- Confirm the final OAuth scopes, provider disclosures, retention, revocation/disconnection behavior, and deletion process match the deployed implementation. The new in-context disclosure and API field masks have not yet received a fresh Preview test; destructive disconnect/revocation remains untested end-to-end.
- **Google Calendar scope minimisation — source and console aligned:** the release code and Google Auth Platform declaration now request exactly `openid`, `email`, `calendar.events`, and `calendar.calendarlist.readonly`; `calendar.events.freebusy` is no longer requested. The source checks availability by listing events through Calendar API `/events` endpoints and creates appointment events through the Events API; no `/freeBusy` endpoint use was found in the reviewed integration. A regression test locks down the four-scope set. Google's scope catalogue describes `calendar.events` as allowing the app to view and edit events on all calendars the user can access; `calendar.events.owned` is narrower but limited to calendars the user owns. Febily's calendar picker currently permits both `owner` and `writer` access roles, so an owner-only scope may break shared calendars. Before public OAuth verification, decide whether Febily truly needs writer-shared calendars or can require business-owned calendars, and request the narrowest set that still supports the approved feature. Source: [Google Calendar OAuth scopes](https://developers.google.com/workspace/calendar/api/auth) and [Google OAuth sensitive-scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification).
- **Disconnect implementation added to the release branch; Preview verification still pending:** an owner-authenticated Google Calendar DELETE route marks the business connection revoked first, calls Google's official token-revocation endpoint, then deletes Febily's encrypted refresh-token record after Google confirms revocation (or reports that the token is already invalid). Google documents that token revocation removes the OAuth scopes granted to the app/project for that Google account, so the handler checks for another active Febily business using the same verified Google account and skips global grant revocation while one exists. If revocation cannot be confirmed, the connection remains disabled in Febily and the saved record is retained for a retry. The shared-account decision and token-revocation request/error handling have dedicated unit tests using mocked responses and synthetic credentials; no live Google token was used. The setup screen now exposes a disconnect action, and the status endpoint remains available after a subscription expires so owners can still inspect/disconnect. An owner-authenticated Vapi phone DELETE route marks only that owner's active mapping disabled; the inbound resolver accepts active mappings only, so new calls fail closed rather than selecting the receptionist. The number remains in the Vapi account and any provider/telephony charges are not cancelled by this action. The setup screen explains this. The owner completed a visual-only Preview check on December 20, 2026: the Setup page loaded, the connected Google Calendar and Vapi phone were shown, and both disconnect controls plus the non-deletion/provider-charge explanations were visible. Neither disconnect control was clicked, so the revocation/disable endpoints and their failure/retry behavior have not been exercised end to end. The latest source now has a successful Vercel Preview deployment from commit `84a9395c448115f140f7bb4afb67ab7ea9e8f998` at `https://febily-code-uploader-m700uyitd-febily.vercel.app`; the deployment is Ready and the PR Quality, Release Chain, and Production Paddle SQL compatibility workflows all passed for this head. This makes a fresh Preview available again, but no disconnect control has yet been clicked and the actual Google token revocation/phone mapping disable endpoints remain unverified end to end. Use a safe, separately provisioned test business/connection before exercising those destructive controls; do not disconnect the Apex Staging calendar or phone mapping just to test the UI. Do not claim actual disconnect behavior is verified until this controlled action test completes.
- The owner selected the existing free Gmail inbox `febilysupport@gmail.com` rather than renewing the expired Namecheap mailbox. On December 20, 2026, the owner confirmed both inbound delivery and an outbound reply test. Basic sending/receiving works. Monitoring, response ownership, and the deletion-request workflow still need confirmation before publication.
- Do not state that Google has approved the app for public use until its applicable OAuth verification is complete.

## Release approval record

Complete this record only after the factual checks above:

| Review | Owner / reviewer | Decision | Date |
|---|---|---|---|
| Legal entity and governing law | Pending | Pending | Pending |
| Provider and data inventory | Pending | Pending | Pending |
| Retention and deletion process | Pending | Pending | Pending |
| Call notice and consent requirements | Pending | Pending | Pending |
| Billing, cancellation and refund accuracy | Pending | Pending | Pending |
| Final Privacy Policy / Terms / Refund Policy approval | Pending | Pending | Pending |

## Do not do yet

- Do not publish the Google OAuth app or submit verification based on these unapproved drafts.
- Do not merge PR #1 or deploy the legal pages to Production before review.
- Do not make new retention, deletion, legal-compliance, or provider-certification promises without evidence.
- Do not enable Production phone, Calendar, or receptionist launch switches as part of this review.
