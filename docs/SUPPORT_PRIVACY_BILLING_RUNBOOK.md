# Febily support, privacy-request, and billing-operations runbook

**Status:** Internal operating draft — single-operator setup identified; ongoing inbox monitoring and operational coverage are not yet proven.  
**Support mailbox:** `febilysupport@gmail.com`  
**Google Groups alias:** `febily-support@googlegroups.com`  
**Public support address in the release-branch policy:** `febilysupport@gmail.com`. Google OAuth branding separately uses `febily-support@googlegroups.com`, which delivers to the support inbox.  
**Primary handler:** Febily service operator (role-based label; no personal name in this repository).  
**Backup handler:** Not assigned. Do not imply backup coverage.

This runbook turns the existing support inbox into a repeatable handling process. It does not claim a staffed response-time commitment, a completed deletion workflow, or legal approval. Do not publish it as policy text.

## 1. Verified setup versus outstanding setup

### Evidence already available

- On December 20, 2026, the owner tested basic inbound and outbound email using `febilysupport@gmail.com`: a test message arrived, and a reply sent from that inbox reached an external inbox.
- A Google Group named **Febily Support** with alias `febily-support@googlegroups.com` was created. The invited `febilysupport@gmail.com` account completed the join flow.
- Google Auth Platform Branding was saved with `febily-support@googlegroups.com` selected as its user-support email.
- On December 20, 2026, an external message sent to `febily-support@googlegroups.com` arrived in the subscribed `febilysupport@gmail.com` inbox. The owner replied from that support Gmail inbox, and the reply arrived in the external sender's personal Gmail inbox. Screenshots confirm both directions.

### Still needs a controlled check

- **Passed:** an external sender emailed `febily-support@googlegroups.com`, and the message appeared in the subscribed `febilysupport@gmail.com` inbox.
- **Passed:** the owner replied from the support Gmail inbox, and the external personal Gmail inbox received the reply.
- Still confirm the actual From address shown to the external recipient and decide whether public replies should come from `febilysupport@gmail.com` or the Google Groups alias. The completed test proves a reply from the support Gmail inbox; it does not by itself prove the outbound From address is the group alias.
- Confirm group owner/manager membership, delivery/subscription preference, spam handling, and that only authorised staff can read group conversations/member details.
- Confirm the exact support email displayed on the live Febily website, Google Auth consent screen, Paddle customer communications, and Privacy Policy. Keep them consistent or explain the separate alias.
- The primary-handler role is assigned to the Febily service operator. The operator must actually monitor and action the inbox; a working mailbox is not proof of ongoing coverage. No backup handler is assigned yet.

### Contact Sales form — separate from the support mailbox

The Contact Sales form submits the fields `name`, `business`, `email`, and `phone` directly to Formspree. On December 20, 2026, the owner created a new Formspree account using `febilysupport@gmail.com`, created the form `Febily Contact Sales`, and selected `febilysupport@gmail.com` as its email recipient. Its endpoint is `https://formspree.io/f/myejnegg`. That endpoint is committed to the Draft release branch and verified in the READY Vercel Preview bundle. A synthetic Preview submission on December 20, 2026 appeared in Formspree Submissions and its notification email arrived in `febilysupport@gmail.com`; Preview form-to-inbox delivery is verified. Production still uses the previous endpoint because the Draft PR has not been merged.

Provider facts from official Formspree documentation reviewed December 20, 2026 (account-specific plan and settings still need private confirmation):

- Formspree's published Free plan lists 50 submissions per month, a 30-day dashboard archive, one team member, and two linked emails. The plan page says submissions remain stored until deleted; the 30-day limit is the dashboard archive window, not an automatic deletion promise.
- Formspree's over-limit documentation (updated September 30, 2026) says that once the monthly allowance is exhausted, the form may still accept visitor submissions but stops processing them: new submissions go to the account's Over Limit folder, and notification emails/plugins do not run. Therefore, the website's success message is not proof that the support inbox received an enquiry after the cap is reached. Formspree says it emails the account holder when this happens; monitor its usage alerts (50%, 75%, and 90%) and the Over Limit folder. Reprocessing over-limit submissions consumes the current month's allowance.
- Formspree's Privacy Policy says submitted personal information may be processed in the United States and other countries where it operates. Its Security page says its services are hosted on AWS in the United States and describes AES-256 at-rest encryption and TLS 1.2 minimum for network traffic. These are provider statements, not an independent audit by Febily.
- Formspree's Privacy Policy describes access, correction, and deletion rights, subject to legal exceptions, and directs certain deletion requests to Formspree. Its Security page says it relies on Standard Contractual Clauses for certain transfers and reports SOC 2 Type II.
- The actual account plan, dashboard access list, form spam settings, deletion workflow, processor terms, and any applicable data-processing addendum have not been inspected. Do not assume the account is on Free solely from the public plan page.
- The Contact Sales form collects basic business/contact details only. Do not expand it to collect sensitive personal data, health information, payment-card data, passwords, or caller recordings.

Before accepting public enquiries:

- Have privacy counsel review the Formspree disclosures, international data transfers, applicable India and US privacy requirements, retention, and data-subject request handling.
- Confirm the actual Formspree account plan, account owner, team access, spam settings, retention/deletion procedure, and any processor agreement in the account.
- The primary Contact Sales handler is the Febily service operator. The notification path to febilysupport@gmail.com passed a synthetic Preview test on December 20, 2026; the operator must monitor it. No backup handler is assigned.
- Do not paste Formspree access tokens or secret values into GitHub or chat. Keep Formspree enquiry handling distinct from the support inbox's provider/billing/privacy workflows.

## 2. Mailbox security and handling rules

1. Use the mailbox only for Febily customer, privacy, billing, and provider-support correspondence.
2. Enable strong account security and recovery methods on the underlying Google accounts. Keep account recovery details current and restrict access to the minimum number of authorised people.
3. Do not forward customer mail to personal or unrelated inboxes. Do not add additional group members without the owner's approval.
4. Never ask a customer to send a password, one-time code, full card number, CVV, bank login, Google refresh token, or API key by email.
5. Do not put credentials, secrets, full payment details, or unnecessary caller data in GitHub issues, public chat, screenshots, or this repository.
6. Do not promise a response time until the primary and backup owners have agreed and can consistently meet it.
7. Keep a minimal internal record of the request ID/date, category, assigned handler, status, and resolution. Store it in an access-controlled system approved by the operator; do not create a public spreadsheet of customer personal data.

## 3. Incoming-message triage

Classify each message before taking action.

| Category | Examples | First safe response/action |
|---|---|---|
| Account/access | Cannot sign in, account email change, business ownership question | Acknowledge; verify the requester through the signed-in account or an established account-ownership process. Never request a password or one-time code. |
| Billing/subscription | Invoice, duplicate charge, cancellation, payment method | Ask for the account email and Paddle invoice/transaction reference only. Use the authenticated dashboard/Paddle portal for customer-controlled actions. |
| Refund request | Duplicate charge, accidental purchase, claimed service failure | Record the request and relevant invoice/transaction ID; acknowledge review without guaranteeing approval or timing. Follow the approved Refund Policy and Paddle process. |
| Privacy/data request | Access, correction, export, deletion, connected-calendar data | Treat as a formal privacy request. Verify identity and authority; record the requested data scope and date; escalate to the designated privacy handler. Do not delete data before confirming scope, legal/financial retention requirements, backups, and provider steps. |
| Security/incident | Suspected account takeover, exposed credential, unauthorised call/booking, data disclosure | Escalate immediately to the named incident owner. Preserve evidence, restrict access if needed, and do not make public/legal statements without approval. |
| Product issue | Failed appointment, wrong availability, receptionist error | Record business, approximate time/time zone, and non-sensitive reproduction details. Avoid asking customers to resend callers' full personal details unless necessary and approved. |
| Sales/general | Demo, plan question, onboarding | Reply only with current approved plan/feature information. Do not promise unsupported number coverage, call volume, response times, or integrations. |

## 4. Identity verification

Before disclosing account, subscription, usage, appointment, or connected-calendar information:

- Prefer a request initiated from the signed-in business dashboard or an authenticated in-app flow.
- For email-only requests, use an independently established account contact or a verification method approved by the operator. Do not treat possession of an email address alone as sufficient proof for sensitive account changes.
- Confirm which business/account is involved and whether the requester is the account owner or an authorised representative.
- For a caller who is not the salon owner, do not disclose the salon owner's account, billing, or calendar details.
- If identity or authority cannot be verified, explain that the request cannot yet be actioned and ask the requester to use the authenticated channel. Do not reveal whether another person's account exists.

## 5. Billing and cancellation requests

- For Production, direct customers to the subscription-management link in their Paddle receipt or to Paddle's buyer portal at `paddle.net`. Do not claim the Febily dashboard opens a working Live portal until that exact Production route has been deployed and verified.
- The portal controls payment-method management and subscription cancellation timing. Do not manually promise an effective date; use the date shown in Paddle.
- Record refund requests with the invoice/transaction reference and reason. Acknowledge receipt, state that the request will be reviewed under the approved policy, and avoid promising approval or processing times.
- Do not change subscription rows directly in Supabase or create manual credits/refunds outside the authorised Paddle workflow.
- Do not ask for full card data or bank credentials.
- Before telling customers that Production billing management is available, verify the Live dashboard portal against an approved non-charge action. The successful Preview/Sandbox customer-portal test is not Live proof.
- Escalate ambiguous, duplicate, orphaned, or mismatched subscription/customer records to the billing operator. Preserve the row and event ledger until an approved repair plan exists.

## 6. Privacy, deletion, and connected-service requests

For every privacy request, record the date received, requester identity/authority check, requested action, affected business/account, systems in scope, assigned handler, and closure evidence.

### Initial handling

1. Acknowledge receipt without promising a completion deadline until the applicable legal requirements and operational capacity are confirmed.
2. Verify the requester and their authority. A salon owner can request action on their business data; caller rights and requests may require separate handling.
3. Clarify the scope: account profile, caller contact details, appointment data, Google Calendar connection, voice/call metadata, billing records, or all applicable categories.
4. Escalate to the designated privacy handler before making changes. Confirm whether legal, billing, security, fraud, dispute, or provider obligations require some records to be retained.
5. Make an inventory of Febily and provider locations involved. The current code inventory includes Supabase, Vercel, Paddle, Google Calendar/OAuth, and Vapi; verify the actual Production provider/account and records for the specific request.
6. Use only approved owner-authenticated controls and provider processes. Never run ad-hoc SQL deletion from an email request.
7. Record what was completed, what was retained and why, any provider request/reference, and any limitation communicated to the requester.

### Febily owner application-data export

- The signed-in owner can use Dashboard → **Your data → Download my data**. The owner-authenticated `GET /api/account/data-export` route produces a JSON file of allowlisted Febily-held account and business records.
- The export includes the account's contact fields, owner-scoped business profile/receptionist settings, subscription references, stored appointments and caller contact fields, Calendar connection metadata (not OAuth credentials or Google event content), receptionist phone mappings, Vapi usage/reservation metadata, and Terms/Privacy acceptance records.
- Each category is capped at 1,000 rows. If a category exceeds the cap, the endpoint returns an explicit error; it does not silently truncate the export.
- The file does not include Paddle invoices/payment methods, Vapi call/chat history or recordings, Formspree submissions, Gmail/Google Groups messages, Google Calendar event content, provider backups, or infrastructure logs. Those require a provider-specific inventory and process.
- **Preview verification — December 24, 2026:** the first signed-in owner download (`febily-account-data.json`, 32.3 KB) used the preceding implementation. The subsequent completeness fix added exact filtered row counts to all eight categories so the hosted API's 1,000-row ceiling cannot silently truncate the file; the focused tests passed 7/7, the push workflow's production build/typecheck/changed-file lint passed on `f7cd528907d01268c0e06ea609d121c5fdd96c07`, and the owner then confirmed a successful download from the READY Preview after that fix. This closes the Preview download verification for the exact-count correction; it is not Production verification.
- The download contains business and caller contact data. Do not ask customers to send the file by email or upload it into support tickets.
- The Dashboard's **Request an account-deletion review** link opens an email to `febilysupport@gmail.com`; it is not an in-app request form, ticket queue, acknowledgement, or deletion job. Basic inbox send/receive testing does not prove ongoing monitoring or backup coverage. Do not promise deletion until the requester is verified, a provider-by-provider plan is approved, retention exceptions are resolved, and completion evidence is recorded.

### Google Calendar disconnection

- Use the owner-authenticated Febily setup control only after the requester is verified and the correct business is selected.
- The current source disables the local connection before attempting Google's token revocation; on a failed confirmation it retains the encrypted record for retry. A verified Google account shared by another active Febily business must not have its global grant revoked for only one business.
- The endpoint and failure/retry behavior have not yet been exercised end to end in the latest Preview. Do not promise a completed provider revocation until the controlled Preview test passes and the handler has verified the result.
- Do not delete Google calendar events as part of disconnecting the integration unless the customer separately and explicitly requests that operation and an approved workflow exists.

### Vapi phone disconnection

- The current owner control disables the Febily business-to-number mapping; it does not remove the number from Vapi or cancel separate carrier/provider charges.
- The disable endpoint has not yet been exercised end to end in the latest Preview.
- Never use the existing Apex Style Studio Staging number as a disconnect test. Test only against a separately provisioned disposable test mapping with approval.

### Limits and retention

- The standard assistant artifact plan disables saved recordings, retained transcript artifacts, detailed logs, full message-history artifacts, SIP packet captures, and video recordings, but it does not prevent all provider-held call records, API/webhook logs, or operational metadata.
- Vapi Usage-only history was recorded as a 14-day availability window; do not interpret this as proof that every related provider record is erased after 14 days.
- Do not promise deletion from backups or third-party provider systems until the applicable retention/deletion behavior is confirmed.
- The current legal draft expressly notes that the full deletion and child-data handling process requires review. Route those requests to the privacy handler and qualified adviser until an approved process exists.

## 7. Security or service incident escalation

**Incident owner:** Febily service operator (primary handler).  
**Backup incident owner:** Not assigned; no backup incident coverage is currently established.  
**Provider escalation contacts / account references:** `[complete in private operator vault; do not place secrets here]`

Escalate immediately if there is a suspected unauthorised account access, exposed secret, wrong-business call routing, unauthorised calendar access, duplicate/incorrect appointment, incorrect charge, or customer-data disclosure.

- Preserve timestamps, affected business, provider event/request IDs, relevant non-secret logs, and the sequence of observed events.
- Do not copy credentials or sensitive customer content into issue trackers.
- Restrict or disable the affected integration only through an approved, owner-authorised control when doing so will not disrupt another business or active customer phone line.
- Do not delete evidence or make a public statement before the incident owner has reviewed the facts.
- Have the qualified privacy/legal adviser assess notification obligations and timing. This runbook does not determine whether a reportable breach occurred.

## 8. Readiness checklist before accepting public customers

- [x] Primary handler role assigned to the Febily service operator. [ ] Confirm regular inbox monitoring and operational availability.
- [x] Formspree account, Preview endpoint, selected recipient, and synthetic notification delivery to the support inbox verified on December 20, 2026.
- [ ] Production endpoint cutover, access controls, spam handling, processor terms, and retention/deletion settings reviewed.
- [ ] Confirm Formspree usage-alert recipients and assign an owner to monitor monthly usage and the Over Limit folder; verify the over-limit recovery process.
- [x] Primary Contact Sales handler role assigned to the Febily service operator. [ ] Assign a backup handler.
- [ ] Backup support owner assigned; no backup coverage is currently established.
- [x] External sender → Google Group alias → support inbox test completed on December 20, 2026.
- [x] Reply from the support Gmail inbox to an external sender completed on December 20, 2026.
- [ ] Confirm the external recipient's displayed From address and decide whether outbound replies use the Gmail address or Groups alias.
- [ ] Group membership, conversation visibility, posting, and delivery settings reviewed.
- [ ] The public website, OAuth consent screen, Paddle messages, and Privacy Policy display approved support contacts.
- [ ] A protected request log and access controls are in place.
- [ ] Account identity-verification procedure is approved.
- [ ] Refund decision-maker and Paddle handling process are assigned.
- [x] Owner-scoped application-database export is implemented. The signed-in Preview download was verified December 24, 2026 for the exact-count completeness correction, and the updated owner-scoped Vapi usage RPC path was verified again on December 25, 2026 after its Staging migration. Chrome confirmed `febily-account-data (1).json` (32.6 KB, Done). [ ] Provider-only export, request tracking/monitoring, cross-provider deletion steps, retention exceptions, and closure evidence are still outstanding.
- [x] Primary incident owner role assigned to the Febily service operator. [ ] Assign backup incident coverage.
- [ ] Customer-facing response times are only published after staffing and operating coverage are proven.
- [ ] Qualified legal/privacy review has approved the actual customer-facing policies and the applicable India/US requirements.

## 9. Potential Indian e-commerce grievance requirements — applicability pending

The original Consumer Protection (E-Commerce) Rules, 2020 Rule 4(4) already requires a covered entity to appoint a grievance officer and display that officer's name, contact details and designation. The 2026 Amendment Rules take effect January 1, 2027. If Febily is a covered e-commerce entity, amended Rule 4(5) requires the grievance officer to acknowledge a consumer complaint within 48 hours, provide the complainant a copy of the complaint as recorded, and redress it within one month; amended Rule 4(7) requires National Consumer Helpline convergence partnership. Whether these provisions apply to Febily's Supplier URL and Paddle's reseller arrangement is unresolved; see `docs/INDIA_ECOMMERCE_IDENTITY_REVIEW.md`.

Do not publish a statutory response-time promise or claim NCH partnership before the legal classification is confirmed and the operational process is actually in place. Before any applicable commencement:
- establish one monitored channel for receiving and timestamping grievances;
- capture the original complaint and the copy sent to the complainant;
- appoint a real grievance officer with written authority and availability; if Rule 4(4) applies, display the appointee's name, contact details and designation on the platform, after confirming the person's consent and whether the role may be held by an external contractor;
- track 48-hour acknowledgements and one-month redress deadlines;
- preserve the response, resolution, escalation and closure evidence; and
- confirm the NCH convergence onboarding steps if the rule applies.

The existing `febilysupport@gmail.com` inbox has passed test delivery, but continuous monitoring, backup coverage, deadline tracking and NCH enrolment are **not verified**. A tested inbox alone is not proof of compliance.

## 10. Current release decision

**Support readiness: PARTIALLY VERIFIED — support-email and Preview Contact Sales delivery passed; operational and Production launch checks remain open.**

Direct Gmail sending/receiving is tested; the Google Group alias has been created and joined by the support Gmail account; an external message to the alias arrived in the support inbox; and a reply from the support Gmail inbox arrived at the external sender. The new Formspree Preview endpoint, selected recipient, and synthetic end-to-end email notification are also verified on December 20, 2026. The exact outbound From identity, ongoing monitoring, named primary/backup owners, request verification, refund responsibility, privacy-request handling, incident ownership, and legal approval remain open. Formspree access controls, spam handling, processor terms, retention/deletion settings, named enquiry owners, and the Production endpoint cutover remain unverified.

Do not publish a response-time promise, claim a complete deletion workflow, or represent this runbook as a legally approved policy. This document is an internal checklist to finish those tasks before public launch.
