import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const calendarSelect = read("../src/routes/api/calendar/google/select.ts");
const sessionCancel = read("../src/routes/api/vapi/session-cancel.ts");

test("Google Calendar selection bounds streamed request bytes before JSON parsing", () => {
  assert.ok(calendarSelect.includes("readRequestTextLimited(request, 2048)"));
  assert.ok(calendarSelect.includes("error instanceof RequestBodyTooLargeError ? 413 : 400"));
  assert.ok(calendarSelect.includes("JSON.parse(rawBody)"));
  assert.ok(!calendarSelect.includes("request.json()"));
});

test("voice session cancellation bounds streamed request bytes before JSON parsing", () => {
  assert.ok(sessionCancel.includes("readRequestTextLimited(request, 1024)"));
  assert.ok(sessionCancel.includes("error instanceof RequestBodyTooLargeError ? 413 : 400"));
  assert.ok(sessionCancel.includes("JSON.parse(rawBody)"));
  assert.ok(!sessionCancel.includes("request.json()"));
});
