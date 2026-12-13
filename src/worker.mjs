/**
 * Sharp — Prediction Market Sharp-Move & Whale-Cluster Intelligence
 * Zero-runtime-dependency Cloudflare Worker.
 *
 * Data: Polymarket public read-only APIs.
 * Billing: self-verifying on-chain USDC passes (Base + Solana).
 * Auth: stateless HMAC-SHA256 bearer keys.
 *
 * This file is inlined by scripts/build.mjs. The only build marker is the
 * PAGE_HTML assignment below.
 */

const VERSION = "1.0.0";
const SERVICE = "sharp";
const BASE_URL = "https://sharp.monis.dpdns.org";
const USER_AGENT = `Sharp/${VERSION} (+${BASE_URL})`;

const TRADES_URL = "https://data-api.polymarket.com/v2/trades";
const GAMMA_URL = "https://gamma-api.polymarket.com/markets";

const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const PAY_BASE = "0x9FEBfE0faE405d8A150E4734bf65B02565B28D3C";
const USDC_SOL = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const PAY_SOL = "AWLoj1kvKdq5BGWVa4BVhUyyp7RUpwYDBS6sfUdHa8DA";

const BASE_RPCS = [
  "https://base.publicnode.com",
  "https://mainnet.base.org",
  "https://base.llamarpc.com"
];
const SOL_RPCS = [
  "https://solana-rpc.publicnode.com",
  "https://solana.api.pocket.network"
];

const TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const USDC_DECIMALS = 6;
const MIN_PASS_RAW = 5_000_000n; // 5 USDC
const PRO_RAW = 15_000_000n; // 15 USDC
const PASS_DAYS = 7;
const PRO_DAYS = 30;
const TX_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

const PLANS = [
  {
    id: "pass7",
    name: "7-Day Pass",
    priceUsd: 5,
    days: PASS_DAYS,
    raw: "5000000",
    blurb: "One week of full signal access."
  },
  {
    id: "pro30",
    name: "Pro 30",
    priceUsd: 15,
    days: PRO_DAYS,
    raw: "15000000",
    blurb: "A full month. Best value."
  }
];

const FLAG_ORDER = [
  "CONVICTION_WHALE",
  "LIQUIDITY_SHOCK",
  "WALLET_CLUSTER",
  "LONGSHOT_SNIPE",
  "NEAR_EXPIRY_SWEEP",
  "WHALE_TRADE"
];

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type,authorization,mcp-protocol-version",
  "access-control-max-age": "86400"
};

const HTML_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "public, max-age=60",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
  "content-security-policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
};

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function toNum(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function parseList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseDate(value) {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

function maskWallet(wallet) {
  if (!wallet) return null;
  if (wallet.length <= 12) return wallet;
  return `${wallet.slice(0, 6)}…${wallet.slice(-4)}`;
}

function formatUsd(n) {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

function formatUsdcRaw(raw) {
  return (Number(raw) / 10 ** USDC_DECIMALS).toFixed(2);
}

function b64urlEncode(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < arr.length; i += 1) binary += String.fromCharCode(arr[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64urlDecode(text) {
  const pad = text.length % 4 ? "=".repeat(4 - (text.length % 4)) : "";
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function timingSafeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function hmacSha256(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return new Uint8Array(signature);
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...CORS,
      ...extraHeaders
    }
  });
}

function textResponse(body, contentType, status = 200, extraHeaders = {}) {
  return new Response(body, {
    status,
    headers: {
      "content-type": `${contentType}; charset=utf-8`,
      "cache-control": "public, max-age=300",
      ...CORS,
      ...extraHeaders
    }
  });
}

function errorResponse(status, code, message, details) {
  const error = { code, message };
  if (details !== undefined) error.details = details;
  return jsonResponse({ ok: false, error }, status);
}

async function readJson(request) {
  const text = await request.text();
  if (!text || !text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    const error = new Error("Request body must be valid JSON.");
    error.status = 400;
    error.code = "invalid_json";
    throw error;
  }
}

async function fetchJson(url, options = {}) {
  const {
    method = "GET",
    body,
    headers = {},
    timeout = 9000
  } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await globalThis.fetch(url, {
      method,
      body,
      headers: {
        accept: "application/json",
        "user-agent": USER_AGENT,
        ...headers
      },
      signal: controller.signal
    });
    if (!response.ok) {
      let detail = "";
      try {
        detail = (await response.text()).slice(0, 180);
      } catch {
        /* ignore */
      }
      throw new Error(`upstream ${response.status}${detail ? `: ${detail}` : ""}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function rpcRaw(url, method, params) {
  return fetchJson(url, {
    method: "POST",
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    headers: { "content-type": "application/json" },
    timeout: 8000
  });
}

async function rpcFirst(urls, method, params) {
  let lastError = null;
  let sawNull = false;
  for (const url of urls) {
    try {
      const body = await rpcRaw(url, method, params);
      if (body?.error) {
        lastError = new Error(body.error.message || "RPC error");
        continue;
      }
      if (body?.result !== undefined && body.result !== null) return body.result;
      if (body?.result === null) sawNull = true;
    } catch (error) {
      lastError = error;
    }
  }
  if (sawNull) return null;
  throw lastError || new Error("All RPC endpoints failed");
}

/* ------------------------------------------------------------------ */
/* HMAC API keys                                                       */
/* ------------------------------------------------------------------ */

export async function signKey(payload, secret) {
  if (!secret) throw new Error("SIGNING_SECRET is required");
  const payloadB64 = b64urlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await hmacSha256(secret, payloadB64);
  return `sharp_${payloadB64}.${b64urlEncode(signature)}`;
}

export async function verifyKey(token, secret, now = nowSec()) {
  if (!token || typeof token !== "string" || !token.startsWith("sharp_")) {
    return { ok: false, reason: "malformed" };
  }
  if (!secret) return { ok: false, reason: "server_not_configured" };
  const parts = token.slice(6).split(".");
  if (parts.length !== 2) return { ok: false, reason: "malformed" };
  const [payloadB64, signatureB64] = parts;
  let signature;
  try {
    signature = b64urlDecode(signatureB64);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const expected = await hmacSha256(secret, payloadB64);
  if (!timingSafeEqual(signature, expected)) return { ok: false, reason: "bad_signature" };
  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(b64urlDecode(payloadB64)));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (payload.v !== 1 || !["pro", "pass"].includes(payload.t)) {
    return { ok: false, reason: "malformed" };
  }
  if (!Number.isFinite(payload.exp) || payload.exp <= now) {
    return { ok: false, reason: "expired", payload };
  }
  return { ok: true, payload };
}

async function authenticate(request, env) {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(sharp_[A-Za-z0-9_\-.]+)$/i);
  if (!match) {
    return {
      ok: false,
      status: 401,
      code: "missing_key",
      message: "Provide a Sharp Pro key as Authorization: Bearer sharp_..."
    };
  }
  if (!env.SIGNING_SECRET) {
    return {
      ok: false,
      status: 503,
      code: "signing_secret_missing",
      message: "Pro auth is not configured on this deployment."
    };
  }
  const verified = await verifyKey(match[1], env.SIGNING_SECRET);
  if (!verified.ok) {
    return {
      ok: false,
      status: 401,
      code: verified.reason === "expired" ? "key_expired" : "invalid_key",
      message:
        verified.reason === "expired"
          ? "This Sharp key has expired. Activate a new pass."
          : "This Sharp key is invalid or has been tampered with."
    };
  }
  return { ok: true, key: match[1], payload: verified.payload };
}

/* ------------------------------------------------------------------ */
/* Polymarket ingestion                                                */
/* ------------------------------------------------------------------ */

function tradeKey(trade) {
  return [
    trade.transaction_hash,
    trade.token_id,
    trade.proxy_wallet,
    trade.timestamp,
    trade.size,
    trade.side
  ].join("|");
}

async function fetchTrades({ pages = 3 } = {}) {
  const out = [];
  const seen = new Set();
  let cursor = null;
  let pagesFetched = 0;
  let partial = false;

  for (let i = 0; i < pages; i += 1) {
    const url = new URL(TRADES_URL);
    url.searchParams.set("limit", "1000");
    if (cursor) url.searchParams.set("cursor", cursor);
    let body;
    try {
      body = await fetchJson(url.toString());
    } catch (error) {
      if (i === 0) throw error;
      partial = true;
      break;
    }
    pagesFetched += 1;
    const rows = Array.isArray(body?.data) ? body.data : [];
    for (const row of rows) {
      const key = tradeKey(row);
      if (!seen.has(key)) {
        seen.add(key);
        out.push(row);
      }
    }
    cursor = body?.pagination?.next_cursor || null;
    if (!body?.pagination?.has_more || !cursor) break;
  }

  return { trades: out, pagesFetched, partial };
}

function addMarket(map, market) {
  const conditionId = String(market?.conditionId || "").toLowerCase();
  if (!conditionId) return;
  map.set(conditionId, {
    id: market.id ? String(market.id) : null,
    question: market.question || "",
    slug: market.slug || "",
    liquidity: toNum(market.liquidity),
    volume24hr: toNum(market.volume24hr),
    endDate: market.endDate || market.endDateIso || "",
    outcomes: parseList(market.outcomes),
    outcomePrices: parseList(market.outcomePrices),
    active: market.active !== false,
    closed: market.closed === true
  });
}

async function fetchMarkets({ pages = 1 } = {}) {
  const map = new Map();
  for (let i = 0; i < pages; i += 1) {
    const url = new URL(GAMMA_URL);
    url.searchParams.set("active", "true");
    url.searchParams.set("closed", "false");
    url.searchParams.set("limit", "100");
    url.searchParams.set("offset", String(i * 100));
    url.searchParams.set("order", "volume24hr");
    url.searchParams.set("ascending", "false");
    let body;
    try {
      body = await fetchJson(url.toString());
    } catch (error) {
      if (i === 0) throw error;
      break;
    }
    if (!Array.isArray(body)) break;
    for (const market of body) addMarket(map, market);
    if (body.length < 100) break;
  }
  return map;
}

async function fetchMarketsByCondition(conditionIds) {
  const map = new Map();
  // Gamma only honors a single `condition_ids` value; comma-separated batches
  // and repeated params are silently ignored. Fetch one id per request with
  // bounded concurrency so we stay well below the Worker subrequest limit.
  const queue = [...new Set(conditionIds.filter(Boolean))].slice(0, 24);
  const concurrency = 4;
  const worker = async () => {
    while (queue.length) {
      const conditionId = queue.shift();
      const url = new URL(GAMMA_URL);
      url.searchParams.set("condition_ids", conditionId);
      try {
        const body = await fetchJson(url.toString());
        if (Array.isArray(body)) {
          for (const market of body) addMarket(map, market);
        }
      } catch {
        /* enrichment is best-effort */
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, queue.length) }, () => worker())
  );
  return map;
}

/* ------------------------------------------------------------------ */
/* Signal engine                                                       */
/* ------------------------------------------------------------------ */

function normalizeTrade(raw) {
  const size = toNum(raw.size);
  const price = toNum(raw.price);
  let timestamp = toNum(raw.timestamp);
  if (timestamp > 1e12) timestamp = Math.floor(timestamp / 1000);
  const conditionId = String(raw.condition_id || "").toLowerCase();
  const outcome = String(raw.outcome || "").trim();
  return {
    wallet: String(raw.proxy_wallet || "").toLowerCase(),
    side: String(raw.side || "").toUpperCase() === "SELL" ? "SELL" : "BUY",
    tokenId: String(raw.token_id || ""),
    conditionId,
    size,
    price,
    notional: round2(size * price),
    ts: timestamp,
    title: String(raw.title || ""),
    slug: String(raw.slug || ""),
    outcome,
    outcomeIndex: Number.isFinite(Number(raw.outcome_index)) ? Number(raw.outcome_index) : null,
    tx: String(raw.transaction_hash || ""),
    name: String(raw.name || raw.pseudonym || "")
  };
}

function flagsFor({ notional, liquidity, side, price, endTs, now, walletCount }) {
  const flags = [];
  if (notional >= 5000) flags.push("CONVICTION_WHALE");
  if (liquidity > 0 && notional / liquidity >= 0.05) flags.push("LIQUIDITY_SHOCK");
  if (walletCount >= 3) flags.push("WALLET_CLUSTER");
  if (side === "BUY" && price <= 0.15 && notional >= 1000) flags.push("LONGSHOT_SNIPE");
  if (endTs && endTs > now && endTs - now <= 6 * 3600 && notional >= 500) {
    flags.push("NEAR_EXPIRY_SWEEP");
  }
  if (notional >= 2500) flags.push("WHALE_TRADE");
  return flags.sort((a, b) => FLAG_ORDER.indexOf(a) - FLAG_ORDER.indexOf(b));
}

export function scoreSignal({
  notional = 0,
  liquidity = 0,
  walletCount = 1,
  price = 0.5,
  side = "BUY",
  endTs = null,
  lastTs = null,
  now = nowSec()
}) {
  const size = clamp((Math.log10(Math.max(notional, 1) / 100) / 3) * 50, 0, 50);
  const liquidityScore =
    liquidity > 0 ? clamp((notional / liquidity / 0.1) * 15, 0, 15) : 0;
  const cluster = clamp((walletCount - 1) * 5, 0, 15);
  const conviction = notional >= 5000 ? 8 : notional >= 2500 ? 4 : 0;
  const longshot = side === "BUY" && price <= 0.15 ? 5 : 0;
  const expiry =
    endTs && endTs > now && endTs - now <= 6 * 3600 && notional >= 500 ? 4 : 0;
  const recency = lastTs ? clamp(6 - (now - lastTs) / 300, 0, 6) : 3;
  const total = size + liquidityScore + cluster + conviction + longshot + expiry + recency;
  return {
    score: Math.round(clamp(total, 0, 100)),
    parts: {
      size: round2(size),
      liquidity: round2(liquidityScore),
      cluster: round2(cluster),
      conviction,
      longshot,
      expiry,
      recency: round2(recency)
    }
  };
}

function bestCluster(
  trades,
  { windowSec = 900, minWallets = 3, maxWallets = 50, minAvgUsd = 750 } = {}
) {
  if (!trades.length) return null;
  const sorted = [...trades].sort((a, b) => a.ts - b.ts);
  const windowSizes = [...new Set([60, 180, 300, windowSec])]
    .filter((size) => size > 0 && size <= windowSec)
    .sort((a, b) => a - b);
  let best = null;

  for (const window of windowSizes) {
    const walletCounts = new Map();
    let left = 0;
    let sum = 0;
    let priceSum = 0;
    for (let right = 0; right < sorted.length; right += 1) {
      const trade = sorted[right];
      walletCounts.set(trade.wallet, (walletCounts.get(trade.wallet) || 0) + 1);
      sum += trade.notional;
      priceSum += trade.price * trade.notional;

      while (sorted[right].ts - sorted[left].ts > window) {
        const old = sorted[left];
        const count = (walletCounts.get(old.wallet) || 0) - 1;
        if (count <= 0) walletCounts.delete(old.wallet);
        else walletCounts.set(old.wallet, count);
        sum -= old.notional;
        priceSum -= old.price * old.notional;
        left += 1;
      }

      const walletCount = walletCounts.size;
      if (walletCount < minWallets || walletCount > maxWallets) continue;
      const avgWalletUsd = sum / walletCount;
      if (avgWalletUsd < minAvgUsd) continue;
      const avgPrice = sum > 0 ? priceSum / sum : 0;
      // Near-certain outcomes are carry, not sharp convergence.
      if (avgPrice < 0.05 || avgPrice > 0.95) continue;
      if (
        !best ||
        sum > best.totalUsd ||
        (sum === best.totalUsd && walletCount < best.walletCount)
      ) {
        best = {
          walletCount,
          totalUsd: sum,
          avgWalletUsd,
          avgPrice,
          windowSeconds: window,
          trades: sorted.slice(left, right + 1),
          firstTs: sorted[left].ts,
          lastTs: trade.ts
        };
      }
    }
  }
  return best;
}

function aggregateWallets(trades) {
  const map = new Map();
  for (const trade of trades) {
    let wallet = map.get(trade.wallet);
    if (!wallet) {
      wallet = {
        address: trade.wallet,
        notionalUsd: 0,
        trades: 0,
        side: trade.side,
        weightedPrice: 0,
        firstTs: trade.ts,
        lastTs: trade.ts
      };
      map.set(trade.wallet, wallet);
    }
    wallet.notionalUsd += trade.notional;
    wallet.trades += 1;
    wallet.weightedPrice += trade.price * trade.notional;
    wallet.firstTs = Math.min(wallet.firstTs, trade.ts);
    wallet.lastTs = Math.max(wallet.lastTs, trade.ts);
  }
  return [...map.values()]
    .map((wallet) => ({
      address: wallet.address,
      notionalUsd: round2(wallet.notionalUsd),
      trades: wallet.trades,
      side: wallet.side,
      avgPrice: wallet.notionalUsd ? round4(wallet.weightedPrice / wallet.notionalUsd) : 0,
      firstTs: wallet.firstTs,
      lastTs: wallet.lastTs
    }))
    .sort((a, b) => b.notionalUsd - a.notionalUsd);
}

function marketBlock(market, fallback) {
  if (market) {
    return {
      question: market.question,
      slug: market.slug,
      liquidityUsd: market.liquidity ? round2(market.liquidity) : null,
      volume24hrUsd: market.volume24hr ? round2(market.volume24hr) : null,
      endDate: market.endDate || null,
      outcomes: market.outcomes,
      outcomePrices: market.outcomePrices
    };
  }
  return {
    question: fallback.title || "Unknown market",
    slug: fallback.slug || "",
    liquidityUsd: null,
    volume24hrUsd: null,
    endDate: null,
    outcomes: [],
    outcomePrices: []
  };
}

function makeTradeSignal(trade, markets, now) {
  const market = markets.get(trade.conditionId) || null;
  const liquidity = market?.liquidity || 0;
  const endTs = parseDate(market?.endDate);
  const flags = flagsFor({
    notional: trade.notional,
    liquidity,
    side: trade.side,
    price: trade.price,
    endTs,
    now,
    walletCount: 1
  });
  const scored = scoreSignal({
    notional: trade.notional,
    liquidity,
    walletCount: 1,
    price: trade.price,
    side: trade.side,
    endTs,
    lastTs: trade.ts,
    now
  });
  const marketInfo = marketBlock(market, trade);
  return {
    id: `trade:${trade.tx || `${trade.conditionId}:${trade.ts}:${trade.wallet}`}:${trade.outcome}:${trade.side}:${trade.wallet}:${trade.ts}:${trade.size}`,
    kind: "trade",
    conditionId: trade.conditionId,
    question: marketInfo.question,
    slug: marketInfo.slug,
    market: marketInfo,
    outcome: trade.outcome,
    side: trade.side,
    price: round4(trade.price),
    size: round4(trade.size),
    notionalUsd: trade.notional,
    liquidityUsd: liquidity ? round2(liquidity) : null,
    liquidityRatio: liquidity ? round4(trade.notional / liquidity) : null,
    wallet: trade.wallet,
    walletMasked: maskWallet(trade.wallet),
    walletCount: 1,
    wallets: [
      {
        address: trade.wallet,
        notionalUsd: trade.notional,
        trades: 1,
        side: trade.side,
        avgPrice: round4(trade.price),
        firstTs: trade.ts,
        lastTs: trade.ts
      }
    ],
    flags,
    sharpScore: scored.score,
    scoreBreakdown: scored.parts,
    firstTs: trade.ts,
    lastTs: trade.ts,
    ageSeconds: Math.max(0, now - trade.ts),
    tx: trade.tx || null,
    source: "polymarket"
  };
}

function makeClusterSignal(group, cluster, markets, now) {
  const market = markets.get(group.conditionId) || null;
  const liquidity = market?.liquidity || 0;
  const endTs = parseDate(market?.endDate);
  const wallets = aggregateWallets(cluster.trades);
  const total = round2(cluster.totalUsd);
  const weightedPrice =
    cluster.avgPrice ??
    (total > 0
      ? cluster.trades.reduce((acc, trade) => acc + trade.price * trade.notional, 0) / total
      : 0);
  const flags = flagsFor({
    notional: total,
    liquidity,
    side: group.side,
    price: weightedPrice,
    endTs,
    now,
    walletCount: cluster.walletCount
  });
  const scored = scoreSignal({
    notional: total,
    liquidity,
    walletCount: cluster.walletCount,
    price: weightedPrice,
    side: group.side,
    endTs,
    lastTs: cluster.lastTs,
    now
  });
  const marketInfo = marketBlock(market, {
    title: cluster.trades[0]?.title || "",
    slug: cluster.trades[0]?.slug || ""
  });
  return {
    id: `cluster:${group.conditionId}:${group.outcome}:${group.side}:${cluster.firstTs}`,
    kind: "cluster",
    conditionId: group.conditionId,
    question: marketInfo.question,
    slug: marketInfo.slug,
    market: marketInfo,
    outcome: group.outcome,
    side: group.side,
    price: round4(weightedPrice),
    size: null,
    notionalUsd: total,
    liquidityUsd: liquidity ? round2(liquidity) : null,
    liquidityRatio: liquidity ? round4(total / liquidity) : null,
    wallet: null,
    walletMasked: null,
    walletCount: cluster.walletCount,
    tradeCount: cluster.trades.length,
    avgWalletUsd: round2(total / Math.max(1, cluster.walletCount)),
    clusterWindowSeconds: cluster.windowSeconds,
    wallets,
    flags,
    sharpScore: scored.score,
    scoreBreakdown: scored.parts,
    firstTs: cluster.firstTs,
    lastTs: cluster.lastTs,
    ageSeconds: Math.max(0, now - cluster.lastTs),
    tx: null,
    source: "polymarket"
  };
}

export function buildSignals({
  trades = [],
  markets = new Map(),
  now = nowSec(),
  config = {}
}) {
  const cfg = {
    minTradeUsd: 1000,
    clusterWindowSec: 900,
    clusterMinWallets: 3,
    clusterMaxWallets: 50,
    clusterMinAvgUsd: 750,
    clusterMinUsd: 1000,
    maxSignals: 200,
    ...config
  };

  const normalized = [];
  for (const raw of trades) {
    const trade = normalizeTrade(raw);
    if (!trade.conditionId || !trade.outcome || !trade.wallet || !(trade.notional > 0)) {
      continue;
    }
    normalized.push(trade);
  }

  const groups = new Map();
  for (const trade of normalized) {
    const key = `${trade.conditionId}|${trade.outcome}|${trade.side}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        conditionId: trade.conditionId,
        outcome: trade.outcome,
        side: trade.side,
        trades: []
      };
      groups.set(key, group);
    }
    group.trades.push(trade);
  }

  const signals = [];
  for (const trade of normalized) {
    if (trade.notional >= cfg.minTradeUsd) {
      signals.push(makeTradeSignal(trade, markets, now));
    }
  }
  for (const group of groups.values()) {
    const cluster = bestCluster(group.trades, {
      windowSec: cfg.clusterWindowSec,
      minWallets: cfg.clusterMinWallets,
      maxWallets: cfg.clusterMaxWallets,
      minAvgUsd: cfg.clusterMinAvgUsd
    });
    if (cluster && cluster.totalUsd >= cfg.clusterMinUsd) {
      signals.push(makeClusterSignal(group, cluster, markets, now));
    }
  }

  const byId = new Map();
  for (const signal of signals) {
    if (!byId.has(signal.id)) byId.set(signal.id, signal);
  }
  const sorted = [...byId.values()].sort(
    (a, b) =>
      b.sharpScore - a.sharpScore ||
      b.notionalUsd - a.notionalUsd ||
      b.lastTs - a.lastTs
  );
  const capped = sorted
    .slice(0, cfg.maxSignals)
    .map((signal, index) => ({ ...signal, rank: index + 1 }));

  const timestamps = normalized.map((trade) => trade.ts).filter(Boolean);
  const stats = {
    tradesScanned: normalized.length,
    rawTrades: trades.length,
    marketsIndexed: markets.size,
    whaleTrades: normalized.filter((trade) => trade.notional >= 2500).length,
    clusters: capped.filter((signal) => signal.kind === "cluster").length,
    signals: capped.length,
    windowSeconds: timestamps.length
      ? Math.max(...timestamps) - Math.min(...timestamps)
      : 0,
    topNotionalUsd: normalized.reduce((max, trade) => Math.max(max, trade.notional), 0),
    generatedAt: new Date(now * 1000).toISOString()
  };

  return { signals: capped, stats };
}

export async function loadSnapshot(env = {}) {
  const started = Date.now();
  const tradePages = clamp(Number(env.TRADE_PAGES || 3), 1, 6);
  const marketPages = clamp(Number(env.MARKET_PAGES || 1), 1, 3);

  const [tradesResult, marketsResult] = await Promise.allSettled([
    fetchTrades({ pages: tradePages }),
    fetchMarkets({ pages: marketPages })
  ]);

  if (tradesResult.status !== "fulfilled") {
    throw new Error(
      `Polymarket trades unavailable: ${
        tradesResult.reason?.message || tradesResult.reason
      }`
    );
  }

  const tradeData = tradesResult.value;
  const markets =
    marketsResult.status === "fulfilled" ? marketsResult.value : new Map();

  let enriched = 0;
  let built = buildSignals({
    trades: tradeData.trades,
    markets,
    now: nowSec()
  });

  // Cluster signals can form in markets outside the top-volume page. Enrich
  // the liquidity context for the largest unresolved signals, then rebuild.
  const missingConditions = [];
  const missingSeen = new Set();
  for (const signal of built.signals) {
    if (signal.liquidityUsd != null) continue;
    if (signal.notionalUsd < 1000) continue;
    if (!signal.conditionId || missingSeen.has(signal.conditionId)) continue;
    missingSeen.add(signal.conditionId);
    missingConditions.push(signal.conditionId);
    if (missingConditions.length >= 24) break;
  }
  if (missingConditions.length) {
    const extra = await fetchMarketsByCondition(missingConditions);
    let added = 0;
    for (const [conditionId, market] of extra) {
      if (!markets.has(conditionId)) {
        markets.set(conditionId, market);
        added += 1;
      }
    }
    if (added) {
      enriched += added;
      built = buildSignals({
        trades: tradeData.trades,
        markets,
        now: nowSec()
      });
    }
  }

  return {
    ...built,
    fetchedAt: new Date().toISOString(),
    fetchMs: Date.now() - started,
    sources: {
      trades: {
        ok: true,
        pages: tradeData.pagesFetched,
        partial: tradeData.partial
      },
      markets: {
        ok: marketsResult.status === "fulfilled",
        pages: marketPages,
        enriched
      }
    }
  };
}

let snapshotCache = { at: 0, data: null, promise: null };

export function __resetSnapshotCache() {
  snapshotCache = { at: 0, data: null, promise: null };
}

async function getSnapshot(env) {
  const ttl = Math.max(5, Number(env.SNAPSHOT_TTL_SECONDS || 25));
  const nowMs = Date.now();
  if (snapshotCache.data && nowMs - snapshotCache.at < ttl * 1000) {
    return snapshotCache.data;
  }
  if (snapshotCache.promise) return snapshotCache.promise;

  snapshotCache.promise = (async () => {
    try {
      const data = await loadSnapshot(env);
      snapshotCache = { at: Date.now(), data, promise: null };
      return data;
    } catch (error) {
      snapshotCache.promise = null;
      throw error;
    }
  })();
  return snapshotCache.promise;
}

/* ------------------------------------------------------------------ */
/* On-chain activation                                                 */
/* ------------------------------------------------------------------ */

function paymentFail(status, code, message, details) {
  return { ok: false, status, code, message, details };
}

export async function verifyBasePayment(txHash, { now = nowSec() } = {}) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
    return paymentFail(
      400,
      "invalid_tx_hash",
      "Base transaction hash must be 0x followed by 64 hex characters."
    );
  }

  let receipt;
  try {
    receipt = await rpcFirst(BASE_RPCS, "eth_getTransactionReceipt", [txHash]);
  } catch {
    return paymentFail(
      502,
      "rpc_unavailable",
      "Base RPC is unavailable right now. Try again in a moment."
    );
  }
  if (!receipt) {
    return paymentFail(404, "tx_not_found", "Transaction not found on Base mainnet.");
  }
  if (String(receipt.status).toLowerCase() !== "0x1") {
    return paymentFail(422, "tx_failed", "This transaction reverted on-chain.");
  }

  let total = 0n;
  for (const log of Array.isArray(receipt.logs) ? receipt.logs : []) {
    if (String(log.address || "").toLowerCase() !== USDC_BASE.toLowerCase()) continue;
    const topics = Array.isArray(log.topics) ? log.topics : [];
    if (String(topics[0] || "").toLowerCase() !== TRANSFER_TOPIC) continue;
    if (topics.length < 3) continue;
    const to = `0x${String(topics[2]).slice(-40).toLowerCase()}`;
    if (to !== PAY_BASE.toLowerCase()) continue;
    try {
      total += BigInt(log.data || "0x0");
    } catch {
      /* malformed log is ignored */
    }
  }

  if (total === 0n) {
    return paymentFail(
      422,
      "wrong_recipient",
      "No USDC Transfer to the Sharp Base payTo address was found in this transaction."
    );
  }
  if (total < MIN_PASS_RAW) {
    return paymentFail(
      402,
      "insufficient_amount",
      `Received ${formatUsdcRaw(total)} USDC; the minimum pass is 5 USDC.`,
      { amountUsdc: Number(total) / 10 ** USDC_DECIMALS, requiredUsdc: 5 }
    );
  }

  let timestamp = 0;
  try {
    const block = await rpcFirst(BASE_RPCS, "eth_getBlockByNumber", [
      receipt.blockNumber,
      false
    ]);
    if (block?.timestamp) timestamp = Number(BigInt(block.timestamp));
  } catch {
    /* timestamp is optional; receipt is still authoritative */
  }
  if (timestamp) {
    const age = now - timestamp;
    if (age > TX_MAX_AGE_SECONDS) {
      return paymentFail(
        422,
        "tx_too_old",
        "This transaction is older than 30 days and cannot activate a new pass."
      );
    }
    if (age < -300) {
      return paymentFail(422, "tx_in_future", "Transaction timestamp is in the future.");
    }
  }

  return {
    ok: true,
    chain: "base",
    txHash: txHash.toLowerCase(),
    amountUsdc: Number(total) / 10 ** USDC_DECIMALS,
    amountRaw: total.toString(),
    blockNumber: receipt.blockNumber,
    timestamp: timestamp || null
  };
}

export async function verifySolanaPayment(signature, { now = nowSec() } = {}) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(signature)) {
    return paymentFail(
      400,
      "invalid_tx_hash",
      "Solana signature must be base58 and 64–88 characters long."
    );
  }

  let tx;
  try {
    tx = await rpcFirst(SOL_RPCS, "getTransaction", [
      signature,
      {
        encoding: "jsonParsed",
        maxSupportedTransactionVersion: 0,
        commitment: "confirmed"
      }
    ]);
  } catch {
    return paymentFail(
      502,
      "rpc_unavailable",
      "Solana RPC is unavailable right now. Try again in a moment."
    );
  }
  if (!tx) {
    return paymentFail(404, "tx_not_found", "Transaction not found on Solana mainnet.");
  }
  if (tx.meta?.err) {
    return paymentFail(422, "tx_failed", "This transaction failed on-chain.");
  }

  const pre = Array.isArray(tx.meta?.preTokenBalances) ? tx.meta.preTokenBalances : [];
  const post = Array.isArray(tx.meta?.postTokenBalances) ? tx.meta.postTokenBalances : [];
  const balanceForPayTo = (balances) =>
    balances.reduce((sum, balance) => {
      if (String(balance.mint || "") !== USDC_SOL) return sum;
      if (String(balance.owner || "") !== PAY_SOL) return sum;
      try {
        return sum + BigInt(balance.uiTokenAmount?.amount || "0");
      } catch {
        return sum;
      }
    }, 0n);

  const delta = balanceForPayTo(post) - balanceForPayTo(pre);
  if (delta <= 0n) {
    return paymentFail(
      422,
      "wrong_recipient",
      "No positive USDC balance delta to the Sharp Solana payTo address was found."
    );
  }
  if (delta < MIN_PASS_RAW) {
    return paymentFail(
      402,
      "insufficient_amount",
      `Received ${formatUsdcRaw(delta)} USDC; the minimum pass is 5 USDC.`,
      { amountUsdc: Number(delta) / 10 ** USDC_DECIMALS, requiredUsdc: 5 }
    );
  }

  const timestamp = Number(tx.blockTime || 0);
  if (timestamp) {
    const age = now - timestamp;
    if (age > TX_MAX_AGE_SECONDS) {
      return paymentFail(
        422,
        "tx_too_old",
        "This transaction is older than 30 days and cannot activate a new pass."
      );
    }
    if (age < -300) {
      return paymentFail(422, "tx_in_future", "Transaction timestamp is in the future.");
    }
  }

  return {
    ok: true,
    chain: "solana",
    txHash: signature,
    amountUsdc: Number(delta) / 10 ** USDC_DECIMALS,
    amountRaw: delta.toString(),
    slot: tx.slot || null,
    timestamp: timestamp || null
  };
}

async function handleActivate(request, env) {
  if (!env.SIGNING_SECRET) {
    return errorResponse(
      503,
      "signing_secret_missing",
      "Activation is not configured. Set the SIGNING_SECRET Worker secret."
    );
  }

  let body;
  try {
    body = await readJson(request);
  } catch (error) {
    return errorResponse(error.status || 400, error.code || "invalid_json", error.message);
  }

  const chain = String(body.chain || "").toLowerCase();
  const txHash = String(body.txHash || body.tx || "").trim();
  if (!["base", "solana"].includes(chain)) {
    return errorResponse(400, "invalid_chain", "chain must be 'base' or 'solana'.");
  }
  if (!txHash) {
    return errorResponse(400, "missing_tx_hash", "Provide the USDC transfer txHash.");
  }

  let proof;
  try {
    proof =
      chain === "base"
        ? await verifyBasePayment(txHash)
        : await verifySolanaPayment(txHash);
  } catch {
    return errorResponse(
      502,
      "verification_error",
      "Could not verify this transaction right now. Try again."
    );
  }
  if (!proof.ok) {
    return errorResponse(proof.status, proof.code, proof.message, proof.details);
  }

  const kv = env.SHARP_KV;
  const hasKv = kv && typeof kv.get === "function" && typeof kv.put === "function";
  if (hasKv) {
    const replayKey = `sharp:tx:${chain}:${txHash.toLowerCase()}`;
    try {
      const seen = await kv.get(replayKey);
      if (seen) {
        return errorResponse(
          409,
          "tx_already_used",
          "This transaction has already been used to activate a Sharp key."
        );
      }
      await kv.put(replayKey, JSON.stringify({ at: nowSec(), amountUsdc: proof.amountUsdc }), {
        expirationTtl: TX_MAX_AGE_SECONDS
      });
    } catch {
      /* KV is optional; stateless keys still work without it */
    }
  }

  const tier = proof.amountUsdc >= 15 ? "pro" : "pass";
  const days = tier === "pro" ? PRO_DAYS : PASS_DAYS;
  const issuedAt = nowSec();
  const expires = issuedAt + days * 86400;
  const payload = {
    v: 1,
    t: tier,
    exp: expires,
    iat: issuedAt,
    chain,
    tx: txHash.toLowerCase(),
    amt: Number(proof.amountUsdc.toFixed(6))
  };
  const apiKey = await signKey(payload, env.SIGNING_SECRET);

  return jsonResponse(
    {
      ok: true,
      tier,
      plan: tier === "pro" ? "$15 / 30 days" : "$5 / 7 days",
      amountUsdc: Number(proof.amountUsdc.toFixed(6)),
      chain,
      txHash: proof.txHash,
      apiKey,
      expiresAt: new Date(expires * 1000).toISOString(),
      expiresInDays: days,
      usage: {
        authorization: `Bearer ${apiKey}`,
        endpoints: ["GET /api/pro/signals", "POST /mcp"]
      },
      replayProtection: Boolean(hasKv),
      note: "Store this key securely. It is stateless and valid until expiry."
    },
    200,
    { "cache-control": "no-store" }
  );
}

/* ------------------------------------------------------------------ */
/* HTTP API                                                            */
/* ------------------------------------------------------------------ */

function publicSignal(signal, { pro = false } = {}) {
  if (pro) return signal;
  const copy = { ...signal };
  copy.wallet = maskWallet(signal.wallet);
  copy.walletMasked = maskWallet(signal.wallet);
  delete copy.wallets;
  delete copy.tx;
  copy.walletsHidden = signal.walletCount;
  copy.redacted = true;
  return copy;
}

function intParam(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function filterSignals(signals, params) {
  const minUsd = Math.max(0, Number(params.get("minUsd") || 0) || 0);
  const minScore = clamp(Number(params.get("minScore") || 0) || 0, 0, 100);
  const query = String(params.get("query") || "").trim().toLowerCase();
  const kind = String(params.get("kind") || "").trim().toLowerCase();
  const flag = String(params.get("flag") || "").trim().toUpperCase();
  return signals.filter((signal) => {
    if (signal.notionalUsd < minUsd) return false;
    if (signal.sharpScore < minScore) return false;
    if (query) {
      const haystack = `${signal.question} ${signal.outcome} ${signal.slug}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    if (kind && signal.kind !== kind) return false;
    if (flag && !signal.flags.includes(flag)) return false;
    return true;
  });
}

function csvCell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvResponse(signals) {
  const columns = [
    "rank",
    "id",
    "kind",
    "sharpScore",
    "flags",
    "conditionId",
    "question",
    "outcome",
    "side",
    "price",
    "notionalUsd",
    "liquidityUsd",
    "liquidityRatio",
    "walletCount",
    "wallets",
    "firstTs",
    "lastTs",
    "tx"
  ];
  const rows = [columns.join(",")];
  for (const signal of signals) {
    const values = {
      rank: signal.rank,
      id: signal.id,
      kind: signal.kind,
      sharpScore: signal.sharpScore,
      flags: signal.flags.join("|"),
      conditionId: signal.conditionId,
      question: signal.question,
      outcome: signal.outcome,
      side: signal.side,
      price: signal.price,
      notionalUsd: signal.notionalUsd,
      liquidityUsd: signal.liquidityUsd,
      liquidityRatio: signal.liquidityRatio,
      walletCount: signal.walletCount,
      wallets: (signal.wallets || []).map((wallet) => wallet.address).join("|"),
      firstTs: signal.firstTs ? new Date(signal.firstTs * 1000).toISOString() : "",
      lastTs: signal.lastTs ? new Date(signal.lastTs * 1000).toISOString() : "",
      tx: signal.tx || ""
    };
    rows.push(columns.map((column) => csvCell(values[column])).join(","));
  }
  const date = new Date().toISOString().slice(0, 10);
  return new Response(rows.join("\n"), {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="sharp-signals-${date}.csv"`,
      "cache-control": "no-store",
      ...CORS
    }
  });
}

async function handleSignals(request, env, { pro = false } = {}) {
  const url = new URL(request.url);
  let auth = null;
  if (pro) {
    auth = await authenticate(request, env);
    if (!auth.ok) {
      return errorResponse(auth.status, auth.code, auth.message);
    }
  }

  let snapshot;
  try {
    snapshot = await getSnapshot(env);
  } catch (error) {
    return errorResponse(
      502,
      "upstream_unavailable",
      "Polymarket public data is temporarily unavailable. Try again in a moment.",
      { detail: String(error?.message || error).slice(0, 180) }
    );
  }

  const limit = pro
    ? intParam(url.searchParams.get("limit"), 50, 1, 50)
    : intParam(url.searchParams.get("limit"), 8, 1, 8);
  const matched = pro ? filterSignals(snapshot.signals, url.searchParams) : snapshot.signals;
  const selected = matched.slice(0, limit).map((signal) => publicSignal(signal, { pro }));
  const format = String(url.searchParams.get("format") || "json").toLowerCase();

  if (pro && format === "csv") {
    return csvResponse(selected);
  }

  const body = {
    ok: true,
    service: SERVICE,
    tier: pro ? auth.payload.t : "free",
    generatedAt: snapshot.stats.generatedAt,
    fetchedAt: snapshot.fetchedAt,
    windowSeconds: snapshot.stats.windowSeconds,
    stats: {
      ...snapshot.stats,
      matched: matched.length,
      returned: selected.length,
      available: snapshot.signals.length
    },
    sources: snapshot.sources,
    filters: pro
      ? {
          minUsd: Number(url.searchParams.get("minUsd") || 0) || 0,
          minScore: Number(url.searchParams.get("minScore") || 0) || 0,
          query: url.searchParams.get("query") || "",
          kind: url.searchParams.get("kind") || "",
          flag: url.searchParams.get("flag") || ""
        }
      : null,
    count: selected.length,
    signals: selected,
    disclaimer:
      "Public read-only prediction-market analytics. Not financial advice. No trading, custody, or execution."
  };

  if (pro) {
    body.key = {
      tier: auth.payload.t,
      chain: auth.payload.chain || null,
      issuedAt: auth.payload.iat ? new Date(auth.payload.iat * 1000).toISOString() : null,
      expiresAt: new Date(auth.payload.exp * 1000).toISOString()
    };
  } else {
    body.upgrade = {
      message: "Free tier shows the top 8 headline signals with wallets masked.",
      plans: PLANS,
      activate: "POST /api/activate with { chain, txHash }",
      proEndpoint: "GET /api/pro/signals"
    };
  }

  return jsonResponse(body, 200, {
    "cache-control": pro ? "no-store" : "public, max-age=10"
  });
}

/* ------------------------------------------------------------------ */
/* MCP (JSON-RPC 2.0, streamable HTTP)                                 */
/* ------------------------------------------------------------------ */

const MCP_TOOLS = [
  {
    name: "get_sharp_signals",
    description:
      "Free preview of the Sharp prediction-market feed: top 8 sharp-move and whale-cluster signals. Wallet addresses are masked.",
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 8,
          description: "Number of headline signals to return (max 8)."
        }
      },
      additionalProperties: false
    }
  },
  {
    name: "get_pro_signals",
    description:
      "Full Sharp Pro feed: up to 50 signals, full wallet addresses, cluster breakdowns, and minUsd/minScore/query filters. Requires a Sharp Pro key.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 50 },
        minUsd: { type: "number", minimum: 0 },
        minScore: { type: "number", minimum: 0, maximum: 100 },
        query: { type: "string" },
        kind: { type: "string", enum: ["trade", "cluster"] },
        flag: {
          type: "string",
          enum: [
            "CONVICTION_WHALE",
            "LIQUIDITY_SHOCK",
            "WALLET_CLUSTER",
            "LONGSHOT_SNIPE",
            "NEAR_EXPIRY_SWEEP",
            "WHALE_TRADE"
          ]
        },
        apiKey: {
          type: "string",
          description:
            "Sharp Pro key. You can also send it as Authorization: Bearer sharp_..."
        }
      },
      additionalProperties: false
    }
  }
];

function mcpOk(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function mcpErr(id, code, message, data) {
  const error = { code, message };
  if (data !== undefined) error.data = data;
  return { jsonrpc: "2.0", id, error };
}

function mcpToolResult(payload, isError = false) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
    isError
  };
}

async function mcpHandle(message, request, env) {
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    return mcpErr(null, -32600, "Invalid Request");
  }
  const { id = null, method, params = {} } = message;

  if (method === "notifications/initialized") return null;
  if (method === "initialize") {
    return mcpOk(id, {
      protocolVersion: "2025-03-26",
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: SERVICE, version: VERSION },
      instructions:
        "Sharp exposes prediction-market sharp-move and whale-cluster intelligence. Use get_sharp_signals for a free preview, or get_pro_signals with a Sharp Pro key for full wallets and filters."
    });
  }
  if (method === "ping") return mcpOk(id, {});
  if (method === "tools/list") return mcpOk(id, { tools: MCP_TOOLS });

  if (method === "tools/call") {
    const name = params?.name;
    const args = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};
    if (name !== "get_sharp_signals" && name !== "get_pro_signals") {
      return mcpErr(id, -32602, `Unknown tool: ${String(name)}`);
    }

    let snapshot;
    try {
      snapshot = await getSnapshot(env);
    } catch {
      return mcpErr(id, -32603, "Polymarket public data is temporarily unavailable.");
    }

    if (name === "get_sharp_signals") {
      const limit = intParam(args.limit, 8, 1, 8);
      const signals = snapshot.signals
        .slice(0, limit)
        .map((signal) => publicSignal(signal, { pro: false }));
      return mcpOk(
        id,
        mcpToolResult({
          tier: "free",
          count: signals.length,
          stats: snapshot.stats,
          signals
        })
      );
    }

    const header = request.headers.get("authorization") || "";
    const headerKey = header.match(/^Bearer\s+(sharp_[A-Za-z0-9_\-.]+)$/i)?.[1];
    const token = headerKey || String(args.apiKey || "");
    if (!token) {
      return mcpErr(
        id,
        -32001,
        "A Sharp Pro key is required. Send Authorization: Bearer sharp_... or pass arguments.apiKey."
      );
    }
    if (!env.SIGNING_SECRET) {
      return mcpErr(id, -32603, "Pro auth is not configured on this deployment.");
    }
    const verified = await verifyKey(token, env.SIGNING_SECRET);
    if (!verified.ok) {
      return mcpErr(
        id,
        -32002,
        verified.reason === "expired"
          ? "This Sharp key has expired."
          : "This Sharp key is invalid or tampered."
      );
    }

    const paramsForFilter = new URLSearchParams();
    for (const key of ["minUsd", "minScore", "query", "kind", "flag"]) {
      if (args[key] !== undefined && args[key] !== null && args[key] !== "") {
        paramsForFilter.set(key, String(args[key]));
      }
    }
    const limit = intParam(args.limit, 50, 1, 50);
    const signals = filterSignals(snapshot.signals, paramsForFilter)
      .slice(0, limit)
      .map((signal) => publicSignal(signal, { pro: true }));
    return mcpOk(
      id,
      mcpToolResult({
        tier: verified.payload.t,
        count: signals.length,
        stats: snapshot.stats,
        key: {
          tier: verified.payload.t,
          expiresAt: new Date(verified.payload.exp * 1000).toISOString()
        },
        signals
      })
    );
  }

  return mcpErr(id, -32601, `Method not found: ${String(method)}`);
}

async function handleMcp(request, env) {
  let body;
  try {
    body = await readJson(request);
  } catch {
    return jsonResponse(mcpErr(null, -32700, "Parse error"), 400);
  }
  if (Array.isArray(body)) {
    const results = await Promise.all(body.map((message) => mcpHandle(message, request, env)));
    const cleaned = results.filter((result) => result !== null);
    if (!cleaned.length) return new Response(null, { status: 202, headers: CORS });
    return jsonResponse(cleaned);
  }
  const result = await mcpHandle(body, request, env);
  if (result === null) return new Response(null, { status: 202, headers: CORS });
  return jsonResponse(result);
}

/* ------------------------------------------------------------------ */
/* Discovery documents                                                 */
/* ------------------------------------------------------------------ */

const OPENAPI = {
  openapi: "3.1.0",
  info: {
    title: "Sharp API",
    version: VERSION,
    description:
      "Prediction-market sharp-move and whale-cluster intelligence from 100% public, read-only Polymarket data. Free headline tier; self-verifying on-chain USDC Pro passes."
  },
  servers: [{ url: BASE_URL }],
  paths: {
    "/api/health": {
      get: {
        summary: "Service health",
        responses: { "200": { description: "Service is up" } }
      }
    },
    "/api/signals": {
      get: {
        summary: "Free headline signals",
        description: "Top 8 signals. Wallet addresses are masked and cluster breakdowns are hidden.",
        parameters: [
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 8 } }
        ],
        responses: { "200": { description: "Signal envelope" } }
      }
    },
    "/api/pro/signals": {
      get: {
        summary: "Pro signals",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50 } },
          { name: "minUsd", in: "query", schema: { type: "number", minimum: 0 } },
          { name: "minScore", in: "query", schema: { type: "number", minimum: 0, maximum: 100 } },
          { name: "query", in: "query", schema: { type: "string" } },
          { name: "kind", in: "query", schema: { type: "string", enum: ["trade", "cluster"] } },
          {
            name: "flag",
            in: "query",
            schema: {
              type: "string",
              enum: [
                "CONVICTION_WHALE",
                "LIQUIDITY_SHOCK",
                "WALLET_CLUSTER",
                "LONGSHOT_SNIPE",
                "NEAR_EXPIRY_SWEEP",
                "WHALE_TRADE"
              ]
            }
          },
          { name: "format", in: "query", schema: { type: "string", enum: ["json", "csv"] } }
        ],
        responses: {
          "200": { description: "Full signals" },
          "401": { description: "Missing, expired, or invalid key" }
        }
      }
    },
    "/api/activate": {
      post: {
        summary: "Verify an on-chain USDC payment and issue a Pro key",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["chain", "txHash"],
                properties: {
                  chain: { type: "string", enum: ["base", "solana"] },
                  txHash: { type: "string" }
                }
              }
            }
          }
        },
        responses: {
          "200": { description: "Signed Pro key" },
          "402": { description: "Insufficient USDC amount" },
          "422": { description: "Wrong recipient, failed, or stale transaction" }
        }
      }
    },
    "/mcp": {
      post: {
        summary: "MCP streamable HTTP endpoint",
        description:
          "JSON-RPC 2.0 MCP server. Tools: get_sharp_signals (free), get_pro_signals (Pro key).",
        responses: { "200": { description: "JSON-RPC response" } }
      }
    }
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "sharp_<payload>.<signature>"
      }
    },
    schemas: {
      Signal: {
        type: "object",
        properties: {
          id: { type: "string" },
          kind: { type: "string", enum: ["trade", "cluster"] },
          sharpScore: { type: "number", minimum: 0, maximum: 100 },
          flags: { type: "array", items: { type: "string" } },
          question: { type: "string" },
          outcome: { type: "string" },
          side: { type: "string", enum: ["BUY", "SELL"] },
          price: { type: "number" },
          notionalUsd: { type: "number" },
          liquidityUsd: { type: ["number", "null"] },
          liquidityRatio: { type: ["number", "null"] },
          walletCount: { type: "integer" },
          wallets: { type: "array", items: { type: "object" } },
          tx: { type: ["string", "null"] }
        }
      },
      Error: {
        type: "object",
        properties: {
          ok: { type: "boolean", const: false },
          error: {
            type: "object",
            properties: {
              code: { type: "string" },
              message: { type: "string" }
            }
          }
        }
      }
    }
  }
};

const LLMS_TXT = [
  "# Sharp",
  "",
  "> Prediction-market sharp-move and whale-cluster intelligence from 100% public, read-only Polymarket data.",
  "",
  "Sharp scans recent Polymarket trades, joins them to live market liquidity, and ranks whale trades,",
  "multi-wallet convergence clusters, liquidity shocks, longshot snipes, and near-expiry sweeps with a",
  "deterministic 0–100 sharpScore.",
  "",
  "## Endpoints",
  "",
  `- GET ${BASE_URL}/api/health — service status`,
  `- GET ${BASE_URL}/api/signals — free top-8 headline feed (wallets masked)`,
  `- GET ${BASE_URL}/api/pro/signals — Pro feed, up to 50 signals, full wallets, filters, CSV`,
  `- POST ${BASE_URL}/api/activate — verify a Base or Solana USDC transfer and return a signed key`,
  `- POST ${BASE_URL}/mcp — MCP JSON-RPC server (get_sharp_signals, get_pro_signals)`,
  `- GET ${BASE_URL}/openapi.json — OpenAPI 3.1`,
  "",
  "## Pricing (no KYC, no account, no Stripe)",
  "",
  "- 5 USDC → 7-day pass",
  "- 15 USDC → 30-day Pro",
  "",
  "Base USDC:",
  `  token ${USDC_BASE}`,
  `  payTo ${PAY_BASE}`,
  "",
  "Solana USDC:",
  `  mint ${USDC_SOL}`,
  `  payTo ${PAY_SOL}`,
  "",
  "Activate:",
  "```bash",
  `curl -sS -X POST ${BASE_URL}/api/activate \\`,
  '  -H "content-type: application/json" \\',
  '  -d \'{"chain":"base","txHash":"0x..."}\'',
  "```",
  "",
  "Then call:",
  "```bash",
  `curl -sS ${BASE_URL}/api/pro/signals \\`,
  '  -H "Authorization: Bearer sharp_..."',
  "```",
  "",
  "## Notes",
  "",
  "- Public read-only analytics only. No trading, custody, execution, or financial advice.",
  "- Keys are stateless HMAC-SHA256 tokens; no database is required.",
  "- Optional KV binding adds transaction replay protection.",
  ""
].join("\n");

const ROBOTS_TXT = [
  "User-agent: *",
  "Allow: /",
  `Sitemap: ${BASE_URL}/sitemap.xml`,
  ""
].join("\n");

const SITEMAP_XML = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  "  <url>",
  `    <loc>${BASE_URL}/</loc>`,
  "    <changefreq>hourly</changefreq>",
  "    <priority>1.0</priority>",
  "  </url>",
  "</urlset>",
  ""
].join("\n");

const SERVER_JSON = {
  $schema: "https://static.modelcontextprotocol.io/schemas/2025-07-09/server.schema.json",
  name: "io.github.adityawirawan002/sharp",
  description:
    "Prediction-market sharp-move and whale-cluster intelligence API and MCP server. Public Polymarket data, free headline tier, on-chain USDC Pro passes.",
  version: VERSION,
  websiteUrl: BASE_URL,
  remotes: [{ type: "streamable-http", url: `${BASE_URL}/mcp` }]
};

const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
<rect width="64" height="64" rx="14" fill="#c8ff4d"/>
<path d="M40 20c-3-3-7-4-11-3-5 1-8 4-8 8 0 5 4 7 10 8 5 1 7 2 7 4 0 2-2 4-6 4-4 0-7-2-9-5l-5 4c3 5 8 7 14 7 7 0 12-4 12-10 0-5-4-8-11-9-4-1-6-2-6-4 0-2 2-3 5-3 3 0 5 1 7 4z" fill="#08090a"/>
</svg>`;

/* ------------------------------------------------------------------ */
/* Router                                                              */
/* ------------------------------------------------------------------ */

const PAGE_HTML = "__PAGE_HTML__";

export async function fetch(request, env = {}, ctx = {}) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }

  try {
    if (path === "/" || path === "/index.html") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for the dashboard.");
      }
      return new Response(PAGE_HTML, { status: 200, headers: HTML_HEADERS });
    }

    if (path === "/api" || path === "/api/") {
      return jsonResponse({
        ok: true,
        service: SERVICE,
        version: VERSION,
        endpoints: {
          health: "/api/health",
          freeSignals: "/api/signals",
          proSignals: "/api/pro/signals",
          activate: "POST /api/activate",
          mcp: "POST /mcp",
          openapi: "/openapi.json",
          llms: "/llms.txt"
        }
      });
    }

    if (path === "/api/health" || path === "/health") {
      return jsonResponse({
        ok: true,
        service: SERVICE,
        version: VERSION,
        now: new Date().toISOString(),
        signingSecret: Boolean(env.SIGNING_SECRET),
        replayProtection: Boolean(env.SHARP_KV),
        snapshotTtlSeconds: Number(env.SNAPSHOT_TTL_SECONDS || 25),
        upstreams: {
          trades: TRADES_URL,
          markets: GAMMA_URL,
          baseRpc: BASE_RPCS[0],
          solanaRpc: SOL_RPCS[0]
        },
        pricing: PLANS,
        disclosure:
          "Public read-only Polymarket analytics. Not financial advice. No trading or custody."
      });
    }

    if (path === "/api/signals") {
      if (request.method !== "GET") {
        return errorResponse(405, "method_not_allowed", "Use GET for signals.");
      }
      return handleSignals(request, env, { pro: false });
    }

    if (path === "/api/pro/signals") {
      if (request.method !== "GET") {
        return errorResponse(405, "method_not_allowed", "Use GET for signals.");
      }
      return handleSignals(request, env, { pro: true });
    }

    if (path === "/api/activate") {
      if (request.method !== "POST") {
        return errorResponse(405, "method_not_allowed", "Use POST to activate a pass.");
      }
      return handleActivate(request, env);
    }

    if (path === "/mcp") {
      if (request.method !== "POST") {
        return errorResponse(405, "method_not_allowed", "Use POST for MCP JSON-RPC.");
      }
      return handleMcp(request, env);
    }

    if (path === "/openapi.json") {
      return jsonResponse(OPENAPI, 200, { "cache-control": "public, max-age=300" });
    }
    if (path === "/llms.txt") {
      return textResponse(LLMS_TXT, "text/plain");
    }
    if (path === "/robots.txt") {
      return textResponse(ROBOTS_TXT, "text/plain");
    }
    if (path === "/sitemap.xml") {
      return textResponse(SITEMAP_XML, "application/xml");
    }
    if (path === "/server.json") {
      return jsonResponse(SERVER_JSON, 200, { "cache-control": "public, max-age=300" });
    }
    if (path === "/favicon.svg") {
      return new Response(FAVICON_SVG, {
        status: 200,
        headers: {
          "content-type": "image/svg+xml",
          "cache-control": "public, max-age=86400"
        }
      });
    }

    return errorResponse(404, "not_found", `No route for ${path}.`);
  } catch (error) {
    if (error?.status && error?.code) {
      return errorResponse(error.status, error.code, error.message);
    }
    console.error("sharp_unhandled", error?.stack || error?.message || String(error));
    return errorResponse(500, "internal_error", "Unexpected error. Try again.");
  }
}

export const exportsFetch = true;

export default { fetch };
