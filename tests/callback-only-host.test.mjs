import assert from "node:assert/strict";
import test from "node:test";

import {
  getCallbackOnlyHostAccess,
  isValidCallbackOnlyBaseUrl,
  normalizeCallbackOnlyHost,
} from "../src/lib/callback-only-host.ts";

const callbackHost = "hooks.febily.com";

function request(path: string, method = "POST", hostname = callbackHost) {
  return new Request(`https://${hostname}${path}`, { method });
}

test("callback-only host is dormant when no hostname is configured", () => {
  assert.equal(getCallbackOnlyHostAccess(request("/"), undefined), "unrestricted");
  assert.equal(getCallbackOnlyHostAccess(request("/"), ""), "unrestricted");
  assert.equal(getCallbackOnlyHostAccess(request("/"), "   "), "unrestricted");
});

test("normal application host remains unrestricted", () => {
  assert.equal(
    getCallbackOnlyHostAccess(request("/dashboard", "GET", "www.febily.com"), callbackHost),
    "unrestricted",
  );
  assert.equal(
    getCallbackOnlyHostAccess(request("/api/account/profile", "POST", "www.febily.com"), callbackHost),
    "unrestricted",
  );
});

test("callback hostname permits only the exact provider callback routes and methods", () => {
  const allowed = [
    ["/api/paddle/webhook", "POST"],
    ["/api/calendar/google/callback?state=opaque&code=opaque", "GET"],
    ["/api/vapi/usage", "POST"],
    ["/api/vapi/calendar-tools", "POST"],
    ["/api/vapi/assistant-request", "POST"],
  ];

  for (const [path, method] of allowed) {
    assert.equal(
      getCallbackOnlyHostAccess(request(path, method), callbackHost),
      "allowed",
      `${method} ${path}`,
    );
  }
});

test("callback hostname rejects every unlisted route and method", () => {
  const blocked = [
    ["/", "GET"],
    ["/setup", "GET"],
    ["/api/calendar/google/connect", "POST"],
    ["/api/vapi/phone-number", "POST"],
    ["/api/vapi/usage", "GET"],
    ["/api/paddle/webhook", "GET"],
    ["/api/paddle/webhook/", "POST"],
    ["/api/vapi/usage/extra", "POST"],
    ["/api/vapi/%75sage", "POST"],
  ];

  for (const [path, method] of blocked) {
    assert.equal(
      getCallbackOnlyHostAccess(request(path, method), callbackHost),
      "not_found",
      `${method} ${path}`,
    );
  }
});

test("invalid callback host configuration fails closed", () => {
  for (const value of [
    "https://hooks.febily.com",
    "hooks.febily.com:443",
    "hooks.febily.com/path",
    "hooks..febily.com",
    "-hooks.febily.com",
    "hooks.febily.com.",
  ]) {
    assert.equal(
      getCallbackOnlyHostAccess(request("/"), value),
      "misconfigured",
      value,
    );
  }

  assert.equal(normalizeCallbackOnlyHost(" Hooks.Febily.com "), callbackHost);
  assert.equal(normalizeCallbackOnlyHost("hooks.febily.com:443"), null);
});

test("Vapi callback base URL must be HTTPS and match the exact callback hostname", () => {
  assert.equal(isValidCallbackOnlyBaseUrl("https://hooks.febily.com", callbackHost), true);
  assert.equal(isValidCallbackOnlyBaseUrl("https://HOOKS.FEBILY.COM/", callbackHost), true);

  for (const value of [
    "http://hooks.febily.com",
    "https://www.febily.com",
    "https://hooks.febily.com:8443",
    "https://hooks.febily.com/api",
    "https://hooks.febily.com/?next=/",
    "https://user@hooks.febily.com",
  ]) {
    assert.equal(isValidCallbackOnlyBaseUrl(value, callbackHost), false, value);
  }

  assert.equal(isValidCallbackOnlyBaseUrl("https://hooks.febily.com", undefined), false);
});
