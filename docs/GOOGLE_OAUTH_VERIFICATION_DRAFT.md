# Google OAuth verification package — internal draft

**Status:** Preparation only; not approved for submission.  
**Project:** `Febily Calendar Production`  
**Current app status:** External audience, Testing. Keep Testing until the public-launch prerequisites below are approved.

This draft was checked against the release-branch implementation and Google's official OAuth guidance on December 20, 2026. It is not evidence of Google approval.

## 1. Current requested scopes

The release branch requests exactly four scopes:

| Scope | Actual use in Febily |
|---|---|
| `openid` | Establish the Google account identity associated with the connected Calendar account. |
| `email` | Read the verified Google email address and save which account the business connected. |
| `https://www.googleapis.com/auth/calendar.calendarlist.readonly` | List calendars available to the connected account so the owner can select the correct calendar for that business. |
| `https://www.googleapis.com/auth/calendar.events` | Read events from the selected calendar to check availability, and create appointment events after the caller confirms a booking. |

The separate `calendar.events.freebusy` scope was removed from the Google Cloud declaration and application request. A regression test locks down the four-scope set.

### Scope minimisation decision still required

Google also lists `calendar.events.owned`, which is narrower because it is limited to calendars the user owns. The current Febily calendar picker accepts `owner` or `writer` access roles. Before submission, the owner must decide whether support for shared calendars with writer access is a real product requirement:

- If shared writer calendars are required, retain `calendar.events` and explain that use clearly.
- If not, consider restricting selection to owner-only calendars and testing whether `calendar.events.owned` supports the product.

Do not change the scope without changing and testing the application, updating the Cloud Console declaration, and revising this package. Google requires developers to request the narrowest scopes necessary. The current Cloud Console screenshot classified `calendar.events` as sensitive; the other declared scopes were listed as non-sensitive.

## 2. Draft scope justifications

Use only after the owner confirms the shared-calendar decision and legal/privacy review approves the actual data flow.

### `calendar.events`

Febily is an AI receptionist for salons and barber shops. A business owner connects a Google account and selects the calendar used for that business. When a caller requests an appointment, Febily reads events in the requested time range from that selected calendar to identify occupied times. After the caller confirms the service, date, time and required contact details, Febily creates an appointment event on that same calendar. Febily does not use this permission as a general-purpose calendar viewer.

**Permission breadth and decision still required:** Google defines `calendar.events` as allowing an app to view and edit events on all calendars the connected account can access. The current Febily workflow sends event-list and event-write requests only for the single calendar selected for the business; other calendars are listed only to display their basic metadata as choices. The permission is therefore broader than the event data the current workflow uses. Before public OAuth verification, the owner must confirm whether writer-access shared calendars are a genuine product requirement. If they are not, evaluate `calendar.events.owned` and adjust the picker/feature behavior to reject calendars the account does not own.

**Why required:** the implemented appointment workflow reads calendar events for availability and creates confirmed appointment events. Confirm whether writer-access shared calendars are a necessary product feature; otherwise evaluate the narrower owned-calendar option before submission.

### `calendar.calendarlist.readonly`

Febily uses this permission to display the connected Google account's available calendars in business setup. The owner selects the calendar that belongs to the salon or barber shop. Febily reads the list and basic calendar metadata only; it does not add, remove, or share calendars.

### `openid` and `email`

Febily uses these identity scopes to verify which Google account the owner connected. The callback verifies Google's email response and associates the connected account with the owner's specific Febily business. The email is used to identify the connected Calendar account and support reconnection/disconnection; Febily does not use these scopes to access Gmail content.

## 3. Implementation evidence

These points are supported by the current release-branch code and must be reconfirmed against the exact commit submitted:

- The OAuth start route requires a signed-in Febily owner, exactly one owned business, and an active subscription for that business.
- OAuth state is random, hashed before storage, associated with the owner and business, and expires after ten minutes.
- The callback validates and consumes the state, re-checks the owner/business relationship and active subscription, verifies the Google account email, and confirms that the required Calendar scopes were granted.
- The callback requests offline access so the server can refresh Calendar access when needed.
- The Google refresh token is encrypted server-side with AES-256-GCM using the server-only `GOOGLE_TOKEN_ENCRYPTION_KEY`; the encrypted token is stored against the business connection, not exposed to browser code.
- Calendar selection uses the Google Calendar List API and allows calendars reported as owner or writer (or the primary calendar).
- Availability reads events from the selected calendar's Events API endpoint. Confirmed bookings are created on that same selected calendar.
- Calendar connections and booking operations are scoped to the selected Febily business.
- Google Calendar API partial-response field masks limit availability reads to event ID/start/end/status/transparency and Febily's private booking marker; calendar-list reads are limited to fields required to display/select calendars.
- The Setup page presents an in-context Google data-use disclosure immediately before the OAuth action and requires affirmative checkbox acknowledgement. The notice explains what account/calendar data is accessed, how availability is checked, what appointment details are written, and the limited availability results transferred to Vapi for the receptionist feature.
- The first spoken phone greeting identifies the assistant as the salon's AI receptionist and states that caller voice is processed in real time by AI service providers. This is spoken after the call connects to the voice service; it is not a pre-connection notice and does not establish compliance with a particular call-disclosure or consent law.
- The Privacy Policy includes the Google User Data Policy Limited Use statement and expressly prohibits sale, advertising, credit/lending use, and use of Google data to develop/train generalized non-personalized AI/ML models.
- `tests/google-calendar-scopes.test.mjs` locks down the exact four-scope set. A separate regression test checks the in-context notice, affirmative-consent gate, Limited Use disclosure, and API field masks.

**Disconnect implementation reviewed; end-to-end test still outstanding:** the release branch includes an authenticated `DELETE /api/calendar/google/disconnect` route and a setup control with an explicit confirmation that existing Google Calendar events are not deleted. The route first disables Febily access, preserves the Google grant while another connected Febily business uses the same Google account, and otherwise attempts Google token revocation before deleting the stored connection. Failed revocation leaves access disabled and exposes a retry state rather than reporting false success. Unit tests cover the token-revocation protocol, already-revoked response, network/error handling, and shared-account decision in `tests/google-calendar-disconnect.test.mjs`. However, no authenticated end-to-end disconnect/reconnect test has been performed against a real test Google account in Preview; do not claim that the user-facing flow has passed until that is tested.

## 4. Reviewer video outline

Prepare an English-language video using a clean staging business and test Google account. Use synthetic caller details and test calendar events. Never expose passwords, OAuth client secrets, refresh tokens, real customer appointments, or private calendar contents.

1. Open `https://www.febily.com` and show the Febily name and public explanation of the service.
2. Sign in to the owner dashboard and open business setup.
3. Select **Connect Google Calendar**. Show the OAuth consent screen, app name, and exact requested scopes.
4. Approve access with the test account, return to Febily, and show the connected account/calendar state.
5. Show the calendar picker and select the test business calendar. Explain that the owner chooses which calendar is used for that business.
6. Demonstrate an availability lookup with synthetic/test calendar events and show that occupied times are not offered.
7. Complete one explicitly confirmed synthetic appointment using the staging booking flow, then show its event on the selected test calendar.
8. Explain what data Febily reads and writes, why each requested scope is needed, and how the owner can contact support.

Keep narration factual. Do not say Google has verified the app, that no provider data is retained, or that Febily has zero access outside the selected calendar unless the implementation and provider controls prove that statement.

## 5. Submission prerequisites

- [ ] Owner confirms whether shared calendars with writer access are required; unnecessary scopes are removed if the feature can safely be narrowed.
- [ ] Privacy Policy and Terms receive legal review for the actual operator, customer markets, caller data, AI/voice processing, minors, subprocessors, retention, deletion, and governing law.
- [ ] Final Privacy Policy and Terms are published on the owned `febily.com` domain. Google links must reach approved public pages, not Preview pages or unapproved drafts.
- [ ] Home page, policy pages, authorized domains, JavaScript origins, and OAuth redirect URI all use domains the owner can verify.
- [ ] App name, support email, and developer contact details are accurate and monitored. The Google Auth Platform Branding page was last reported as using `febily-support@googlegroups.com` for user support. On December 20, 2026, an external email to that Groups alias arrived in the selected `febilysupport@gmail.com` inbox, and a reply sent from that Gmail inbox arrived in the external sender's Gmail. The actual outbound From address for replies to the Groups alias has not been checked. The website and current policy drafts use `febilysupport@gmail.com` as the public support and privacy contact. Before submission, re-check the live Google Auth Platform support and developer contact fields, confirm that each is accurate and monitored, and align the public support address with the owned inbox. Do not store a personal developer-contact address in this repository's public verification package; verify any required developer contact directly in the provider console and keep provider records accurate. Assign a primary/backup inbox owner and a process for account verification, billing, and privacy requests.
- [ ] The submitted app build, OAuth client, redirect URI, and declared scopes exactly match the implementation being reviewed.
- [ ] The video shows the real OAuth flow and functionality enabled by each sensitive scope.
- [ ] Data-use disclosures and policy representations match actual provider settings and contracts.

The updated legal pages are still on PR #1's Draft feature branch; Production public pages have not been replaced. Legal approval is outstanding, so the verification workflow is not ready to start.

## 6. Google's current process notes

Google says development, testing, and staging projects can remain in Testing; verification is not required while the integration is still being developed. External apps in Testing are limited to up to 100 test users, and authorizations (including offline refresh-token authorizations) expire after seven days.

For public use, Google's guidance requires moving the app to In production before preparing a sensitive-scope verification submission. Preparation includes accurate branding and contact details, owned-domain verification, scope declarations/justifications, and a demonstration video. Google says sensitive-scope review can take up to ten days; allow time for reviewer follow-up.

Official references:
- [Google OAuth sensitive-scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification)
- [Google OAuth production policy compliance](https://developers.google.com/identity/protocols/oauth2/production-readiness/policy-compliance)
- [Google OAuth app audience and Testing limits](https://support.google.com/cloud/answer/15549945)
- [Google Calendar API scope catalogue](https://developers.google.com/identity/protocols/oauth2/scopes)
- [Calendar API authorization and scope selection](https://developers.google.com/workspace/calendar/api/auth)

## 7. Release boundary

This package is preparation only. It does not authorize publishing the app, submitting OAuth verification, merging PR #1, deploying Production, enabling Calendar/phone launch flags, applying Production SQL, or processing Live customer traffic. Those actions require the separate legal, database, operational, and owner go-live gates in `docs/RELEASE_READINESS.md`.
