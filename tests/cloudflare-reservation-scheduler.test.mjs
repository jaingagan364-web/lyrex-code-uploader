import assert from "node:assert/strict";
import test from "node:test";
import {
  CLOUDFLARE_RESERVATION_RECONCILIATION_CRON,
  CLOUDFLARE_RESERVATION_RECONCILIATION_PATH,
  runCloudflareReservationReconciliation,
} from "../src/lib/cloudflare-reservation-scheduler.ts";

const controller = {
  cron: CLOUDFLARE_RESERVATION_RECONCILIATION_CRON,
  scheduledTime: 1_798_000_000_000,
};

const goodSummary = {
  dryRun: false,
  scanned: 2,
  settled: 1,
  alreadySettled: 0,
  terminationRequested: 0,
  wouldSettle: 0,
  wouldTerminate: 0,
  skipped: 1,
  failed: 0,
  googleGrantStatesCleaned: 0,
  googleGrantCleanupFailed: false,
};

test("Cloudflare scheduler ignores unrelated Cron expressions", async () => {
  let calls = 0;
  const result = await runCloudflareReservationReconciliation(
    { ...controller, cron: "0 * * * *" },
    {
      APP_DEPLOYMENT_ENV: "production",
      CLOUDFLARE_RESERVATION_CRON_ENABLED: "true",
      CRON_SECRET: "test-secret",
    },
    async () => {
      calls += 1;
      return Response.json(goodSummary);
    },
  );

  assert.deepEqual(result, { status: "ignored", reason: "different_schedule" });
  assert.equal(calls, 0);
});

test("Cloudflare scheduler is disabled by default, including in Production", async () => {
  for (const enabled of [undefined, "false", "TRUE", "1", " true "]) {
    let calls = 0;
    const result = await runCloudflareReservationReconciliation(
      controller,
      {
        APP_DEPLOYMENT_ENV: "production",
        CLOUDFLARE_RESERVATION_CRON_ENABLED: enabled,
      },
      async () => {
        calls += 1;
        return Response.json(goodSummary);
      },
    );

    assert.deepEqual(result, { status: "ignored", reason: "disabled" });
    assert.equal(calls, 0);
  }
});

test("Cloudflare scheduler never reconciles Staging or Preview, even when enabled", async () => {
  for (const deployment of ["preview", "development", undefined]) {
    let calls = 0;
    const result = await runCloudflareReservationReconciliation(
      controller,
      {
        APP_DEPLOYMENT_ENV: deployment,
        CLOUDFLARE_RESERVATION_CRON_ENABLED: "true",
        CRON_SECRET: "test-secret",
      },
      async () => {
        calls += 1;
        return Response.json(goodSummary);
      },
    );

    assert.deepEqual(result, { status: "ignored", reason: "non_production" });
    assert.equal(calls, 0);
  }
});

test("enabled Production scheduler requires CRON_SECRET", async () => {
  await assert.rejects(
    runCloudflareReservationReconciliation(
      controller,
      {
        APP_DEPLOYMENT_ENV: "production",
        CLOUDFLARE_RESERVATION_CRON_ENABLED: "true",
        CRON_SECRET: "  ",
      },
      async () => Response.json(goodSummary),
    ),
    /CRON_SECRET is missing/,
  );
});

test("enabled Production scheduler calls the protected route with GET and Bearer auth", async () => {
  let receivedRequest;
  const result = await runCloudflareReservationReconciliation(
    controller,
    {
      APP_DEPLOYMENT_ENV: "production",
      CLOUDFLARE_RESERVATION_CRON_ENABLED: "true",
      CRON_SECRET: "  cron-secret  ",
    },
    async (request) => {
      receivedRequest = request;
      return Response.json(goodSummary);
    },
  );

  assert.equal(receivedRequest.method, "GET");
  assert.equal(new URL(receivedRequest.url).pathname, CLOUDFLARE_RESERVATION_RECONCILIATION_PATH);
  assert.equal(receivedRequest.headers.get("authorization"), "Bearer cron-secret");
  assert.equal(receivedRequest.headers.get("cache-control"), "no-store");
  assert.deepEqual(result, { status: "completed", summary: goodSummary });
});

test("enabled Production scheduler surfaces HTTP failures", async () => {
  await assert.rejects(
    runCloudflareReservationReconciliation(
      controller,
      {
        APP_DEPLOYMENT_ENV: "production",
        CLOUDFLARE_RESERVATION_CRON_ENABLED: "true",
        CRON_SECRET: "cron-secret",
      },
      async () => new Response("unavailable", { status: 503 }),
    ),
    /returned HTTP 503/,
  );
});

test("enabled Production scheduler rejects invalid summaries and partial reconciliation failures", async () => {
  const env = {
    APP_DEPLOYMENT_ENV: "production",
    CLOUDFLARE_RESERVATION_CRON_ENABLED: "true",
    CRON_SECRET: "cron-secret",
  };

  await assert.rejects(
    runCloudflareReservationReconciliation(controller, env, async () => Response.json({ failed: 0 })),
    /invalid summary/,
  );

  await assert.rejects(
    runCloudflareReservationReconciliation(controller, env, async () => Response.json({
      ...goodSummary,
      failed: 1,
    })),
    /completed with one or more failures/,
  );

  await assert.rejects(
    runCloudflareReservationReconciliation(controller, env, async () => Response.json({
      ...goodSummary,
      googleGrantCleanupFailed: true,
    })),
    /completed with one or more failures/,
  );
});
