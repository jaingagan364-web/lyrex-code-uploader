import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const setup = readFileSync(new URL("../src/routes/setup.tsx", import.meta.url), "utf8");

test("revoked Google Calendar access is treated as a reconnect-required state", () => {
  assert.ok(setup.includes('status.connectionStatus === "reconnect_required" || status.connectionStatus === "revoked"'));
  assert.ok(setup.includes('calendarStatus === "reconnect_required"'));
  assert.ok(setup.includes('"Reconnect Google Calendar"'));
  assert.ok(setup.includes('calendarDisconnectPending && !calendarEmail ? "Retry Google disconnect"'));
});

test("prevents OAuth reconnect until revoked-connection cleanup completes", () => {
  assert.ok(setup.includes("|| calendarDisconnectPending}"));
  assert.ok(setup.includes("Retry Google disconnect before reconnecting."));
  assert.ok(setup.includes('calendarDisconnectPending && !calendarEmail ? "Retry Google disconnect"'));
});
