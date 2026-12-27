# Febily legal and privacy review worksheet

**Status:** internal preparation only; not legal advice, a signed data-processing agreement, or approval to publish.  
**Reviewed release branch:** `fix/secure-paddle-subscription-linking`  
**Review date:** December 27, 2026

This worksheet records what the current application code does and separates it from provider/account settings that have not been independently verified. It is intended to make any later human review or AI-assisted editing concrete, without requiring a reviewer to reverse-engineer the whole repository.


**External research references:** see [`docs/LEGAL_REVIEW_EXTERNAL_REFERENCES.md`](./LEGAL_REVIEW_EXTERNAL_REFERENCES.md) for current official legal, regulator, and provider-contract references gathered for qualified review. The reference pack is preparation only and does not establish legal applicability or account-specific contract coverage.

## 1. Product and customer context

- Febily is an AI receptionist SaaS product for salons and barber shops, with a current target market of US businesses.
- The owner has chosen **Febily** as the public brand name and does not want personal or family names or a home location in the public Privacy Policy or Terms. Paddle's Seller Handbook permits a sole proprietor's brand in the Terms (while preferring the legal name), but this is not an exemption from local law. The Indian Consumer Protection (E-Commerce) (Amendment) Rules, 2026 take effect January 1, 2027 and may require a covered e-commerce entity to display its legal name and principal geographic address. Paddle's reseller role and Febily's Supplier URL must be assessed together; see `docs/INDIA_ECOMMERCE_IDENTITY_REVIEW.md`. Do not invent a person, company, US address, or legal status. Public brand-only wording remains a draft pending a market-specific legal determination. The same amendment also requires grievance handling (48-hour acknowledgement, copy of complaint, one-month redress), National Consumer Helpline partnership and (if relevant) sponsored-listing/price-cut disclosures and an annual Dark Patterns audit/certificate. The pre-existing Rule 4(4) also requires a covered entity to display a real grievance officer's name, contact details and designation; the text does not expressly require an employee, but external appointment permissibility is unconfirmed and must be answered by counsel. Marketplace-only seller/ranking/data-use clauses need separate scope analysis. See the applicability matrix in `docs/INDIA_ECOMMERCE_IDENTITY_REVIEW.md`; do not treat these obligations as automatically applicable to every SaaS platform.
- Business customers create accounts, enter their salon profile, connect Google Calendar, subscribe to a monthly plan, and connect a phone number to a dedicated receptionist.
- Callers are members of the public who contact a salon. They may be different people from the business customer and may include minors.

## 2. Verified application data flows

### Website enquiry form

The Preview/release-branch Contact Sales form sends the following fields to Formspree: name, business name, email, and phone number. Its endpoint is in `src/components/FebilyLandingPage.tsx`. This does not establish the account's current Formspree plan, processor agreement, deletion settings, notification guarantees, or over-limit handling. The release-readiness record notes that the Free plan is published as 50 submissions/month and its 30-day dashboard archive is not an automatic deletion period. Verify the current account settings before publication.

### Browser authentication storage and optional error reporting — reviewed December 27, 2026

- `src/lib/supabase.ts` creates the browser Supabase client with `persistSession: true`, `autoRefreshToken: true`, and `detectSessionInUrl: true`, and does not provide a custom storage adapter. Supabase's current JavaScript documentation states that the browser client persists the authenticated session in local storage by default. This is essential sign-in/session storage, not an advertising tracker or analytics cookie. It can contain authentication session material, including access/refresh tokens, and should be described accurately in the Privacy Policy and any applicable browser-storage notice. Do not call it a cookie unless the implementation actually uses one.
- `src/routes/__root.tsx` calls `reportLovableError` from the root React error boundary. `src/lib/lovable-error-reporting.ts` forwards the error, route path and supplied context only when the optional `window.__lovableEvents.captureException` hook exists. The source does not identify the runtime that injects this hook, whether it is enabled on the current Netlify Preview or future Production host, which extra fields it receives, or its retention/deletion settings. The code-level absence of a named analytics SDK does not prove that the optional host hook is inactive. The Vercel Web Analytics setting was previously inspected as disabled; this does not establish the state of a Netlify/Lovable injected error-reporting hook.
- **Publication gap:** the current Privacy Policy does not expressly name browser local-storage session persistence or identify the optional error-reporting recipient/retention. Before approving public wording, verify the hook against the actual deployed HTML/runtime and the host's settings, then disclose only the provider and fields actually enabled. Do not add a provider name or assert "no analytics" based on an absent package alone.

**Sources:** [Supabase JavaScript client initialization](https://supabase.com/docs/reference/javascript/initializing) and [Supabase Auth overview](https://supabase.com/docs/reference/javascript/auth).

### Account, business setup, and application database

- Supabase Auth handles email/password account signup and sign-in.

### Account Terms and Privacy Policy acknowledgement — release branch

The signup page presents the current Terms and Privacy Policy links with an unchecked-by-default required checkbox. The authenticated `/api/legal/acceptance` endpoint records both current version identifiers in `public.legal_policy_acceptances` only after the server validates the signed-in user and receives explicit acceptance flags/version values. A PostgreSQL-generated timestamp is recorded, and the table is not writable by browser roles. New signups without an immediate authenticated session are asked to sign in after email confirmation and complete acceptance then. Existing accounts without the current ledger row are prompted on the receptionist page and shown persistent action banners in Setup/dashboard. The business-save, calendar-list/connect/select, phone-connect/provision, Vapi profile/token, checkout-identity, calendar-tool and inbound assistant-request paths fail closed without current server-side acceptance. Setup still allows viewing existing connection status and disconnecting existing Google/phone connections; the dashboard remains available for Paddle billing management/cancellation. The selected pricing plan or protected-page return path is preserved through account acceptance.

**Evidence and limitation:** the current implementation stores an append-only row in `public.legal_policy_acceptances`, keyed by user ID and the Terms/Privacy version pair. The server authenticates the Supabase user before inserting; the PostgreSQL `accepted_at` timestamp is generated by the database, not sent by the browser. `anon` and `authenticated` have no table privileges; `service_role` has SELECT/INSERT only, with no UPDATE/DELETE grants. The application uses an idempotent insert and reads the row back. Account deletion cascades the row with `auth.users`. This is stronger evidence than client-editable user metadata, but it is not a signed electronic signature, not an immutable legal archive against project administrators or privileged database operators, and it does not store an IP address, user-agent or exact HTML snapshot. It stores the version pair and server timestamp only. Preserve the published policy content for each version and change the version constants whenever material wording changes. The current version pair is Terms `2026-12-24-v4` and Privacy `2026-12-24-v3`: Terms v3 was previously bumped for explicit checkbox acceptance; Terms v4 records the December 24 clarification of Paddle order/refund support versus Febily technical support in line with Paddle's published Buyer Refund Policy. The page update date is December 24, 2026. The owner accepted the current Terms `2026-12-24-v4` and Privacy `2026-12-24-v3` versions on Staging on December 24, 2026; the current-version acceptance row was verified in the Staging ledger. Earlier Terms v3/Privacy v3 acceptance is historical and does not substitute for the current version pair. The Privacy version was bumped for the December 24 Dashboard export-scope disclosure; earlier Privacy versions fail the current-version check and require re-acceptance. Privacy v2 corrected the booking-contact consent description and v3 adds the owner export coverage limits. The API and database privilege model are covered by `tests/account-legal-acceptance.test.mjs` and `supabase/tests/20261222000100_legal_policy_acceptances_test.sql`.
- The business setup flow stores business name/type, business phone/email/address, timezone, opening hours, receptionist instructions, services, staff information, and FAQs.
- Supabase stores the application data, subscriptions, calendar connection metadata, booking/contact records, and metered call-use information.
- Vercel hosts the website/server routes. Provider-side request and deployment logs may have separate retention policies; the exact deployed logging configuration must be verified.

Relevant source files: `src/lib/supabase.ts`, `src/routes/account.tsx`, `src/routes/setup.tsx`, and server routes under `src/routes/api/`.

### Owner account data export — December 24, 2026

The signed-in Dashboard offers an owner-authenticated JSON export of selected Febily-held application records. The route uses explicit table selections and a second serializer allowlist, excludes authentication secrets and encrypted Google refresh tokens, and fails explicitly when any category exceeds 1,000 rows. The owner verified a successful 32.3 KB Preview download on December 24. The export is not a provider export: it excludes Google Calendar event content, Paddle invoices/payment data, Vapi call/chat history and recordings, Formspree enquiries, Gmail/Groups messages, backups, and infrastructure logs. The updated Privacy Policy explains these limitations. Cross-provider export/deletion and support-request tracking remain unresolved.

### Vapi, telephony, AI, and call data

- Business assistants are provisioned from a Vapi template. The implementation copies the template's model, voice, and transcriber provider configuration while removing provider credentials from copied configuration.
- The standard Febily artifact plan explicitly sets saved recording, detailed logging, packet capture, video recording, full message history, and generated transcript-plan persistence to disabled. See `src/lib/vapi-artifact-policy.ts` and `src/routes/api/vapi/provision.ts`.
- Disabling saved artifacts does not mean no processing: audio/speech is still processed in real time by Vapi and the configured model, speech, voice, and telephony providers. Provider call history and operational/API logs may still exist according to their own settings and retention controls.
- The calendar-tool endpoint receives the live Vapi conversation artifact to verify the caller's booking read-back and separate permission to save the callback number. The reviewed application path uses it for this decision and does not write the audio/transcript artifact to the Febily booking or metering records.
- The standard booking flow asks the caller to confirm the booking details and callback number, then asks separately whether Febily may save that number only for appointment-related contact. The server independently checks the transcript for the sequence and affirmative response.
- After a confirmed booking, the customer's name and E.164 callback number are stored in Febily's booking/contact record and in the selected Google Calendar event. The event summary includes the service and customer name; its description includes the customer phone number. Private event properties also contain booking/business identifiers and the contact values.
- The Vapi usage route stores metering facts including call ID, call type, start/end timestamps, duration, provider cost, subscription, and billing-period references. These support usage billing and reconciliation.

Relevant source files: `src/lib/vapi-artifact-policy.ts`, `src/routes/api/vapi/provision.ts`, `src/lib/callback-consent.ts`, `src/lib/vapi-calendar-tools.ts`, `src/routes/api/vapi/calendar-tools.ts`, and `src/routes/api/vapi/usage.ts`.

### Google Calendar

- The current requested scopes are `openid`, `email`, `https://www.googleapis.com/auth/calendar.events`, and `https://www.googleapis.com/auth/calendar.calendarlist.readonly`.
- The service lists calendars the Google account can access, lets the business select a writable calendar, reads only event ID/start/end/status/transparency and Febily's private booking marker to check availability and prevent duplicate bookings, and creates appointment events.
- Google Calendar API field masks now exclude event titles, descriptions, attendees and locations from availability reads; calendar-list requests also return only the metadata used to display/select a calendar.
- The current `calendar.events` OAuth scope authorizes event viewing/editing across all calendars the connected Google account can access. Febily's present workflow sends event reads/writes only for the selected business calendar, while listing other calendars' metadata for the selection UI. This broader permission must be disclosed; before public OAuth verification, the owner must decide whether writer-access shared calendars are required or whether the app can narrow to `calendar.events.owned` and owner-only calendars.
- The Setup page now presents a separate Google data-use notice immediately before the OAuth action and requires an unchecked-by-default affirmative checkbox. It explains the account/calendar metadata accessed, the event fields used for availability, the appointment data written after caller confirmation and separate callback-number consent, and the availability information shared with Vapi for the visible receptionist feature.
- The notice links to this Privacy Policy. The policy now includes the Google User Data Policy Limited Use statement and commitments against sale, advertising, credit/lending use, and generalized/non-personalized AI training.
- Febily stores the connected Google account email, selected calendar ID, granted scopes, connection state, and an encrypted refresh token. The refresh token is encrypted in the application with AES-256-GCM before being saved.
- Disconnecting stops Febily's use of that business connection and attempts Google's token-revocation flow; retry is available if revocation cannot be confirmed. It does not delete already-created Google Calendar events. The destructive disconnect action has not been tested end-to-end against a dedicated disposable Google account.

Relevant source files: `src/lib/google-calendar-server.ts` and `src/routes/api/calendar/google/`.

### Paddle and subscription billing

- Paddle provides checkout and customer-portal/payment processing as Merchant of Record.
- Febily receives and stores subscription status, price/plan, billing-period dates, Paddle customer/transaction/subscription identifiers, and signed checkout ownership metadata needed to operate the subscription.
- The customer can manage or cancel a subscription through Paddle's portal. Febily's Refund Policy directs service-related refund requests to its support inbox and allows approved refunds to be submitted through Paddle.

Relevant source files: `src/components/FebilyLandingPage.tsx`, `src/routes/api/paddle/checkout-identity.ts`, `src/routes/api/paddle/webhook.ts`, and `src/routes/refund.tsx`.

## 3. Provider inventory to confirm

The current draft identifies Supabase, Vercel, Vapi, Google, Paddle, and Formspree. Before publication, confirm the exact providers and sub-processors configured for the live environment, particularly:

- Vapi template's actual LLM/model provider, transcriber/speech-to-text provider, voice/text-to-speech provider, and phone/telephony carrier.
- Whether any provider has its own call recording, transcript, logging, analytics, or abuse-monitoring retention despite Febily's artifact settings.
- Current Formspree plan, account retention/deletion behavior, processor/DPA availability and status, and the notification/over-limit behavior.
- Supabase and Vercel account-specific logs/backups/retention settings and which support personnel can access them.
- Any additional analytics, error-reporting, email, or support services enabled in the actual Production environment. Do not list a service merely because it is present in dependencies or was considered during development.

## 4. Decisions and controls still open

- **Colorado conversational-AI scope:** Obtain a Colorado-specific opinion on HB 26-1263 / SB 26-189 before offering Febily to Colorado salons or callers. From January 1, 2027, current § 6-1-1701(4.5)(b)(II) and (IV) expressly exclude certain customer-service/transactional software and software primarily designed/marketed for business-entity operations. Febily's salon receptionist/customer-service design may fit, but that is not a legal conclusion. If covered, § 6-1-1710 contains AI disclosure, minor-safeguard, crisis-response and later reporting requirements. No Vapi call is required or authorised for this scope review.

These are not wording-only issues. The policies must not claim they are resolved until the corresponding owner decision, provider setting, or control exists.

1. **Controller/operator identity:** the public draft uses the Febily brand and `febilysupport@gmail.com` as its privacy contact, without displaying a personal/family name or home location. This is consistent with Paddle's allowance for a sole proprietor's brand, but a qualified adviser must confirm whether brand-only identification is adequate in each target market. Keep the true contracting/seller identity accurate in private Paddle and legal records. The user's stated adult status does not by itself resolve the identity/capacity of the actual Paddle seller where some private setup may be configured under an older family member's identity. Confirm privately who legally owns the seller account, who accepts customer contracts and Paddle/provider agreements, whether that person has authority and capacity, and whether the private provider/tax/bank records match. Do not assume a family member is merely a display contact or a nominee. The DPDP Rules' Rule 9 requires business contact information for a person able to answer privacy questions (or a DPO if applicable); it does not itself require that person's personal name to appear in the notice. Assign someone to monitor and answer the privacy inbox; do not use a relative's name without that person's agreement.
2. **Customer/caller roles:** decide and document when the salon is responsible for caller/customer information and when Febily acts on its own behalf for account, security, billing, and service administration. Confirm whether a separate data-processing addendum is needed and which customers/subprocessors it should cover.
3. **US call notices and consent:** assess federal and state call-recording/interception, AI-disclosure, telemarketing, and consumer privacy obligations for each operating state. The first spoken greeting now identifies the assistant as AI and says voice is processed in real time by AI service providers, but it occurs after the call connects and does not prove notice before audio transmission/processing. The appointment callback-number permission is purpose-limited and does not resolve consent to real-time audio/speech processing. Determine whether pre-connection IVR notice or another control is needed in each target market.
4. **Minors:** the booking flow currently has no distinct parent/guardian consent process. Decide whether salons may book appointments for minors, what information may be collected, and what caller notice or guardian authorization is needed.
5. **Provider retention and deletion:** verify Vapi history/log retention and available deletion controls; verify Formspree submissions and deletion behavior; document Supabase/Vercel retention, backups, and deletion limits. A dashboard history window must not be described as automatic deletion.
6. **Google verification and data use:** complete any Google OAuth verification and restricted-scope disclosures required for external users, and keep the Privacy Policy's Google Calendar data-use explanation consistent with the scopes and user-visible disclosures.
7. **Refund/support operations:** assign a person to monitor the support inbox and own billing disputes, privacy requests, deletion requests, and incidents. Confirm who can actually approve and execute Paddle refunds.
8. **Incident response:** define a monitored security contact, investigation/escalation owner, evidence preservation, provider notifications, and any legally required customer/regulator notifications.
9. **Governing law and dispute forum:** choose wording based on the actual operator and target markets after legal assessment. Do not insert a US state or claim a US entity without factual support.
10. **Effective dates and final publication:** set effective/update dates only when the content is approved and actually published. Preview pages and Draft PR content are not public legal approval.

## 5. Current publication guardrails

- Privacy Policy, Terms, and Refund Policy are still drafts. The factual updates in this branch are preparatory; they are not legal approval.
- Do not mark the policies as legally reviewed or compliant.
- Do not claim that third-party records are deleted just because a provider's visible history window expires.
- Do not publish a governing-law clause until the operator, address, customer markets, and applicable law have been assessed.
- Keep PR #1 Draft and unmerged. No Production deployment, production data migration, paid provider action, or phone launch is authorized by this worksheet.
