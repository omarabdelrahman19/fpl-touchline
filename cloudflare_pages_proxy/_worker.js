const ALLOWED_ORIGINS = new Set([
  "https://omarabdelrahman19.github.io",
]);

const VALID_CHIPS = new Set(["wildcard", "freehit", "bboost", "3xc", "manager"]);
const ID_RE = /^[1-9]\d{0,7}$/;
const GW_RE = /^(?:[1-9]|[12]\d|3[0-8])$/;
const MAX_URL_LEN = 140;
const MAX_UPSTREAM_BYTES = 65536;
const MAX_ENTRY_BYTES = 131072;
const MAX_LEAGUES = 25;
const MAX_LEAGUE_NAME_LEN = 60;
const LEAGUE_CTRL_BIDI_RE = /[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff<>]+/g;

// Hard-capped in-memory per-IP / IPv6-/64 rate limit (15 requests / 60s per isolate)
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQ = 15;
const RATE_MAX_KEYS = 2000;
const rateBuckets = new Map();

function normalizeClientKey(rawIp) {
  if (!rawIp || typeof rawIp !== "string") return "unknown";
  const ip = rawIp.trim().toLowerCase();
  if (ip.includes(":")) {
    const parts = ip.split("::");
    if (parts.length <= 2) {
      const left = parts[0] ? parts[0].split(":").filter(Boolean) : [];
      const right = parts.length === 2 && parts[1] ? parts[1].split(":").filter(Boolean) : [];
      const missing = 8 - (left.length + right.length);
      if (missing >= 0) {
        const full = [...left, ...Array(missing).fill("0"), ...right];
        if (full.length === 8) {
          return "v6:" + full.slice(0, 4).map((h) => h.padStart(4, "0")).join(":");
        }
      }
    }
    return "v6:" + ip.slice(0, 39);
  }
  return "v4:" + ip.slice(0, 15);
}

function isRateLimited(rawIp) {
  const now = Date.now();
  const key = normalizeClientKey(rawIp);
  const current = rateBuckets.get(key);

  if (current && now <= current.resetAt) {
    current.count += 1;
    return current.count > RATE_MAX_REQ;
  }
  if (current) {
    rateBuckets.delete(key);
  }

  if (rateBuckets.size >= RATE_MAX_KEYS) {
    for (const [k, entry] of rateBuckets) {
      if (now > entry.resetAt) rateBuckets.delete(k);
      if (rateBuckets.size < RATE_MAX_KEYS) break;
    }
    while (rateBuckets.size >= RATE_MAX_KEYS) {
      const oldestKey = rateBuckets.keys().next().value;
      if (oldestKey === undefined) break;
      rateBuckets.delete(oldestKey);
    }
  }

  rateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
  return false;
}

async function readJsonWithByteLimit(response, maxBytes) {
  const lenHeader = response.headers.get("content-length");
  if (lenHeader !== null) {
    const declared = Number.parseInt(lenHeader, 10);
    if (!Number.isFinite(declared) || declared < 0 || declared > maxBytes) {
      return null;
    }
  }
  if (!response.body) return null;

  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        try { await reader.cancel(); } catch {}
        return null;
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }

  if (totalBytes === 0) return null;

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const text = new TextDecoder("utf-8", { fatal: true }).decode(merged);
  return JSON.parse(text);
}

function sanitizeLeagueName(raw) {
  if (typeof raw !== "string") return "";
  return raw
    .replace(LEAGUE_CTRL_BIDI_RE, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_LEAGUE_NAME_LEN)
    .trim();
}

function extractSafeLeagues(entryData) {
  if (
    !entryData ||
    typeof entryData !== "object" ||
    !entryData.leagues ||
    typeof entryData.leagues !== "object" ||
    !Array.isArray(entryData.leagues.classic)
  ) {
    return [];
  }

  const seenIds = new Set();
  const privateLeagues = [];
  const globalLeagues = [];

  for (const item of entryData.leagues.classic) {
    if (!item || typeof item !== "object") continue;
    if (!Number.isInteger(item.id) || item.id < 1 || item.id > 999_999_999) continue;
    if (seenIds.has(item.id)) continue;

    const name = sanitizeLeagueName(item.name);
    if (!name) continue;

    const rank = Number.isInteger(item.entry_rank) && item.entry_rank >= 1 ? item.entry_rank : null;
    const last_rank = Number.isInteger(item.entry_last_rank) && item.entry_last_rank >= 1 ? item.entry_last_rank : null;
    const league_type = item.league_type === "s" ? "s" : "x";

    seenIds.add(item.id);
    const safeItem = { id: item.id, name, rank, last_rank, league_type };
    if (league_type === "x") privateLeagues.push(safeItem);
    else globalLeagues.push(safeItem);
  }

  return [...privateLeagues, ...globalLeagues].slice(0, MAX_LEAGUES);
}

async function fetchSafeLeagues(id) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const entryUrl = `https://fantasy.premierleague.com/api/entry/${id}/`;
    const res = await fetch(entryUrl, {
      method: "GET",
      redirect: "error",
      headers: {
        "Accept": "application/json",
        "User-Agent": "FPL-Squad-Proxy/1.0",
      },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const mimeType = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (mimeType !== "application/json") return [];
    const entryData = await readJsonWithByteLimit(res, MAX_ENTRY_BYTES);
    return extractSafeLeagues(entryData);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function jsonResponse(body, status, origin) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "private, no-store",
    "Vary": "Origin, Sec-Fetch-Mode",
  };
  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return new Response(JSON.stringify(body), { status, headers });
}

export default {
  async fetch(request) {
    if (request.method !== "GET" || request.url.length > MAX_URL_LEN) {
      return jsonResponse({ error: "method_not_allowed" }, 405, null);
    }

    const origin = request.headers.get("Origin");
    const fetchMode = request.headers.get("Sec-Fetch-Mode");
    if (!origin || !ALLOWED_ORIGINS.has(origin) || fetchMode !== "cors") {
      return jsonResponse({ error: "forbidden_origin" }, 403, null);
    }

    const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
    if (isRateLimited(clientIp)) {
      return jsonResponse({ error: "rate_limited" }, 429, origin);
    }

    const url = new URL(request.url);
    if (url.pathname !== "/api/squad") {
      return jsonResponse({ error: "not_found" }, 404, origin);
    }

    const keys = [...url.searchParams.keys()];
    if (keys.length !== 2 || !url.searchParams.has("id") || !url.searchParams.has("gw")) {
      return jsonResponse({ error: "invalid_params" }, 400, origin);
    }

    const rawId = url.searchParams.get("id") || "";
    const rawGw = url.searchParams.get("gw") || "";
    if (!ID_RE.test(rawId) || !GW_RE.test(rawGw)) {
      return jsonResponse({ error: "invalid_params" }, 400, origin);
    }

    const id = Number.parseInt(rawId, 10);
    const gw = Number.parseInt(rawGw, 10);
    const upstreamUrl = `https://fantasy.premierleague.com/api/entry/${id}/event/${gw}/picks/`;

    try {
      const upstream = await fetch(upstreamUrl, {
        method: "GET",
        redirect: "error",
        headers: {
          "Accept": "application/json",
          "User-Agent": "FPL-Squad-Proxy/1.0",
        },
        cf: { cacheTtl: 300, cacheEverything: true },
        signal: AbortSignal.timeout(5000),
      });

      if (upstream.status === 404) {
        return jsonResponse({ error: "squad_not_found" }, 404, origin);
      }
      if (!upstream.ok) {
        return jsonResponse({ error: "upstream_unavailable" }, 502, origin);
      }

      const mimeType = (upstream.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (mimeType !== "application/json") {
        return jsonResponse({ error: "invalid_upstream_payload" }, 502, origin);
      }

      const data = await readJsonWithByteLimit(upstream, MAX_UPSTREAM_BYTES);
      if (!data || !Array.isArray(data.picks) || data.picks.length === 0 || data.picks.length > 15) {
        return jsonResponse({ error: "invalid_upstream_payload" }, 502, origin);
      }

      const seenElements = new Set();
      const seenPositions = new Set();
      let hasCaptain = false;
      let hasVice = false;
      const picks = [];

      for (const item of data.picks) {
        if (
          !item ||
          !Number.isInteger(item.element) || item.element < 1 || item.element > 9999 ||
          !Number.isInteger(item.position) || item.position < 1 || item.position > 15 ||
          seenElements.has(item.element) ||
          seenPositions.has(item.position)
        ) {
          continue;
        }
        const isCap = item.is_captain === true && !hasCaptain;
        const isVice = !isCap && item.is_vice_captain === true && !hasVice;
        if (isCap) hasCaptain = true;
        if (isVice) hasVice = true;
        seenElements.add(item.element);
        seenPositions.add(item.position);
        picks.push({
          element: item.element,
          position: item.position,
          is_captain: isCap,
          is_vice_captain: isVice,
        });
      }

      if (picks.length === 0) {
        return jsonResponse({ error: "invalid_upstream_payload" }, 502, origin);
      }

      const active_chip = typeof data.active_chip === "string" && VALID_CHIPS.has(data.active_chip)
        ? data.active_chip
        : null;
      const rawBank = data.entry_history && typeof data.entry_history === "object"
        ? data.entry_history.bank
        : null;
      const bank = Number.isInteger(rawBank) && rawBank >= 0 && rawBank <= 500 ? rawBank : null;
      const leagues = await fetchSafeLeagues(id);

      return jsonResponse({ gw, picks, active_chip, bank, leagues }, 200, origin);
    } catch {
      return jsonResponse({ error: "upstream_timeout" }, 504, origin);
    }
  },
};
