import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import test from "node:test";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const script = readFileSync(
  join(root, "scripts/local/rehearse-production-baseline.sh"),
  "utf8",
);
const runbook = readFileSync(
  join(root, "docs/PRODUCTION_MIGRATION_RUNBOOK_DRAFT.md"),
  "utf8",
);
const backupInspector = readFileSync(
  join(root, "scripts/local/inspect-production-backup.sh"),
  "utf8",
);
const googleGenerationTest = readFileSync(
  join(root, "supabase/tests/20261224063143_google_calendar_connection_generation_fencing_test.sql"),
  "utf8",
);

test("local Production backup tools default to the Linux Desktop backup folder and preserve BACKUP overrides", () => {
  const expected = 'BACKUP="${BACKUP:-$HOME/Desktop/Febily-Production-Backup-2026-12-18}"';

  assert.ok(script.includes(expected));
  assert.ok(backupInspector.includes(expected));
  assert.ok(!script.includes("/mnt/c/Users/"));
  assert.ok(!backupInspector.includes("/mnt/c/Users/"));
});

test("Production recovery plan selects Cloudflare and keeps cutover separate from the current live host", () => {
  const recoveryPlan = readFileSync(
    join(root, "docs/PRODUCTION_RELEASE_RECOVERY_PLAN_DRAFT.md"),
    "utf8",
  );

  assert.ok(recoveryPlan.includes("Reconfirm the selected Production host and cutover configuration"));
  assert.ok(recoveryPlan.includes("Do not treat the completed PR #1 merge as a Production deployment trigger"));
  assert.ok(recoveryPlan.includes("Cloudflare Workers is the owner's selected intended Production host"));
  assert.ok(recoveryPlan.includes("The existing Worker febily-staging-preview"));
  assert.ok(recoveryPlan.includes("Before the controlled Cloudflare cutover"));
  assert.ok(recoveryPlan.includes("If the Vercel Production auto-deploy cannot be proven inactive, do not start the Cloudflare cutover."));
  assert.ok(recoveryPlan.includes("The Staging Worker and its workers.dev hostname are not the Production target"));
  assert.ok(recoveryPlan.includes("verify the existing Vercel Production schedule is disabled"));
  assert.ok(recoveryPlan.includes("Controlled domain/DNS cutover — separate owner approval required."));
  assert.ok(recoveryPlan.includes("record the current apex and `www` DNS records, TTLs, and rollback values"));
  assert.ok(recoveryPlan.includes("Restore the captured pre-cutover apex/`www` records and prior TTL/redirect configuration"));
  assert.doesNotMatch(recoveryPlan, /Merging is the Production code cutover because `main` is the Vercel Production branch/);
  assert.doesNotMatch(recoveryPlan, /Confirm the resulting Vercel Production deployment is READY and built from the merge commit/);
});


test("merged source integration remains separate from Production deployment", () => {
  const recoveryPlan = readFileSync(
    join(root, "docs/PRODUCTION_RELEASE_RECOVERY_PLAN_DRAFT.md"),
    "utf8",
  );
  const readiness = readFileSync(
    join(root, "docs/RELEASE_READINESS.md"),
    "utf8",
  );

  assert.ok(recoveryPlan.includes("PR #1 has already merged to `main`; merge commit `7be237277237c132a44bb06b5c2e582ec2751a46`"));
  assert.ok(recoveryPlan.includes("merge commit `7be237277237c132a44bb06b5c2e582ec2751a46`"));
  assert.ok(recoveryPlan.includes("PR #36 — Calendar live-write lease fencing — previously merged at `57ff1320198e8074daaf7eb0f87027a3838e3e39`"));
  assert.ok(readiness.includes("PR #1 is merged"));
  assert.ok(readiness.includes("PR #1 and subsequent source PRs through #66 are merged to `main`"));
  assert.ok(readiness.includes("current `main` is `243c72d5ceb928bfdf23a7fc0dad86a3b816a303`"));
  assert.ok(readiness.includes("The latest Staging Worker deployment contains PR #65's consent correction"));
  assert.ok(readiness.includes("This completes source integration only; it is not a Production deployment"));
  assert.ok(readiness.includes("All six GitHub workflows passed on PR #33"));
  assert.ok(readiness.includes("The overlapping earlier draft PR #32 was closed unmerged as superseded"));
  assert.ok(readiness.includes("PR #33's post-merge documentation reconciliation established the baseline `aae7a813e2764ad425e010cfee561d51097e557c`"));
  assert.ok(!recoveryPlan.includes("Keep PR #1 Open and Draft"));
  assert.ok(!recoveryPlan.includes("keep PR #1 Draft and stop"));
});

test("Vercel custom staging alias is not misrepresented as SSO-protected", () => {
  const recoveryPlan = readFileSync(
    join(root, "docs/PRODUCTION_RELEASE_RECOVERY_PLAN_DRAFT.md"),
    "utf8",
  );

  assert.ok(runbook.includes("calendar-staging.febily.com"));
  assert.ok(runbook.includes("`all_except_custom_domains`"));
  assert.ok(runbook.includes("Treat that custom alias as publicly reachable, not SSO-protected."));
  assert.ok(runbook.includes("Password Protection and Trusted IPs are disabled"));
  assert.ok(runbook.includes("For this legacy Vercel branch, the generated deployment-specific `*.vercel.app` URL is the SSO-protected Preview path"));
  assert.ok(runbook.includes("Do not use the custom alias as the new Production callback hostname"));
  assert.ok(recoveryPlan.includes("Treat `calendar-staging.febily.com` as publicly reachable"));
  assert.ok(recoveryPlan.includes("The generated `*.vercel.app` deployment URL is the SSO-protected path"));
  assert.ok(recoveryPlan.includes("changing protection to `all` on this shared project could also block `www.febily.com`"));
});

test("Cloudflare Production cutover cannot accidentally publish through the separate Vercel Git integration", () => {
  const recoveryPlan = readFileSync(
    join(root, "docs/PRODUCTION_RELEASE_RECOVERY_PLAN_DRAFT.md"),
    "utf8",
  );

  assert.ok(recoveryPlan.includes(
    "Before the controlled Cloudflare cutover, independently verify that the Vercel Production auto-deploy path and its reservation schedule are disabled.",
  ));
  assert.ok(recoveryPlan.includes(
    "If the Vercel Production auto-deploy cannot be proven inactive, do not start the Cloudflare cutover.",
  ));
  assert.ok(runbook.includes(
    "Before the controlled Cloudflare cutover, independently verify the Vercel Production auto-deploy path and its reservation schedule are disabled",
  ));
  assert.ok(runbook.includes(
    "first verify the existing Vercel Production schedule is disabled",
  ));
});

test("Production migration runbook does not repeat the already-completed PR #1 merge", () => {
  assert.ok(runbook.includes("PR #1 is already merged; do not repeat or attempt another merge."));
  assert.ok(runbook.includes("After the database post-apply checks pass, deploy the separately approved, frozen `main` SHA"));
  assert.ok(runbook.includes("Record the current apex/`www` DNS records, TTLs and rollback values"));
  assert.ok(runbook.includes("Apply only the separately owner-approved DNS/domain cutover"));
  assert.ok(runbook.includes("restore the recorded DNS values and stop the cutover"));
  assert.ok(runbook.includes("Before the controlled Cloudflare cutover, independently verify the Vercel Production auto-deploy path and its reservation schedule are disabled"));
  assert.doesNotMatch(runbook, /Merge PR #1 into `main` only after the database checks pass/);
  assert.doesNotMatch(runbook, /stop and keep the PR Draft/);
});

test("Production migration runbook retains the full host-neutral Paddle backfill sequence", () => {
  assert.ok(runbook.includes(
    "After the Production database postconditions pass and the separately approved Production-host deployment is READY, while the same Paddle destination is still inactive",
  ));
  assert.ok(runbook.includes("run `scripts/local/backfill-paddle-events.mjs` first without `--apply` for a dry-run"));
  assert.ok(runbook.includes("rerun the same window with `--apply`"));
  assert.ok(runbook.includes("Run a second overlapping catch-up sweep through the activation boundary"));
  assert.ok(runbook.includes("selected Production host must serve that exact URL"));
  assert.doesNotMatch(
    runbook,
    /^\s+After the Production database postconditions pass and the separately approved Production-host deployment is READY,\s*$/m,
  );
});

test("Production migration runbook selects Cloudflare and keeps Vercel Production safeguards", () => {
  assert.ok(runbook.includes("Current host / cutover authority — December 31, 2026"));
  assert.ok(runbook.includes("Cloudflare Workers Paid remains the selected Production host."));
  assert.ok(runbook.includes("SSO-protected"));
  assert.ok(runbook.includes("Vercel Hobby is not an approved commercial host"));
  assert.ok(runbook.includes("Do not equate merging PR #1 with a customer-facing Production deployment."));
  assert.ok(runbook.includes("The source-merge safeguard is now in `main`"));
  assert.ok(runbook.includes("exactly one reservation-reconciliation scheduler may be active"));
  assert.ok(runbook.includes("verify the existing Vercel Production schedule is disabled"));
  assert.ok(runbook.includes("CLOUDFLARE_RESERVATION_CRON_ENABLED=true"));
  assert.ok(runbook.includes("script's currently hard-coded endpoint"));
  assert.ok(runbook.includes("update the script and its tests against the approved endpoint before cutover"));
  assert.doesNotMatch(runbook, /Merging PR #1 is the Production code cutover/);
  assert.doesNotMatch(runbook, /the repository's `main` branch is the Vercel Production branch/);
  assert.doesNotMatch(runbook, /code-bearing Vercel Preview deployment ready/);
  assert.doesNotMatch(runbook, /the new Vercel deployment is Ready/);
  assert.doesNotMatch(runbook, /This starts the Vercel Production deployment/);
});

test("Production recovery plan matches the current 36-migration and 20-test candidate contract", () => {
  const recoveryPlan = readFileSync(
    join(root, "docs/PRODUCTION_RELEASE_RECOVERY_PLAN_DRAFT.md"),
    "utf8",
  );

  assert.ok(recoveryPlan.includes("checksums for all 36 ordered Production SQL migration files"));
  assert.ok(recoveryPlan.includes("Execute only the 36 files in the exact order listed in Section 3"));
  assert.ok(recoveryPlan.includes("Migration 36 (`20261231175449_google_calendar_app_created_appointments_calendar.sql`) was separately approved and applied once to Production"));
  assert.ok(recoveryPlan.includes("after its 36/20 PostgreSQL 17 rehearsal and the verified December 31 logical backup"));
  assert.ok(recoveryPlan.includes("all six required PR workflows passed on that head"));
  assert.doesNotMatch(recoveryPlan, /checksums for the 32 ordered SQL migration files/);
  assert.doesNotMatch(recoveryPlan, /Execute only the 32 files and order listed/);
  assert.doesNotMatch(recoveryPlan, /current 32-migration sequence/);
  assert.doesNotMatch(recoveryPlan, /current guarded rehearsal and runbook define 32 ordered Production migrations/);
});

test("guarded local rehearsal applies the complete 37-migration runbook sequence in order", () => {
  const migrationBlock = script.match(/migrations=\(\n([\s\S]*?)\n\)/)?.[1];
  assert.ok(migrationBlock, "script migration array must exist");

  const scriptMigrations = [...migrationBlock.matchAll(/"([^"]+\.sql)"/g)]
    .map((match) => match[1]);

  const runbookSection = runbook.match(
    /^## 3\. Proposed application order\n([\s\S]*?)^## 4\./m,
  )?.[1];
  assert.ok(runbookSection, "runbook migration order section must exist");

  const runbookMigrations = [...runbookSection.matchAll(/^\d+\. `([^`]+\.sql)`$/gm)]
    .map((match) => match[1]);

  assert.equal(scriptMigrations.length, 37);
  assert.equal(new Set(scriptMigrations).size, scriptMigrations.length);
  assert.deepEqual(scriptMigrations, runbookMigrations);
  assert.ok(scriptMigrations.includes("20261224110000_unique_business_owner.sql"));
  assert.ok(scriptMigrations.includes("20261224130000_calendar_booking_uncertain_holds.sql"));
  assert.ok(scriptMigrations.includes("20261224172604_calendar_booking_owner_resolution.sql"));
  assert.ok(scriptMigrations.includes("20261225000100_unindexed_foreign_key_indexes.sql"));
  assert.ok(scriptMigrations.includes("20261225125758_account_export_vapi_usage_rpc.sql"));
  assert.ok(scriptMigrations.includes("20261227132936_paddle_customer_ownership_intents.sql"));
  assert.ok(scriptMigrations.includes("20261228065304_paddle_checkout_identity_upsert_permissions.sql"));
  assert.ok(scriptMigrations.includes("20261228092816_google_calendar_pending_selection.sql"));
  assert.ok(scriptMigrations.includes("20261229160000_calendar_booking_connection_generation_fencing.sql"));
  assert.ok(scriptMigrations.includes("20261229170000_calendar_booking_live_write_lease_fencing.sql"));
  assert.ok(scriptMigrations.includes("20261231175449_google_calendar_app_created_appointments_calendar.sql"));
  assert.ok(scriptMigrations.includes("20270101000100_plan_minute_allowances_120_450_900.sql"));

  for (const migration of scriptMigrations) {
    assert.ok(
      existsSync(join(root, "supabase/migrations", migration)),
      "missing migration file: " + migration,
    );
  }
});

test("guarded local rehearsal runs all twenty-one documented rollback-only SQL regressions", () => {
  const scriptTests = [...script.matchAll(/^\s*run_test "([^"]+\.sql)"$/gm)]
    .map((match) => match[1]);

  assert.equal(scriptTests.length, 21);
  assert.equal(new Set(scriptTests).size, scriptTests.length);

  const paddleCompatibilityMigration = script.indexOf(
    'if [[ "$migration" == "20261219000100_production_paddle_billing_period_compatibility.sql" ]]',
  );
  const paddleCompatibilityTest = script.indexOf(
    'run_test "20261219000100_production_paddle_billing_period_compatibility_test.sql"',
    paddleCompatibilityMigration,
  );
  const migrationLoopEnd = script.indexOf("\ndone", paddleCompatibilityMigration);
  assert.ok(paddleCompatibilityMigration >= 0, "Paddle compatibility stage guard must exist");
  assert.ok(paddleCompatibilityTest > paddleCompatibilityMigration);
  assert.ok(migrationLoopEnd > paddleCompatibilityTest, "Paddle compatibility test must run inside the migration loop");
  assert.equal(
    scriptTests.filter((name) => name === "20261219000100_production_paddle_billing_period_compatibility_test.sql").length,
    1,
  );
  assert.ok(scriptTests.includes("20261219000400_vapi_dashboard_recent_call_history_test.sql"));
  assert.ok(scriptTests.includes("20261222000100_legal_policy_acceptances_test.sql"));
  assert.ok(scriptTests.includes("20261223000100_production_server_role_table_acl_test.sql"));
  assert.ok(scriptTests.includes("20261223000200_security_definer_search_path_test.sql"));
  assert.ok(scriptTests.includes("20261224063143_google_calendar_connection_generation_fencing_test.sql"));
  assert.ok(scriptTests.includes("20261224070000_paddle_webhook_durable_queue_test.sql"));
  assert.ok(scriptTests.includes("20261224110000_unique_business_owner_test.sql"));
  assert.ok(scriptTests.includes("20261224120000_vapi_active_reservation_retention_test.sql"));
  assert.ok(scriptTests.includes("20261224130000_calendar_booking_uncertain_holds_test.sql"));
  assert.ok(scriptTests.includes("20261224172604_calendar_booking_owner_resolution_test.sql"));
  assert.ok(scriptTests.includes("20261225000100_unindexed_foreign_key_indexes_test.sql"));
  assert.ok(scriptTests.includes("20261225125758_account_export_vapi_usage_rpc_test.sql"));
  assert.ok(scriptTests.includes("20261227132936_paddle_customer_ownership_test.sql"));
  assert.ok(scriptTests.includes("20261228092816_google_calendar_pending_selection_test.sql"));
  assert.ok(scriptTests.includes("20261229160000_calendar_booking_connection_generation_fencing_test.sql"));
  assert.ok(scriptTests.includes("20261231170000_google_calendar_app_created_appointments_calendar_test.sql"));
  assert.ok(scriptTests.includes("20270101000100_plan_minute_allowances_test.sql"));

  for (const testFile of scriptTests) {
    assert.ok(
      existsSync(join(root, "supabase/tests", testFile)),
      "missing rollback-only test file: " + testFile,
    );
  }
});


test("separate FK index migration covers the four reviewed PostgreSQL 17 advisor findings", () => {
  const migration = readFileSync(
    join(root, "supabase/migrations/20261225000100_unindexed_foreign_key_indexes.sql"),
    "utf8",
  );
  const sqlTest = readFileSync(
    join(root, "supabase/tests/20261225000100_unindexed_foreign_key_indexes_test.sql"),
    "utf8",
  );

  for (const indexName of [
    "subscriptions_user_id_idx",
    "business_calendar_oauth_states_business_id_idx",
    "business_calendar_oauth_states_owner_id_idx",
    "vapi_call_reservations_business_id_idx",
  ]) {
    assert.ok(migration.includes("create index if not exists " + indexName));
    assert.ok(sqlTest.includes("'" + indexName + "'"));
  }

  assert.ok(!/create\s+index\s+concurrently/i.test(migration));
  assert.ok(!migration.toLowerCase().includes("drop index"));
  assert.ok(sqlTest.includes("i.indisvalid"));
  assert.ok(sqlTest.includes("i.indisready"));
  assert.ok(sqlTest.includes("i.indkey[0]"));
  assert.ok(sqlTest.includes("rollback;"));
});

test("account export reads Vapi usage through its owner-scoped RPC without broadening ledger ACLs", () => {
  const aclMigration = readFileSync(
    join(root, "supabase/migrations/20261223000100_production_server_role_table_acl.sql"),
    "utf8",
  );
  const aclSqlTest = readFileSync(
    join(root, "supabase/tests/20261223000100_production_server_role_table_acl_test.sql"),
    "utf8",
  );
  const usageExportSqlTest = readFileSync(
    join(root, "supabase/tests/20261225125758_account_export_vapi_usage_rpc_test.sql"),
    "utf8",
  );
  const usageExportMigration = readFileSync(
    join(root, "supabase/migrations/20261225125758_account_export_vapi_usage_rpc.sql"),
    "utf8",
  );
  const exportRoute = readFileSync(
    join(root, "src/routes/api/account/data-export.ts"),
    "utf8",
  );

  assert.ok(!aclMigration.includes("export_vapi_call_usage_for_owner"));
  assert.ok(usageExportMigration.includes("create or replace function public.export_vapi_call_usage_for_owner"));
  assert.ok(usageExportMigration.includes("join public.businesses as business"));
  assert.ok(usageExportMigration.includes("where business.owner_id = p_owner_id"));
  assert.ok(usageExportMigration.includes("revoke all privileges on table public.vapi_call_usage"));
  assert.ok(usageExportMigration.includes("grant execute on function public.export_vapi_call_usage_for_owner(uuid)"));
  assert.ok(!/grant\s+select[^;]*vapi_call_usage/is.test(usageExportMigration));
  assert.ok(aclSqlTest.includes("service_role must not receive direct SELECT on the Vapi usage ledger"));
  assert.ok(usageExportSqlTest.includes("export_vapi_call_usage_for_owner(uuid)"));
  assert.ok(usageExportSqlTest.includes("Vapi usage export RPC must be postgres-owned, SECURITY DEFINER, search-path pinned, and owner-filtered"));
  assert.ok(usageExportSqlTest.includes("Vapi usage export RPC must be executable only by service_role and its postgres owner"));
  assert.ok(exportRoute.includes('"export_vapi_call_usage_for_owner"'));
  assert.ok(!exportRoute.includes('.from("vapi_call_usage")'));
});

test("Setup profile writes use the authenticated server API, not browser table DML", () => {
  const setupPage = readFileSync(join(root, "src/routes/setup.tsx"), "utf8");
  const setupApi = readFileSync(join(root, "src/routes/api/business/setup.ts"), "utf8");

  assert.ok(setupPage.includes('fetch("/api/business/setup"'));
  assert.doesNotMatch(
    setupPage,
    /\.from\(["']businesses["']\)\s*\.\s*(?:insert|update|upsert)\s*\(/,
    "the browser Setup page must not write business rows directly",
  );
  assert.ok(setupApi.includes('process.env["SUPABASE_SECRET_KEY"]'));
  assert.ok(setupApi.includes("supabase.auth.getUser(accessToken)"));
  assert.ok(setupApi.includes("userHasCurrentLegalAcceptance(supabase, authData.user.id)"));
});

test("business setup handles concurrent first-owner creation without exposing database errors", () => {
  const setupRoute = readFileSync(
    join(root, "src/routes/api/business/setup.ts"),
    "utf8",
  );
  const ownerMigration = readFileSync(
    join(root, "supabase/migrations/20261224110000_unique_business_owner.sql"),
    "utf8",
  );
  const ownerSqlTest = readFileSync(
    join(root, "supabase/tests/20261224110000_unique_business_owner_test.sql"),
    "utf8",
  );

  assert.ok(setupRoute.includes("class SetupValidationError extends Error"));
  assert.ok(setupRoute.includes('if (errorCode === "23505" && errorMessage.includes("businesses_owner_id_unique"))'));
  assert.ok(setupRoute.includes("Refresh the page and continue."));
  assert.ok(setupRoute.includes("Business setup could not be saved. Please try again."));
  assert.ok(!setupRoute.includes("return json({ error: message }, 400)"));
  assert.ok(ownerMigration.includes("create unique index if not exists businesses_owner_id_unique"));
  assert.ok(ownerMigration.includes("having count(*) > 1"));
  assert.ok(ownerSqlTest.includes("current_database() not in ('febily_full_sequence', 'febily_production_baseline')"));
  assert.ok(ownerSqlTest.includes("when unique_violation then"));
});

test("local baseline guard rejects a partially applied dashboard history migration", () => {
  assert.ok(
    script.includes("to_regprocedure('public.get_vapi_recent_call_history(uuid,uuid,integer)') is null"),
  );
  assert.ok(script.includes("to_regclass('public.legal_policy_acceptances') is null"));
  assert.ok(script.includes("Do not rerun this script automatically."));
});

test("Google Calendar generation regression refuses populated connection tables before touching business fixtures", () => {
  const guard = googleGenerationTest.indexOf(
    "Disposable-only test refused: business_calendar_connections contains existing rows",
  );
  const fixtureSelection = googleGenerationTest.indexOf("select b.id, b.owner_id");
  const firstRpcMutation = googleGenerationTest.indexOf(
    "v_result := public.begin_business_google_calendar_disconnect",
  );
  assert.ok(guard >= 0, "disposable-only populated-connection guard must exist");
  assert.ok(fixtureSelection > guard, "guard must run before a business fixture is selected");
  assert.ok(firstRpcMutation > guard, "guard must run before any fencing RPC is called");
  assert.ok(googleGenerationTest.includes("synthetic Google grant fixtures already exist"));
  assert.ok(googleGenerationTest.includes("v_shared_owner_id uuid := gen_random_uuid()"));
  assert.ok(googleGenerationTest.includes("insert into auth.users (id) values (v_shared_owner_id)"));
  assert.ok(googleGenerationTest.includes("v_shared_business_id, v_shared_owner_id, 0, v_oauth_started_at"));
});

test("Google Calendar generation regression is restricted to named disposable PostgreSQL databases", () => {
  const databaseGuard = googleGenerationTest.indexOf(
    "Disposable-only test refused: expected postgres on febily_full_sequence or febily_production_baseline",
  );
  const populatedConnectionGuard = googleGenerationTest.indexOf(
    "Disposable-only test refused: business_calendar_connections contains existing rows",
  );
  const fixtureSelection = googleGenerationTest.indexOf("select b.id, b.owner_id");
  const firstRpcMutation = googleGenerationTest.indexOf(
    "v_result := public.begin_business_google_calendar_disconnect",
  );
  assert.ok(databaseGuard >= 0, "exact disposable database guard must exist");
  assert.ok(populatedConnectionGuard > databaseGuard, "database guard must run before fixture checks");
  assert.ok(fixtureSelection > populatedConnectionGuard, "database and data guards must run before fixture selection");
  assert.ok(firstRpcMutation > fixtureSelection, "all test guards must run before fencing RPC calls");
  assert.ok(googleGenerationTest.includes("current_database() not in ('febily_full_sequence', 'febily_production_baseline')"));
  assert.ok(googleGenerationTest.includes("current_user <> 'postgres'"));
});


test("uncertain Google Calendar create outcomes remain durable booking overlap locks", () => {
  const bookingTools = readFileSync(
    join(root, "src/lib/vapi-calendar-tools.ts"),
    "utf8",
  );
  const migration = readFileSync(
    join(root, "supabase/migrations/20261224130000_calendar_booking_uncertain_holds.sql"),
    "utf8",
  );
  const regression = readFileSync(
    join(root, "supabase/tests/20261224130000_calendar_booking_uncertain_holds_test.sql"),
    "utf8",
  );

  assert.ok(bookingTools.includes('"mark_business_calendar_booking_uncertain"'));
  assert.ok(bookingTools.includes('reservationState === "reconciliation_required"'));
  assert.ok(bookingTools.includes('existingHold.status !== "uncertain"'));
  assert.ok(migration.includes("set status = 'uncertain'"));
  assert.ok(migration.includes("where (status in ('creating', 'uncertain', 'confirmed'))"));
  assert.ok(migration.includes("'state', 'reconciliation_required'"));
  assert.ok(!migration.includes("delete from public.business_calendar_booking_holds"));
  assert.ok(regression.includes("v_expired->>'state' is distinct from 'reconciliation_required'"));
  assert.ok(regression.includes("v_second_conflict->>'state' is distinct from 'time_conflict'"));
});


test("owner booking reconciliation checks the selected writable Calendar before releasing uncertain holds", () => {
  const route = readFileSync(
    join(root, "src/routes/api/calendar/google/reconcile-booking.ts"),
    "utf8",
  );
  const calendarServer = readFileSync(
    join(root, "src/lib/google-calendar-server.ts"),
    "utf8",
  );
  const selectRoute = readFileSync(
    join(root, "src/routes/api/calendar/google/select.ts"),
    "utf8",
  );
  const dashboardRoute = readFileSync(
    join(root, "src/routes/api/business/dashboard.ts"),
    "utf8",
  );
  const dashboardPage = readFileSync(
    join(root, "src/routes/dashboard.tsx"),
    "utf8",
  );
  const migration = readFileSync(
    join(root, "supabase/migrations/20261224172604_calendar_booking_owner_resolution.sql"),
    "utf8",
  );
  const regression = readFileSync(
    join(root, "supabase/tests/20261224172604_calendar_booking_owner_resolution_test.sql"),
    "utf8",
  );

  assert.ok(route.includes("getSingleOwnedBusiness(supabase, user.id)"));
  assert.ok(route.includes("calendarAccess.appointmentsCalendarId"));
  assert.ok(calendarServer.includes("canUseCalendarForFreeBusy"));
  assert.ok(route.includes("googleStatus(error) !== 404"));
  assert.ok(route.includes("uncertainSince + 120_000"));
  assert.ok(route.includes("hold.google_calendar_id !== calendarAccess.calendarId"));
  assert.ok(route.includes("hold.google_calendar_account_email !== activeCalendarEmail"));
  assert.ok(route.includes("p_expected_connection_generation: calendarAccess.connectionGeneration"));
  const generationRead = calendarServer.indexOf('.from("business_calendar_connection_generations")');
  const connectionRead = calendarServer.indexOf('.from("business_calendar_connections")', generationRead);
  assert.ok(generationRead >= 0 && connectionRead > generationRead);
  assert.ok(calendarServer.includes("connectionGeneration"));
  assert.ok(calendarServer.includes('"record_business_google_calendar_refresh_result"'));
  assert.ok(calendarServer.includes("p_expected_generation: connectionGeneration"));
  assert.ok(selectRoute.includes('"select_business_google_calendar_calendar"'));
  assert.ok(selectRoute.includes("p_expected_generation: calendarAccess.connectionGeneration"));
  assert.ok(route.includes('"list_business_uncertain_calendar_bookings"'));
  assert.ok(route.includes('"release_business_calendar_booking_uncertain"'));
  assert.ok(route.includes('privateProperties?.["febilyBusinessId"] === business.id'));
  assert.ok(route.includes('privateProperties?.["febilyBookingId"] === hold.id'));
  assert.ok(route.includes('privateProperties?.["customerPhoneE164"] === hold.customer_phone_e164'));
  assert.ok(dashboardRoute.includes('"list_business_uncertain_calendar_bookings"'));
  assert.ok(dashboardRoute.includes("uncertainAppointments:"));
  assert.ok(dashboardPage.includes("/api/calendar/google/reconcile-booking"));
  assert.ok(dashboardPage.includes("Check Google Calendar"));
  assert.ok(migration.includes("h.status = 'uncertain'"));
  assert.ok(migration.includes("h.updated_at <= now() - interval '2 minutes'"));
  assert.ok(migration.includes("c.calendar_id = h.google_calendar_id"));
  assert.ok(migration.includes("for share;"));
  assert.ok(migration.includes("Serialize with disconnect/reconnect"));
  assert.ok(migration.includes("h.google_calendar_account_email"));
  assert.ok(migration.includes("p_expected_connection_generation bigint"));
  assert.ok(migration.includes("g.generation = p_expected_connection_generation"));
  assert.ok(migration.includes("select_business_google_calendar_calendar"));
  assert.ok(migration.includes("create or replace function public.save_business_google_calendar_connection"));
  assert.ok(migration.includes("set generation = g.generation + 1"));
  assert.ok(migration.includes("return jsonb_build_object('result', 'saved', 'generation', v_generation)"));
  assert.ok(migration.includes("create or replace function public.record_business_google_calendar_refresh_result"));
  assert.ok(migration.includes("for update;"));
  assert.ok(migration.includes("b.owner_id = p_owner_id"));
  assert.ok(migration.includes("h.lease_expires_at <= now()"));
  assert.ok(migration.includes("status = 'creating'"));
  assert.ok(migration.includes("h.idempotency_key = p_idempotency_key"));
  assert.ok(regression.includes("v_wrong_calendar_result is not false"));
  assert.ok(regression.includes("v_stale_generation_result is not false"));
  assert.ok(regression.includes("v_reconnect_stale_result is not false"));
  assert.ok(regression.includes("v_reauthorization_stale_result is not false"));
  assert.ok(regression.includes("v_stale_refresh_result is not false"));
  assert.ok(regression.includes("v_too_early_result is not false"));
  assert.ok(regression.includes("v_fresh_expired_release is not false"));
  assert.ok(regression.includes("v_wrong_owner_result is not false"));
  assert.ok(regression.includes("v_expired_status is distinct from 'uncertain'"));
  assert.ok(regression.includes("v_wrong_owner_list_count <> 0"));
  assert.ok(regression.includes("v_wrong_key_result is not false"));
});


test("pending Calendar OAuth credentials are encrypted, short-lived, and protected by service-role-only RLS", () => {
  const migration = readFileSync(
    join(root, "supabase/migrations/20261228092816_google_calendar_pending_selection.sql"),
    "utf8",
  );
  const sqlTest = readFileSync(
    join(root, "supabase/tests/20261228092816_google_calendar_pending_selection_test.sql"),
    "utf8",
  );
  const callback = readFileSync(
    join(root, "src/routes/api/calendar/google/callback.ts"),
    "utf8",
  );
  const listRoute = readFileSync(
    join(root, "src/routes/api/calendar/google/calendars.ts"),
    "utf8",
  );
  const selectRoute = readFileSync(
    join(root, "src/routes/api/calendar/google/select.ts"),
    "utf8",
  );

  assert.ok(migration.includes("refresh_token_encrypted text not null"));
  assert.ok(migration.includes("expires_at timestamptz not null"));
  assert.ok(migration.includes("enable row level security"));
  assert.ok(migration.includes("force row level security"));
  assert.ok(migration.includes("grant select, insert, update, delete"));
  assert.ok(sqlTest.includes("v_browser_access_denied"));
  assert.ok(sqlTest.includes("v_public_access_denied"));
  assert.ok(sqlTest.includes("v_service_role_scope_limited"));
  assert.ok(sqlTest.includes("rollback;"));
  assert.ok(callback.includes("refresh_token_encrypted: encryptedRefreshToken"));
  assert.ok(callback.includes("expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString()"));
  assert.ok(listRoute.includes("decryptRefreshToken"));
  assert.ok(listRoute.includes("available: !assigned.has(resourceKey)"));
  assert.ok(selectRoute.includes('"save_business_google_calendar_connection_with_appointments_cale"'));
});
