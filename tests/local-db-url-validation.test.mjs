import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { assertLocalDatabaseUrl } from "../scripts/local/validate-local-db-url.mjs";

const script = join(
  dirname(fileURLToPath(import.meta.url)),
  "../scripts/local/validate-local-db-url.mjs",
);

test("accepts only the exact local source and baseline database URIs", () => {
  assert.equal(
    assertLocalDatabaseUrl(
      "postgresql://postgres:local-secret@127.0.0.1:54322/postgres",
      "postgres",
    ),
    "127.0.0.1:54322/postgres",
  );
  assert.equal(
    assertLocalDatabaseUrl(
      "postgresql://postgres:local-secret@127.0.0.1:54322/febily_production_baseline",
      "febily_production_baseline",
    ),
    "127.0.0.1:54322/febily_production_baseline",
  );
});

test("rejects remote hosts and localhost text hidden in a URI query", () => {
  assert.throws(
    () =>
      assertLocalDatabaseUrl(
        "postgresql://postgres:secret@db.example.com/postgres",
        "postgres",
      ),
    /exact local loopback host and port/i,
  );
  assert.throws(
    () =>
      assertLocalDatabaseUrl(
        "postgresql://postgres:secret@db.example.com/postgres?note=127.0.0.1:54322/postgres",
        "postgres",
      ),
    /query parameters and fragments are not allowed/i,
  );
});

test("rejects libpq query parameters that could override a local URI target", () => {
  assert.throws(
    () =>
      assertLocalDatabaseUrl(
        "postgresql://postgres:secret@127.0.0.1:54322/postgres?host=db.example.com",
        "postgres",
      ),
    /query parameters and fragments are not allowed/i,
  );
  assert.throws(
    () =>
      assertLocalDatabaseUrl(
        "postgresql://postgres:secret@127.0.0.1:54322/postgres#host=db.example.com",
        "postgres",
      ),
    /query parameters and fragments are not allowed/i,
  );
});

test("rejects wrong port, database, user, scheme, and non-allowlisted database names", () => {
  const invalid = [
    ["postgresql://postgres:secret@127.0.0.1:5433/postgres", "postgres"],
    ["postgresql://postgres:secret@127.0.0.1:54322/production", "postgres"],
    ["postgresql://admin:secret@127.0.0.1:54322/postgres", "postgres"],
    ["https://postgres:secret@127.0.0.1:54322/postgres", "postgres"],
    ["postgresql://postgres:secret@127.0.0.1:54322/postgres", "production"],
  ];

  for (const [url, database] of invalid) {
    assert.throws(() => assertLocalDatabaseUrl(url, database));
  }
});

test("CLI validates a URI read from stdin without echoing connection details", () => {
  const valid = spawnSync(
    process.execPath,
    [script, "postgres"],
    {
      encoding: "utf8",
      input: "postgresql://postgres:private@127.0.0.1:54322/postgres",
    },
  );
  assert.equal(valid.status, 0);
  assert.match(valid.stdout, /Validated local database target: 127\.0\.0\.1:54322\/postgres/);
  assert.doesNotMatch(valid.stdout, /private/);

  const invalid = spawnSync(
    process.execPath,
    [script, "postgres"],
    {
      encoding: "utf8",
      input: "postgresql://postgres:private@remote.example.com/postgres?note=127.0.0.1:54322/postgres",
    },
  );
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /STOP:/);
  assert.doesNotMatch(invalid.stderr, /private|remote\.example\.com/);
});
