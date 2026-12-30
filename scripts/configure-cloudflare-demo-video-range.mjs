import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const FEBILY_DEMO_VIDEO_PATH = "/lv_0_20260915124828.mp4";
export const FEBILY_DEMO_VIDEO_SIZE = 19_771_340;
const MAX_WORKERS_ASSET_BYTES = 25 * 1024 * 1024;

/**
 * Add the single demo MP4 to Workers' Worker-first asset patterns while
 * preserving Nitro's generated ASSETS binding and public asset directory.
 */
export function configureDemoVideoByteRangeRouting(config) {
  if (!config || typeof config !== "object" || !config.assets) {
    throw new Error("Generated Wrangler config is missing its static assets configuration.");
  }
  if (config.assets.binding !== "ASSETS" || typeof config.assets.directory !== "string") {
    throw new Error("Generated Wrangler config is missing Nitro's expected ASSETS binding or directory.");
  }

  const current = config.assets.run_worker_first;
  if (current === true) return config;
  if (current !== undefined && current !== false && !Array.isArray(current)) {
    throw new Error("assets.run_worker_first must be a boolean or an array of route patterns.");
  }

  const patterns = current === undefined || current === false ? [] : [...current];
  if (!patterns.includes(FEBILY_DEMO_VIDEO_PATH)) {
    patterns.push(FEBILY_DEMO_VIDEO_PATH);
  }
  config.assets = { ...config.assets, run_worker_first: patterns };
  return config;
}

function configureGeneratedWranglerFile() {
  const configPath = resolve(".output/server/wrangler.json");
  if (!existsSync(configPath)) {
    throw new Error("Build the Cloudflare Worker before configuring its generated Wrangler file.");
  }

  const config = JSON.parse(readFileSync(configPath, "utf8"));
  configureDemoVideoByteRangeRouting(config);

  const assetDirectory = resolve(dirname(configPath), config.assets.directory);
  const videoFile = resolve(assetDirectory, FEBILY_DEMO_VIDEO_PATH.slice(1));
  if (!existsSync(videoFile)) {
    throw new Error(`The demo video is missing from the generated Workers assets directory: ${videoFile}`);
  }
  const videoSize = statSync(videoFile).size;
  if (videoSize !== FEBILY_DEMO_VIDEO_SIZE) {
    throw new Error(
      `The demo video size changed from the range-handler contract (${FEBILY_DEMO_VIDEO_SIZE} bytes): ${videoSize} bytes.`,
    );
  }
  if (videoSize > MAX_WORKERS_ASSET_BYTES) {
    throw new Error(
      `The demo video exceeds Cloudflare Workers' 25 MiB per-file asset limit: ${videoSize} bytes.`,
    );
  }

  writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
  console.log(
    `Configured Worker-first byte-range handling for ${FEBILY_DEMO_VIDEO_PATH} (${videoSize} bytes).`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  configureGeneratedWranglerFile();
}
