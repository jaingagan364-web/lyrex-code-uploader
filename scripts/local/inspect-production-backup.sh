#!/usr/bin/env bash
# Read-only inventory of the December 18 Production SQL backup.
# This script verifies checksums and inspects schema/COPY metadata only.
# It does not connect to PostgreSQL, restore data, execute SQL, or print row contents.

set -euo pipefail

BACKUP="${BACKUP:-/mnt/c/Users/gagan jain/Desktop/Febily-Production-Backup-2026-12-18}"

fail() {
  printf '\nSTOP: %s\n' "$*" >&2
  exit 1
}

command -v sha256sum >/dev/null 2>&1 || fail "sha256sum is required."
command -v awk >/dev/null 2>&1 || fail "awk is required."

for file in roles.sql schema.sql data.sql SHA256SUMS.txt; do
  [[ -s "$BACKUP/$file" ]] || fail "Required backup file is missing or empty: $BACKUP/$file"
done

printf 'Backup folder: %s\n' "$BACKUP"
printf '\nVerifying backup checksums...\n'
(
  cd "$BACKUP"
  sha256sum --check SHA256SUMS.txt
) || fail "Backup checksum verification failed. Do not use these files for a rehearsal."

printf '\nSQL dump format and object inventory (names/counts only):\n'
awk '
  function normalize_table(line, parts, n) {
    sub(/^CREATE TABLE[[:space:]]+/, "", line)
    sub(/^IF NOT EXISTS[[:space:]]+/, "", line)
    sub(/^[[:space:]]*ONLY[[:space:]]+/, "", line)
    sub(/[[:space:]]*\(.*/, "", line)
    gsub(/"/, "", line)
    n = split(line, parts, "[.]")
    if (n == 1) return "public." parts[1]
    return parts[1] "." parts[2]
  }
  /^CREATE TABLE[[:space:]]/ {
    key = normalize_table($0)
    definitions[key] = 1
    split(key, p, ".")
    schema_count[p[1]]++
    total++
  }
  END {
    printf "  CREATE TABLE definitions: %d\n", total
    printf "  public tables: %d\n", schema_count["public"]
    printf "  auth tables: %d\n", schema_count["auth"]
    printf "  storage tables: %d\n", schema_count["storage"]
    printf "  auth.users table definition: %s\n", definitions["auth.users"] ? "present" : "NOT FOUND"
    printf "  auth.identities table definition: %s\n", definitions["auth.identities"] ? "present" : "NOT FOUND"
    printf "  auth.sessions table definition: %s\n", definitions["auth.sessions"] ? "present" : "NOT FOUND"
    printf "  storage.objects table definition: %s\n", definitions["storage.objects"] ? "present" : "NOT FOUND"
    printf "  storage.buckets table definition: %s\n", definitions["storage.buckets"] ? "present" : "NOT FOUND"
  }
' "$BACKUP/schema.sql"

copy_summary() {
  local target="$1"
  awk -v target="$target" '
    function normalize_copy(line, parts, n) {
      sub(/^COPY[[:space:]]+/, "", line)
      sub(/[[:space:]]*\(.*/, "", line)
      sub(/[[:space:]]+FROM[[:space:]]+stdin;.*/, "", line)
      gsub(/"/, "", line)
      n = split(line, parts, "[.]")
      if (n == 1) return "public." parts[1]
      return parts[1] "." parts[2]
    }
    /^COPY[[:space:]]/ {
      active = (normalize_copy($0) == target)
      if (active) blocks++
      next
    }
    active {
      if ($0 == "\\.") {
        active = 0
        next
      }
      rows++
    }
    END {
      printf "  %-24s COPY blocks=%d, data rows=%d\n", target, blocks, rows
    }
  ' "$BACKUP/data.sql"
}

printf '\nRelevant table data inventory (row contents are never printed):\n'
copy_summary "auth.users"
copy_summary "auth.identities"
copy_summary "auth.sessions"
copy_summary "storage.objects"
copy_summary "storage.buckets"
copy_summary "public.businesses"
copy_summary "public.subscriptions"
copy_summary "public.paddle_webhook_events"

printf '\nIMPORTANT:\n'
printf '  - This was a read-only inspection; no SQL was executed and no database was changed.\n'
printf '  - SQL backups may contain Storage object metadata, not the underlying binary object bodies.\n'
printf '  - Do not upload these backup files or their contents to GitHub, chat, or a public service.\n'
printf '  - A successful inventory is a prerequisite check only, not proof that a full restore works.\n'
