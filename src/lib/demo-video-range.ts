export const FEBILY_DEMO_VIDEO_PATH = "/lv_0_20260915124828.mp4";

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
  const assetRequest = new Request(request);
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

  const assetBody = await assetResponse.arrayBuffer();
  const parsedRange = parseSingleByteRange(requestedRange, assetBody.byteLength);

  if (parsedRange.kind === "ignore") {
    const headers = new Headers(assetResponse.headers);
    headers.set("accept-ranges", "bytes");
    headers.set("content-length", String(assetBody.byteLength));
    return new Response(assetBody, {
      status: assetResponse.status,
      statusText: assetResponse.statusText,
      headers,
    });
  }

  if (parsedRange.kind === "unsatisfiable") {
    const headers = new Headers(assetResponse.headers);
    headers.set("accept-ranges", "bytes");
    headers.set("content-range", `bytes */${assetBody.byteLength}`);
    headers.set("content-length", "0");
    return new Response(null, { status: 416, headers });
  }

  const { start, end } = parsedRange;
  const headers = new Headers(assetResponse.headers);
  headers.set("accept-ranges", "bytes");
  headers.set("content-range", `bytes ${start}-${end}/${assetBody.byteLength}`);
  headers.set("content-length", String(end - start + 1));

  return new Response(assetBody.slice(start, end + 1), {
    status: 206,
    statusText: "Partial Content",
    headers,
  });
}
