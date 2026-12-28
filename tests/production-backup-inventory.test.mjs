import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const scriptPath = fileURLToPath(
  new URL("../scripts/local/inspect-production-backup.sh", import.meta.url),
);

function createBackupDirectory() {
  const directory = mkdtempSync(join(tmpdir(), "febily-production-backup-"));
  const files = {
    "roles.sql": "CREATE ROLE anon;\n",
    "schema.sql": [
      "CREATE TABLE auth.users (id uuid);",
      "CREATE TABLE auth.identities (id uuid);",
      "CREATE TABLE auth.sessions (id uuid);",
      "CREATE TABLE storage.objects (id uuid);",
      "CREATE TABLE storage.buckets (id uuid);",
      "CREATE TABLE public.businesses (id uuid);",
      "CREATE TABLE public.subscriptions (id uuid);",
      "CREATE TABLE public.paddle_webhook_events (event_id text);",
      "",
    ].join("\n"),
    "data.sql": [
      "COPY auth.users (id) FROM stdin;",
      "00000000-0000-4000-8000-000000000001\\tPRIVATE_AUTH_SENTINEL",
      "\\.",
      "COPY auth.identities (id) FROM stdin;",
      "00000000-0000-4000-8000-000000000002",
      "\\.",
      "COPY storage.objects (id) FROM stdin;",
      "00000000-0000-4000-8000-000000000003",
      "\\.",
      "COPY storage.buckets (id) FROM stdin;",
      "\\.",
      "COPY public.businesses (id) FROM stdin;",
      "00000000-0000-4000-8000-000000000004",
      "\\.",
      "COPY public.subscriptions (id) FROM stdin;",
      "00000000-0000-4000-8000-000000000005",
      "\\.",
      "COPY public.paddle_webhook_events (event_id) FROM stdin;",
      "\\.",
      "",
    ].join("\n"),
  };

  for (const [name, value] of Object.entries(files)) {
    writeFileSync(join(directory, name), value, "utf8");
  }
  const checksums = Object.entries(files)
    .map(([name, value]) => `${createHash("sha256").update(value).digest("hex")}  ${name}`)
    .join("\n");
  writeFileSync(join(directory, "SHA256SUMS.txt"), `${checksums}\n`, "utf8");
  return directory;
}

test("backup inventory reports Auth/Storage and public COPY metadata without exposing rows", () => {
  const backup = createBackupDirectory();
  try {
    const output = execFileSync("bash", [scriptPath], {
      encoding: "utf8",
      env: { ...process.env, BACKUP: backup },
    });
    assert.match(output, /auth tables: 3/);
    assert.match(output, /storage tables: 2/);
    assert.match(output, /auth\.users table definition: present/);
    assert.match(output, /storage\.objects table definition: present/);
    assert.match(output, /auth\.users\s+COPY blocks=1, data rows=1/);
    assert.match(output, /auth\.identities\s+COPY blocks=1, data rows=1/);
    assert.match(output, /auth\.sessions\s+COPY blocks=0, data rows=0/);
    assert.match(output, /storage\.objects\s+COPY blocks=1, data rows=1/);
    assert.match(output, /storage\.buckets\s+COPY blocks=1, data rows=0/);
    assert.match(output, /public\.businesses\s+COPY blocks=1, data rows=1/);
    assert.doesNotMatch(output, /PRIVATE_AUTH_SENTINEL/);
  } finally {
    rmSync(backup, { recursive: true, force: true });
  }
});

test("backup inventory defaults to the Linux user's Desktop backup folder when BACKUP is unset", () => {
  const home = mkdtempSync(join(tmpdir(), "febily-home-"));
  const source = createBackupDirectory();
  const backup = join(home, "Desktop", "Febily-Production-Backup-2026-12-18");
  try {
    cpSync(source, backup, { recursive: true });
    const env = { ...process.env, HOME: home };
    delete env.BACKUP;

    const output = execFileSync("bash", [scriptPath], {
      encoding: "utf8",
      env,
    });

    assert.match(output, new RegExp(backup.replace(/[.*+?^${}()|[\]\\]/g, "\\test("backup inventory stops when any SQL dump checksum is invalid", () => {")));
    assert.match(output, /CREATE TABLE definitions: 8/);
    assert.doesNotMatch(output, /PRIVATE_AUTH_SENTINEL/);
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(source, { recursive: true, force: true });
  }
});

test("backup inventory stops when any SQL dump checksum is invalid", () => {
  const backup = createBackupDirectory();
  try {
    writeFileSync(join(backup, "data.sql"), "tampered backup data\n", "utf8");
    assert.throws(
      () =>
        execFileSync("bash", [scriptPath], {
          encoding: "utf8",
          env: { ...process.env, BACKUP: backup },
          stdio: "pipe",
        }),
      (error) => {
        assert.match(String(error.stderr), /checksum verification failed/i);
        return true;
      },
    );
  } finally {
    rmSync(backup, { recursive: true, force: true });
  }
});
