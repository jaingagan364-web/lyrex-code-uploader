import assert from "node:assert/strict";
import test from "node:test";

import { applySecurityHeaders } from "../src/lib/security-headers.ts";

test("adds browser security headers without changing the response body or status", async () => {
  const original = new Response("Febily", {
    status: 201,
    headers: {
      "content-type": "text/plain",
      "cache-control": "no-store",
    },
  });

  const response = applySecurityHeaders(original);

  assert.equal(response.status, 201);
  assert.equal(await response.text(), "Febily");
  assert.equal(response.headers.get("content-type"), "text/plain");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.equal(
    response.headers.get("permissions-policy"),
    "camera=(), geolocation=(), microphone=(self)",
  );
});

test("preserves an explicit application override instead of replacing it", async () => {
  const original = new Response("not found", {
    status: 404,
    headers: {
      "x-frame-options": "SAMEORIGIN",
      "referrer-policy": "no-referrer",
    },
  });

  const response = applySecurityHeaders(original);

  assert.equal(response.status, 404);
  assert.equal(response.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});

test("supports no-body and no-store responses used by callback guards", () => {
  const response = applySecurityHeaders(new Response(null, {
    status: 204,
    headers: { "cache-control": "no-store" },
  }));

  assert.equal(response.status, 204);
  assert.equal(response.body, null);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
});
