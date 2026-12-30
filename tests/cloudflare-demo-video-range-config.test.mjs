import assert from "node:assert/strict";
import test from "node:test";

import {
  configureDemoVideoByteRangeRouting,
  FEBILY_DEMO_VIDEO_PATH,
} from "../scripts/configure-cloudflare-demo-video-range.mjs";

test("enables Worker-first routing for only the demo video and preserves the asset binding", () => {
  const config = {
    assets: {
      binding: "ASSETS",
      directory: "../public",
    },
  };

  const updated = configureDemoVideoByteRangeRouting(config);

  assert.equal(updated, config);
  assert.deepEqual(updated.assets, {
    binding: "ASSETS",
    directory: "../public",
    run_worker_first: [FEBILY_DEMO_VIDEO_PATH],
  });
});

test("preserves existing Worker-first patterns without duplicates", () => {
  const config = {
    assets: {
      binding: "ASSETS",
      directory: "../public",
      run_worker_first: ["/api/*", FEBILY_DEMO_VIDEO_PATH],
    },
  };

  configureDemoVideoByteRangeRouting(config);

  assert.deepEqual(config.assets.run_worker_first, ["/api/*", FEBILY_DEMO_VIDEO_PATH]);
});

test("preserves an existing all-routes Worker-first configuration", () => {
  const config = {
    assets: {
      binding: "ASSETS",
      directory: "../public",
      run_worker_first: true,
    },
  };

  configureDemoVideoByteRangeRouting(config);

  assert.equal(config.assets.run_worker_first, true);
});

test("fails closed when Nitro's generated ASSETS binding or directory is missing", () => {
  assert.throws(
    () => configureDemoVideoByteRangeRouting({ assets: { directory: "../public" } }),
    /ASSETS binding or directory/,
  );
  assert.throws(
    () => configureDemoVideoByteRangeRouting({}),
    /missing its static assets configuration/,
  );
  assert.throws(
    () => configureDemoVideoByteRangeRouting({
      assets: {
        binding: "ASSETS",
        directory: "../public",
        run_worker_first: "all",
      },
    }),
    /must be a boolean or an array/,
  );
});
