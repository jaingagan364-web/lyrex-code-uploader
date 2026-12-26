import assert from "node:assert/strict";
import test from "node:test";

import netlifyReconcileHandler from "../netlify/functions/reconcile-vapi-reservations.mjs";

function snapshotEnv(names) {
  return Object.fromEntries(names.map((name) => [name, process.env[name]]));
}

function restoreEnv(snapshot) {
  for (const [name, value] of Object.entries(snapshot)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

test("Netlify reconciliation stays dormant when its enable switch is off", async (t) => {
  const names = ["APP_NETLIFY_CRON_ENABLED", "APP_DEPLOYMENT_ENV", "CRON_SECRET", "URL"];
  const previous = snapshotEnv(names);
  const previousFetch = globalThis.fetch;
  let fetchCalls = 0;
  t.after(() => {
    restoreEnv(previous);
    globalThis.fetch = previousFetch;
  });

  process.env["APP_NETLIFY_CRON_ENABLED"] = "false";
  process.env["APP_DEPLOYMENT_ENV"] = "production";
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("fetch should not be called");
  };

  const response = await netlifyReconcileHandler();
  assert.equal(response.status, 204);
  assert.equal(fetchCalls, 0);
});

test("Netlify reconciliation stays dormant in Preview even if its enable switch is accidentally on", async (t) => {
  const names = ["APP_NETLIFY_CRON_ENABLED", "APP_DEPLOYMENT_ENV", "CRON_SECRET", "URL"];
  const previous = snapshotEnv(names);
  const previousFetch = globalThis.fetch;
  let fetchCalls = 0;
  t.after(() => {
    restoreEnv(previous);
    globalThis.fetch = previousFetch;
  });

  process.env["APP_NETLIFY_CRON_ENABLED"] = "true";
  process.env["APP_DEPLOYMENT_ENV"] = "preview";
  process.env["CRON_SECRET"] = "test-cron-secret";
  process.env["URL"] = "https://lyrex-code-uploader.netlify.app";
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("fetch should not be called");
  };

  const response = await netlifyReconcileHandler();
  assert.equal(response.status, 204);
  assert.equal(fetchCalls, 0);
});

test("Netlify Production reconciliation calls the authenticated API only with both gates enabled", async (t) => {
  const names = ["APP_NETLIFY_CRON_ENABLED", "APP_DEPLOYMENT_ENV", "CRON_SECRET", "URL"];
  const previous = snapshotEnv(names);
  const previousFetch = globalThis.fetch;
  let captured;
  t.after(() => {
    restoreEnv(previous);
    globalThis.fetch = previousFetch;
  });

  process.env["APP_NETLIFY_CRON_ENABLED"] = "true";
  process.env["APP_DEPLOYMENT_ENV"] = "production";
  process.env["CRON_SECRET"] = "test-cron-secret";
  process.env["URL"] = "https://lyrex-code-uploader.netlify.app";
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), init };
    return new Response(JSON.stringify({ scanned: 0, settled: 0, failed: 0 }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  const response = await netlifyReconcileHandler();
  assert.equal(response.status, 204);
  assert.equal(captured.url, "https://lyrex-code-uploader.netlify.app/api/cron/reconcile-vapi-reservations");
  assert.equal(captured.init.method, "GET");
  assert.equal(captured.init.headers.authorization, "Bearer test-cron-secret");
});
