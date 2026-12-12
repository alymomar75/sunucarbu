const JSONBIN_API = "https://api.jsonbin.io/v3/b";
const MAX_BODY_LENGTH = 4096;
const MAX_REPORTS = 5000;
const ALLOWED_AVAILABILITY = new Set(["available", "shortage"]);
const ALLOWED_FUELS = new Set(["", "essence", "gasoil", "les-deux"]);

function responseHeaders(origin) {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "Vary": "Origin"
  });
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, PUT, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
    headers.set("Access-Control-Max-Age", "86400");
  }
  return headers;
}

function jsonResponse(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: responseHeaders(origin)
  });
}

function isStationKey(value) {
  return typeof value === "string" && value.length <= 120 && /^[\w.-]+$/.test(value);
}

function sanitizeReport(report) {
  if (!report || typeof report !== "object" || Array.isArray(report)) return null;
  if (!ALLOWED_AVAILABILITY.has(report.availability)) return null;
  if (!ALLOWED_FUELS.has(report.fuel)) return null;
  if (!Number.isSafeInteger(report.timestamp) || report.timestamp <= 0) return null;

  return {
    availability: report.availability,
    fuel: report.fuel,
    timestamp: report.timestamp
  };
}

function sanitizeRecord(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return {};

  const clean = {};
  for (const [stationKey, value] of Object.entries(record)) {
    if (Object.keys(clean).length >= MAX_REPORTS) break;
    if (!isStationKey(stationKey)) continue;
    const report = sanitizeReport(value);
    if (report) clean[stationKey] = report;
  }
  return clean;
}

async function checkRateLimit(binding, request) {
  const limiter = binding;
  if (!limiter) throw new Error("Cloudflare rate limiter binding is missing.");

  const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
  const result = await limiter.limit({ key: clientIp });
  return result.success;
}

async function fetchBin(env, suffix, options) {
  const response = await fetch(`${JSONBIN_API}/${env.JSONBIN_BIN_ID}${suffix}`, {
    ...options,
    headers: {
      ...(options && options.headers),
      "X-Master-Key": env.JSONBIN_MASTER_KEY
    }
  });
  if (!response.ok) throw new Error(`JSONBin returned HTTP ${response.status}`);
  return response.json();
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const allowedOrigin = env.ALLOWED_ORIGIN;
    if (!allowedOrigin || origin !== allowedOrigin) {
      return jsonResponse({ error: "Origin not allowed." }, 403, null);
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: responseHeaders(origin) });
    }

    const url = new URL(request.url);
    if (url.pathname !== "/reports") {
      return jsonResponse({ error: "Not found." }, 404, origin);
    }
    if (request.method !== "GET" && request.method !== "PUT") {
      return jsonResponse({ error: "Method not allowed." }, 405, origin);
    }
    if (!env.JSONBIN_BIN_ID || !env.JSONBIN_MASTER_KEY) {
      console.error("SunuCarbu reports storage is not configured.");
      return jsonResponse({ error: "Reports service unavailable." }, 503, origin);
    }

    const limiter = request.method === "PUT"
      ? env.REPORTS_WRITE_LIMITER
      : env.REPORTS_READ_LIMITER;
    try {
      if (!await checkRateLimit(limiter, request)) {
        return jsonResponse({ error: "Rate limit exceeded." }, 429, origin);
      }

      if (request.method === "GET") {
        const data = await fetchBin(env, "/latest");
        return jsonResponse({ record: sanitizeRecord(data.record) }, 200, origin);
      }

      const bodyText = await request.text();
      if (bodyText.length > MAX_BODY_LENGTH) {
        return jsonResponse({ error: "Request body too large." }, 413, origin);
      }

      let body;
      try {
        body = JSON.parse(bodyText);
      } catch {
        return jsonResponse({ error: "Invalid JSON." }, 400, origin);
      }
      if (!body || !isStationKey(body.stationKey)) {
        return jsonResponse({ error: "Invalid station key." }, 400, origin);
      }

      const report = sanitizeReport(body.report);
      const now = Date.now();
      if (!report || Math.abs(report.timestamp - now) > 5 * 60 * 1000) {
        return jsonResponse({ error: "Invalid or outdated report." }, 400, origin);
      }

      const data = await fetchBin(env, "/latest");
      const record = sanitizeRecord(data.record);
      record[body.stationKey] = report;
      await fetchBin(env, "", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(record)
      });
      return jsonResponse({ ok: true }, 200, origin);
    } catch (error) {
      console.error("SunuCarbu reports request failed:", error);
      return jsonResponse({ error: "Reports service unavailable." }, 502, origin);
    }
  }
};
