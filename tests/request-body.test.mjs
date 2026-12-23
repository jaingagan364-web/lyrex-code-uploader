import assert from "node:assert/strict";
import test from "node:test";

import {
  readRequestTextLimited,
  RequestBodyTooLargeError,
} from "../src/lib/request-body.ts";

function requestWithChunks(chunks, headers = {}) {
  let index = 0;
  const body = new ReadableStream({
    pull(controller) {
      if (index >= chunks.length) {
        controller.close();
        return;
      }
      controller.enqueue(new TextEncoder().encode(chunks[index]));
      index += 1;
    },
  });

  return new Request("https://example.test/webhook", {
    method: "POST",
    headers,
    body,
    duplex: "half",
  });
}

test("accepts a streamed body exactly at the configured byte limit", async () => {
  const request = requestWithChunks(["abc", "de"]);
  assert.equal(await readRequestTextLimited(request, 5), "abcde");
});

test("counts UTF-8 bytes rather than JavaScript string characters", async () => {
  const request = requestWithChunks(["🙂"]);
  assert.equal(await readRequestTextLimited(request, 4), "🙂");
  await assert.rejects(
    readRequestTextLimited(requestWithChunks(["🙂"]), 3),
    RequestBodyTooLargeError,
  );
});

test("rejects an oversized declared Content-Length before reading the body", async () => {
  const request = requestWithChunks(["small"], { "content-length": "100" });
  await assert.rejects(
    readRequestTextLimited(request, 10),
    RequestBodyTooLargeError,
  );
});

test("rejects a streamed body that exceeds the limit even when Content-Length is missing", async () => {
  const request = requestWithChunks(["1234", "5678"]);
  await assert.rejects(
    readRequestTextLimited(request, 7),
    RequestBodyTooLargeError,
  );
});

test("does not trust a smaller Content-Length than the actual streamed body", async () => {
  const request = requestWithChunks(["1234", "5678"], { "content-length": "2" });
  await assert.rejects(
    readRequestTextLimited(request, 7),
    RequestBodyTooLargeError,
  );
});

test("returns an empty string for an empty request body", async () => {
  const request = new Request("https://example.test/webhook", { method: "POST" });
  assert.equal(await readRequestTextLimited(request, 1), "");
});

test("rejects invalid byte limits", async () => {
  const request = requestWithChunks(["body"]);
  await assert.rejects(readRequestTextLimited(request, 0), /positive request body limit/);
  await assert.rejects(readRequestTextLimited(request, 1.5), /positive request body limit/);
});
