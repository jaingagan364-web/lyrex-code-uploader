import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const LOCAL_DATABASES = new Set(["postgres", "febily_production_baseline"]);
const LOCAL_HOST = "127.0.0.1";
const LOCAL_PORT = "54322";

/**
 * Validate a PostgreSQL URI for one of the two local rehearsal databases.
 * Reject query/fragment options because libpq URI parameters can override
 * connection targets even when the authority text appears to be localhost.
 */
export function assertLocalDatabaseUrl(value, expectedDatabase) {
  if (!LOCAL_DATABASES.has(expectedDatabase)) {
    throw new Error("The requested local database name is not allowlisted.");
  }

  if (typeof value !== "string" || value.length === 0 || value !== value.trim()) {
    throw new Error("A PostgreSQL connection URI is required.");
  }
  if (value.includes("?") || value.includes("#")) {
    throw new Error("Database URI query parameters and fragments are not allowed.");
  }

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("The database connection value is not a valid URI.");
  }

  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new Error("Only PostgreSQL connection URIs are accepted.");
  }
  if (parsed.username !== "postgres") {
    throw new Error("The local rehearsal database user must be postgres.");
  }
  if (parsed.hostname !== LOCAL_HOST || parsed.port !== LOCAL_PORT) {
    throw new Error("The database URI must use the exact local loopback host and port.");
  }
  if (parsed.pathname !== `/${expectedDatabase}`) {
    throw new Error("The database URI path does not match the expected local database.");
  }
  if (parsed.search || parsed.hash) {
    throw new Error("Database URI query parameters and fragments are not allowed.");
  }

  return `${parsed.hostname}:${parsed.port}${parsed.pathname}`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const expectedDatabase = process.argv[2];
  const value = readFileSync(0, "utf8");

  try {
    const target = assertLocalDatabaseUrl(value, expectedDatabase);
    process.stdout.write(`Validated local database target: ${target}\n`);
  } catch (error) {
    process.stderr.write(`STOP: ${error.message}\n`);
    process.exitCode = 1;
  }
}
