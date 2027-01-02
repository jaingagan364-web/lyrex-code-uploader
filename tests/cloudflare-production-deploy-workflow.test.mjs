import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import test from "node:test";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const workflow = readFileSync(
  join(root, ".github/workflows/cloudflare-production-deploy.yml"),
  "utf8",
);
const productionManifest = readFileSync(
  join(root, "docs/CLOUDFLARE_PRODUCTION_ENVIRONMENT.md"),
  "utf8",
);

test("Cloudflare Production deployment is manual and restricted to main", () => {
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /if: github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /environment: production/);
  assert.match(workflow, /deploy_to_worker:[\s\S]*default: false/);
});

test("Production browser build cannot inherit the shared Staging variables", () => {
  for (const name of [
    "PRODUCTION_VITE_SUPABASE_URL",
    "PRODUCTION_VITE_SUPABASE_PUBLISHABLE_KEY",
    "PRODUCTION_VITE_PADDLE_CLIENT_TOKEN",
    "PRODUCTION_VITE_PADDLE_ENVIRONMENT",
    "PRODUCTION_VITE_PADDLE_PRICE_STARTER",
    "PRODUCTION_VITE_PADDLE_PRICE_GROWTH",
    "PRODUCTION_VITE_PADDLE_PRICE_PREMIUM",
  ]) {
    assert.ok(workflow.includes("vars." + name));
  }
  assert.match(workflow, /https:\/\/vyvarpusnxzilmtgxwmz\.supabase\.co/);
  assert.ok(workflow.includes('if [[ "$VITE_PADDLE_ENVIRONMENT" != "production"'));
  assert.ok(workflow.includes('|| "$VITE_PADDLE_CLIENT_TOKEN" == test_*'));
  assert.doesNotMatch(workflow, /vars\.VITE_SUPABASE_URL/);
  assert.doesNotMatch(workflow, /vars\.VITE_PADDLE_CLIENT_TOKEN/);
});

test("Production Worker deployment requires schema-postcondition and Worker-secret confirmations only", () => {
  assert.ok(workflow.includes("production_schema_postconditions_verified"));
  assert.ok(workflow.includes("PRODUCTION_SCHEMA_POSTCONDITIONS_VERIFIED"));
  assert.ok(workflow.includes("ledger version 20261231175449"));
  assert.ok(workflow.includes("appointments_calendar_id"));
  assert.doesNotMatch(workflow, /production_database_migrations_verified|PRODUCTION_DATABASE_MIGRATIONS_VERIFIED/);
  assert.ok(workflow.includes("production_worker_secrets_configured"));
  assert.doesNotMatch(workflow, /production_paddle_live_configuration_verified/);
  assert.ok(workflow.includes("CLOUDFLARE_PRODUCTION_API_TOKEN"));
  assert.ok(workflow.includes("CLOUDFLARE_ACCOUNT_ID"));
  assert.ok(workflow.includes("PRODUCTION_WORKER_URL"));
  assert.ok(workflow.includes("PADDLE_CUSTOMER_LOOKUP_API_KEY"));
  assert.ok(workflow.includes("paddle_live_checkout_enabled:"));
  assert.ok(workflow.includes("default: false"));
  assert.ok(workflow.includes("PADDLE_LIVE_CHECKOUT_ENABLED: ${{ inputs.paddle_live_checkout_enabled }}"));
  assert.ok(workflow.includes('--var "PADDLE_LIVE_CHECKOUT_ENABLED:$PADDLE_LIVE_CHECKOUT_ENABLED"'));
  assert.doesNotMatch(workflow, /PADDLE_LIVE_CHECKOUT_ENABLED:false/);
  assert.doesNotMatch(workflow, /PRODUCTION_PADDLE_LIVE_CONFIGURATION_VERIFIED/);
});

test("Cloudflare Production manifest requires a separate read-only Paddle customer lookup key", () => {
  assert.match(
    productionManifest,
    /`PADDLE_CUSTOMER_LOOKUP_API_KEY`[\s\S]*?Required for secure checkout identity[\s\S]*?`customer\.read`/,
  );
  assert.ok(productionManifest.includes("The current Vercel Production environment inventory did not contain this key"));
  assert.ok(productionManifest.includes("Create a separate Paddle Live API key"));
  assert.ok(productionManifest.includes("returns HTTP 503 when it is missing"));
  assert.ok(!productionManifest.includes("if the ownership lookup feature is being activated"));
});

test("Production Worker deploy uses keep-vars and never changes public DNS or custom domains", () => {
  assert.ok(workflow.includes("--name febily-production"));
  assert.ok(workflow.includes("--keep-vars"));
  assert.ok(workflow.includes("workers.dev"));
  assert.doesNotMatch(workflow, /febily-staging-preview/);
  assert.doesNotMatch(workflow, /--routes|--domains|route add|dns record/i);
});

test("Production scheduler, Calendar, Vapi and phone launch remain disabled at initial deployment", () => {
  for (const flag of [
    "CLOUDFLARE_RESERVATION_CRON_ENABLED:false",
    "GOOGLE_CALENDAR_CONNECT_ENABLED:false",
    "VAPI_CALENDAR_TOOLS_ENABLED:false",
    "VAPI_PROVISIONING_ENABLED:false",
    "VAPI_PROFILE_SYNC_ENABLED:false",
    "VAPI_LAUNCH_ENABLED:false",
    "VAPI_PHONE_LAUNCH_ENABLED:false",
    "VAPI_PRODUCTION_PHONE_LAUNCH_ENABLED:false",
  ]) {
    assert.ok(workflow.includes(flag));
  }
  assert.ok(workflow.includes("--dry-run"));
});
