undefined

## Netlify Free private-trial forward-port — December 22, 2026

- Netlify is the selected lower-cost hosting trial. The existing private site `https://lyrex-code-uploader.netlify.app` remains Private and Preview-only, using the existing Staging Supabase project and Paddle Sandbox credentials. It is not the public Febily domain.
- The official TanStack Start Netlify adapter is selected only when `NETLIFY=true`; existing Vercel/Lovable builds remain unchanged. The Netlify migration workflow checks package compatibility, application tests, Netlify build output, TypeScript/lint and production dependency audit.
- The private Netlify site cannot receive anonymous external provider callbacks. Staging Paddle, Google and Vapi callbacks remain on the existing verified Vercel Preview callback-only hostname `hooks-staging.febily.com`. Netlify provider callback opt-ins remain disabled and no private site visibility change is authorized.
- The Netlify reservation-reconciliation Scheduled Function is configured every 30 minutes but is inert unless both `APP_DEPLOYMENT_ENV=production` and `APP_NETLIFY_CRON_ENABLED=true`. Keep the trial on Preview/false while Vercel Production owns the current schedule. At a future approved cutover, disable Vercel's schedule first.
- Vapi remains on Usage Only with no monthly Success Package fee. Core is not required or approved. No number purchase/import, SIP trunk, Vapi upgrade, add-on or paid call was part of this hosting forward-port.
- No DNS/Production domain change, Netlify visibility change, Google encryption-key transfer/rotation, Production database migration, Live Paddle action, Production deployment or inbound phone launch was performed.
