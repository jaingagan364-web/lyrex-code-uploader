import { defineEventHandler } from "h3";

import {
  serveFebilyDemoVideoRequest,
  type StaticAssetBinding,
} from "../../src/lib/demo-video-range";

type CloudflareRequest = Request & {
  runtime?: {
    cloudflare?: {
      env?: {
        ASSETS?: StaticAssetBinding;
      };
    };
  };
};

/**
 * Worker-owned route for the public product demo.
 *
 * Nitro exposes Cloudflare Worker bindings on the incoming request runtime.
 * Keeping this as a Nitro server route ensures static-asset requests do not
 * bypass the Worker before the range handler can return 206 Partial Content.
 */
export default defineEventHandler(async (event) => {
  const request = event.req as unknown as CloudflareRequest;
  const assets = request.runtime?.cloudflare?.env?.ASSETS;

  if (!assets) {
    console.error("[demo-video] Cloudflare ASSETS binding is unavailable");
    return new Response("Demo video is temporarily unavailable.", {
      status: 503,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  }

  const response = await serveFebilyDemoVideoRequest(request, assets);
  return response ?? new Response("Not found.", { status: 404 });
});
