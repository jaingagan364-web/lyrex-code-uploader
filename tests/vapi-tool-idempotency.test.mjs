import assert from "node:assert/strict";
import test from "node:test";

import { vapiToolCallIdempotency } from "../src/lib/vapi-tool-idempotency.ts";

test("returns the same deterministic key for a replayed call/tool pair", () => {
  const first = vapiToolCallIdempotency("call_123", "tool_456");
  const replay = vapiToolCallIdempotency("call_123", "tool_456");

  assert.equal(first, replay);
  assert.match(first ?? "", /^[0-9a-f]{64}$/);
});

test("separates different calls and different tool invocations within one call", () => {
  const original = vapiToolCallIdempotency("call_123", "tool_456");

  assert.notEqual(original, vapiToolCallIdempotency("call_124", "tool_456"));
  assert.notEqual(original, vapiToolCallIdempotency("call_123", "tool_457"));
});

test("normalizes surrounding whitespace before hashing provider identifiers", () => {
  assert.equal(
    vapiToolCallIdempotency(" call_123 ", " tool_456 "),
    vapiToolCallIdempotency("call_123", "tool_456"),
  );
});

test("rejects missing, non-string, empty, or overlong provider identifiers", () => {
  for (const [callId, toolCallId] of [
    [null, "tool"],
    ["call", undefined],
    [123, "tool"],
    ["call", 456],
    ["", "tool"],
    ["call", "   "],
    ["c".repeat(201), "tool"],
    ["call", "t".repeat(201)],
  ]) {
    assert.equal(vapiToolCallIdempotency(callId, toolCallId), null);
  }
});
