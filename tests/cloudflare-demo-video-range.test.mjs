import assert from "node:assert/strict";
import test from "node:test";

import {
  FEBILY_DEMO_VIDEO_ASSET_PATH,
  FEBILY_DEMO_VIDEO_PATH,
  serveFebilyDemoVideoRequest,
} from "../src/lib/demo-video-range.ts";

const videoUrl = `https://www.febily.com${FEBILY_DEMO_VIDEO_PATH}`;

function createAssets(body = "0123456789") {
  const calls = [];
  return {
    calls,
    binding: {
      async fetch(request) {
        calls.push(request);
        return new Response(body, {
          headers: {
            "content-type": "video/mp4",
            "content-length": String(body.length),
            etag: '"febily-demo-v1"',
            "last-modified": "Wed, 30 Dec 2026 12:00:00 GMT",
          },
        });
      },
    },
  };
}

test("demo video range requests return a standards-compliant partial response", async () => {
  const assets = createAssets();
  const request = new Request(videoUrl, { headers: { range: "bytes=2-5" } });

  const response = await serveFebilyDemoVideoRequest(request, assets.binding);

  assert.equal(response?.status, 206);
  assert.equal(response?.statusText, "Partial Content");
  assert.equal(response?.headers.get("content-range"), "bytes 2-5/10");
  assert.equal(response?.headers.get("content-length"), "4");
  assert.equal(response?.headers.get("accept-ranges"), "bytes");
  assert.equal(await response?.text(), "2345");
  assert.equal(assets.calls.length, 1);
  assert.equal(new URL(assets.calls[0].url).pathname, FEBILY_DEMO_VIDEO_ASSET_PATH);
  assert.equal(assets.calls[0].headers.has("range"), false);
  assert.equal(assets.calls[0].headers.get("accept-encoding"), "identity");
});

test("range responses stream only the requested bytes without consuming the rest of the MP4", async () => {
  let sourcePulls = 0;
  const streamingAssets = {
    async fetch() {
      return new Response(
        new ReadableStream({
          pull(controller) {
            sourcePulls += 1;
            if (sourcePulls === 1) {
              controller.enqueue(new TextEncoder().encode("0123"));
              return;
            }
            controller.error(new Error("The range handler read beyond the requested bytes."));
          },
        }, { highWaterMark: 0 }),
        {
          headers: {
            "content-type": "video/mp4",
            "content-length": "10",
            etag: '"febily-demo-v1"',
          },
        },
      );
    },
  };

  const response = await serveFebilyDemoVideoRequest(
    new Request(videoUrl, { headers: { range: "bytes=0-3" } }),
    streamingAssets,
  );

  assert.equal(response?.status, 206);
  assert.equal(response?.headers.get("content-range"), "bytes 0-3/10");
  assert.equal(await response?.text(), "0123");
  assert.equal(sourcePulls, 1);
});

test("demo video supports open-ended and suffix byte ranges", async () => {
  for (const [range, expectedRange, expectedBody] of [
    ["bytes=7-", "bytes 7-9/10", "789"],
    ["bytes=-3", "bytes 7-9/10", "789"],
  ]) {
    const assets = createAssets();
    const response = await serveFebilyDemoVideoRequest(
      new Request(videoUrl, { headers: { range } }),
      assets.binding,
    );

    assert.equal(response?.status, 206);
    assert.equal(response?.headers.get("content-range"), expectedRange);
    assert.equal(await response?.text(), expectedBody);
  }
});

test("unsatisfiable demo video ranges return 416 with the complete size", async () => {
  const assets = createAssets();
  const response = await serveFebilyDemoVideoRequest(
    new Request(videoUrl, { headers: { range: "bytes=20-" } }),
    assets.binding,
  );

  assert.equal(response?.status, 416);
  assert.equal(response?.headers.get("content-range"), "bytes */10");
  assert.equal(response?.headers.get("content-length"), "0");
  assert.equal(await response?.text(), "");
});

test("unsupported multi-range requests fall back to a complete asset response", async () => {
  const assets = createAssets();
  const response = await serveFebilyDemoVideoRequest(
    new Request(videoUrl, { headers: { range: "bytes=0-1,4-5" } }),
    assets.binding,
  );

  assert.equal(response?.status, 200);
  assert.equal(response?.headers.get("accept-ranges"), "bytes");
  assert.equal(await response?.text(), "0123456789");
});

test("a mismatched If-Range validator falls back to the complete asset", async () => {
  const assets = createAssets();
  const response = await serveFebilyDemoVideoRequest(
    new Request(videoUrl, {
      headers: { range: "bytes=2-5", "if-range": '"old-version"' },
    }),
    assets.binding,
  );

  assert.equal(response?.status, 200);
  assert.equal(await response?.text(), "0123456789");
});

test("full and HEAD demo video requests are served by the asset binding", async () => {
  const fullAssets = createAssets();
  const fullResponse = await serveFebilyDemoVideoRequest(
    new Request(videoUrl),
    fullAssets.binding,
  );
  assert.equal(fullResponse?.status, 200);
  assert.equal(fullResponse?.headers.get("accept-ranges"), "bytes");
  assert.equal(await fullResponse?.text(), "0123456789");

  const headAssets = createAssets();
  const headResponse = await serveFebilyDemoVideoRequest(
    new Request(videoUrl, { method: "HEAD" }),
    headAssets.binding,
  );
  assert.equal(headResponse?.status, 200);
  assert.equal(headResponse?.headers.get("accept-ranges"), "bytes");
  assert.equal(await headResponse?.text(), "");
});

test("the video range handler leaves unrelated paths and methods untouched", async () => {
  const assets = createAssets();

  assert.equal(
    await serveFebilyDemoVideoRequest(
      new Request("https://www.febily.com/"),
      assets.binding,
    ),
    null,
  );
  assert.equal(
    await serveFebilyDemoVideoRequest(
      new Request(videoUrl, { method: "POST" }),
      assets.binding,
    ),
    null,
  );
  assert.equal(assets.calls.length, 0);
});
