const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), geolocation=(), microphone=(self)",
} as const;

/**
 * Apply the small set of browser security headers that does not require a
 * broad Content-Security-Policy. Microphone access is intentionally limited
 * to the app's own origin for the signed-in browser receptionist.
 *
 * HSTS is supplied by the hosting platforms (Vercel and Netlify) and is not
 * overridden here.
 */
export function applySecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(name)) headers.set(name, value);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
