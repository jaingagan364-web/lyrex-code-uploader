# Febily legal and privacy review — external reference pack

**Status:** internal preparation only. This is not legal advice, a compliance certification, a signed processor agreement, or publication approval.
**Checked:** December 22, 2026. Provider pages and laws can change; qualified counsel must verify the current text and the agreements actually accepted by Febily.
**Use with:** `docs/LEGAL_PRIVACY_REVIEW_WORKSHEET.md` and the exact release-branch source code. Do not treat a linked public vendor page as proof that Febily's account has accepted that version or has enabled a particular setting.

## 1. U.S. calls, AI voice, and privacy notices

- [18 U.S.C. § 2511 — interception and disclosure of wire, oral, or electronic communications](https://www.govinfo.gov/content/pkg/USCODE-2024-title18/html/USCODE-2024-title18-partI-chap119-sec2511.htm). Ask counsel to assess the federal interception framework against real-time audio/speech processing, who receives it, the role of the salon and Febily, and any relevant consent/exception analysis. Do not infer from the federal statute alone that a particular notice is sufficient.
- [California Penal Code § 632](https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=PEN&sectionNum=632.). This is one state-law example concerning confidential communications and consent of all parties. It is not a nationwide rule; counsel should identify the states in which salons and callers may be located and analyze the applicable laws and conflict-of-law issues.
- [FCC Declaratory Ruling FCC 24-17 (February 8, 2024)](https://docs.fcc.gov/public/attachments/FCC-24-17A1_Rcd.pdf). The FCC states that TCPA restrictions on artificial or prerecorded voice encompass AI-generated human voices when initiating calls. Ask counsel to distinguish inbound calls answered by Febily from any outbound callbacks, reminders, follow-ups, or marketing calls/texts, and to review applicable exemptions and consent requirements. Do not treat this ruling as a blanket answer to every inbound-call disclosure question.
- [FTC COPPA FAQs](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions) (the FTC page notes the Rule was amended April 22, 2025). Ask counsel to determine whether the relevant online service is directed to children under 13, has actual knowledge of collecting their personal information, or otherwise falls within COPPA; separately assess older minors and applicable state law. The fact that a salon may book an appointment for a minor does not by itself resolve which party has which obligations.

## 2. DPDP law and cross-border processing

- [Digital Personal Data Protection Act, 2023 — official publication](https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf).
- [Digital Personal Data Protection Rules, 2025 — official Gazette publication](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf).
- Ask privacy counsel familiar with the DPDP Act to confirm territorial scope, the commencement status of relevant provisions/rules as of the launch date, the operator's role, notices and rights handling, processor contracts, and cross-border access/transfers involving U.S. salons/callers and U.S.-hosted providers. This pack does not decide applicability or commencement.

## 3. Google Calendar OAuth and user-data disclosures

- [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy). Google requires accurate disclosure of the application's identity and intended use of Google user data, and limits access to what is necessary.
- [Google sensitive-scope verification guidance](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification). Google explains that sensitive/restricted scopes can require verification unless an exception applies, and that scope choice, branding, domain ownership, consent-screen information, and privacy links are part of preparation.
- [Google Calendar API scope reference](https://developers.google.com/workspace/calendar/api/auth). The current code requests `calendar.events` and `calendar.calendarlist.readonly` in addition to `openid` and `email`. Google describes `calendar.events` as allowing the app to view and edit events on all calendars the user can access. Ask the engineer and counsel to verify the narrowest scope that still supports the selected-calendar, availability, and booking workflow, and ensure the consent screen and privacy explanation describe the actual access accurately.

## 4. Vapi, speech/AI/telephony vendors, and retention

- [Vapi Terms of Service](https://vapi.ai/terms-of-service) (the published page showed a September 14, 2026 update when checked). Vapi distinguishes its own subprocessors, optional providers, and customer-managed providers. Its terms state that optional/customer-managed providers may have their own terms and data practices and may not be Vapi subprocessors. Map the actual template's LLM, transcriber, voice/TTS, and carrier settings to the correct category before finalizing the vendor list, DPA chain, or cross-border analysis.
- [Vapi logs overview](https://docs.vapi.ai/observability/logs/overview). Vapi distinguishes log generation, history availability, and deletion; its documentation says webhook/API logs have a different retention relationship from calls/chat and that the data-retention add-on does not delete webhook/API logs.
- [Vapi pricing and Success Packages](https://docs.vapi.ai/billing/pricing-and-success-packages). The published table lists Usage Only raw-data retention as 14 days, Core as 30 days, and Pro as 180 days. It also says Zero Data Retention is included in Core and Pro, not available as an add-on on Usage Only. Verify Febily's actual organization plan and account settings; a history window is not proof that every provider-held record is deleted.
- [Vapi artifact-plan recording/logging/transcription guide](https://docs.vapi.ai/assistants/call-recording). Compare the live assistant's persisted configuration with the branch's `src/lib/vapi-artifact-policy.ts`. Disabling recordings, detailed logs, and generated transcripts does not itself establish that no call record, usage metric, delivery log, or provider operational data exists.

## 5. Other platform and processor agreements

- [Formspree plans](https://formspree.io/plans/), [Privacy Policy](https://formspree.io/legal/privacy-policy/), and [Security information](https://formspree.io/security/). The published plans page currently lists 50 monthly submissions and a 30-day dashboard archive for Free; it separately says submissions are stored until deleted. Formspree says it processes information in the United States and other countries where it operates and that its service is hosted on AWS in the United States. Confirm Febily's actual plan, account owner/recipients, deletion practice, DPA/terms, over-limit handling, and retention. Do not describe the 30-day dashboard view as automatic deletion.
- [Supabase Data Processing Addendum](https://supabase.com/legal/customer-resources/data-processing-addendum). It describes Supabase's processor/service-provider role for covered data, subject to the applicable agreement. Confirm which version and terms apply to Febily's actual project/account, the subprocessor list, backup/log treatment, and the controller/processor roles for salon-customer data.
- [Vercel Data Processing Addendum](https://vercel.com/legal/dpa). The published DPA describes its scope in relation to Enterprise/Pro agreements. Febily's current project is recorded as being on Hobby; do not assume this public DPA governs the current account. Confirm the applicable plan-specific contract and data terms without upgrading or purchasing a plan as part of this review.
- [Paddle Master Services Agreement](https://www.paddle.com/legal/terms), [Paddle Data Processing Addendum](https://www.paddle.com/legal/data-processing-addendum), and [Paddle Buyer Refund Policy](https://www.paddle.com/legal/refund-policy). The published seller agreement describes Paddle's first-tier order/refund support while the seller remains responsible for ongoing product/technical support; it also describes the parties' data-sharing roles. The buyer refund policy preserves statutory rights and includes jurisdiction-specific withdrawal/refund rules and discretionary refunds. Have counsel compare the actual accepted seller agreement, buyer checkout disclosures, and Febily's draft Refund Policy, and assign who receives, decides, and executes each type of refund request.

## 6. Account facts to verify before a lawyer signs off

1. Vapi: actual plan/add-ons, current artifact settings, full Vapi Trust Portal subprocessor list, exact LLM/STT/TTS/telephony providers and whether each is Vapi-controlled, optional, or customer-managed; confirm provider-level logs, history, deletion and training controls.
2. Formspree: current plan and monthly cap, account owner and recipients, processor/DPA terms, data deletion workflow, retention, and what happens at/above the limit.
3. Supabase and Vercel: current account plans and accepted contracts, DPAs (if any), subprocessors, region, backups, access, logs, and deletion/retention behavior.
4. Paddle: current seller contract version, Merchant of Record and buyer-support allocation, refund rules shown at checkout, statutory rights by customer location, and who has authority to approve and process refunds.
5. Google: public OAuth verification/branding, exact scope classification, app identity, domain verification, and user-facing data-use disclosures.
6. Febily operations: exact operator/contracting identity and public address; who monitors `febilysupport@gmail.com`; privacy-request, deletion, incident, billing dispute and refund owners; retention schedule and evidence of deletion; and a written minors/call-disclosure policy.

## 7. Required reviewer output

Request a written review of the three draft pages (`/privacy`, `/terms`, `/refund`) plus the data-processing/operational decisions above. The review should identify required edits, the chosen operator identity and legal forum, state/customer-market assumptions, caller notice/consent approach, minor handling, processor/subprocessor roles, transfer terms, retention/deletion commitments, and refund language. Do not publish the policies or mark this pack approved until the responsible qualified reviewer and operator have signed off.

---

These links are a research aid, not a substitute for reading the applicable statute, complete provider agreement, account-specific settings, or advice from qualified counsel.