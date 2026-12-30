export const FEBILY_DEMO_VIDEO_PATH = "/api/demo-video";
export const FEBILY_DEMO_VIDEO_ASSET_PATH = "/lv_0_20260915124828.mp4";
export const FEBILY_DEMO_VIDEO_SIZE = 19_771_340;

export type StaticAssetBinding = {
  fetch(request: Request): Promise<Response>;
};

type ByteRange =
  | { kind: "range"; start: number; end: number }
  | { kind: "unsatisfiable" }
  | { kind: "ignore" };

function parseSingleByteRange(header: string, size: number): ByteRange {
  const match = /^bytes=([0-9]*)-([0-9]*)$/i.exec(header.trim());
  if (!match || (!match[1] && !match[2]) || size <= 0) {
    return { kind: "ignore" };
  }

  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      return { kind: "unsatisfiable" };
    }
    return {
      kind: "range",
      start: Math.max(size - suffixLength, 0),
      end: size - 1,
    };
  }

  const start = Number(match[1]);
  const requestedEnd = match[2] ? Number(match[2]) : size - 1;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(requestedEnd) ||
    start < 0 ||
    requestedEnd < start ||
    start >= size
  ) {
    return { kind: "unsatisfiable" };
  }

  return {
    kind: "range",
    start,
    end: Math.min(requestedEnd, size - 1),
  };
}

function ifRangeMatches(ifRange: string | null, headers: Headers): boolean {
  if (!ifRange) return true;

  const etag = headers.get("etag");
  if (ifRange.startsWith('"') || ifRange.startsWith("W/")) {
    // If-Range requires a strong entity-tag match.
    return Boolean(etag && !etag.startsWith("W/") && etag === ifRange);
  }

  const requestedDate = Date.parse(ifRange);
  const lastModified = Date.parse(headers.get("last-modified") ?? "");
  return (
    Number.isFinite(requestedDate) &&
    Number.isFinite(lastModified) &&
    lastModified <= requestedDate
  );
}

function withAcceptRanges(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("accept-ranges", "bytes");
  const body = [204, 205, 304].includes(response.status) ? null : response.body;
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Stream only the selected byte window from the asset response.
 *
 * Cloudflare's ASSETS binding returns the complete asset even when the
 * incoming request has a Range header. Read and discard bytes before the
 * requested offset, then stop as soon as the requested end is reached.
 * This avoids buffering the entire MP4 before the browser receives its 206.
 */
function createByteRangeStream(
  body: ReadableStream<Uint8Array>,
  start: number,
  end: number,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  const expectedLength = end - start + 1;
  let sourceOffset = 0;
  let emittedLength = 0;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        while (emittedLength < expectedLength) {
          const { done, value } = await reader.read();
          if (done) {
            controller.close();
            return;
          }

          const chunkStart = sourceOffset;
          sourceOffset += value.byteLength;

          const sliceStart = Math.max(0, start - chunkStart);
          const sliceEnd = Math.min(value.byteLength, end + 1 - chunkStart);
          if (sliceStart < sliceEnd) {
            const selectedBytes = value.subarray(sliceStart, sliceEnd);
            controller.enqueue(selectedBytes);
            emittedLength += selectedBytes.byteLength;
          }

          if (emittedLength >= expectedLength) {
            await reader.cancel().catch(() => undefined);
            controller.close();
            return;
          }
        }
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel(reason) {
      await reader.cancel(reason);
    },
  });
}

/**
 * Serve the public demo MP4 from Cloudflare's ASSETS binding and implement
 * single byte ranges for browsers that require 206/Content-Range for video.
 *
 * Return null for requests this helper does not own.
 */
export async function serveFebilyDemoVideoRequest(
  request: Request,
  assets: StaticAssetBinding,
): Promise<Response | null> {
  const url = new URL(request.url);
  if (
    url.pathname !== FEBILY_DEMO_VIDEO_PATH ||
    (request.method !== "GET" && request.method !== "HEAD")
  ) {
    return null;
  }

  const requestedRange = request.method === "GET" ? request.headers.get("range") : null;
  // This endpoint is not a static asset, so Cloudflare invokes this Worker
  // without relying on assets.run_worker_first. Fetch the actual MP4 through
  // the static-assets binding using its private public-asset path.
  const assetUrl = new URL(request.url);
  assetUrl.pathname = FEBILY_DEMO_VIDEO_ASSET_PATH;
  const assetRequest = new Request(assetUrl, {
    method: request.method,
    headers: new Headers(request.headers),
  });
  assetRequest.headers.delete("range");
  assetRequest.headers.delete("if-range");
  if (requestedRange) assetRequest.headers.set("accept-encoding", "identity");

  const assetResponse = await assets.fetch(assetRequest);
  if (assetResponse.status !== 200) {
    return request.method === "HEAD"
      ? new Response(null, {
          status: assetResponse.status,
          statusText: assetResponse.statusText,
          headers: assetResponse.headers,
        })
      : assetResponse;
  }

  if (request.method === "HEAD" || !requestedRange) {
    if (request.method === "HEAD") {
      const headers = new Headers(assetResponse.headers);
      headers.set("accept-ranges", "bytes");
      return new Response(null, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers,
      });
    }
    return withAcceptRanges(assetResponse);
  }

  if (!ifRangeMatches(request.headers.get("if-range"), assetResponse.headers)) {
    return withAcceptRanges(assetResponse);
  }

  // Use the static asset's authoritative length when supplied. Keep a
  // checked-in fallback because the build script pins this exact MP4 size.
  const sizeHeader = assetResponse.headers.get("content-length");
  const headerSize = sizeHeader === null ? Number.NaN : Number(sizeHeader);
  const size =
    Number.isSafeInteger(headerSize) && headerSize > 0
      ? headerSize
      : FEBILY_DEMO_VIDEO_SIZE;

  const parsedRange = parseSingleByteRange(requestedRange, size);
  if (parsedRange.kind === "ignore") {
    return withAcceptRanges(assetResponse);
  }

  if (parsedRange.kind === "unsatisfiable") {
    const headers = new Headers(assetResponse.headers);
    headers.set("accept-ranges", "bytes");
    headers.set("content-range", `bytes */${size}`);
    headers.set("content-length", "0");
    return new Response(null, { status: 416, headers });
  }

  if (!assetResponse.body) {
    return new Response(null, {
      status: 502,
      headers: { "cache-control": "no-store" },
    });
  }

  const { start, end } = parsedRange;
  const headers = new Headers(assetResponse.headers);
  headers.set("accept-ranges", "bytes");
  headers.set("content-range", `bytes ${start}-${end}/${size}`);
  headers.set("content-length", String(end - start + 1));

  return new Response(createByteRangeStream(assetResponse.body, start, end), {
    status: 206,
    statusText: "Partial Content",
    headers,
  });
}
