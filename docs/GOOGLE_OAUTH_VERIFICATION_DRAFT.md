# Google Calendar OAuth scope-minimisation record

**Updated:** December 31, 2026  
**Project:** `Febily Calendar Production`  
**OAuth publishing status:** In production  
**Branding:** Google confirmed the Febily branding is verified and displayed to users.  
**Data Access status — December 31:** The owner removed the old broad `calendar.events` scope in Google Auth Platform Data Access and saved the change. Verification centre now explicitly says verification is not required because the app requests no sensitive or restricted scopes. Branding status is verified and shown to users. No sensitive-scope verification submission is required.

## 1. Replacement scope set

Current `main` requests these three Calendar scopes, plus `openid` and `email`:

| Scope | Purpose |
|---|---|
| `https://www.googleapis.com/auth/calendar.calendarlist.readonly` | Show calendar-list metadata so the salon owner can choose the salon's availability calendar. |
| `https://www.googleapis.com/auth/calendar.events.freebusy` | Read only busy time ranges from the salon-selected calendar and Febily Appointments calendar. |
| `https://www.googleapis.com/auth/calendar.app.created` | Create a secondary calendar owned by Febily and manage appointment events only inside calendars created by this app. |

The owner's December 31 screenshot shows all five requested scopes under **Non-sensitive scopes**, with no rows under Sensitive or Restricted scopes. Verification centre reports Data Access verification is not required. This supersedes the older historical instructions below that said the `calendar.events` permission must remain until Staging acceptance. The Staging deployment/connection evidence is:
1. The narrow-scope implementation is on `main` and in Staging deployment #13.
2. Read-only Staging Supabase confirms one connected fixture has all three narrow Calendar scopes and a non-null `appointments_calendar_id`.
3. The owner saved the Production OAuth Data Access scope change; Google Verification centre reports Data Access verification is not required and Branding is verified.
4. The controlled Staging booking acceptance remains incomplete after the consent correction; no further paid Vapi/browser voice session is authorised.

The Staging OAuth request explicitly sets `include_granted_scopes=false` so Google's incremental authorization does not automatically re-add previously granted broad scopes. The callback also refuses to reuse a stored refresh token unless its recorded grant contains every newly required scope.

## 2. Data flow and product trade-off

A business owner selects the calendar used by their salon. Febily requests only free/busy time ranges from that calendar; it does not read the salon calendar's event resources, titles, descriptions, attendees, or locations.

Febily creates a separate secondary calendar named `<Business name> — Febily Appointments`. Confirmed bookings are written there. Febily reads the exact event by its deterministic booking key only in that Febily-created calendar when checking an uncertain retry or preventing duplicate appointments.

Every availability check checks both calendars:
- the salon-selected calendar, so appointments made outside Febily still block the time; and
- the Febily Appointments calendar, so appointments already created by Febily also block the time.

The product trade-off is that new Febily bookings appear in the separate Febily Appointments calendar, not directly in the salon's existing calendar. The owner must be told this clearly during setup.

## 3. Implementation status — merged and present in Staging; Production database gate pending

The feature branch includes:
- the three-scope request and explicit non-incremental OAuth configuration;
- creation/reuse of one app-managed secondary calendar per Febily business;
- a new `appointments_calendar_id` column and service-role-only atomic connection-save RPC;
- free/busy calls to both calendars and appointment writes/reconciliation only in the Febily-created calendar;
- a revised in-context setup disclosure and Privacy Policy;
- a new Privacy Policy version so existing users must accept the revised disclosure;
- regression tests for scope minimisation, both-calendar availability, app-calendar event handling, and the connection migration.

**Staging status:** the latest main source is deployed as Staging deployment #13. Read-only Staging Supabase confirms six connected Calendar rows; one narrow-scope fixture has the selected salon Calendar plus a non-null Febily Appointments calendar ID. Do not repeat OAuth, create another secondary calendar, or perform a paid browser/voice booking attempt. PR #65 corrected the latest callback-consent regression, but booking acceptance remains unproven until a separately approved future test. Production code is deployed with all Calendar launch gates off; Production's Calendar connection schema still needs the separately reviewed migration 36 before any connection can be saved.

## 4. OAuth safety and evidence

- OAuth state is random, hashed before storage, associated with the owner and business, and expires after ten minutes.
- The callback re-checks the owner/business relationship and active subscription before saving a credential.
- Google identity email is verified in the callback.
- Refresh tokens are encrypted server-side with AES-256-GCM using `GOOGLE_TOKEN_ENCRYPTION_KEY`; browser code does not receive the token.
- Calendar connections and booking operations remain scoped to the selected Febily business.
- The in-context setup disclosure requires affirmative acknowledgement.
- The Privacy Policy includes Google's User Data Policy Limited Use commitment and describes the new free/busy plus app-created-calendar model.
- Existing account users must accept the revised Privacy Policy version before continuing to use gated setup/booking features.

## 5. If Google still requires verification

The replacement scopes were displayed as non-sensitive in the owner's Cloud Console screenshot, but the real authorization flow must confirm that no unverified-app warning appears once the old scope is removed and the code/configuration match. If Google still shows a warning or requests verification, stop and inspect the exact requested/granted scopes before asking salons to authorize. Do not hide the warning, ask customers to bypass it, or claim Google approval that has not been granted.

If Google requests a demo video or further review, record the exact Staging implementation after it passes. Use synthetic business and caller data. Show:
1. The Febily owner setup page and Google authorization request.
2. The selected salon calendar and the separate Febily Appointments calendar.
3. Availability checks that use free/busy data only.
4. One confirmed test booking created in the Febily Appointments calendar.
5. The setup disclosure, Privacy Policy, and how the owner can disconnect the connection.

Never expose passwords, OAuth client secrets, refresh tokens, real customer appointments, or private calendar contents. Do not state Google has verified the app unless the Console status confirms it.
