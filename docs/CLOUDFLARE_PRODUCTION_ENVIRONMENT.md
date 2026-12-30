# Cloudflare Workers Production environment manifest — draft

**Status:** Preparation checklist only. This file does not authorize a Production Worker deployment, database mutation, provider callback change, scheduler activation, DNS change, or customer-traffic cutover.

**Selected Production host:** Cloudflare Workers.  
**Existing public host:** Vercel continues to serve `https://www.febily.com` and `https://febily.com` until a separate, approved domain cutover.  
**Staging Worker:** `febily-staging-preview` at `https://febily-staging-preview.hmmshut.workers.dev`.  
**Proposed Production Worker name:** `febily-production` (not yet created or verified in the Cloudflare account).

## Staging deployment evidence

On December 30, 2026, GitHub Actions workflow run [#52716385226](https://github.com/jaingagan364-web/lyrex-code-uploader/actions/runs/52716385226) successfully deployed `main` commit `92a7d66f56a6408075b826806eb571f9f062abd0` to the existing Staging Worker.

- Cloudflare credential and all seven browser-build variable checks passed.
- Locked dependency installation and the Nitro Cloudflare Worker build passed.
- Wrangler uploaded the application assets and updated `febily-staging-preview`.
- Cloudflare reported Worker version `bf20b17b-7482-4500-b54b-4eeffcfae7cd`.
- The deployment returned the Staging `workers.dev` hostname and the workflow's homepage smoke request passed.
- `APP_DEPLOYMENT_ENV=staging` and `CLOUDFLARE_RESERVATION_CRON_ENABLED=false` were set by the workflow. No Production Worker, Production database, Live provider configuration, DNS, or public traffic was changed.

Previously accepted Staging pricing/authentication/dashboard/customer-journey evidence remains valid because PR #38 changed workflow and release documentation, not application runtime source. Do not repeat those journeys unless a relevant runtime change invalidates them.

## Production build-time browser configuration

These values are embedded into the browser bundle by Vite. They are public to visitors after deployment; never put server credentials in a `VITE_*` variable. Resolve them from the actual Production projects/accounts, not from the Staging Worker or Vercel Preview.

| Variable | Production value / source |
|---|---|
| `VITE_SUPABASE_URL` | Exact Supabase Production project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Active Supabase Production publishable key (or verified legacy anon key if the project is still using that client key) |
| `VITE_PADDLE_CLIENT_TOKEN` | Paddle Live client-side token for the correct seller |
| `VITE_PADDLE_ENVIRONMENT` | Exactly `production` |
| `VITE_PADDLE_PRICE_STARTER` | Actual Paddle Live Starter price ID |
| `VITE_PADDLE_PRICE_GROWTH` | Actual Paddle Live Growth price ID |
| `VITE_PADDLE_PRICE_PREMIUM` | Actual Paddle Live Premium price ID |

Keep these in GitHub's dedicated `production` Environment variables (or equivalent isolated Production build context), not in the shared Staging repository variables.

## Cloudflare Worker plain-text variables

Set these on the Production Worker only after values and routing are confirmed:

| Variable | Required value / rule |
|---|---|
| `APP_DEPLOYMENT_ENV` | `production` |
| `APP_BASE_URL` | Canonical public origin, expected `https://www.febily.com` after the custom-domain cutover plan is approved |
| `SUPABASE_URL` | Same exact Production Supabase project as `VITE_SUPABASE_URL` |
| `VITE_PADDLE_ENVIRONMENT` | `production` |
| `VITE_PADDLE_PRICE_STARTER`, `VITE_PADDLE_PRICE_GROWTH`, `VITE_PADDLE_PRICE_PREMIUM` | Same Live price IDs used in the browser build; server usage/webhook routes read these values |
| `GOOGLE_OAUTH_CLIENT_ID` | Verified Production OAuth client ID |
| `GOOGLE_OAUTH_REDIRECT_URI` | Exact approved callback, expected `https://www.febily.com/api/calendar/google/callback` |
| `VAPI_ORG_ID` | Verified Production Vapi organization ID |
| `VAPI_TEMPLATE_ASSISTANT_ID` | Verified Production template assistant ID |
| `VAPI_CALENDAR_TOOL_CREDENTIAL_ID` | Verified Production Calendar tool credential ID |
| `GOOGLE_CALENDAR_CONNECT_ENABLED` | Keep `false` until Production DB, Google OAuth redirect and encryption configuration are ready |
| `VAPI_CALENDAR_TOOLS_ENABLED` | Keep `false` until the Production Google connection path and assistant tool configuration are accepted |
| `VAPI_PROVISIONING_ENABLED` | Keep `false` until the Production Vapi organization/assistant configuration is verified |
| `VAPI_LAUNCH_ENABLED` | Keep `false` until a successful end-to-end caller booking is explicitly accepted |
| `VAPI_PHONE_LAUNCH_ENABLED` | Keep `false` until a Production phone route and costs are approved |
| `VAPI_PRODUCTION_PHONE_LAUNCH_ENABLED` | Keep `false` until Production phone launch is separately approved |
| `CLOUDFLARE_RESERVATION_CRON_ENABLED` | Keep `false` initially; enable only after the Vercel Production schedule is proven inactive and the first controlled Cloudflare scheduler invocation is approved |

If a dedicated callback-only hostname is deliberately configured, also set `CALLBACK_ONLY_HOST` and `VAPI_PUBLIC_WEBHOOK_BASE_URL` to the reviewed host. Otherwise the application uses `APP_BASE_URL` as the public webhook base. Do not invent a second hostname for convenience.

## Encrypted Cloudflare Worker secrets

Use Cloudflare Worker Secrets (or GitHub Environment secrets injected through a controlled deploy) for the following. Never store these in source control, public Vite variables, workflow logs, screenshots, or chat.

| Secret | Source / handling |
|---|---|
| `SUPABASE_SECRET_KEY` | Supabase Production secret/service key; server-side only |
| `PADDLE_API_KEY` | Correct Paddle Live seller key, least privilege for customer-portal session creation |
| `PADDLE_CUSTOMER_LOOKUP_API_KEY` | Separate Paddle Live key with only `customer.read`, if the ownership lookup feature is being activated |
| `PADDLE_IDENTITY_SIGNING_SECRET` | New/approved Production checkout-identity HMAC secret; do not reuse a Sandbox value |
| `PADDLE_WEBHOOK_SECRET` | Signing secret for the exact active Paddle Live notification destination |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Production Google OAuth client secret |
| `GOOGLE_TOKEN_ENCRYPTION_KEY` | Compatible with any Production encrypted refresh-token ciphertext; do not rotate without a data migration/re-encryption plan |
| `VAPI_PRIVATE_KEY` | Verified Production Vapi organization credential |
| `VAPI_CALENDAR_TOOL_TOKEN` | Secret token configured identically in the Production Vapi Calendar tool |
| `CRON_SECRET` | New/approved Production-only secret used by the authenticated reconciliation route |

The browser build values above are public client configuration; do not misclassify them as server secrets. Conversely, `SUPABASE_SECRET_KEY`, Paddle private keys/signing secrets, Google client secret/encryption key, Vapi private/tool tokens and `CRON_SECRET` must never be placed in `VITE_*` variables.

## Host-specific deployment controls

- Staging and Production must use separate Workers, environment variables, browser bundles, provider accounts/credentials and scheduler state.
- The Staging GitHub workflow is constrained to `main`, targets only `febily-staging-preview`, preserves existing Worker variables/secrets with `--keep-vars`, and hard-codes Staging Supabase + Paddle Sandbox validation.
- The Staging-only Cloudflare API token is scoped to the single `febily-staging-preview` Worker. It cannot be used to create/update `febily-production`; create the Production Worker first and then issue a separate narrowly scoped token for that Worker.
- Do not attach `febily.com` or `www.febily.com` until the Production Worker, environment, database and provider callbacks are ready and the DNS rollback values have been recorded.
- Do not activate Cloudflare Cron until Vercel's existing Production schedule has been proven inactive. Never run both schedulers simultaneously.
- The owner has not yet purchased Workers Paid. Free-tier Staging deploy and homepage smoke succeeded; decide on the minimum Paid plan only when the Production runtime requirements/limits make it necessary.

## Remaining gates before Production

1. Create/verify the separate Production Worker and issue a separate least-privilege API token for it.
2. Resolve every Production variable/secret from its authoritative provider; verify seller/project/organization IDs without exposing values.
3. Complete the release-day Supabase backup and read-only Production baseline. The 35-migration/19-test rehearsal is accepted evidence; do not repeat it needlessly.
4. Apply only the reviewed 35-migration sequence during the explicitly approved Production window.
5. Deploy the frozen, reviewed source to the Production Worker with all launch flags and scheduler disabled.
6. Verify the Production Worker, then activate the approved public domain/callback path in the planned order; preserve Vercel as rollback until Cloudflare serves the canonical domains.
7. Complete Paddle Live event delivery/backfill, Google OAuth and Vapi callback transitions, and exactly one reservation scheduler under the runbook.
8. Keep Vapi calling and phone routing disabled until the outstanding end-to-end booking acceptance is completed with separate owner approval. No further Vapi credits or calls are authorized implicitly by this manifest.

**This manifest is a preparation artifact, not a go-live declaration.**
