import {
  createCsrfMiddleware,
  createStart,
  createMiddleware,
} from "@tanstack/react-start";

import { getCallbackOnlyHostAccess } from "./lib/callback-only-host.ts";
import { renderErrorPage } from "./lib/error-page";
import { applySecurityHeaders } from "./lib/security-headers";

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return applySecurityHeaders(await next());
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    return applySecurityHeaders(new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    }));
  }
});

// src/start.ts is customized, so install Start's same-origin/CSRF protection
// explicitly for server functions. External provider callbacks are server
// routes and intentionally remain outside this serverFn-only filter.
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

const callbackOnlyHostMiddleware = createMiddleware().server(async ({ next, request }) => {
  const access = getCallbackOnlyHostAccess(request, process.env["CALLBACK_ONLY_HOST"]);
  if (access === "unrestricted" || access === "allowed") {
    return next();
  }

  const status = access === "misconfigured" ? 503 : 404;
  return Response.json(
    { error: access === "misconfigured" ? "Callback host configuration is invalid." : "Not found." },
    {
      status,
      headers: {
        "cache-control": "no-store",
        "x-robots-tag": "noindex, nofollow",
      },
    },
  );
});

export const startInstance = createStart(() => ({
  requestMiddleware: [errorMiddleware, csrfMiddleware, callbackOnlyHostMiddleware],
}));
