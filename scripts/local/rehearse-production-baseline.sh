#!/usr/bin/env bash
# Rehearse the Production-specific migration sequence against the local
# schema-only baseline database created from the December 18 Production backup.
#
# This script MUST NOT be pointed at any hosted Supabase database.
# It imports only the three public application tables from data.sql; it does
# not import Auth or Storage payloads (which contain sensitive user/session data).
# Each migration is applied in its own transaction. SQL regression tests roll back.

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BACKUP="${BACKUP:-$HOME/Desktop/Febily-Production-Backup-2026-12-18}"
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
BASELINE_URL="${BASELINE_URL:-postgresql://postgres:postgres@127.0.0.1:54322/febily_production_baseline}"

fail() {
  printf '\nSTOP: %s\n' "$*"
  printf 'Do not rerun this script automatically. Inspect the last completed step first.\n' >&2
  exit 1
}

command -v psql >/dev/null 2>&1 || fail "psql is not installed."
command -v awk >/dev/null 2>&1 || fail "awk is not installed."
command -v sha256sum >/dev/null 2>&1 || fail "sha256sum is not installed."
command -v node >/dev/null 2>&1 || fail "Node.js is required to validate local database URLs."

for file in roles.sql schema.sql data.sql SHA256SUMS.txt; do
  [[ -s "$BACKUP/$file" ]] || fail "Required backup file is missing or empty: $BACKUP/$file"
done

printf 'Verifying Production backup checksums before reading any SQL...\n'
(
  cd "$BACKUP"
  sha256sum --check SHA256SUMS.txt
) || fail "Backup checksum verification failed. Do not use these files for a rehearsal."

# Do not use a substring/pattern check here: a crafted remote URL could place
# the expected localhost text in its query string. Parse the PostgreSQL URI and
# require the exact loopback host, port, database path, and no override params.
printf '%s' "$DB_URL" |
  node "$ROOT/scripts/local/validate-local-db-url.mjs" postgres >/dev/null ||
  fail "DB_URL must be a PostgreSQL URI for 127.0.0.1:54322/postgres with no query or fragment overrides."

printf '%s' "$BASELINE_URL" |
  node "$ROOT/scripts/local/validate-local-db-url.mjs" febily_production_baseline >/dev/null ||
  fail "BASELINE_URL must be a PostgreSQL URI for 127.0.0.1:54322/febily_production_baseline with no query or fragment overrides."

SOURCE_DB="$(psql -X -v ON_ERROR_STOP=1 -Atq "$DB_URL" -c 'select current_database()')" ||
  fail "Cannot connect to the local source database."
TARGET_DB="$(psql -X -v ON_ERROR_STOP=1 -Atq "$BASELINE_URL" -c 'select current_database()')" ||
  fail "Cannot connect to the local baseline database."

[[ "$SOURCE_DB" == "postgres" ]] || fail "Source database name is '$SOURCE_DB', expected 'postgres'."
[[ "$TARGET_DB" == "febily_production_baseline" ]] || fail "Target database name is '$TARGET_DB', expected 'febily_production_baseline'."

printf 'Local source database: %s\n' "$SOURCE_DB"
printf 'Local target database: %s\n' "$TARGET_DB"
printf 'Backup folder: %s\n' "$BACKUP"
printf 'Repository: %s\n\n' "$ROOT"

# Verify this is still an untouched schema-only Production baseline.
BASELINE_READY="$(psql -X -v ON_ERROR_STOP=1 -Atq "$BASELINE_URL" -c "
  select
    to_regclass('public.businesses') is not null
    and to_regclass('public.subscriptions') is not null
    and to_regclass('public.paddle_webhook_events') is not null
    and to_regclass('auth.users') is not null
    and not exists (
      select 1 from information_schema.columns
      where table_schema='public'
        and table_name='subscriptions'
        and column_name='current_period_start'
    )
    and to_regclass('public.vapi_call_usage') is null
    and to_regclass('public.business_calendar_connections') is null
    and to_regclass('public.legal_policy_acceptances') is null
    and to_regclass('public.business_calendar_connection_generations') is null
    and to_regclass('public.business_calendar_pending_connections') is null
    and to_regprocedure('public.get_vapi_recent_call_history(uuid,uuid,integer)') is null
    and (select count(*) from public.businesses) = 0
    and (select count(*) from public.subscriptions) = 0
    and (select count(*) from public.paddle_webhook_events) = 0
    and (select count(*) from auth.users) = 0
")" || fail "Could not verify the baseline database."

[[ "$BASELINE_READY" == "t" ]] || fail "The baseline is not in the expected empty schema-only state. No data imported."

AUTH_USERS_COLUMNS="$(psql -X -v ON_ERROR_STOP=1 -Atq "$BASELINE_URL" -c "
  select count(*)
  from information_schema.columns
  where table_schema='auth' and table_name='users'
")" || fail "Could not inspect the local Auth placeholder."

[[ "$AUTH_USERS_COLUMNS" == "1" ]] || fail "The local auth.users compatibility placeholder must contain only its id column."

WORK_TMP="$(mktemp -d)" || fail "Could not create a temporary working directory."
trap 'rm -rf "$WORK_TMP"' EXIT
AUTH_IDS_FILE="$WORK_TMP/auth-user-ids.txt"
PUBLIC_DATA_FILE="$WORK_TMP/public-only-data.sql"

printf 'Preparing the minimal local Auth UUID placeholders...\n'
psql -X -qAt -v ON_ERROR_STOP=1 "$DB_URL" -c "
  select id::text
  from auth.users
  where id in (
    select owner_id from public.businesses where owner_id is not null
    union
    select user_id from public.subscriptions where user_id is not null
  )
  order by id
" > "$AUTH_IDS_FILE" || fail "Could not read owner UUIDs from the local restored backup."

[[ -s "$AUTH_IDS_FILE" ]] || fail "No business/subscription owner UUIDs were found in the restored local backup."

psql -X -v ON_ERROR_STOP=1 "$BASELINE_URL" -c '\copy auth.users(id) FROM STDIN' \
  < "$AUTH_IDS_FILE" || fail "Could not seed Auth UUID placeholders in the local baseline."

printf 'Extracting only the three public application-table COPY blocks from data.sql...\n'
awk '
  /^COPY "public"\./ { copying = 1 }
  copying {
    print
    if ($0 == "\\.") copying = 0
  }
' "$BACKUP/data.sql" > "$PUBLIC_DATA_FILE"

PUBLIC_COPY_COUNT="$(grep -c '^COPY "public"\.' "$PUBLIC_DATA_FILE" || true)"
[[ "$PUBLIC_COPY_COUNT" == "3" ]] || fail "Expected 3 public COPY blocks, found $PUBLIC_COPY_COUNT."

printf 'Restoring public application records to the local baseline only...\n'
psql -X -v ON_ERROR_STOP=1 --single-transaction "$BASELINE_URL" \
  -f "$PUBLIC_DATA_FILE" || fail "Public backup records did not restore completely."

for table in businesses subscriptions paddle_webhook_events; do
  source_count="$(psql -X -v ON_ERROR_STOP=1 -Atq "$DB_URL" -c "select count(*) from public.$table")" ||
    fail "Could not count source rows in $table."
  target_count="$(psql -X -v ON_ERROR_STOP=1 -Atq "$BASELINE_URL" -c "select count(*) from public.$table")" ||
    fail "Could not count baseline rows in $table."
  [[ "$source_count" == "$target_count" ]] ||
    fail "Row-count mismatch for $table: source=$source_count baseline=$target_count."
  printf '  %-28s %s rows\n' "$table" "$target_count"
done

apply_migration() {
  local migration="$1"
  local file="$ROOT/supabase/migrations/$migration"
  [[ -s "$file" ]] || fail "Required migration file is missing: $file"
  printf '\nApplying %s\n' "$migration"
  psql -X -v ON_ERROR_STOP=1 --single-transaction "$BASELINE_URL" \
    -f "$file" || fail "Migration failed: $migration"
}

migrations=(
  "20261106000000_business_vapi_assistant.sql"
  "20261111000000_vapi_provisioning_lease.sql"
  "20261112000000_business_google_calendar_connections.sql"
  "20261116000000_business_calendar_booking_holds.sql"
  "20261121000000_business_calendar_booking_customer_contact.sql"
  "20261121000100_booking_contact_consent.sql"
  "20261219000100_production_paddle_billing_period_compatibility.sql"
  "20261219000200_production_vapi_call_usage_no_estimated_backfill.sql"
  "20261211000100_vapi_call_reservations.sql"
  "20261211000200_vapi_call_reservation_release.sql"
  "20261211000300_vapi_inbound_phone_metering.sql"
  "20261211000400_vapi_call_usage_atomic_settlement.sql"
  "20261211000500_vapi_duplicate_usage_integrity.sql"
  "20261213000100_vapi_inbound_reservation_release.sql"
  "20261213000300_require_current_billing_period_start.sql"
  "20261213000400_require_current_period_for_booking_holds.sql"
  "20261214000100_atomic_dashboard_usage_snapshot.sql"
  "20261216000200_unique_business_calendar_resource_owner.sql"
  "20261219000300_production_paddle_transaction_event_ordering.sql"
  "20261219000400_vapi_dashboard_recent_call_history.sql"
  "20261222000100_legal_policy_acceptances.sql"
  "20261223000100_production_server_role_table_acl.sql"
  "20261223000200_security_definer_search_path.sql"
  "20261224063143_google_calendar_connection_generation_fencing.sql"
  "20261224070000_paddle_webhook_durable_queue.sql"
  "20261224110000_unique_business_owner.sql"
  "20261224130000_calendar_booking_uncertain_holds.sql"
  "20261224172604_calendar_booking_owner_resolution.sql"
  "20261225000100_unindexed_foreign_key_indexes.sql"
  "20261225125758_account_export_vapi_usage_rpc.sql"
  "20261227132936_paddle_customer_ownership_intents.sql"
  "20261228065304_paddle_checkout_identity_upsert_permissions.sql"
  "20261228092816_google_calendar_pending_selection.sql"
  "20261229160000_calendar_booking_connection_generation_fencing.sql"
  "20261229170000_calendar_booking_live_write_lease_fencing.sql"
  "20261231175449_google_calendar_app_created_appointments_calendar.sql"
  "20270101000100_plan_minute_allowances_120_450_900.sql"
)

run_test() {
  local test_file="$1"
  local file="$ROOT/supabase/tests/$test_file"
  [[ -s "$file" ]] || fail "Required regression test is missing: $file"
  printf '\nRunning rollback-only test: %s\n' "$test_file"
  psql -X -v ON_ERROR_STOP=1 "$BASELINE_URL" -f "$file" ||
    fail "Regression test failed: $test_file"
}

printf '\nApplying the 37 ordered Production release application migrations...\n'
total="${#migrations[@]}"
index=0
for migration in "${migrations[@]}"; do
  index=$((index + 1))
  printf '\n[%s/%s] ' "$index" "$total"
  apply_migration "$migration"
  if [[ "$migration" == "20261219000100_production_paddle_billing_period_compatibility.sql" ]]; then
    run_test "20261219000100_production_paddle_billing_period_compatibility_test.sql"
      fi
done

run_test "20261219000200_production_vapi_usage_migration_test.sql"
run_test "20261219000300_production_paddle_transaction_event_ordering_test.sql"
run_test "20261213000200_paddle_billing_period_atomicity_test.sql"
run_test "20261219000400_vapi_dashboard_recent_call_history_test.sql"
run_test "20261222000100_legal_policy_acceptances_test.sql"
run_test "20261223000100_production_server_role_table_acl_test.sql"
run_test "20261223000200_security_definer_search_path_test.sql"
run_test "20261224063143_google_calendar_connection_generation_fencing_test.sql"
run_test "20261224070000_paddle_webhook_durable_queue_test.sql"
run_test "20261224110000_unique_business_owner_test.sql"
run_test "20261224120000_vapi_active_reservation_retention_test.sql"
run_test "20261224130000_calendar_booking_uncertain_holds_test.sql"
run_test "20261224172604_calendar_booking_owner_resolution_test.sql"
run_test "20261225000100_unindexed_foreign_key_indexes_test.sql"
run_test "20261225125758_account_export_vapi_usage_rpc_test.sql"
run_test "20261227132936_paddle_customer_ownership_test.sql"
run_test "20261228092816_google_calendar_pending_selection_test.sql"
run_test "20261229160000_calendar_booking_connection_generation_fencing_test.sql"
run_test "20261231170000_google_calendar_app_created_appointments_calendar_test.sql"
run_test "20270101000100_plan_minute_allowances_test.sql"

printf '\nFinal local-baseline row counts:\n'
psql -X -v ON_ERROR_STOP=1 "$BASELINE_URL" -c "
  select 'businesses' as table_name, count(*) as rows from public.businesses
  union all
  select 'subscriptions', count(*) from public.subscriptions
  union all
  select 'paddle_webhook_events', count(*) from public.paddle_webhook_events;
"

printf '\nSUCCESS: all 37 ordered Production release migrations and twenty-one rollback-only regression tests passed on the LOCAL baseline database.\n'
printf 'The local baseline now contains the rehearsed target schema. Supabase Production was not contacted by this script.\n'
