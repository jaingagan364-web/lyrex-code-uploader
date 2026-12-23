# Febily Provider, Subprocessor, and Retention Register

**Status:** Internal working register, not a customer-facing subprocessor list and not proof of signed DPAs or provider settings.  
**Last reconciled against the release candidate:** December 23, 2026.

Do not treat a provider's published policy, public DPA, dashboard retention window, or available feature as proof that the relevant terms/settings apply to Febily's actual account.

## 1. Known direct service providers

| Provider | Purpose in the release candidate | Information potentially processed | Account / contract / region status |
|---|---|---|---|
| Supabase | Owner authentication and application PostgreSQL database | Account email, business profile, subscriptions, booking/contact records, calendar connection metadata, encrypted Google refresh tokens, account-wide Google grant-revocation coordination state (normalized verified Google account email, revocation status/generation/timestamps), usage records, and append-only Terms/Privacy version acceptance records with server-generated acceptance timestamps | Verify actual project region, active plan, DPA coverage, support access, backups, logs, and retention/deletion for the new grant-state record |
| Vercel | Website hosting, server routes, deployment and scheduled server functions | Web requests, IP/device/request metadata, server-side processing, deployment/runtime logs | Current project plan is Hobby/free; do not assume a paid-plan DPA applies. Verify region, logs, backups and retention |
| Vapi | Assistant runtime, inbound call orchestration, webhooks, call metering metadata | Live caller audio/speech, call metadata, assistant conversation artifacts passed to tools, webhook/API payloads | Last confirmed setup: Usage Only, 14-day call/chat history availability, no ZDR; Vapi's published Terms also permit service-performance/call-improvement use of content under stated safeguards; see Section 2 below; webhook/API request logs are generated independently of assistant artifact flags and their documented availability follows the longer call/chat history window |
| Google | Customer-selected Google Calendar/OAuth integration and Febily support email | Connected-account email, calendar list metadata, selected calendar event fields, appointment events, support messages | Customer-selected Calendar and support mailbox are not automatically DPA subprocessors; confirm actual service roles, account type, region, access and terms |
| Paddle | Authorised reseller/Merchant of Record, checkout, renewals, customer portal and order/refund support | Buyer, order, transaction, subscription and payment-status information | Separate reseller/payment role, not automatically a Subprocessor for salon caller data; confirm accepted seller agreement, private seller identity, buyer support and data terms |
| Formspree | Website Contact Sales form processing | Form name, business, email and phone fields | Sales-enquiry flow, not automatically a Subprocessor for salon caller/booking data; Preview endpoint is `myejnegg`, Production remains on old `mzdlrbbr` until release. Actual account plan and usage are unverified. Published Free plan currently allows 50 submissions/month; after a plan limit is reached, new submissions are held in Over Limit without notification emails or plugins until reprocessed. Verify plan, usage alerts, data locations, terms, deletion and access |



**Role classification note:** a provider appearing in this service inventory is not automatically a Subprocessor under a Customer DPA. The DPA applies to third parties engaged by Febily to process Customer Personal Data on the salon's behalf. Customer-selected Google services, Paddle's reseller/Merchant-of-Record payment role, Formspree's sales-enquiry form, and Google-hosted support email must be classified according to their actual purpose, account and contract. See the role-separated schedules in `docs/DATA_PROCESSING_ADDENDUM_DRAFT.md`.

## 1A. Optional diagnostic hook — not a confirmed external processor

- `src/lib/lovable-error-reporting.ts` calls the optional `window.__lovableEvents?.captureException` hook from the React error boundary. The repository contains no import, configured endpoint, or named external reporting SDK for this hook.
- The READY Vercel Preview HTML and its main JavaScript bundle were inspected read-only on December 22, 2026. The HTML contained no separate Lovable script; the bundle contained only the optional global-hook call, with no Lovable endpoint/domain or Sentry/PostHog/Segment endpoint found in that response.
- Server-side exceptions are also sent to the platform runtime console through `console.error`, which is part of Vercel runtime logging. This is described under Vercel above.
- **Do not add Lovable as a confirmed production subprocessor solely because this optional hook exists.** The actual Production page/runtime must be rechecked for any injected diagnostics script or global hook before release. If one is present, identify its provider, payload, region, retention, and contractual terms before naming it in the public policy.

## 2. Vapi downstream provider chain — unresolved

Vapi assistants inherit model, transcriber, voice and telephony choices from the configured template. The source code does not identify every actual provider. **Published Vapi contract terms — reviewed December 23, 2026; account-specific acceptance still needs verification.** Vapi's published Terms of Service, last updated September 14, 2026, incorporate its DPA and Privacy Policy. Section 4(b)(2) states that Vapi uses content handled through its platform to provide and maintain the service and improve service performance/call-improvement features (including speech-recognition accuracy, end-of-turn detection, interruption detection, and latency reduction), provided that this processing does not identify the business or caller or disclose the business's proprietary information. Vapi states that it does not share such content with third-party services for their independent model-training purposes. The Terms distinguish Vapi Subprocessors (governed by Vapi's DPA) from Optional Providers and Customer-Managed Providers (which may operate under separate terms and are not Vapi subprocessors). Vapi Trust Center notices identify Baseten Labs and Hopper Inference (US) as additions supporting voice AI, and Databricks as a data platform; this does not prove any of them is enabled for Febily. The current account-specific subprocessor roster is not visible from the public Trust Center page. Vapi's transition notice also says existing accounts may retain their prior provider status until renewal or affirmative written acceptance of the change. Confirm the exact terms accepted by the Febily account and the current organisation's provider list before signing a customer DPA or routing real customer data.

Before paid public launch, inspect the Production Vapi organisation/template and record:

| Provider role | Actual provider/model | Data sent | Country/region | Retention and training settings | DPA/terms status |
|---|---|---|---|---|---|
| LLM / model | **Not yet verified** | Conversation text/context and tool results | Not verified | Not verified | Not verified |
| Speech-to-text / transcriber | **Not yet verified** | Live caller audio and transcript output | Not verified | Not verified | Not verified |
| Text-to-speech / voice | **Not yet verified** | Assistant response text/audio | Not verified | Not verified | Not verified |
| Telephony carrier | **Not yet verified for each production number** | Caller/called numbers, call metadata and potentially audio | Not verified | Not verified | Not verified |

Do not replace these entries with likely or commonly used Vapi vendors. Use the actual configured production values and check the applicable account and subcontractor terms.

## 3. Data retention and deletion inventory

| Data category | Current known handling | Missing decision or verification |
|---|---|---|
| Febily account records | Stored in Supabase for account access and service administration | Set inactive-account retention, deletion workflow and backup exception |
| Terms/Privacy acceptance record | `legal_policy_acceptances` stores the authenticated user ID, Terms version, Privacy version and PostgreSQL-generated `accepted_at`; browser roles cannot read/write it; service role can SELECT/INSERT only | Decide legal retention after account deletion and any backup exception; Auth-user deletion cascades the row; retain the exact published policy content for each recorded version |
| Salon business profile | Stored in Supabase; includes contact, business details, services, staff, FAQs and receptionist instructions | Set retention after cancellation and customer-request deletion route |
| Booking/contact records | Customer name is collected and read back as the appointment detail; the booking/contact record and selected Google Calendar event are created only after the caller separately gives affirmative permission to save the callback number for appointment-related contact | Decide and implement a clear retention endpoint; confirm customer export/deletion |
| Google OAuth refresh token | Encrypted by Febily using AES-256-GCM and stored with business connection | Confirm deletion after disconnect and test revocation/retry |
| Google account grant-revocation state | `google_calendar_account_grant_states` stores the normalized verified Google account email, revocation status, generation, and start/completion timestamps so disconnects can coordinate a shared Google OAuth grant and reject stale callbacks; it does not store a refresh token | The row currently persists after revocation completes; define a privacy-preserving cleanup/retention window after the maximum 10-minute OAuth-state lifetime, and include it in cross-provider export/deletion handling |
| Google Calendar event | Created in the selected salon calendar after appointment confirmation and callback-number permission | Disconnecting Febily does not delete the event; salon must manage the Google Calendar event |
| Live call audio/speech | Processed in real time by Vapi and configured AI/STT/TTS/telephony chain | Identify every downstream processor and verify their retention/training settings |
| Saved recordings/transcripts and persistent assistant artifacts | Standard Febily assistant artifact configuration sets recording, generated transcript artifacts, detailed pipeline logs, full message history, SIP PCAP and video recording to disabled | Re-verify the live assistant settings and confirm no template/provider overrides |
| Vapi call/chat history | Last confirmed Usage Only configuration makes call/chat history available for 14 days | This is an availability window, not proof of deletion; re-check account and exact call-history controls |
| Vapi webhook/API logs | Generated independently of assistant artifact flags; documented availability follows the longer of the call-history and chat-history windows | Confirm the actual account's history settings and deletion behavior; expiry is not a guarantee that every related provider record is erased |
| Usage/metering | Call ID/type/start/end/duration/provider cost retained to meter subscriptions and reconcile usage | Set a period consistent with billing disputes, accounting and legal requirements |
| Paddle order/payment | Paddle receives and maintains records as Merchant of Record | Refer to Paddle's terms and retention; confirm actual buyer-data fields returned to Febily |
| Formspree enquiries | Formspree receives name/business/email/phone; over-limit submissions are retained in its Over Limit folder but are not sent as notification emails or processed by plugins until reprocessed | Confirm actual account plan/usage, dashboard access, notification, deletion and processor terms; published Free plan's 30-day archive is not automatic deletion |
| Vercel/Supabase logs and backups | Provider/application records may exist separately from product data | Identify log classes, regions, retention, backups, and deletion limitations |
| Security incidents/support requests | Support messages and provider security logs may exist | Define retention, privacy request tracking and incident evidence policy |

## 4. Minimum operational processes still needed

1. **Privacy/grievance inbox:** the inbox `febilysupport@gmail.com` has passed basic inbound and outbound testing. Assign a primary and backup person with authority to verify, log, route, and answer privacy requests. If the Indian E-Commerce Rules apply, amended Rule 4(5) may require acknowledgement within 48 hours, a copy of the complaint as recorded, and redress within one month; Rule 4(7) requires National Consumer Helpline convergence partnership. Applicability to Febily's Supplier URL/Paddle reseller model remains unresolved. See `docs/INDIA_ECOMMERCE_IDENTITY_REVIEW.md` and `docs/SUPPORT_PRIVACY_BILLING_RUNBOOK.md`. Do not promise response times or claim NCH enrolment until applicability and operational readiness are confirmed.
2. **Formspree limit monitoring:** confirm the actual account plan, monthly allowance and current usage, and monitor the Formspree account's limit notices. Formspree's current documentation says that once a monthly limit is reached, submissions are stored in Over Limit without notification emails or plugin processing until reprocessed. The public Contact Sales success state therefore gives submitters the direct Febily support email as a fallback; this does not replace monitoring the Formspree account and reprocessing valid over-limit enquiries. Do not assume the account is on the Free plan or that its usage is below the published 50-submission Free allowance.
2. **Rights request workflow:** identify the system of record for each category; verify requester identity proportionately; distinguish salon-controlled appointment data from Febily account/billing records; route salon requests to the salon; record the outcome and any lawful refusal/retention exception.
3. **Deletion workflow:** document what is deleted from Supabase, Vapi, Google, Formspree, Vercel logs/backups and other providers; test each operation with synthetic data; explain what is not deleted by Google disconnect or expiry of a dashboard history window.
4. **Incident response:** assign a monitored contact; define severity, triage, evidence preservation, escalation, provider notification and legal notification decisions. Do not invent a universal breach-notice deadline.
5. **Subprocessor change control:** keep a dated inventory; assess new provider data access, region, training, retention, DPA and transfer terms before enabling a new integration.
6. **Customer DPA:** complete and legally review `docs/DATA_PROCESSING_ADDENDUM_DRAFT.md`; do not claim a DPA is in force until accepted by both actual parties.

## 5. Public disclosure guardrails

- Use **Febily** as the customer-facing service/brand name. Do not invent a legal entity, company registration, US headquarters, or false contact person.
- The public Privacy Policy may use `febilysupport@gmail.com` as its privacy contact only while a person is actually assigned to monitor it.
- Do not publish a personal or family member's name merely for appearance. If a specific law or provider requires the legal seller's identity privately or publicly, use the real authorised party and obtain their agreement.
- Do not state that Febily is based in a country in the public policy unless a verified legal requirement or accurate data-transfer disclosure makes it necessary. This does not permit misrepresentation to Paddle, regulators, customers exercising legal rights, or other parties entitled to accurate information.
- Do not claim that provider records are deleted when an availability window expires.
- Do not claim ZDR, no-training, complete deletion, signed DPA, legal compliance, SOC 2 coverage, or a provider region without evidence for the exact Febily account and current configuration.
