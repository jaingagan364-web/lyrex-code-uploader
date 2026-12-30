import "./lib/error-capture";

// Provided by the Cloudflare Workers runtime. Nitro/TanStack's custom server
// entry does not receive Worker bindings as its second fetch argument.
 // @ts-expect-error cloudflare:workers is a Cloudflare runtime virtual module.
import { env as cloudflareRuntimeEnv } from "cloudflare:workers";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { applySecurityHeaders } from "./lib/security-headers";
import { serveFebilyDemoVideoRequest, type StaticAssetBinding } from "./lib/demo-video-range";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

type CloudflareRuntimeEnvironment = {
  ASSETS?: StaticAssetBinding;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!body.includes('"unhandled":true') || !body.includes('"message":"HTTPError"')) {
    return response;
  }

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

export default {
  async fetch(request: Request, _runtimeArguments: unknown, ctx: unknown) {
    try {
      const url = new URL(request.url);
      if (url.pathname === "/api/demo-video") {
        // Use Cloudflare's documented per-runtime binding module. The
        // TanStack custom server-entry arguments are not the Worker env.
        const assets = (cloudflareRuntimeEnv as unknown as CloudflareRuntimeEnvironment).ASSETS;
        if (!assets) {
          console.error("[demo-video] Cloudflare ASSETS binding is unavailable");
          return applySecurityHeaders(new Response("Demo video is temporarily unavailable.", {
            status: 503,
            headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
          }));
        }

        const videoResponse = await serveFebilyDemoVideoRequest(request, assets);
        if (videoResponse) return applySecurityHeaders(videoResponse);
      }

      const handler = await getServerEntry();
      const response = await handler.fetch(request, _runtimeArguments, ctx);
      return applySecurityHeaders(await normalizeCatastrophicSsrResponse(response));
    } catch (error) {
      console.error(error);
      return applySecurityHeaders(new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      }));
    }
  },
};
