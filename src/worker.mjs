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

const VERSION = "2.4.0";
const SERVICE = "sharp";
const BASE_URL = "https://sharp.monis.dpdns.org";
const USER_AGENT = `Sharp/2.4 (+${BASE_URL})`;

const TRADES_URL = "https://data-api.polymarket.com/v2/trades";
const LEADERBOARD_URL = "https://data-api.polymarket.com/v2/leaderboard";
const POSITIONS_URL = "https://data-api.polymarket.com/v2/positions";
const GAMMA_URL = "https://gamma-api.polymarket.com/markets";
const UMA_DISPUTED_URL =
  "https://gamma-api.polymarket.com/markets?limit=50&closed=false&uma_resolution_status=disputed&order=volume24hr&ascending=false";
const UMA_PROPOSED_URL =
  "https://gamma-api.polymarket.com/markets?limit=50&closed=false&uma_resolution_status=proposed&order=volume24hr&ascending=false";
const UMA_CACHE_SECONDS = 30;
const FUNDING_PERPS_URL = "https://funding.monis.dpdns.org/api/polymarket-perps";
const POLY_PERPS_INSTRUMENTS_URL = "https://api.perpetuals.polymarket.com/v1/info/instruments";
const POLY_PERPS_TICKERS_URL = "https://api.perpetuals.polymarket.com/v1/info/tickers";
const PERPS_CACHE_TTL_MS = 60_000;
const FUNDING_PERPS_PAGE_URL = "https://funding.monis.dpdns.org/polymarket-perps-funding";
const LEADERBOARD_CACHE_TTL_MS = 120_000;
const LEADERBOARD_KV_TTL_SECONDS = 6 * 60 * 60;
const WALLET_MIRROR_CACHE_TTL_MS = 120_000;
const WALLET_MIRROR_KV_TTL_SECONDS = 24 * 60 * 60;
const WALLET_MIRROR_KV_FRESH_MS = 120_000;
const WALLET_MIRROR_PREWARM_FRESH_MS = 30 * 60 * 1000;
const WALLET_MIRROR_PREWARM_LIMIT = 5;
const WALLET_MIRROR_RETRY_DELAY_MS = 350;
const WALLET_MIRROR_DEGRADED_WARNING = "Polymarket Data API temporarily rate-limited; retry shortly";
const SNAPSHOT_CACHE_KEY = "snapshot:signals:v1";
const SNAPSHOT_STALE_MAX_MS = 6 * 60 * 60 * 1000;
const SNAPSHOT_KV_TTL_SECONDS = 6 * 60 * 60;
const SNAPSHOT_KV_WRITE_MIN_MS = 60_000;
const SNAPSHOT_BUDGET_MS = 22_000;
const SNAPSHOT_RETRY_DELAY_MS = 250;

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
  "https://api.mainnet-beta.solana.com",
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
const CHECKOUT_TTL_SECONDS = 1800; // 30 minutes
const BASE_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const BASE_TX_RE = /^0x[0-9a-fA-F]{64}$/;
const SOLANA_TX_RE = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;

export const X402_FACILITATOR_URL = "https://facilitator.payai.network";
export const X402_FALLBACK_FEE_PAYER = "CjNFTjvBhbJJd2B5ePPMHRLx1ELZpa8dwQgGL727eKww";
export const X402_BASE_NETWORK_V2 = "eip155:8453";
export const X402_BASE_NETWORK_V1 = "base";
export const X402_SOL_NETWORK_V2 = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
export const X402_SOL_NETWORK_V1 = "solana";
export const X402_BASE_ASSET_EXTRA = Object.freeze({ name: "USD Coin", version: "2" });
export const X402_MAX_TIMEOUT_SECONDS = 120;
export const X402_FEE_PAYER_TTL_MS = 5 * 60 * 1000;
export const X402_WHALES_PRICE_ATOMIC = "10000";
export const X402_WHALES_PRICE_USDC = 0.01;
const X402_WHALES_PATH = "/api/x402/whales";
const X402_REPLAY_PREFIX = "x402:tx:";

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
  "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
  "access-control-allow-headers":
    "content-type,authorization,mcp-protocol-version,PAYMENT-SIGNATURE,X-PAYMENT",
  "access-control-expose-headers": "PAYMENT-REQUIRED,PAYMENT-RESPONSE,X-PAYMENT-RESPONSE",
  "access-control-max-age": "86400"
};

const HTML_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "public, max-age=60",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
  "content-security-policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com; img-src 'self' data:; connect-src 'self' https://clob.polymarket.com https://gamma-api.polymarket.com https://data-api.polymarket.com https://cloudflareinsights.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
};

const TMA_HTML_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "public, max-age=60",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "content-security-policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' https://telegram.org https://static.cloudflareinsights.com; img-src 'self' data:; connect-src 'self' https://clob.polymarket.com https://gamma-api.polymarket.com https://data-api.polymarket.com https://cloudflareinsights.com; base-uri 'none'; form-action 'self'; frame-ancestors 'self' https://web.telegram.org https://*.telegram.org"
};

const OG_SVG_HEADERS = {
  "content-type": "image/svg+xml; charset=utf-8",
  "cache-control": "public, max-age=120",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'",
  "access-control-allow-origin": "*"
};

const FEED_RSS_HEADERS = {
  "content-type": "application/rss+xml; charset=utf-8",
  "cache-control": "public, max-age=120, s-maxage=120",
  "x-content-type-options": "nosniff",
  ...CORS
};

const FEED_JSON_HEADERS = {
  "content-type": "application/feed+json; charset=utf-8",
  "cache-control": "public, max-age=120, s-maxage=120",
  "x-content-type-options": "nosniff",
  ...CORS
};

const POLY_CLOB_URL = "https://clob.polymarket.com";
const POLY_ZERO_BYTES32 =
  "0x0000000000000000000000000000000000000000000000000000000000000000";
const POLY_BYTES32_RE = /^0x[0-9a-fA-F]{64}$/;
const POLY_EXCHANGES = Object.freeze({
  v2: Object.freeze({
    version: "3",
    verifyingContract: "0xe3333700cA9d93003F00f0F71f8515005F6c00Aa"
  }),
  ctf: Object.freeze({
    version: "2",
    verifyingContract: "0xE111180000d2663C0091e4f400237545B87B996B"
  }),
  ctfNegRisk: Object.freeze({
    version: "2",
    verifyingContract: "0xe2222d279d744050d28e00520010520000310F59"
  })
});
const BUILDER_SIGN_ALLOWED_PREFIXES = [
  "/submit",
  "/execute",
  "/order",
  "/orders",
  "/builder",
  "/relay",
  "/deploy",
  "/approve",
  "/nonce",
  "/transaction"
];
const BUILDER_SIGN_RATE_LIMIT = 60;
const BUILDER_SIGN_WINDOW_SECONDS = 60;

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

function numOrNull(value) {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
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

function formatExactUsdc(micros) {
  const n = BigInt(micros);
  const sign = n < 0n ? "-" : "";
  const abs = n < 0n ? -n : n;
  const whole = abs / 1_000_000n;
  const frac = (abs % 1_000_000n).toString().padStart(6, "0");
  return `${sign}${whole}.${frac}`;
}

function randomHex(byteLen) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomMicroSuffix() {
  const buf = new Uint32Array(1);
  const range = 9999;
  const maxUnbiased = Math.floor(0x100000000 / range) * range;
  let v;
  do {
    crypto.getRandomValues(buf);
    v = buf[0];
  } while (v >= maxUnbiased);
  return (v % range) + 1;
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

async function hmacVerify(secret, message, signatureBytes) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  return await crypto.subtle.verify(
    "HMAC",
    key,
    signatureBytes,
    new TextEncoder().encode(message)
  );
}

function getCheckoutSecret(env) {
  return String(env?.PRO_HMAC_SECRET || env?.SIGNING_SECRET || "").trim();
}

function getSigningSecret(env) {
  return String(env?.SIGNING_SECRET || env?.PRO_HMAC_SECRET || "").trim();
}

async function sha256Hex(message) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(message)));
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/* ------------------------------------------------------------------ */
/* Storage abstraction (SHARP_KV with in-memory Map fallback)          */
/* ------------------------------------------------------------------ */

const memoryStore = new Map();

export function __resetMemoryStore() {
  memoryStore.clear();
}

function isKvBound(env) {
  const kv = env?.SHARP_KV;
  return Boolean(kv && typeof kv.get === "function" && typeof kv.put === "function");
}

function storageMode(env) {
  return isKvBound(env) ? "kv" : "memory";
}

function memGet(key) {
  const entry = memoryStore.get(key);
  if (!entry) return null;
  if (entry.exp !== null && Date.now() >= entry.exp) {
    memoryStore.delete(key);
    return null;
  }
  return entry.value;
}

function memPut(key, value, expirationTtl) {
  const exp =
    Number.isFinite(expirationTtl) && expirationTtl > 0
      ? Date.now() + expirationTtl * 1000
      : null;
  memoryStore.set(key, { value: String(value), exp });
}

async function kvGet(env, key) {
  if (isKvBound(env)) {
    return await env.SHARP_KV.get(key);
  }
  return memGet(key);
}

async function kvPut(env, key, value, options = {}) {
  const serialized = typeof value === "string" ? value : JSON.stringify(value);
  const ttl = Number.isFinite(options.expirationTtl) && options.expirationTtl > 0
    ? Math.max(60, Math.floor(options.expirationTtl))
    : undefined;
  if (isKvBound(env)) {
    await env.SHARP_KV.put(key, serialized, ttl ? { expirationTtl: ttl } : undefined);
    return;
  }
  memPut(key, serialized, ttl);
}

async function kvDelete(env, key) {
  if (isKvBound(env)) {
    if (typeof env.SHARP_KV.delete === "function") {
      await env.SHARP_KV.delete(key);
    }
    return;
  }
  memoryStore.delete(key);
}

async function kvListKeys(env, prefix) {
  if (isKvBound(env)) {
    if (typeof env.SHARP_KV.list !== "function") return [];
    const names = [];
    let cursor;
    for (let page = 0; page < 20; page += 1) {
      const res = await env.SHARP_KV.list(cursor ? { prefix, cursor } : { prefix });
      const keys = Array.isArray(res?.keys) ? res.keys : [];
      for (const item of keys) {
        if (item?.name) names.push(item.name);
      }
      if (res?.list_complete || !res?.cursor) break;
      cursor = res.cursor;
    }
    return names;
  }
  const nowMs = Date.now();
  const names = [];
  for (const [k, entry] of memoryStore.entries()) {
    if (entry.exp !== null && nowMs >= entry.exp) {
      memoryStore.delete(k);
      continue;
    }
    if (k.startsWith(prefix)) names.push(k);
  }
  return names;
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
    fetchImpl = globalThis.fetch,
    method = "GET",
    body,
    headers = {},
    timeout = 9000,
    retries = 0,
    retryDelayMs = SNAPSHOT_RETRY_DELAY_MS,
    backoffMs = null,
    deadline = null
  } = options;
  for (let attempt = 0; ; attempt += 1) {
    let attemptTimeout = timeout;
    if (deadline !== null) {
      const remaining = deadline - Date.now();
      if (remaining <= 250) {
        const error = new Error("upstream deadline exceeded");
        error.status = 504;
        error.transient = true;
        throw error;
      }
      attemptTimeout = Math.min(timeout, remaining);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), attemptTimeout);
    try {
      const response = await fetchImpl(url, {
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
        const error = new Error(
          `upstream ${response.status}${detail ? `: ${detail}` : ""}`
        );
        error.status = response.status;
        error.transient = response.status === 429 || response.status >= 500;
        throw error;
      }
      return await response.json();
    } catch (error) {
      const retryable =
        error?.transient === true ||
        error?.name === "AbortError" ||
        error?.name === "TypeError" ||
        (error?.status === undefined && !(error instanceof SyntaxError));
      const budgetLeft = deadline === null ? Infinity : deadline - Date.now();
      if (attempt >= retries || !retryable || budgetLeft <= 500) throw error;
      const waitMs =
        Number.isFinite(backoffMs) && backoffMs >= 0
          ? backoffMs
          : Math.min(retryDelayMs, 100) + Math.floor(Math.random() * Math.max(1, retryDelayMs));
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    } finally {
      clearTimeout(timer);
    }
  }
}

async function rpcRaw(url, method, params, fetchImpl = globalThis.fetch) {
  return fetchJson(url, {
    fetchImpl,
    method: "POST",
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    headers: { "content-type": "application/json" },
    timeout: 8000
  });
}

async function rpcFirst(urls, method, params, fetchImpl = globalThis.fetch) {
  let lastError = null;
  let sawNull = false;
  for (const url of urls) {
    try {
      const body = await rpcRaw(url, method, params, fetchImpl);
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

export async function signCheckoutToken(payload, secret) {
  if (!secret) throw new Error("PRO_HMAC_SECRET or SIGNING_SECRET is required");
  const payloadB64 = b64urlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await hmacSha256(secret, payloadB64);
  return `${payloadB64}.${b64urlEncode(signature)}`;
}

export async function verifyCheckoutToken(token, secret, now = nowSec()) {
  if (!token || typeof token !== "string") {
    return {
      ok: false,
      status: 403,
      code: "invalid_checkout_token",
      message: "Invalid checkout token."
    };
  }
  if (!secret) {
    return {
      ok: false,
      status: 503,
      code: "signing_secret_missing",
      message: "Checkout verification is not configured."
    };
  }
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return {
      ok: false,
      status: 403,
      code: "invalid_checkout_token",
      message: "Malformed checkout token."
    };
  }
  const [payloadB64, sigB64] = parts;
  let signature;
  try {
    signature = b64urlDecode(sigB64);
  } catch {
    return {
      ok: false,
      status: 403,
      code: "invalid_checkout_token",
      message: "Malformed checkout token signature."
    };
  }
  const validSig = await hmacVerify(secret, payloadB64, signature);
  if (!validSig) {
    return {
      ok: false,
      status: 403,
      code: "invalid_checkout_token",
      message: "Checkout token signature is invalid."
    };
  }
  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(b64urlDecode(payloadB64)));
  } catch {
    return {
      ok: false,
      status: 403,
      code: "invalid_checkout_token",
      message: "Malformed checkout token payload."
    };
  }
  if (!payload || typeof payload !== "object" || payload.v !== 1) {
    return {
      ok: false,
      status: 403,
      code: "invalid_checkout_token",
      message: "Unsupported checkout token version."
    };
  }
  const planObj = PLANS.find((p) => p.id === payload.plan);
  if (
    typeof payload.id !== "string" ||
    !payload.id.startsWith("pi_") ||
    !["base", "solana"].includes(payload.chain) ||
    !planObj ||
    !Number.isSafeInteger(payload.exactAmountMicros) ||
    !Number.isFinite(payload.iat) ||
    !Number.isFinite(payload.exp) ||
    payload.exp <= payload.iat
  ) {
    return {
      ok: false,
      status: 403,
      code: "invalid_checkout_token",
      message: "Invalid checkout token fields."
    };
  }
  const baseMicros = Number(planObj.raw);
  if (payload.exactAmountMicros < baseMicros + 1 || payload.exactAmountMicros > baseMicros + 9999) {
    return {
      ok: false,
      status: 403,
      code: "invalid_checkout_token",
      message: "Checkout amount is out of range."
    };
  }
  if (payload.payerAddress !== null && payload.payerAddress !== undefined) {
    if (typeof payload.payerAddress !== "string") {
      return {
        ok: false,
        status: 403,
        code: "invalid_checkout_token",
        message: "Invalid checkout payerAddress."
      };
    }
    const validPayer =
      payload.chain === "base"
        ? BASE_ADDRESS_RE.test(payload.payerAddress) &&
          payload.payerAddress === payload.payerAddress.toLowerCase()
        : SOLANA_ADDRESS_RE.test(payload.payerAddress);
    if (!validPayer) {
      return {
        ok: false,
        status: 403,
        code: "invalid_checkout_token",
        message: "Invalid checkout payerAddress format."
      };
    }
  }
  if (now > payload.exp) {
    return {
      ok: false,
      status: 410,
      code: "intent_expired",
      message: "This checkout intent has expired. Generate a fresh checkout amount before paying."
    };
  }
  return { ok: true, payload, plan: planObj };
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
  const signingSecret = getSigningSecret(env);
  if (!signingSecret) {
    return {
      ok: false,
      status: 503,
      code: "signing_secret_missing",
      message: "Pro auth is not configured on this deployment."
    };
  }
  const verified = await verifyKey(match[1], signingSecret);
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

async function fetchTrades({ pages = 3, deadline = null } = {}) {
  const out = [];
  const seen = new Set();
  let cursor = null;
  let pagesFetched = 0;
  let partial = false;

  for (let i = 0; i < pages; i += 1) {
    if (deadline !== null && deadline - Date.now() <= 250) {
      if (i === 0) throw new Error("Polymarket trades deadline exceeded");
      partial = true;
      break;
    }
    const url = new URL(TRADES_URL);
    url.searchParams.set("limit", "1000");
    if (cursor) url.searchParams.set("cursor", cursor);
    let body;
    try {
      body = await fetchJson(url.toString(), {
        retries: 1,
        retryDelayMs: SNAPSHOT_RETRY_DELAY_MS,
        deadline
      });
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
    clobTokenIds: parseList(market.clobTokenIds).map((v) => String(v || "").trim()).filter(Boolean),
    positionIds: parseList(market.positionIds).map((v) => String(v || "").trim()).filter(Boolean),
    negRisk: Boolean(market.negRisk || market.enableNegRisk),
    active: market.active !== false,
    closed: market.closed === true
  });
}

async function fetchMarkets({ pages = 1, deadline = null } = {}) {
  const map = new Map();
  for (let i = 0; i < pages; i += 1) {
    if (deadline !== null && deadline - Date.now() <= 250) {
      if (i === 0) throw new Error("Polymarket markets deadline exceeded");
      break;
    }
    const url = new URL(GAMMA_URL);
    url.searchParams.set("active", "true");
    url.searchParams.set("closed", "false");
    url.searchParams.set("limit", "100");
    url.searchParams.set("offset", String(i * 100));
    url.searchParams.set("order", "volume24hr");
    url.searchParams.set("ascending", "false");
    let body;
    try {
      body = await fetchJson(url.toString(), {
        retries: 1,
        retryDelayMs: SNAPSHOT_RETRY_DELAY_MS,
        deadline
      });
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

async function fetchMarketsByCondition(conditionIds, { deadline = null } = {}) {
  const map = new Map();
  // Gamma only honors a single `condition_ids` value; comma-separated batches
  // and repeated params are silently ignored. Fetch one id per request with
  // bounded concurrency so we stay well below the Worker subrequest limit.
  const queue = [...new Set(conditionIds.filter(Boolean))].slice(0, 24);
  const concurrency = 4;
  const worker = async () => {
    while (queue.length) {
      if (deadline !== null && deadline - Date.now() <= 500) break;
      const conditionId = queue.shift();
      const url = new URL(GAMMA_URL);
      url.searchParams.set("condition_ids", conditionId);
      try {
        const body = await fetchJson(url.toString(), {
          timeout: 4000,
          retries: 0,
          deadline
        });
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
      outcomePrices: market.outcomePrices,
      clobTokenIds: market.clobTokenIds || [],
      positionIds: market.positionIds || [],
      negRisk: Boolean(market.negRisk)
    };
  }
  return {
    question: fallback.title || "Unknown market",
    slug: fallback.slug || "",
    liquidityUsd: null,
    volume24hrUsd: null,
    endDate: null,
    outcomes: [],
    outcomePrices: [],
    clobTokenIds: [],
    positionIds: [],
    negRisk: false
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
    tokenId: trade.tokenId || null,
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
    tokenId: cluster.trades[0]?.tokenId || null,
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
  const deadline = started + SNAPSHOT_BUDGET_MS;
  const tradePages = clamp(Number(env.TRADE_PAGES || 3), 1, 6);
  const marketPages = clamp(Number(env.MARKET_PAGES || 1), 1, 3);

  const [tradesResult, marketsResult] = await Promise.allSettled([
    fetchTrades({ pages: tradePages, deadline }),
    fetchMarkets({ pages: marketPages, deadline })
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
    const extra = await fetchMarketsByCondition(missingConditions, { deadline });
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

let snapshotCache = { at: 0, data: null, promise: null, lastKvWriteAt: 0 };

export function __resetSnapshotCache() {
  snapshotCache = { at: 0, data: null, promise: null, lastKvWriteAt: 0 };
}

function staleSnapshot(data, ageMs, source) {
  const ageSeconds = Math.max(0, Math.round((Number.isFinite(ageMs) ? ageMs : 0) / 1000));
  return {
    ...data,
    stale: true,
    staleAgeSeconds: ageSeconds,
    staleSource: source
  };
}

async function readKvSnapshot(env) {
  if (!isKvBound(env)) return null;
  try {
    const raw = await kvGet(env, SNAPSHOT_CACHE_KEY);
    if (!raw) return null;
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !Array.isArray(parsed.signals) ||
      !parsed.stats ||
      typeof parsed.stats !== "object"
    ) {
      return null;
    }
    const fetchedAtMs = Date.parse(String(parsed.fetchedAt || ""));
    if (!Number.isFinite(fetchedAtMs)) return null;
    const ageMs = Date.now() - fetchedAtMs;
    if (ageMs < 0 || ageMs > SNAPSHOT_STALE_MAX_MS) return null;
    return { data: parsed, ageMs };
  } catch {
    return null;
  }
}

async function writeKvSnapshot(env, data) {
  if (!isKvBound(env)) return;
  try {
    await kvPut(env, SNAPSHOT_CACHE_KEY, data, {
      expirationTtl: SNAPSHOT_KV_TTL_SECONDS
    });
  } catch {
    /* last-good snapshot persistence is best-effort */
  }
}

async function getSnapshot(env, { allowStale = true, persist = true } = {}) {
  const ttl = Math.max(5, Number(env.SNAPSHOT_TTL_SECONDS || 25));
  const nowMs = Date.now();
  if (snapshotCache.data && nowMs - snapshotCache.at < ttl * 1000) {
    return snapshotCache.data;
  }

  if (!snapshotCache.promise) {
    snapshotCache.promise = loadSnapshot(env).then(
      (data) => {
        snapshotCache = {
          at: Date.now(),
          data,
          promise: null,
          lastKvWriteAt: snapshotCache.lastKvWriteAt
        };
        return data;
      },
      (error) => {
        snapshotCache.promise = null;
        throw error;
      }
    );
  }

  try {
    const data = await snapshotCache.promise;
    if (persist && isKvBound(env)) {
      const now = Date.now();
      if (now - snapshotCache.lastKvWriteAt >= SNAPSHOT_KV_WRITE_MIN_MS) {
        snapshotCache.lastKvWriteAt = now;
        await writeKvSnapshot(env, data);
      }
    }
    return data;
  } catch (error) {
    if (!allowStale) throw error;
    if (snapshotCache.data) {
      const ageMs = Date.now() - snapshotCache.at;
      if (ageMs <= SNAPSHOT_STALE_MAX_MS) {
        return staleSnapshot(snapshotCache.data, ageMs, "memory");
      }
    }
    const kvSnapshot = await readKvSnapshot(env);
    if (kvSnapshot) {
      return staleSnapshot(kvSnapshot.data, kvSnapshot.ageMs, "kv");
    }
    throw error;
  }
}

/* ------------------------------------------------------------------ */
/* OracleWatch — UMA Optimistic Oracle disputes & challenge windows     */
/* ------------------------------------------------------------------ */

function isoOrNow(value) {
  const ms = Date.parse(String(value || ""));
  return Number.isFinite(ms) ? new Date(ms).toISOString() : new Date().toISOString();
}

function compareDisputes(a, b) {
  return (
    b.disputeScore - a.disputeScore ||
    b.volumeUsd - a.volumeUsd ||
    String(a.id || a.slug).localeCompare(String(b.id || b.slug))
  );
}

/**
 * Normalize one Gamma market row into a deterministic OracleWatch opportunity.
 * Exported so the metric formulas can be regression-tested without networking.
 */
export function normalizeDisputeMarket(raw = {}, statusHint = "") {
  if (!raw || typeof raw !== "object") return null;
  const status = String(raw.umaResolutionStatus || statusHint || "").toLowerCase();
  if (status !== "disputed" && status !== "proposed") return null;

  const statuses = parseList(raw.umaResolutionStatuses)
    .map((value) => String(value || "").toLowerCase())
    .filter(Boolean);
  const disputeRounds =
    statuses.filter((value) => value === "disputed").length || (status === "disputed" ? 1 : 0);
  const proposalCount =
    statuses.filter((value) => value === "proposed").length || (status === "proposed" ? 1 : 0);

  const outcomes = parseList(raw.outcomes).map((value) => String(value || ""));
  const prices = parseList(raw.outcomePrices).map((value) => clamp(toNum(value), 0, 1));
  const hasPrices = prices.length > 0;
  let yesIndex = outcomes.findIndex((value) => /^yes$/i.test(value));
  let noIndex = outcomes.findIndex((value) => /^no$/i.test(value));
  if (yesIndex < 0) yesIndex = 0;
  if (noIndex < 0) noIndex = 1;
  const yesPrice = hasPrices ? clamp(toNum(prices[yesIndex] ?? prices[0]), 0, 1) : 0;
  const noPrice = hasPrices
    ? clamp(toNum(prices[noIndex] ?? prices[1] ?? (1 - yesPrice)), 0, 1)
    : 0;
  const dominantPrice = Math.max(yesPrice, noPrice);
  const minPrice = Math.min(yesPrice, noPrice);
  const maxPrice = Math.max(yesPrice, noPrice);

  const challengeSpreadPct = !hasPrices
    ? 0
    : status === "proposed"
      ? round2((1 - dominantPrice) * 100)
      : round2(minPrice * 100);

  const volume = Math.max(0, toNum(raw.volumeNum ?? raw.volume24hr));
  const liquidity = Math.max(0, toNum(raw.liquidityNum ?? raw.liquidity));
  const statusScore = status === "disputed" ? 35 : 18;
  const roundsScore = Math.min(disputeRounds, 4) * 7;
  const volumeScore = clamp(Math.log10(Math.max(volume, 1) / 1000) * 4.25, 0, 17);
  const liquidityScore = clamp(Math.log10(Math.max(liquidity, 1) / 1000) * 2, 0, 8);
  const tension =
    status === "disputed"
      ? minPrice >= 0.1 && maxPrice <= 0.9
        ? clamp(minPrice * 24, 0, 12)
        : 0
      : clamp(challengeSpreadPct * 1.2, 0, 12);
  const disputeScore = Math.round(
    clamp(statusScore + roundsScore + volumeScore + liquidityScore + tension, 0, 100)
  );

  const flags = [];
  if (status === "disputed") flags.push("ACTIVE_DISPUTE");
  if (disputeRounds >= 3) flags.push("MULTI_ROUND_DISPUTE");
  if (status === "proposed" && challengeSpreadPct >= 2) flags.push("CHALLENGE_WINDOW_SPREAD");
  if (volume >= 100000) flags.push("HIGH_VOLUME");
  if (hasPrices && dominantPrice <= 0.9) flags.push("CONTESTED_BOOK");

  const slug = String(raw.slug || "").trim();
  const id = String(raw.id || slug || "").trim();
  if (!id) return null;
  const resolutionSource =
    typeof raw.resolutionSource === "string" ? raw.resolutionSource.trim() : null;
  const umaBond = numOrNull(raw.umaBond);
  const umaReward = numOrNull(raw.umaReward);
  const conditionId = String(raw.conditionId || "").trim().toLowerCase() || null;
  const clobTokenIds = parseList(raw.clobTokenIds).map((v) => String(v || "").trim()).filter(Boolean);
  const positionIds = parseList(raw.positionIds).map((v) => String(v || "").trim()).filter(Boolean);

  return {
    id,
    slug,
    conditionId,
    question: String(raw.question || "Untitled UMA market").trim(),
    status,
    umaResolutionStatus: status,
    umaResolutionStatuses: statuses,
    disputeRounds,
    proposalCount,
    yesPrice: round4(yesPrice),
    noPrice: round4(noPrice),
    dominantPrice: round4(dominantPrice),
    challengeSpreadPct,
    disputeScore,
    flags,
    outcomes,
    clobTokenIds,
    positionIds,
    volumeUsd: round2(volume),
    liquidityUsd: round2(liquidity),
    umaBond: umaBond === null ? null : round2(umaBond),
    umaReward: umaReward === null ? null : round2(umaReward),
    endDate: raw.endDate || null,
    updatedAt: raw.updatedAt || null,
    resolutionSource,
    url: slug ? `https://polymarket.com/event/${encodeURIComponent(slug)}` : "https://polymarket.com/",
    source: "polymarket"
  };
}

/* ------------------------------------------------------------------ */
/* Polymarket Data API v2 Whale Leaderboard & Wallet Mirror            */
/* ------------------------------------------------------------------ */

const leaderboardCache = new Map();
const walletMirrorCache = new Map();

export function __resetLeaderboardCache() {
  leaderboardCache.clear();
  walletMirrorCache.clear();
}

function shortAddr(addr) {
  const s = String(addr || "").trim();
  if (s.length <= 12) return s;
  return `${s.slice(0, 6)}…${s.slice(-4)}`;
}

export function normalizeLeaderboardWhale(raw = {}, idx = 0, baseUrl = BASE_URL) {
  const address = String(raw.user_id || raw.proxyWallet || raw.proxy_wallet || raw.address || "").trim().toLowerCase();
  const rawName = String(raw.user_name || raw.userName || raw.name || "").trim();
  const cleanName =
    rawName && !rawName.toLowerCase().startsWith(address.slice(0, 14))
      ? rawName
      : shortAddr(address) || `Whale #${idx + 1}`;
  const pnlUsd = round2(toNum(raw.pnl ?? raw.cashPnl ?? 0));
  const volumeUsd = round2(toNum(raw.volume ?? raw.vol ?? 0));
  const base = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  return {
    rank: Number(raw.rank || idx + 1),
    address,
    shortAddress: shortAddr(address),
    name: cleanName,
    rawName: rawName || cleanName,
    pnlUsd,
    volumeUsd,
    xUsername: String(raw.x_username || raw.xUsername || "").trim(),
    verified: Boolean(raw.verified),
    profileImage: String(raw.profile_image || raw.profileImage || "").trim(),
    mirrorUrl: address ? `${base}/?tab=copy&wallet=${encodeURIComponent(address)}` : `${base}/?tab=copy`,
    tmaMirrorUrl: address ? `${base}/tma?tab=copy&wallet=${encodeURIComponent(address)}` : `${base}/tma?tab=copy`
  };
}

export function normalizeWalletPosition(raw = {}) {
  const tokenId = String(raw.token_id || raw.asset || raw.tokenId || "").trim();
  const oppositeTokenId = String(raw.opposite_token_id || raw.oppositeTokenId || "").trim();
  const slug = String(raw.slug || "").trim();
  const eventSlug = String(raw.event_slug || raw.eventSlug || slug).trim();
  const title = String(raw.title || raw.question || raw.market || "Polymarket Market").trim();
  const outcome = String(raw.outcome || "Yes").trim();
  const oppositeOutcome = String(
    raw.opposite_outcome || raw.oppositeOutcome || (outcome.toLowerCase() === "yes" ? "No" : "Yes")
  ).trim();
  const size = round4(toNum(raw.current_size ?? raw.size ?? raw.total_size ?? 0));
  const avgPrice = round4(toNum(raw.avg_price ?? raw.avgPrice ?? 0));
  const curPrice = round4(toNum(raw.current_price ?? raw.curPrice ?? 0));
  const currentValueUsd = round2(
    raw.current_value !== undefined && raw.current_value !== null
      ? toNum(raw.current_value)
      : raw.currentValue !== undefined && raw.currentValue !== null
        ? toNum(raw.currentValue)
        : size * curPrice
  );
  const entryCostUsd = round2(
    raw.entry_cost_usdc !== undefined && raw.entry_cost_usdc !== null
      ? toNum(raw.entry_cost_usdc)
      : raw.initialValue !== undefined && raw.initialValue !== null
        ? toNum(raw.initialValue)
        : size * avgPrice
  );
  const cashPnl = round2(
    toNum(raw.unrealized_pnl ?? raw.cashPnl ?? raw.total_pnl ?? currentValueUsd - entryCostUsd)
  );
  const totalPnl = round2(toNum(raw.total_pnl ?? raw.cashPnl ?? cashPnl));
  const percentPnl = round2(
    raw.percent_pnl !== undefined && raw.percent_pnl !== null
      ? toNum(raw.percent_pnl)
      : raw.percentPnl !== undefined && raw.percentPnl !== null
        ? toNum(raw.percentPnl)
        : entryCostUsd > 0
          ? (cashPnl / entryCostUsd) * 100
          : 0
  );
  const status = String(raw.status || (raw.redeemable ? "REDEEMABLE" : "OPEN")).toUpperCase();
  const redeemable = Boolean(raw.redeemable || status === "REDEEMABLE" || status === "REDEEMABLE_LOST");
  const suggestedPrice =
    curPrice > 0.001 && curPrice < 0.999
      ? curPrice
      : avgPrice > 0.001 && avgPrice < 0.999
        ? avgPrice
        : 0.5;
  const outcomes = oppositeTokenId ? [outcome, oppositeOutcome] : [outcome];
  const tokenIds = oppositeTokenId ? [tokenId, oppositeTokenId] : tokenId ? [tokenId] : [];
  const conditionId = String(raw.condition_id || raw.conditionId || "").trim();

  return {
    title,
    question: title,
    slug: slug || eventSlug,
    eventSlug,
    eventTitle: String(raw.event_title || raw.eventTitle || "").trim(),
    conditionId,
    tokenId,
    asset: tokenId,
    outcome,
    outcomeIndex: Number(raw.outcome_index ?? raw.outcomeIndex ?? 0),
    oppositeOutcome,
    oppositeTokenId,
    size,
    avgPrice,
    curPrice,
    currentValueUsd,
    entryCostUsd,
    cashPnl,
    totalPnl,
    percentPnl,
    status,
    redeemable,
    negativeRisk: Boolean(raw.negative_risk ?? raw.negativeRisk ?? false),
    endDate: raw.end_date || raw.endDate || null,
    polymarketUrl: eventSlug
      ? `https://polymarket.com/event/${encodeURIComponent(eventSlug)}`
      : slug
        ? `https://polymarket.com/event/${encodeURIComponent(slug)}`
        : "https://polymarket.com/",
    quickTrade: {
      tokenId,
      conditionId,
      slug: slug || eventSlug,
      outcome,
      side: "BUY",
      suggestedPrice,
      outcomes,
      tokenIds
    }
  };
}

export async function loadWhaleLeaderboard(
  env = {},
  { timePeriod = "week", limit = 15, sortBy = "PNL", fetchImpl = globalThis.fetch, useCache = true, ctx = null } = {}
) {
  const periodRaw = String(timePeriod || "week").trim().toLowerCase();
  const period = ["day", "week", "month", "all"].includes(periodRaw) ? periodRaw : "week";
  const sortRaw = String(sortBy || "PNL").trim().toUpperCase();
  const sort = ["PNL", "VOLUME"].includes(sortRaw) ? sortRaw : "PNL";
  const cap = intParam(limit, 15, 1, 25);
  const cacheKey = `${period}:${sort}`;
  const kvKey = `leaderboard:whales:${cacheKey}:v1`;
  const baseUrl = String(env.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
  const nowMs = Date.now();

  const cached = leaderboardCache.get(cacheKey);
  if (useCache && cached && nowMs - cached.at < LEADERBOARD_CACHE_TTL_MS && cached.whales.length >= cap) {
    return {
      ok: true,
      timePeriod: period,
      sortBy: sort,
      whales: cached.whales.slice(0, cap),
      updatedAt: cached.updatedAt,
      stale: false,
      degraded: false,
      source: "cache"
    };
  }

  const fetchLimit = Math.max(cap, 15);
  const url = `${LEADERBOARD_URL}?time_period=${encodeURIComponent(period)}&sort_by=${encodeURIComponent(sort)}&limit=${fetchLimit}`;
  try {
    const raw = await fetchJson(url, { fetchImpl, timeoutMs: 10000 });
    const rows = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : [];
    const whales = rows
      .map((row, idx) => normalizeLeaderboardWhale(row, idx, baseUrl))
      .filter((w) => BASE_ADDRESS_RE.test(w.address));
    const updatedAt = new Date(nowMs).toISOString();
    if (whales.length > 0) {
      leaderboardCache.set(cacheKey, { at: nowMs, whales, updatedAt });
      if (isKvBound(env)) {
        kvPut(env, kvKey, JSON.stringify({ whales, updatedAt }), {
          expirationTtl: LEADERBOARD_KV_TTL_SECONDS
        }).catch(() => {});
        if (ctx && typeof ctx.waitUntil === "function") {
          ctx.waitUntil(
            prewarmTopWhaleMirrors(whales, env, { fetchImpl }).catch(() => {})
          );
        }
      }
    }
    return {
      ok: true,
      timePeriod: period,
      sortBy: sort,
      whales: whales.slice(0, cap),
      updatedAt,
      stale: false,
      degraded: false,
      source: "polymarket_v2"
    };
  } catch (err) {
    const reason = String(err?.message || err).slice(0, 160);
    if (cached && cached.whales.length > 0) {
      return {
        ok: true,
        timePeriod: period,
        sortBy: sort,
        whales: cached.whales.slice(0, cap),
        updatedAt: cached.updatedAt,
        stale: true,
        degraded: true,
        source: "memory_fallback",
        warning: `Upstream leaderboard hiccup (${reason}); serving cached whales.`
      };
    }
    if (isKvBound(env)) {
      try {
        const kvRaw = await kvGet(env, kvKey);
        if (kvRaw) {
          const parsed = JSON.parse(kvRaw);
          if (Array.isArray(parsed?.whales) && parsed.whales.length > 0) {
            leaderboardCache.set(cacheKey, {
              at: nowMs - LEADERBOARD_CACHE_TTL_MS + 15_000,
              whales: parsed.whales,
              updatedAt: parsed.updatedAt || new Date(nowMs).toISOString()
            });
            return {
              ok: true,
              timePeriod: period,
              sortBy: sort,
              whales: parsed.whales.slice(0, cap),
              updatedAt: parsed.updatedAt || new Date(nowMs).toISOString(),
              stale: true,
              degraded: true,
              source: "kv_fallback",
              warning: `Upstream leaderboard hiccup (${reason}); serving KV fallback whales.`
            };
          }
        }
      } catch {
        /* ignore KV read errors */
      }
    }
    return {
      ok: true,
      timePeriod: period,
      sortBy: sort,
      whales: [],
      updatedAt: new Date(nowMs).toISOString(),
      stale: true,
      degraded: true,
      source: "fallback_empty",
      warning: `Polymarket leaderboard upstream temporarily unavailable (${reason}).`
    };
  }
}

async function readWalletMirrorKv(env, kvKey) {
  if (!isKvBound(env)) return null;
  try {
    const raw = await env.SHARP_KV.get(kvKey);
    if (!raw) return null;
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (parsed && Array.isArray(parsed.positions) && parsed.meta) {
      return parsed;
    }
  } catch {
    /* ignore KV read/parse errors */
  }
  return null;
}

function buildDegradedWalletMirror(normalizedAddr, sortKey, nowMs = Date.now()) {
  return {
    ok: true,
    address: normalizedAddr,
    shortAddress: shortAddr(normalizedAddr),
    name: shortAddr(normalizedAddr),
    sortBy: sortKey,
    source: "degraded_fallback",
    degraded: true,
    stale: true,
    cached: false,
    count: 0,
    positionCount: 0,
    positions: [],
    summary: {
      openPositions: 0,
      totalFetched: 0,
      redeemableFiltered: 0,
      totalValueUsd: 0,
      totalCostUsd: 0,
      totalUnrealizedPnlUsd: 0
    },
    warning: WALLET_MIRROR_DEGRADED_WARNING,
    retryAfterSec: 30,
    updatedAt: new Date(nowMs).toISOString()
  };
}

export async function prewarmTopWhaleMirrors(
  whales,
  env = {},
  {
    fetchImpl = globalThis.fetch,
    nowMs = Date.now(),
    maxFetches = WALLET_MIRROR_PREWARM_LIMIT,
    retryDelayMs = WALLET_MIRROR_RETRY_DELAY_MS
  } = {}
) {
  const stats = { checked: 0, warmed: 0, skippedFresh: 0, failed: 0 };
  if (!isKvBound(env) || !Array.isArray(whales) || whales.length === 0) return stats;
  const budget = Math.max(0, Math.min(WALLET_MIRROR_PREWARM_LIMIT, Number(maxFetches) || 0));
  const seen = new Set();
  let fetches = 0;

  for (const whale of whales) {
    const rawAddr = typeof whale === "string" ? whale : whale?.address;
    const addr = String(rawAddr || "").trim().toLowerCase();
    if (!BASE_ADDRESS_RE.test(addr) || seen.has(addr)) continue;
    seen.add(addr);
    if (seen.size > WALLET_MIRROR_PREWARM_LIMIT) break;
    stats.checked += 1;

    const kvKey = `mirror:v1:${addr}:CURRENT_VALUE:0`;
    const existing = await readWalletMirrorKv(env, kvKey);
    const savedAt = Number(existing?.savedAt || Date.parse(existing?.meta?.updatedAt || "") || 0);
    if (existing && savedAt > 0 && nowMs - savedAt < WALLET_MIRROR_PREWARM_FRESH_MS) {
      stats.skippedFresh += 1;
      continue;
    }
    if (fetches >= budget) break;
    fetches += 1;
    try {
      const res = await loadWalletMirror(addr, env, {
        limit: 25,
        sortBy: "CURRENT_VALUE",
        includeRedeemable: false,
        fetchImpl,
        useCache: false,
        forceRefresh: true,
        retryDelayMs
      });
      if (res && !res.degraded) {
        stats.warmed += 1;
      } else {
        stats.failed += 1;
        break;
      }
    } catch {
      stats.failed += 1;
      break;
    }
  }
  return stats;
}

export async function loadWalletMirror(
  rawAddress,
  env = {},
  {
    limit = 20,
    sortBy = "CURRENT_VALUE",
    includeRedeemable = false,
    fetchImpl = globalThis.fetch,
    useCache = true,
    forceRefresh = false,
    ctx = null,
    retryDelayMs = WALLET_MIRROR_RETRY_DELAY_MS
  } = {}
) {
  const address = String(rawAddress || "").trim();
  if (!BASE_ADDRESS_RE.test(address)) {
    const err = new Error("address must be a valid 0x-prefixed 40-hex-character EVM wallet address.");
    err.status = 400;
    err.code = "invalid_address";
    throw err;
  }
  const normalizedAddr = address.toLowerCase();
  const cap = intParam(limit, 20, 1, 50);
  const sortKey = String(sortBy || "CURRENT_VALUE").trim().toUpperCase();
  const apiSort = sortKey === "CASHPNL" || sortKey === "UNREALIZED_PNL"
    ? "UNREALIZED_PNL"
    : sortKey === "SIZE" || sortKey === "TOKENS"
      ? "TOKENS"
      : "CURRENT_VALUE";
  const cacheKey = `${normalizedAddr}:${apiSort}:${includeRedeemable ? 1 : 0}`;
  const kvKey = `mirror:v1:${cacheKey}`;
  const nowMs = Date.now();

  const cached = walletMirrorCache.get(cacheKey);
  if (useCache && !forceRefresh && cached && nowMs - cached.at < WALLET_MIRROR_CACHE_TTL_MS && cached.positions.length >= 0) {
    const sliced = cached.positions.slice(0, cap);
    return {
      ...cached.meta,
      count: sliced.length,
      positionCount: sliced.length,
      positions: sliced,
      cached: true,
      stale: false,
      degraded: false
    };
  }

  const kvSaved = isKvBound(env) ? await readWalletMirrorKv(env, kvKey) : null;
  if (useCache && !forceRefresh && kvSaved) {
    const savedAt = Number(kvSaved.savedAt || Date.parse(kvSaved.meta?.updatedAt || "") || 0);
    const ageMs = savedAt > 0 ? Math.max(0, nowMs - savedAt) : Infinity;
    if (ageMs < WALLET_MIRROR_KV_FRESH_MS) {
      walletMirrorCache.set(cacheKey, { at: savedAt, positions: kvSaved.positions, meta: kvSaved.meta });
      const sliced = kvSaved.positions.slice(0, cap);
      return {
        ...kvSaved.meta,
        count: sliced.length,
        positionCount: sliced.length,
        positions: sliced,
        cached: true,
        stale: false,
        degraded: false,
        source: kvSaved.meta?.source || "kv_cache"
      };
    }
    if (ctx && typeof ctx.waitUntil === "function") {
      walletMirrorCache.set(cacheKey, { at: savedAt || nowMs - WALLET_MIRROR_CACHE_TTL_MS, positions: kvSaved.positions, meta: kvSaved.meta });
      ctx.waitUntil(
        loadWalletMirror(normalizedAddr, env, {
          limit: Math.max(cap, 25),
          sortBy: sortKey,
          includeRedeemable,
          fetchImpl,
          useCache: false,
          forceRefresh: true,
          retryDelayMs
        }).catch(() => {})
      );
      const sliced = kvSaved.positions.slice(0, cap);
      return {
        ...kvSaved.meta,
        count: sliced.length,
        positionCount: sliced.length,
        positions: sliced,
        cached: true,
        stale: true,
        degraded: false,
        revalidating: true,
        source: "kv_cache"
      };
    }
  }

  const fetchLimit = Math.min(50, Math.max(cap * 2, 25));
  const url = `${POSITIONS_URL}?user=${encodeURIComponent(normalizedAddr)}&status=OPEN&sort_by=${encodeURIComponent(apiSort)}&sort_direction=DESC&limit=${fetchLimit}`;
  let rows = [];
  let source = "polymarket_v2_positions";
  let walletName = shortAddr(normalizedAddr);
  let allNormalized = [];
  let upstreamFailed = false;

  try {
    const raw = await fetchJson(url, { fetchImpl, timeout: 9000, retries: 1, backoffMs: retryDelayMs });
    rows = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : [];
    const firstNamed = rows.find((r) => r && (r.name || r.user_name));
    walletName = String(firstNamed?.name || firstNamed?.user_name || "").trim() || shortAddr(normalizedAddr);
    allNormalized = rows
      .map((row) => normalizeWalletPosition(row))
      .filter((p) => p.size > 0);
  } catch (posErr) {
    // Fallback when /v2/positions is edge-rate-limited (e.g. HTTP 429): reconstruct active positions from /v2/trades?user=... + live Gamma prices
    source = "polymarket_v2_trades_fallback";
    const tradesUrl = `${TRADES_URL}?user=${encodeURIComponent(normalizedAddr)}&limit=100`;
    let tRows = [];
    try {
      const tRaw = await fetchJson(tradesUrl, { fetchImpl, timeout: 9000, retries: 1, backoffMs: retryDelayMs });
      tRows = Array.isArray(tRaw) ? tRaw : Array.isArray(tRaw?.data) ? tRaw.data : [];
    } catch {
      upstreamFailed = true;
    }
    const firstNamed = tRows.find((r) => r && (r.name || r.user_name || r.pseudonym));
    walletName = String(firstNamed?.name || firstNamed?.user_name || firstNamed?.pseudonym || "").trim() || shortAddr(normalizedAddr);

    const byToken = new Map();
    for (const t of tRows) {
      const tok = String(t.token_id || t.asset || "").trim();
      if (!tok) continue;
      const side = String(t.side || "BUY").toUpperCase();
      const sz = toNum(t.size);
      const px = toNum(t.price);
      if (sz <= 0) continue;
      const cur = byToken.get(tok) || {
        token_id: tok,
        condition_id: String(t.condition_id || t.conditionId || ""),
        title: String(t.title || t.market || "Polymarket Market"),
        slug: String(t.slug || ""),
        event_slug: String(t.event_slug || t.eventSlug || t.slug || ""),
        outcome: String(t.outcome || "Yes"),
        outcome_index: Number(t.outcome_index ?? 0),
        buySize: 0,
        buyCost: 0,
        sellSize: 0,
        latestPrice: px,
        latestTs: Number(t.timestamp || 0)
      };
      if (side === "SELL") {
        cur.sellSize += sz;
      } else {
        cur.buySize += sz;
        cur.buyCost += sz * px;
      }
      if (Number(t.timestamp || 0) >= cur.latestTs && px > 0 && px < 1) {
        cur.latestPrice = px;
        cur.latestTs = Number(t.timestamp || 0);
      }
      byToken.set(tok, cur);
    }

    // Enrich live prices & endDates from Gamma markets by conditionId (best-effort)
    const condIds = [...new Set([...byToken.values()].map((x) => x.condition_id).filter(Boolean))].slice(0, 20);
    const marketMap = new Map();
    if (condIds.length > 0) {
      try {
        const gUrl = `${GAMMA_URL}?condition_ids=${encodeURIComponent(condIds.join(","))}&limit=30`;
        const gRows = await fetchJson(gUrl, { fetchImpl, timeout: 6000 });
        if (Array.isArray(gRows)) {
          for (const m of gRows) {
            if (m && m.conditionId) marketMap.set(String(m.conditionId).toLowerCase(), m);
          }
        }
      } catch {
        /* best-effort enrichment; fall back to latest trade price */
      }
    }

    for (const acc of byToken.values()) {
      const netSize = acc.buySize - acc.sellSize;
      if (netSize <= 0.01) continue;
      const avgPx = acc.buySize > 0 ? acc.buyCost / acc.buySize : acc.latestPrice;
      const gm = marketMap.get(acc.condition_id.toLowerCase());
      let curPx = acc.latestPrice > 0 && acc.latestPrice < 1 ? acc.latestPrice : avgPx;
      let endDate = gm?.endDate || gm?.end_date_iso || null;
      let oppositeOutcome = acc.outcome.toLowerCase() === "yes" ? "No" : "Yes";
      let oppositeTokenId = "";
      if (gm) {
        if (gm.closed === true) continue;
        const outs = parseList(gm.outcomes);
        const prices = parseList(gm.outcomePrices).map(toNum);
        const toks = parseList(gm.clobTokenIds).map(String);
        const matchIdx = toks.indexOf(acc.token_id) !== -1
          ? toks.indexOf(acc.token_id)
          : outs.findIndex((o) => String(o).toLowerCase() === acc.outcome.toLowerCase());
        if (matchIdx >= 0 && prices[matchIdx] > 0 && prices[matchIdx] < 1) {
          curPx = prices[matchIdx];
        }
        if (outs.length === 2 && matchIdx >= 0) {
          const oppIdx = matchIdx === 0 ? 1 : 0;
          oppositeOutcome = String(outs[oppIdx] || oppositeOutcome);
          oppositeTokenId = String(toks[oppIdx] || "");
        }
      }
      const entryCost = netSize * avgPx;
      const curVal = netSize * curPx;
      const uPnl = curVal - entryCost;
      allNormalized.push(
        normalizeWalletPosition({
          token_id: acc.token_id,
          opposite_token_id: oppositeTokenId,
          condition_id: acc.condition_id,
          title: acc.title,
          slug: acc.slug,
          event_slug: acc.event_slug,
          outcome: acc.outcome,
          opposite_outcome: oppositeOutcome,
          outcome_index: acc.outcome_index,
          current_size: netSize,
          avg_price: avgPx,
          current_price: curPx,
          current_value: curVal,
          entry_cost_usdc: entryCost,
          unrealized_pnl: uPnl,
          total_pnl: uPnl,
          percent_pnl: entryCost > 0 ? (uPnl / entryCost) * 100 : 0,
          status: "OPEN",
          redeemable: false,
          end_date: endDate
        })
      );
    }
    if (!allNormalized.length && posErr && !tRows.length) {
      // Even empty wallets succeed cleanly with 0 positions
    }
  }

  if (upstreamFailed) {
    if (cached) {
      const sliced = cached.positions.slice(0, cap);
      return {
        ...cached.meta,
        count: sliced.length,
        positionCount: sliced.length,
        positions: sliced,
        cached: true,
        stale: true,
        degraded: false
      };
    }
    const saved = kvSaved || (await readWalletMirrorKv(env, kvKey));
    if (saved) {
      walletMirrorCache.set(cacheKey, { at: nowMs, positions: saved.positions, meta: saved.meta });
      const sliced = saved.positions.slice(0, cap);
      return {
        ...saved.meta,
        count: sliced.length,
        positionCount: sliced.length,
        positions: sliced,
        cached: true,
        stale: true,
        degraded: false,
        source: "kv_cache"
      };
    }
    return buildDegradedWalletMirror(normalizedAddr, sortKey, nowMs);
  }

  const openOnly = allNormalized.filter((p) => p.status === "OPEN" && !p.redeemable);
  const chosen = includeRedeemable ? allNormalized : openOnly;

  if (sortKey === "CASHPNL" || sortKey === "UNREALIZED_PNL") {
    chosen.sort((a, b) => b.cashPnl - a.cashPnl);
  } else if (sortKey === "PERCENTPNL") {
    chosen.sort((a, b) => b.percentPnl - a.percentPnl);
  } else if (sortKey === "SIZE" || sortKey === "TOKENS") {
    chosen.sort((a, b) => b.size - a.size);
  } else {
    chosen.sort((a, b) => b.currentValueUsd - a.currentValueUsd || b.cashPnl - a.cashPnl);
  }

  const totalValueUsd = round2(chosen.reduce((acc, p) => acc + p.currentValueUsd, 0));
  const totalCostUsd = round2(chosen.reduce((acc, p) => acc + p.entryCostUsd, 0));
  const totalUnrealizedPnlUsd = round2(chosen.reduce((acc, p) => acc + p.cashPnl, 0));
  const updatedAt = new Date(nowMs).toISOString();

  const meta = {
    ok: true,
    address: normalizedAddr,
    shortAddress: shortAddr(normalizedAddr),
    name: walletName,
    sortBy: sortKey,
    source,
    summary: {
      openPositions: openOnly.length,
      totalFetched: allNormalized.length,
      redeemableFiltered: Math.max(0, allNormalized.length - openOnly.length),
      totalValueUsd,
      totalCostUsd,
      totalUnrealizedPnlUsd
    },
    updatedAt
  };

  if (walletMirrorCache.size > 200) walletMirrorCache.clear();
  walletMirrorCache.set(cacheKey, { at: nowMs, positions: chosen, meta });
  if (isKvBound(env)) {
    try {
      await env.SHARP_KV.put(kvKey, JSON.stringify({ meta, positions: chosen, savedAt: nowMs }), {
        expirationTtl: WALLET_MIRROR_KV_TTL_SECONDS
      });
    } catch {
      /* best-effort KV cache write */
    }
  }

  const sliced = chosen.slice(0, cap);
  return {
    ...meta,
    count: sliced.length,
    positionCount: sliced.length,
    positions: sliced,
    cached: false,
    stale: false,
    degraded: false
  };
}

async function handleWhaleLeaderboard(request, env, ctx = null) {
  const url = new URL(request.url);
  const timePeriod = url.searchParams.get("timePeriod") || url.searchParams.get("period") || "week";
  const sortBy = url.searchParams.get("sortBy") || url.searchParams.get("sort_by") || "PNL";
  const limit = intParam(url.searchParams.get("limit"), 15, 1, 25);
  const data = await loadWhaleLeaderboard(env, { timePeriod, limit, sortBy, ctx });
  return jsonResponse(
    {
      ok: true,
      version: VERSION,
      timePeriod: data.timePeriod,
      sortBy: data.sortBy,
      count: data.whales.length,
      whales: data.whales,
      updatedAt: data.updatedAt,
      stale: data.stale,
      degraded: data.degraded,
      ...(data.warning ? { warning: data.warning } : {}),
      builder: getBuilderConfig(env)
    },
    200,
    { "cache-control": data.degraded ? "no-store" : "public, max-age=60" }
  );
}

async function handleWalletMirror(request, env, ctx = null) {
  const url = new URL(request.url);
  const address = (url.searchParams.get("address") || url.searchParams.get("wallet") || "").trim();
  if (!BASE_ADDRESS_RE.test(address)) {
    return errorResponse(
      400,
      "invalid_address",
      "Provide a valid Polygon/Polymarket 0x wallet address via ?address=0x..."
    );
  }
  const limit = intParam(url.searchParams.get("limit"), 20, 1, 50);
  const sortBy = url.searchParams.get("sortBy") || url.searchParams.get("sort_by") || "CURRENT_VALUE";
  const includeRedeemable =
    url.searchParams.get("includeRedeemable") === "1" || url.searchParams.get("includeRedeemable") === "true";
  try {
    const mirror = await loadWalletMirror(address, env, { limit, sortBy, includeRedeemable, ctx });
    const positionCount = Array.isArray(mirror.positions) ? mirror.positions.length : 0;
    return jsonResponse(
      {
        ...mirror,
        positionCount,
        version: VERSION,
        builder: getBuilderConfig(env)
      },
      200,
      { "cache-control": mirror.degraded ? "no-store" : "public, max-age=20" }
    );
  } catch (err) {
    if (err?.status === 400 && err?.code) {
      return errorResponse(err.status, err.code, err.message);
    }
    const degraded = buildDegradedWalletMirror(address.toLowerCase(), String(sortBy || "CURRENT_VALUE").trim().toUpperCase());
    return jsonResponse(
      {
        ...degraded,
        version: VERSION,
        builder: getBuilderConfig(env)
      },
      200,
      { "cache-control": "no-store" }
    );
  }
}

let oracleWatchCache = { at: 0, data: null, promise: null };

export function __resetOracleWatchCache() {
  oracleWatchCache = { at: 0, data: null, promise: null };
}

export async function loadOracleWatch(
  env = {},
  { fetchImpl = globalThis.fetch, now = Date.now(), useCache = true } = {}
) {
  const ttl = Math.max(
    5,
    Number(env.ORACLEWATCH_TTL_SECONDS || env.DISPUTES_TTL_SECONDS || UMA_CACHE_SECONDS)
  );
  const nowMs = Date.now();
  if (useCache && oracleWatchCache.data && nowMs - oracleWatchCache.at < ttl * 1000) {
    return oracleWatchCache.data;
  }
  if (useCache && oracleWatchCache.promise) return oracleWatchCache.promise;

  const run = async () => {
    const started = Date.now();
    const fetchOne = async (url) => {
      const body = await fetchJson(url, { fetchImpl, timeout: 9000 });
      return Array.isArray(body) ? body : [];
    };
    const [disputedResult, proposedResult] = await Promise.allSettled([
      fetchOne(UMA_DISPUTED_URL),
      fetchOne(UMA_PROPOSED_URL)
    ]);
    const errors = [];
    if (disputedResult.status === "rejected") {
      errors.push(`disputed: ${String(disputedResult.reason?.message || disputedResult.reason).slice(0, 160)}`);
    }
    if (proposedResult.status === "rejected") {
      errors.push(`proposed: ${String(proposedResult.reason?.message || proposedResult.reason).slice(0, 160)}`);
    }
    if (disputedResult.status === "rejected" && proposedResult.status === "rejected") {
      throw new Error(`UMA dispute upstream unavailable: ${errors.join(" | ")}`);
    }

    const byId = new Map();
    const ingest = (rows, statusHint) => {
      for (const row of rows) {
        const market = normalizeDisputeMarket(row, statusHint);
        if (!market) continue;
        const existing = byId.get(market.id);
        if (!existing || (existing.status !== "disputed" && market.status === "disputed")) {
          byId.set(market.id, market);
        }
      }
    };
    if (disputedResult.status === "fulfilled") ingest(disputedResult.value, "disputed");
    if (proposedResult.status === "fulfilled") ingest(proposedResult.value, "proposed");

    const opportunities = [...byId.values()].sort(compareDisputes);
    const summary = {
      disputedCount: opportunities.filter((market) => market.status === "disputed").length,
      proposedCount: opportunities.filter((market) => market.status === "proposed").length,
      totalVolumeUsd: round2(
        opportunities.reduce((sum, market) => sum + market.volumeUsd, 0)
      ),
      highTensionCount: opportunities.filter((market) =>
        market.status === "disputed"
          ? market.flags.includes("CONTESTED_BOOK")
          : market.flags.includes("CHALLENGE_WINDOW_SPREAD")
      ).length,
      updatedAt: new Date(now).toISOString()
    };

    return {
      opportunities,
      summary,
      sources: {
        disputed: {
          ok: disputedResult.status === "fulfilled",
          count: disputedResult.status === "fulfilled" ? disputedResult.value.length : 0,
          url: UMA_DISPUTED_URL
        },
        proposed: {
          ok: proposedResult.status === "fulfilled",
          count: proposedResult.status === "fulfilled" ? proposedResult.value.length : 0,
          url: UMA_PROPOSED_URL
        }
      },
      fetchedAt: new Date(now).toISOString(),
      fetchMs: Date.now() - started,
      partial: errors.length > 0,
      errors
    };
  };

  if (!useCache) return run();
  oracleWatchCache.promise = run()
    .then((data) => {
      oracleWatchCache = { at: Date.now(), data, promise: null };
      return data;
    })
    .catch((error) => {
      oracleWatchCache.promise = null;
      throw error;
    });
  return oracleWatchCache.promise;
}

/* ------------------------------------------------------------------ */
/* Polymarket Perps (89 Markets) — Cached Loader & Filter (v2.4.0)    */
/* ------------------------------------------------------------------ */

let perpsCache = { at: 0, data: null, promise: null };

export function __resetPerpsCache() {
  perpsCache = { at: 0, data: null, promise: null };
}

export function normalizePerpsCategory(raw) {
  const val = String(raw || "all").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!val || val === "all") return "all";
  if (val === "pre_ipo" || val === "preipo") return "pre_ipo";
  if (val === "commodity" || val === "commodities" || val === "gpu" || val === "gpu_commodity") return "commodity";
  if (val === "equity" || val === "equities" || val === "stock" || val === "stocks") return "equity";
  if (val === "crypto") return "crypto";
  if (val === "index" || val === "indices") return "index";
  return val;
}

function perpsCategoryLabel(cat) {
  const c = String(cat || "").toLowerCase();
  if (c === "pre_ipo") return "Pre-IPO";
  if (c === "commodity") return "GPU & Commodity";
  if (c === "equity") return "Equities";
  if (c === "crypto") return "Crypto";
  if (c === "index") return "Indices";
  return c ? c.toUpperCase() : "Other";
}

function computePerpsStats(markets) {
  const list = Array.isArray(markets) ? markets : [];
  const categories = {};
  let totalOiUsd = 0;
  let totalLongCount = 0;
  let totalShortCount = 0;
  let topAbsApr = null;
  let topPositiveApr = null;
  let topNegativeApr = null;
  let topOi = null;
  for (const m of list) {
    const cat = String(m.category || "other").toLowerCase();
    categories[cat] = (categories[cat] || 0) + 1;
    const oi = Number(m.oiUsd || 0);
    const apr = Number(m.fundingAprPct || 0);
    totalOiUsd += Number.isFinite(oi) ? oi : 0;
    totalLongCount += Number(m.longCount || 0) || 0;
    totalShortCount += Number(m.shortCount || 0) || 0;
    if (!topAbsApr || Math.abs(apr) > Math.abs(Number(topAbsApr.fundingAprPct || 0))) {
      topAbsApr = m;
    }
    if (!topPositiveApr || apr > Number(topPositiveApr.fundingAprPct || -Infinity)) {
      topPositiveApr = m;
    }
    if (!topNegativeApr || apr < Number(topNegativeApr.fundingAprPct || Infinity)) {
      topNegativeApr = m;
    }
    if (!topOi || oi > Number(topOi.oiUsd || 0)) {
      topOi = m;
    }
  }
  return {
    totalMarkets: list.length,
    totalOiUsd: round2(totalOiUsd),
    totalLongCount,
    totalShortCount,
    categories,
    topAbsAprSymbol: topAbsApr?.symbol || null,
    topAbsAprPct: topAbsApr ? round2(Number(topAbsApr.fundingAprPct || 0)) : null,
    topPositiveAprSymbol: topPositiveApr?.symbol || null,
    topPositiveAprPct: topPositiveApr ? round2(Number(topPositiveApr.fundingAprPct || 0)) : null,
    topNegativeAprSymbol: topNegativeApr?.symbol || null,
    topNegativeAprPct: topNegativeApr ? round2(Number(topNegativeApr.fundingAprPct || 0)) : null,
    topOiSymbol: topOi?.symbol || null,
    topOiUsd: topOi ? round2(Number(topOi.oiUsd || 0)) : null
  };
}

function normalizeFundingRadarMarket(m) {
  const symbol = String(m?.symbol || m?.displaySymbol || "").trim().toUpperCase();
  const displaySymbol = String(m?.displaySymbol || symbol).trim().toUpperCase();
  const baseAsset = String(m?.baseAsset || symbol.replace(/-USD$/, "")).trim().toUpperCase();
  const category = String(m?.category || "other").trim().toLowerCase();
  const markPrice = Number(m?.markPrice ?? m?.lastPrice ?? 0) || 0;
  const indexPrice = Number(m?.indexPrice ?? markPrice) || 0;
  const lastPrice = Number(m?.lastPrice ?? markPrice) || 0;
  const openInterestBase = Number(m?.openInterestBase ?? 0) || 0;
  const oiUsd = round2(Number(m?.oiUsd ?? openInterestBase * markPrice) || 0);
  const fundingRate1h = Number(m?.fundingRate1h ?? 0) || 0;
  const fundingAprPct = round2(
    m?.fundingAprPct !== undefined && m?.fundingAprPct !== null
      ? Number(m.fundingAprPct)
      : fundingRate1h * 24 * 365 * 100
  );
  return {
    instrumentId: Number(m?.instrumentId || 0) || 0,
    symbol,
    displaySymbol,
    baseAsset,
    category,
    markPrice,
    indexPrice,
    lastPrice,
    openInterestBase,
    oiUsd,
    longCount: Math.max(0, Math.round(Number(m?.longCount || 0) || 0)),
    shortCount: Math.max(0, Math.round(Number(m?.shortCount || 0) || 0)),
    fundingRate1h,
    fundingAprPct,
    fundingInterval: String(m?.fundingInterval || "1h"),
    intervalHours: Number(m?.intervalHours || 1) || 1,
    maxLeverage: Number(m?.maxLeverage || 0) || 0,
    nextFunding: Number(m?.nextFunding || 0) || null,
    timestamp: Number(m?.timestamp || 0) || null
  };
}

function normalizeDirectPolymarketPerps(instruments, tickers) {
  const instList = Array.isArray(instruments) ? instruments : [];
  const tickerList = Array.isArray(tickers) ? tickers : [];
  const tickerById = new Map();
  const tickerBySymbol = new Map();
  for (const t of tickerList) {
    if (!t || typeof t !== "object") continue;
    if (t.instrument_id !== undefined && t.instrument_id !== null) {
      tickerById.set(Number(t.instrument_id), t);
    }
    if (t.symbol) {
      tickerBySymbol.set(String(t.symbol).toUpperCase(), t);
    }
  }
  const markets = [];
  for (const inst of instList) {
    if (!inst || typeof inst !== "object") continue;
    const id = Number(inst.instrument_id || 0);
    const symbol = String(inst.symbol || "").trim().toUpperCase();
    if (!symbol) continue;
    const t = tickerById.get(id) || tickerBySymbol.get(symbol) || {};
    const markPrice = Number(t.mark_price || t.last_price || t.mid_price || 0) || 0;
    const indexPrice = Number(t.index_price || markPrice) || 0;
    const lastPrice = Number(t.last_price || markPrice) || 0;
    const openInterestBase = Number(t.open_interest || 0) || 0;
    const oiUsd = round2(openInterestBase * markPrice);
    const fundingRate1h = Number(t.funding_rate || 0) || 0;
    const fundingAprPct = round2(fundingRate1h * 24 * 365 * 100);
    markets.push({
      instrumentId: id,
      symbol,
      displaySymbol: String(inst.display_symbol || symbol).trim().toUpperCase(),
      baseAsset: String(inst.base_asset || symbol.replace(/-USD$/, "")).trim().toUpperCase(),
      category: String(inst.category || "other").trim().toLowerCase(),
      markPrice,
      indexPrice,
      lastPrice,
      openInterestBase,
      oiUsd,
      longCount: Math.max(0, Math.round(Number(t.long_count || 0) || 0)),
      shortCount: Math.max(0, Math.round(Number(t.short_count || 0) || 0)),
      fundingRate1h,
      fundingAprPct,
      fundingInterval: String(inst.funding_interval || "1h"),
      intervalHours: 1,
      maxLeverage: Number(inst.max_leverage || 0) || 0,
      nextFunding: Number(t.next_funding || 0) || null,
      timestamp: Number(t.timestamp || 0) || null
    });
  }
  return markets;
}

export function filterAndSortPerps(data, { category = "all", sort = "apr", symbol = "", limit = 100 } = {}) {
  const normCat = normalizePerpsCategory(category);
  const normSort = String(sort || "apr").trim().toLowerCase() === "oi" ? "oi" : "apr";
  const symQuery = String(symbol || "").trim().toUpperCase();
  const cap = intParam(limit, 100, 1, 200);
  const allMarkets = Array.isArray(data?.markets) ? data.markets : [];
  let filtered = allMarkets;
  if (normCat !== "all") {
    filtered = filtered.filter((m) => String(m.category || "").toLowerCase() === normCat);
  }
  if (symQuery) {
    filtered = filtered.filter(
      (m) =>
        String(m.symbol || "").toUpperCase().includes(symQuery) ||
        String(m.displaySymbol || "").toUpperCase().includes(symQuery) ||
        String(m.baseAsset || "").toUpperCase().includes(symQuery)
    );
  }
  const sorted = [...filtered].sort((a, b) => {
    if (normSort === "oi") {
      const diff = Number(b.oiUsd || 0) - Number(a.oiUsd || 0);
      if (diff !== 0) return diff;
      return Math.abs(Number(b.fundingAprPct || 0)) - Math.abs(Number(a.fundingAprPct || 0));
    }
    const diff = Math.abs(Number(b.fundingAprPct || 0)) - Math.abs(Number(a.fundingAprPct || 0));
    if (diff !== 0) return diff;
    return Number(b.oiUsd || 0) - Number(a.oiUsd || 0);
  });
  const markets = sorted.slice(0, cap);
  return {
    ok: true,
    service: SERVICE,
    version: VERSION,
    venue: "polymarket_perps",
    venueLabel: "Polymarket Perps",
    isDex: true,
    fundingInterval: "1h",
    source: data?.source || "funding_radar",
    fetchedAt: data?.fetchedAt || new Date().toISOString(),
    stale: Boolean(data?.stale),
    degraded: Boolean(data?.degraded),
    ...(data?.warning ? { warning: data.warning } : {}),
    totalMarkets: allMarkets.length,
    matchedCount: sorted.length,
    count: markets.length,
    category: normCat,
    sort: normSort,
    symbol: symQuery || null,
    stats: data?.stats || computePerpsStats(allMarkets),
    markets,
    links: {
      page: `${BASE_URL}/perps`,
      dashboard: `${BASE_URL}/?tab=perps`,
      fundingRadar: FUNDING_PERPS_PAGE_URL
    }
  };
}

export async function loadPolymarketPerps(
  env = {},
  { fetchImpl = globalThis.fetch, useCache = true } = {}
) {
  const ttlMs = Math.max(5_000, Number(env.PERPS_TTL_SECONDS || 60) * 1000 || PERPS_CACHE_TTL_MS);
  const nowMs = Date.now();
  if (useCache && perpsCache.data && nowMs - perpsCache.at < ttlMs) {
    return perpsCache.data;
  }
  if (useCache && perpsCache.promise) return perpsCache.promise;

  const run = async () => {
    const primaryUrl = `${String(env.FUNDING_PERPS_URL || FUNDING_PERPS_URL)}?limit=200`;
    try {
      const primary = await fetchJson(primaryUrl, { fetchImpl, timeout: 7000 });
      const rawMarkets = Array.isArray(primary?.markets) ? primary.markets : [];
      if (rawMarkets.length > 0) {
        const markets = rawMarkets.map(normalizeFundingRadarMarket).filter((m) => m.symbol);
        return {
          ok: true,
          venue: "polymarket_perps",
          venueLabel: "Polymarket Perps",
          isDex: true,
          fundingInterval: "1h",
          source: "funding_radar",
          fetchedAt: String(primary.fetchedAt || new Date().toISOString()),
          stale: false,
          degraded: false,
          totalMarkets: markets.length,
          stats: computePerpsStats(markets),
          markets
        };
      }
    } catch {
      /* fall through to direct Polymarket Perpetuals API */
    }

    try {
      const [instruments, tickers] = await Promise.all([
        fetchJson(String(env.POLY_PERPS_INSTRUMENTS_URL || POLY_PERPS_INSTRUMENTS_URL), {
          fetchImpl,
          timeout: 8000
        }),
        fetchJson(String(env.POLY_PERPS_TICKERS_URL || POLY_PERPS_TICKERS_URL), {
          fetchImpl,
          timeout: 8000
        })
      ]);
      const markets = normalizeDirectPolymarketPerps(instruments, tickers);
      if (markets.length > 0) {
        return {
          ok: true,
          venue: "polymarket_perps",
          venueLabel: "Polymarket Perps",
          isDex: true,
          fundingInterval: "1h",
          source: "polymarket_perps_direct",
          fetchedAt: new Date().toISOString(),
          stale: false,
          degraded: false,
          totalMarkets: markets.length,
          stats: computePerpsStats(markets),
          markets
        };
      }
    } catch {
      /* fall through to stale cache or graceful empty degradation */
    }

    if (perpsCache.data && Array.isArray(perpsCache.data.markets) && perpsCache.data.markets.length > 0) {
      return {
        ...perpsCache.data,
        stale: true,
        degraded: true,
        warning: "Serving cached Polymarket Perps snapshot while upstream refreshes."
      };
    }

    return {
      ok: true,
      venue: "polymarket_perps",
      venueLabel: "Polymarket Perps",
      isDex: true,
      fundingInterval: "1h",
      source: "degraded",
      fetchedAt: new Date().toISOString(),
      stale: true,
      degraded: true,
      warning: "Polymarket Perps upstream temporarily unavailable.",
      totalMarkets: 0,
      stats: computePerpsStats([]),
      markets: []
    };
  };

  if (!useCache) return run();
  perpsCache.promise = run()
    .then((data) => {
      if (Array.isArray(data.markets) && data.markets.length > 0) {
        perpsCache = { at: Date.now(), data, promise: null };
      } else {
        perpsCache.promise = null;
      }
      return data;
    })
    .catch((error) => {
      perpsCache.promise = null;
      throw error;
    });
  return perpsCache.promise;
}

async function handlePerps(request, env) {
  const url = new URL(request.url);
  const category = url.searchParams.get("category") || "all";
  const rawSort = String(url.searchParams.get("sort") || "apr").trim().toLowerCase();
  if (rawSort && rawSort !== "apr" && rawSort !== "oi") {
    return errorResponse(400, "invalid_sort", "sort must be apr or oi.");
  }
  const symbol = url.searchParams.get("symbol") || "";
  const limit = intParam(url.searchParams.get("limit"), 100, 1, 200);
  const data = await loadPolymarketPerps(env, { useCache: true });
  const payload = filterAndSortPerps(data, { category, sort: rawSort || "apr", symbol, limit });
  return jsonResponse(payload, 200, { "cache-control": "public, max-age=30" });
}

/* ------------------------------------------------------------------ */
/* On-chain activation                                                 */
/* ------------------------------------------------------------------ */

function paymentFail(status, code, message, details) {
  return { ok: false, status, code, message, details };
}

export async function verifyBasePayment(
  txHash,
  {
    exactAmountMicros = null,
    minTimestamp = null,
    maxTimestamp = null,
    payerAddress = null,
    now = nowSec(),
    fetchImpl = globalThis.fetch
  } = {}
) {
  if (!BASE_TX_RE.test(txHash)) {
    return paymentFail(
      400,
      "invalid_tx_hash",
      "Base transaction hash must be 0x followed by 64 hex characters."
    );
  }

  let receipt;
  try {
    receipt = await rpcFirst(BASE_RPCS, "eth_getTransactionReceipt", [txHash], fetchImpl);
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

  const expectedPayer =
    typeof payerAddress === "string" && payerAddress.trim()
      ? payerAddress.trim().toLowerCase()
      : null;

  let total = 0n;
  let payerTotal = 0n;
  const senders = new Set();
  for (const log of Array.isArray(receipt.logs) ? receipt.logs : []) {
    if (String(log.address || "").toLowerCase() !== USDC_BASE.toLowerCase()) continue;
    const topics = Array.isArray(log.topics) ? log.topics : [];
    if (String(topics[0] || "").toLowerCase() !== TRANSFER_TOPIC) continue;
    if (topics.length < 3) continue;
    const fromTopic = String(topics[1] || "");
    const toTopic = String(topics[2] || "");
    if (!/^0x[0-9a-fA-F]{40,64}$/.test(fromTopic) || !/^0x[0-9a-fA-F]{40,64}$/.test(toTopic)) {
      continue;
    }
    const from = `0x${fromTopic.slice(-40).toLowerCase()}`;
    const to = `0x${toTopic.slice(-40).toLowerCase()}`;
    if (to !== PAY_BASE.toLowerCase()) continue;
    let value;
    try {
      value = BigInt(log.data || "0x0");
    } catch {
      /* malformed log is ignored */
      continue;
    }
    if (value <= 0n) continue;
    total += value;
    senders.add(from);
    if (expectedPayer && from === expectedPayer) {
      payerTotal += value;
    }
  }

  if (total === 0n) {
    return paymentFail(
      422,
      "wrong_recipient",
      "No USDC Transfer to the Sharp Base payTo address was found in this transaction."
    );
  }
  if (expectedPayer && payerTotal === 0n) {
    return paymentFail(
      422,
      "payer_mismatch",
      "USDC transfer sender does not match the bound checkout payerAddress.",
      { expectedPayer, observedSenders: [...senders] }
    );
  }

  const matchedTotal = expectedPayer ? payerTotal : total;
  if (exactAmountMicros !== null && exactAmountMicros !== undefined) {
    const expectedRaw = BigInt(exactAmountMicros);
    if (matchedTotal !== expectedRaw) {
      return paymentFail(
        422,
        "exact_amount_mismatch",
        `Received ${formatExactUsdc(matchedTotal)} USDC; checkout requires exact ${formatExactUsdc(expectedRaw)} USDC.`,
        {
          amountMicros: matchedTotal.toString(),
          expectedAmountMicros: expectedRaw.toString(),
          amountUsdc: formatExactUsdc(matchedTotal),
          expectedAmountUsdc: formatExactUsdc(expectedRaw)
        }
      );
    }
  } else if (matchedTotal < MIN_PASS_RAW) {
    return paymentFail(
      402,
      "insufficient_amount",
      `Received ${formatUsdcRaw(matchedTotal)} USDC; the minimum pass is 5 USDC.`,
      { amountUsdc: Number(matchedTotal) / 10 ** USDC_DECIMALS, requiredUsdc: 5 }
    );
  }

  const requireTimestamp =
    (minTimestamp !== null && minTimestamp !== undefined) ||
    (maxTimestamp !== null && maxTimestamp !== undefined);
  let timestamp = 0;
  let blockLookupFailed = false;
  try {
    const block = await rpcFirst(
      BASE_RPCS,
      "eth_getBlockByNumber",
      [receipt.blockNumber, false],
      fetchImpl
    );
    if (block?.timestamp) timestamp = Number(BigInt(block.timestamp));
  } catch {
    blockLookupFailed = true;
  }
  if (requireTimestamp && (blockLookupFailed || !Number.isFinite(timestamp) || timestamp <= 0)) {
    return paymentFail(
      502,
      "block_timestamp_unavailable",
      "Base block timestamp could not be verified. Try again in a moment."
    );
  }
  if (timestamp) {
    if (minTimestamp !== null && minTimestamp !== undefined && timestamp < minTimestamp) {
      return paymentFail(
        422,
        "tx_predates_checkout",
        "This transaction occurred before the checkout intent was created.",
        { timestamp, minTimestamp }
      );
    }
    if (maxTimestamp !== null && maxTimestamp !== undefined && timestamp > maxTimestamp) {
      return paymentFail(
        422,
        "tx_after_checkout_expiry",
        "This transaction occurred after the checkout intent expired.",
        { timestamp, maxTimestamp }
      );
    }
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
    amountUsdc: Number(matchedTotal) / 10 ** USDC_DECIMALS,
    amountRaw: matchedTotal.toString(),
    amountMicros: matchedTotal.toString(),
    payer: expectedPayer || [...senders][0] || null,
    blockNumber: receipt.blockNumber,
    timestamp: timestamp || null
  };
}

export async function verifySolanaPayment(
  signature,
  {
    exactAmountMicros = null,
    minTimestamp = null,
    maxTimestamp = null,
    payerAddress = null,
    now = nowSec(),
    fetchImpl = globalThis.fetch
  } = {}
) {
  if (!SOLANA_TX_RE.test(signature)) {
    return paymentFail(
      400,
      "invalid_tx_hash",
      "Solana signature must be base58 and 64–88 characters long."
    );
  }

  let tx;
  try {
    tx = await rpcFirst(
      SOL_RPCS,
      "getTransaction",
      [
        signature,
        {
          encoding: "jsonParsed",
          maxSupportedTransactionVersion: 0,
          commitment: "confirmed"
        }
      ],
      fetchImpl
    );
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
  const balanceForOwner = (balances, owner) =>
    balances.reduce((sum, balance) => {
      if (String(balance.mint || "") !== USDC_SOL) return sum;
      if (String(balance.owner || "") !== owner) return sum;
      try {
        return sum + BigInt(balance.uiTokenAmount?.amount || "0");
      } catch {
        return sum;
      }
    }, 0n);

  const delta = balanceForOwner(post, PAY_SOL) - balanceForOwner(pre, PAY_SOL);
  if (delta <= 0n) {
    return paymentFail(
      422,
      "wrong_recipient",
      "No positive USDC balance delta to the Sharp Solana payTo address was found."
    );
  }

  const expectedPayer =
    typeof payerAddress === "string" && payerAddress.trim() ? payerAddress.trim() : null;
  const accountKeys = Array.isArray(tx.transaction?.message?.accountKeys)
    ? tx.transaction.message.accountKeys
    : [];
  const firstKey = accountKeys[0];
  const feePayer =
    typeof firstKey === "string"
      ? firstKey
      : firstKey && typeof firstKey.pubkey === "string"
        ? firstKey.pubkey
        : "";

  if (expectedPayer) {
    const usdcOwners = new Set();
    for (const balance of [...pre, ...post]) {
      if (String(balance.mint || "") === USDC_SOL && balance.owner) {
        usdcOwners.add(String(balance.owner));
      }
    }
    const negativeOwners = new Set();
    for (const owner of usdcOwners) {
      if (balanceForOwner(post, owner) - balanceForOwner(pre, owner) < 0n) {
        negativeOwners.add(owner);
      }
    }
    if (!negativeOwners.has(expectedPayer) && feePayer !== expectedPayer) {
      return paymentFail(
        422,
        "payer_mismatch",
        "Solana transaction payer does not match the bound checkout payerAddress.",
        { expectedPayer }
      );
    }
  }

  if (exactAmountMicros !== null && exactAmountMicros !== undefined) {
    const expectedRaw = BigInt(exactAmountMicros);
    if (delta !== expectedRaw) {
      return paymentFail(
        422,
        "exact_amount_mismatch",
        `Received ${formatExactUsdc(delta)} USDC; checkout requires exact ${formatExactUsdc(expectedRaw)} USDC.`,
        {
          amountMicros: delta.toString(),
          expectedAmountMicros: expectedRaw.toString(),
          amountUsdc: formatExactUsdc(delta),
          expectedAmountUsdc: formatExactUsdc(expectedRaw)
        }
      );
    }
  } else if (delta < MIN_PASS_RAW) {
    return paymentFail(
      402,
      "insufficient_amount",
      `Received ${formatUsdcRaw(delta)} USDC; the minimum pass is 5 USDC.`,
      { amountUsdc: Number(delta) / 10 ** USDC_DECIMALS, requiredUsdc: 5 }
    );
  }

  const requireTimestamp =
    (minTimestamp !== null && minTimestamp !== undefined) ||
    (maxTimestamp !== null && maxTimestamp !== undefined);
  const timestamp =
    typeof tx.blockTime === "number" && Number.isFinite(tx.blockTime) && tx.blockTime > 0
      ? Math.floor(tx.blockTime)
      : 0;
  if (requireTimestamp && timestamp <= 0) {
    return paymentFail(
      422,
      "block_timestamp_unavailable",
      "Solana transaction is missing blockTime and cannot be verified against the checkout window."
    );
  }
  if (timestamp) {
    if (minTimestamp !== null && minTimestamp !== undefined && timestamp < minTimestamp) {
      return paymentFail(
        422,
        "tx_predates_checkout",
        "This transaction occurred before the checkout intent was created.",
        { timestamp, minTimestamp }
      );
    }
    if (maxTimestamp !== null && maxTimestamp !== undefined && timestamp > maxTimestamp) {
      return paymentFail(
        422,
        "tx_after_checkout_expiry",
        "This transaction occurred after the checkout intent expired.",
        { timestamp, maxTimestamp }
      );
    }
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
    amountMicros: delta.toString(),
    payer: expectedPayer || feePayer || null,
    slot: tx.slot || null,
    timestamp: timestamp || null
  };
}

async function handleCheckout(request, env) {
  const checkoutSecret = getCheckoutSecret(env);
  if (!checkoutSecret) {
    return errorResponse(
      503,
      "signing_secret_missing",
      "Checkout is not configured. Set PRO_HMAC_SECRET or SIGNING_SECRET."
    );
  }

  let body;
  try {
    body = await readJson(request);
  } catch (error) {
    return errorResponse(error.status || 400, error.code || "invalid_json", error.message);
  }

  const chain = String(body.chain || "").trim().toLowerCase();
  if (!["base", "solana"].includes(chain)) {
    return errorResponse(400, "invalid_chain", "chain must be 'base' or 'solana'.");
  }

  const rawPlan =
    body.plan === undefined || body.plan === null || body.plan === ""
      ? "pro30"
      : String(body.plan).trim();
  const planObj = PLANS.find((p) => p.id === rawPlan);
  if (!planObj) {
    return errorResponse(
      400,
      "invalid_plan",
      `plan must be one of: ${PLANS.map((p) => p.id).join(", ")}.`
    );
  }

  let cleanPayer = null;
  if (
    body.payerAddress !== undefined &&
    body.payerAddress !== null &&
    String(body.payerAddress).trim() !== ""
  ) {
    const rawPayer = String(body.payerAddress).trim();
    if (chain === "base") {
      if (!BASE_ADDRESS_RE.test(rawPayer)) {
        return errorResponse(
          400,
          "invalid_payer_address",
          "Base payerAddress must be 0x followed by 40 hex characters."
        );
      }
      cleanPayer = rawPayer.toLowerCase();
    } else {
      if (!SOLANA_ADDRESS_RE.test(rawPayer)) {
        return errorResponse(
          400,
          "invalid_payer_address",
          "Solana payerAddress must be a valid base58 public key (32–44 characters)."
        );
      }
      cleanPayer = rawPayer;
    }
  }

  const now = nowSec();
  const expiresAtUnix = now + CHECKOUT_TTL_SECONDS;
  const intentId = `pi_${randomHex(8)}`;
  const exactAmountMicros = Number(planObj.raw) + randomMicroSuffix();
  const exactAmountUsdc = formatExactUsdc(exactAmountMicros);
  const payload = {
    v: 1,
    id: intentId,
    chain,
    plan: planObj.id,
    exactAmountMicros,
    payerAddress: cleanPayer,
    iat: now,
    exp: expiresAtUnix,
    n: randomHex(8)
  };
  const checkoutToken = await signCheckoutToken(payload, checkoutSecret);

  return jsonResponse(
    {
      ok: true,
      checkoutToken,
      intentId,
      chain,
      plan: planObj.id,
      planName: planObj.name,
      days: planObj.days,
      receiver: chain === "base" ? PAY_BASE : PAY_SOL,
      usdcContract: chain === "base" ? USDC_BASE : USDC_SOL,
      exactAmountMicros,
      exactAmountUsdc,
      payerAddress: cleanPayer,
      createdAt: new Date(now * 1000).toISOString(),
      expiresAt: new Date(expiresAtUnix * 1000).toISOString(),
      expiresAtUnix
    },
    201,
    { "cache-control": "no-store" }
  );
}

async function handleActivate(request, env) {
  const checkoutSecret = getCheckoutSecret(env);
  const signingSecret = getSigningSecret(env);
  if (!checkoutSecret || !signingSecret) {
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

  const checkoutToken = typeof body.checkoutToken === "string" ? body.checkoutToken.trim() : "";
  if (!checkoutToken) {
    return errorResponse(
      400,
      "checkout_intent_required",
      "checkoutToken is required. Call POST /api/checkout first to generate a unique exact USDC amount."
    );
  }

  const now = nowSec();
  const verifiedCheckout = await verifyCheckoutToken(checkoutToken, checkoutSecret, now);
  if (!verifiedCheckout.ok) {
    return errorResponse(
      verifiedCheckout.status,
      verifiedCheckout.code,
      verifiedCheckout.message
    );
  }

  const intent = verifiedCheckout.payload;
  const planObj = verifiedCheckout.plan;
  const chain = intent.chain;
  if (body.chain !== undefined && body.chain !== null && String(body.chain).trim() !== "") {
    const providedChain = String(body.chain).trim().toLowerCase();
    if (providedChain !== chain) {
      return errorResponse(
        400,
        "chain_mismatch",
        `Provided chain '${providedChain}' does not match checkout token chain '${chain}'.`
      );
    }
  }

  const txHash = String(body.txHash || body.tx || "").trim();
  if (!txHash) {
    return errorResponse(400, "missing_tx_hash", "Provide the USDC transfer txHash.");
  }
  if (chain === "base" && !BASE_TX_RE.test(txHash)) {
    return errorResponse(
      400,
      "invalid_tx_hash",
      "Base transaction hash must be 0x followed by 64 hex characters."
    );
  }
  if (chain === "solana" && !SOLANA_TX_RE.test(txHash)) {
    return errorResponse(
      400,
      "invalid_tx_hash",
      "Solana signature must be base58 and 64–88 characters long."
    );
  }

  const hasKv = isKvBound(env);
  const replayKey = `tx:${chain}:${txHash.toLowerCase()}`;
  const legacyReplayKey = `sharp:tx:${chain}:${txHash.toLowerCase()}`;
  try {
    const seenRaw = (await kvGet(env, replayKey)) || (await kvGet(env, legacyReplayKey));
    if (seenRaw) {
      return errorResponse(
        409,
        "tx_already_used",
        "This transaction has already been used to activate a Sharp key."
      );
    }
  } catch {
    return errorResponse(
      503,
      "replay_check_unavailable",
      "Could not verify transaction replay state. Try again in a moment."
    );
  }

  const verifyOpts = {
    exactAmountMicros: intent.exactAmountMicros,
    minTimestamp: intent.iat - 15,
    maxTimestamp: intent.exp + 300,
    payerAddress: intent.payerAddress || null,
    now
  };

  let proof;
  try {
    proof =
      chain === "base"
        ? await verifyBasePayment(txHash, verifyOpts)
        : await verifySolanaPayment(txHash, verifyOpts);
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

  const tier = planObj.id === "pro30" ? "pro" : "pass";
  const days = planObj.days;
  const plan = `$${planObj.priceUsd} / ${days} days`;
  const issuedAt = now;
  const expires = issuedAt + days * 86400;
  const expiresAt = new Date(expires * 1000).toISOString();
  const amountUsdc = Number(proof.amountUsdc.toFixed(6));
  const payload = {
    v: 1,
    t: tier,
    exp: expires,
    iat: issuedAt,
    chain,
    tx: txHash.toLowerCase(),
    amt: amountUsdc,
    intent: intent.id
  };
  const apiKey = await signKey(payload, signingSecret);

  try {
    await kvPut(
      env,
      replayKey,
      JSON.stringify({
        at: issuedAt,
        exp: expires,
        expiresAt,
        expiresInDays: days,
        tier,
        plan,
        planId: planObj.id,
        intentId: intent.id,
        amountUsdc,
        exactAmountMicros: intent.exactAmountMicros,
        chain,
        txHash: proof.txHash,
        payerAddress: intent.payerAddress || null
      }),
      { expirationTtl: TX_MAX_AGE_SECONDS }
    );
  } catch {
    /* KV is optional; stateless keys still work without it */
  }

  return jsonResponse(
    {
      ok: true,
      tier,
      plan,
      planId: planObj.id,
      intentId: intent.id,
      amountUsdc,
      exactAmountMicros: intent.exactAmountMicros,
      exactAmountUsdc: formatExactUsdc(intent.exactAmountMicros),
      chain,
      txHash: proof.txHash,
      apiKey,
      expiresAt,
      expiresInDays: days,
      usage: {
        authorization: `Bearer ${apiKey}`,
        endpoints: [
          "GET /api/pro/signals",
          "GET /api/pro/alerts",
          "POST /api/pro/alerts",
          "POST /mcp"
        ]
      },
      replayProtection: Boolean(hasKv),
      replayed: false,
      note: "Store this key securely. It is stateless and valid until expiry."
    },
    200,
    { "cache-control": "no-store" }
  );
}

/* ------------------------------------------------------------------ */
/* x402 v2+v1 Pay-Per-Call Micro-Payment Endpoint & Discovery          */
/* ------------------------------------------------------------------ */

let x402FeePayerCache = { value: null, expiresAt: 0 };

export function resetX402FeePayerCache() {
  x402FeePayerCache = { value: null, expiresAt: 0 };
}

function x402Base64EncodeUtf8(text) {
  const bytes = new TextEncoder().encode(String(text));
  let binary = "";
  const chunk = 0x2000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function x402Base64DecodeUtf8(value) {
  const binary = atob(String(value || "").trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function x402Base64Json(obj) {
  return x402Base64EncodeUtf8(JSON.stringify(obj));
}

function x402DecodeJsonBase64(raw) {
  return JSON.parse(x402Base64DecodeUtf8(raw));
}

async function x402FetchJson(url, init = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("timeout"), timeoutMs);
  try {
    const res = await globalThis.fetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json, text };
  } finally {
    clearTimeout(timer);
  }
}

function extractX402SolanaFeePayer(supported) {
  const kinds = Array.isArray(supported?.kinds) ? supported.kinds : [];
  const v2 = kinds.find(
    (k) =>
      k &&
      k.x402Version === 2 &&
      k.scheme === "exact" &&
      k.network === X402_SOL_NETWORK_V2 &&
      typeof k.extra?.feePayer === "string" &&
      k.extra.feePayer.trim()
  );
  if (v2) return v2.extra.feePayer.trim();
  const v1 = kinds.find(
    (k) =>
      k &&
      k.x402Version === 1 &&
      k.scheme === "exact" &&
      k.network === X402_SOL_NETWORK_V1 &&
      typeof k.extra?.feePayer === "string" &&
      k.extra.feePayer.trim()
  );
  if (v1) return v1.extra.feePayer.trim();
  return null;
}

export async function getX402FeePayer(options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  if (!options.force && x402FeePayerCache.value && x402FeePayerCache.expiresAt > nowMs) {
    return { feePayer: x402FeePayerCache.value, source: "cache" };
  }
  const facilitator = String(options.facilitatorUrl || X402_FACILITATOR_URL).replace(/\/+$/, "");
  try {
    const res = await x402FetchJson(
      `${facilitator}/supported`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          "User-Agent": USER_AGENT
        }
      },
      5000
    );
    const feePayer = res.ok ? extractX402SolanaFeePayer(res.json) : null;
    if (feePayer) {
      x402FeePayerCache = { value: feePayer, expiresAt: nowMs + X402_FEE_PAYER_TTL_MS };
      return { feePayer, source: "live" };
    }
  } catch {
    // Fall through to cached or static fallback feePayer.
  }
  return {
    feePayer: x402FeePayerCache.value || X402_FALLBACK_FEE_PAYER,
    source: x402FeePayerCache.value ? "stale-cache" : "fallback"
  };
}

function x402WhalesDescription() {
  return "Sharp Pro Per-Call Dataset: full Polymarket whale trades & multi-wallet convergence clusters plus full UMA OracleWatch dispute/proposal opportunities (up to 50 each).";
}

function buildX402Accept(resourceUrl, feePayer, chain, version = 2) {
  const description = x402WhalesDescription();
  const atomic = X402_WHALES_PRICE_ATOMIC;
  if (chain === "base") {
    if (version === 1) {
      return {
        scheme: "exact",
        network: X402_BASE_NETWORK_V1,
        maxAmountRequired: atomic,
        resource: resourceUrl,
        description,
        mimeType: "application/json",
        payTo: PAY_BASE,
        maxTimeoutSeconds: X402_MAX_TIMEOUT_SECONDS,
        asset: USDC_BASE,
        extra: { ...X402_BASE_ASSET_EXTRA }
      };
    }
    return {
      scheme: "exact",
      network: X402_BASE_NETWORK_V2,
      amount: atomic,
      asset: USDC_BASE,
      payTo: PAY_BASE,
      maxTimeoutSeconds: X402_MAX_TIMEOUT_SECONDS,
      extra: {
        ...X402_BASE_ASSET_EXTRA,
        mimeType: "application/json",
        resource: resourceUrl,
        description
      }
    };
  }
  if (version === 1) {
    return {
      scheme: "exact",
      network: X402_SOL_NETWORK_V1,
      maxAmountRequired: atomic,
      resource: resourceUrl,
      description,
      mimeType: "application/json",
      payTo: PAY_SOL,
      maxTimeoutSeconds: X402_MAX_TIMEOUT_SECONDS,
      asset: USDC_SOL,
      extra: { feePayer }
    };
  }
  return {
    scheme: "exact",
    network: X402_SOL_NETWORK_V2,
    amount: atomic,
    asset: USDC_SOL,
    payTo: PAY_SOL,
    maxTimeoutSeconds: X402_MAX_TIMEOUT_SECONDS,
    extra: {
      feePayer,
      mimeType: "application/json",
      resource: resourceUrl,
      description
    }
  };
}

function buildX402ChallengePayload(resourceUrl, feePayer) {
  const description = x402WhalesDescription();
  const baseAccept = buildX402Accept(resourceUrl, feePayer, "base", 2);
  const solanaAccept = buildX402Accept(resourceUrl, feePayer, "solana", 2);
  return {
    x402Version: 2,
    error: "Payment required",
    resource: {
      url: resourceUrl,
      description,
      mimeType: "application/json"
    },
    accepts: [baseAccept, solanaAccept],
    extensions: {
      bazaar: {
        info: {
          input: { type: "http", method: "GET", queryParams: { limit: "25" } },
          output: { type: "json", example: { tier: "pro", count: 25, clusters: [{ question: "BTC > $100k", side: "YES", smartWallets: 9, convictionScore: 84 }] } }
        },
        schema: {
          $schema: "https://json-schema.org/draft/2020-12/schema",
          type: "object",
          properties: {
            input: { type: "object", properties: { type: { const: "http" }, method: { enum: ["GET"] } }, required: ["type", "method"] },
            output: { type: "object", properties: { type: { const: "json" } }, required: ["type"] }
          },
          required: ["input"]
        }
      }
    }
  };
}

function normalizeX402PayloadNetwork(paymentPayload) {
  const raw = paymentPayload?.network ?? paymentPayload?.accepted?.network ?? null;
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  const lower = s.toLowerCase();
  if (lower === X402_BASE_NETWORK_V1 || lower === X402_BASE_NETWORK_V2) {
    return "base";
  }
  if (lower === X402_SOL_NETWORK_V1 || s === X402_SOL_NETWORK_V2) {
    return "solana";
  }
  return null;
}

function detectX402Version(headerName, paymentPayload) {
  if (paymentPayload?.x402Version === 1) return 1;
  if (paymentPayload?.x402Version === 2) return 2;
  return headerName === "X-PAYMENT" ? 1 : 2;
}

async function handleX402Discovery(request, env) {
  const reqUrl = new URL(request.url);
  const publicBase = (env?.PUBLIC_BASE_URL || reqUrl.origin || BASE_URL).replace(/\/+$/, "");
  const fee = await getX402FeePayer();
  const resourceUrl = `${publicBase}${X402_WHALES_PATH}`;
  const description = x402WhalesDescription();
  const endpoint = {
    id: "whales",
    name: "Sharp Pro Whale Clusters + UMA OracleWatch Dataset (Per-Call)",
    method: "GET",
    url: resourceUrl,
    description,
    price: {
      amountAtomic: X402_WHALES_PRICE_ATOMIC,
      amountUsd: X402_WHALES_PRICE_USDC.toFixed(2),
      asset: "USDC",
      decimals: USDC_DECIMALS
    },
    accepts: [
      buildX402Accept(resourceUrl, fee.feePayer, "base", 2),
      buildX402Accept(resourceUrl, fee.feePayer, "solana", 2)
    ]
  };

  return jsonResponse(
    {
      version: 1,
      x402Version: 2,
      kind: "resource-server",
      service: SERVICE,
      name: "Sharp",
      serviceVersion: VERSION,
      description:
        "Pay-per-call x402 USDC micro-payment endpoint for the full Sharp Pro Polymarket whale clusters and UMA OracleWatch disputes dataset ($0.01 per call) on Base Mainnet and Solana Mainnet.",
      facilitator: X402_FACILITATOR_URL,
      feePayer: fee.feePayer,
      scheme: "exact",
      maxTimeoutSeconds: X402_MAX_TIMEOUT_SECONDS,
      networks: [X402_BASE_NETWORK_V2, X402_SOL_NETWORK_V2, X402_BASE_NETWORK_V1, X402_SOL_NETWORK_V1],
      payToByChain: {
        base: PAY_BASE,
        solana: PAY_SOL
      },
      assetsByChain: {
        base: USDC_BASE,
        solana: USDC_SOL
      },
      headers: {
        paymentSignature: "PAYMENT-SIGNATURE",
        legacyPayment: "X-PAYMENT",
        paymentRequired: "PAYMENT-REQUIRED",
        paymentResponse: "PAYMENT-RESPONSE",
        legacyPaymentResponse: "X-PAYMENT-RESPONSE"
      },
      resources: [resourceUrl],
      endpoints: [endpoint],
      instructions:
        "GET /api/x402/whales without a PAYMENT-SIGNATURE header to receive HTTP 402 + base64 PAYMENT-REQUIRED challenge. Sign the Base (eip155:8453) or Solana (solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp) USDC payment and retry with PAYMENT-SIGNATURE to receive the full Pro whale-cluster and UMA OracleWatch dataset in one atomic request."
    },
    200,
    {
      "cache-control": "public, max-age=300"
    }
  );
}

async function handleX402Whales(request, env) {
  const reqUrl = new URL(request.url);
  const publicBase = (env?.PUBLIC_BASE_URL || reqUrl.origin || BASE_URL).replace(/\/+$/, "");
  const resourceUrl = `${publicBase}${X402_WHALES_PATH}`;
  const facilitator = X402_FACILITATOR_URL;
  const sigHeader = request.headers.get("PAYMENT-SIGNATURE");
  const legacyHeader = request.headers.get("X-PAYMENT");
  const rawPayment = sigHeader || legacyHeader;
  const fee = await getX402FeePayer();

  if (!rawPayment || request.method === "HEAD") {
    const challenge = buildX402ChallengePayload(resourceUrl, fee.feePayer);
    const res = jsonResponse(challenge, 402, {
      "PAYMENT-REQUIRED": x402Base64Json(challenge),
      "cache-control": "no-store"
    });
    return request.method === "HEAD" ? new Response(null, { status: 402, headers: res.headers }) : res;
  }

  let paymentPayload;
  try {
    paymentPayload = x402DecodeJsonBase64(rawPayment);
  } catch {
    return errorResponse(
      402,
      "invalid_payment_payload",
      "Malformed payment header: expected base64-encoded JSON."
    );
  }
  if (!paymentPayload || typeof paymentPayload !== "object" || Array.isArray(paymentPayload)) {
    return errorResponse(
      402,
      "invalid_payment_payload",
      "Malformed payment payload: expected a JSON object."
    );
  }

  const chain = normalizeX402PayloadNetwork(paymentPayload);
  if (!chain) {
    return errorResponse(
      402,
      "unsupported_network",
      `Unsupported payment network. Expected Base (${X402_BASE_NETWORK_V2}) or Solana (${X402_SOL_NETWORK_V2}).`
    );
  }

  // Validate optional dataset filters before any payment verification or settlement.
  const sp = reqUrl.searchParams;
  const status = String(sp.get("status") || "all").trim().toLowerCase();
  if (!["all", "disputed", "proposed"].includes(status)) {
    return errorResponse(400, "invalid_status", "status must be one of: all, disputed, proposed.");
  }
  const minVolume = optionalNumberParam(sp, "min_volume");
  if (!minVolume.ok) {
    return errorResponse(400, "invalid_min_volume", "min_volume must be a non-negative number.");
  }
  const minSpread = optionalNumberParam(sp, "min_spread");
  if (!minSpread.ok) {
    return errorResponse(400, "invalid_min_spread", "min_spread must be a non-negative number.");
  }
  const dataset = String(sp.get("dataset") || "signals").trim().toLowerCase();
  if (!["signals", "disputes"].includes(dataset)) {
    return errorResponse(400, "invalid_dataset", "dataset must be one of: signals, disputes.");
  }
  const signalLimit = intParam(sp.get("limit"), 50, 1, 50);
  const disputeLimit = intParam(sp.get("disputesLimit") ?? sp.get("disputeLimit"), 50, 1, 50);

  const version = detectX402Version(sigHeader ? "PAYMENT-SIGNATURE" : "X-PAYMENT", paymentPayload);
  const paymentRequirements = buildX402Accept(resourceUrl, fee.feePayer, chain, version);

  let verify;
  try {
    verify = await x402FetchJson(
      `${facilitator}/verify`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": USER_AGENT
        },
        body: JSON.stringify({
          x402Version: version,
          paymentPayload,
          paymentRequirements
        })
      },
      10000
    );
  } catch (err) {
    return errorResponse(
      402,
      "payment_verification_failed",
      `Facilitator verify failed: ${err?.message || "network error"}`
    );
  }

  if (!verify.ok || !verify.json || verify.json.isValid !== true) {
    const reason =
      verify.json?.invalidReason ||
      verify.json?.error ||
      `Facilitator verify returned HTTP ${verify.status}`;
    return errorResponse(402, "payment_verification_failed", `Payment verification failed: ${reason}`, {
      invalidReason: reason
    });
  }

  // Load both live datasets before settlement so upstream outages never charge the caller.
  const [snapshotResult, watchResult] = await Promise.allSettled([
    getSnapshot(env, { allowStale: false, persist: false }),
    loadOracleWatch(env)
  ]);
  if (snapshotResult.status !== "fulfilled" || watchResult.status !== "fulfilled") {
    const reason =
      snapshotResult.status === "rejected"
        ? String(snapshotResult.reason?.message || snapshotResult.reason)
        : String(watchResult.reason?.message || watchResult.reason);
    return errorResponse(
      502,
      "upstream_unavailable",
      "Polymarket data is temporarily unavailable. Try again in a moment.",
      { detail: reason.slice(0, 180) }
    );
  }
  const snapshot = snapshotResult.value;
  const watch = watchResult.value;

  let settle;
  try {
    settle = await x402FetchJson(
      `${facilitator}/settle`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": USER_AGENT
        },
        body: JSON.stringify({
          x402Version: version,
          paymentPayload,
          paymentRequirements
        })
      },
      12000
    );
  } catch (err) {
    return errorResponse(
      402,
      "payment_settlement_failed",
      `Facilitator settle failed: ${err?.message || "network error"}`
    );
  }

  const rawTxHash = String(settle.json?.transaction || settle.json?.txHash || "").trim();
  if (!settle.ok || !settle.json || settle.json.success !== true || !rawTxHash) {
    const reason =
      settle.json?.errorReason ||
      settle.json?.error ||
      (!rawTxHash
        ? "missing_settlement_tx_hash"
        : `Facilitator settle returned HTTP ${settle.status}`);
    return errorResponse(402, "payment_settlement_failed", `Payment settlement failed: ${reason}`, {
      settlementFailure: reason
    });
  }

  const normalizedTxHash = chain === "base" ? rawTxHash.toLowerCase() : rawTxHash;
  const replayKey = `${X402_REPLAY_PREFIX}${chain}:${normalizedTxHash}`;

  let seen;
  try {
    seen = await kvGet(env, replayKey);
  } catch {
    return errorResponse(
      503,
      "replay_store_unavailable",
      "Replay protection store is temporarily unavailable. Try again shortly."
    );
  }
  if (seen) {
    return errorResponse(
      409,
      "tx_already_used",
      "This settled transaction has already been redeemed."
    );
  }

  const now = nowSec();
  try {
    await kvPut(
      env,
      replayKey,
      {
        at: now,
        chain,
        txHash: normalizedTxHash,
        resource: resourceUrl,
        amountAtomic: X402_WHALES_PRICE_ATOMIC,
        version
      },
      { expirationTtl: TX_MAX_AGE_SECONDS }
    );
  } catch {
    return errorResponse(
      503,
      "replay_store_unavailable",
      "Could not persist replay protection record. Try again shortly."
    );
  }

  const matched = filterSignals(snapshot.signals, sp);
  const selected = matched.slice(0, signalLimit).map((signal) => publicSignal(signal, { pro: true }));
  const disputes = watch.opportunities
    .filter((market) => status === "all" || market.status === status)
    .filter((market) => market.volumeUsd >= minVolume.value)
    .filter((market) => market.challengeSpreadPct >= minSpread.value)
    .slice(0, disputeLimit);

  const receiptNetwork =
    chain === "base"
      ? version === 1
        ? X402_BASE_NETWORK_V1
        : X402_BASE_NETWORK_V2
      : version === 1
        ? X402_SOL_NETWORK_V1
        : X402_SOL_NETWORK_V2;
  const payer = settle.json.payer || paymentPayload?.payload?.payer || null;
  const receipt = {
    success: true,
    x402Version: version,
    network: receiptNetwork,
    transaction: normalizedTxHash,
    payer,
    amount: X402_WHALES_PRICE_ATOMIC,
    asset: chain === "base" ? USDC_BASE : USDC_SOL,
    payTo: chain === "base" ? PAY_BASE : PAY_SOL,
    settledAt: new Date(now * 1000).toISOString()
  };
  const receiptHeader = x402Base64Json(receipt);
  const responseHeaders = {
    "PAYMENT-RESPONSE": receiptHeader,
    "cache-control": "no-store"
  };
  if (version === 1 || legacyHeader) {
    responseHeaders["X-PAYMENT-RESPONSE"] = receiptHeader;
  }

  if (String(sp.get("format") || "").toLowerCase() === "csv") {
    return dataset === "disputes"
      ? disputesCsvResponse(disputes, responseHeaders)
      : csvResponse(selected, responseHeaders);
  }

  const response = {
    ok: true,
    service: SERVICE,
    version: VERSION,
    tier: "pro",
    access: "x402",
    paymentMethod: "x402",
    payment: {
      version,
      chain,
      network: receiptNetwork,
      transaction: normalizedTxHash,
      payer,
      amountAtomic: X402_WHALES_PRICE_ATOMIC,
      amountUsdc: X402_WHALES_PRICE_USDC,
      asset: receipt.asset,
      payTo: receipt.payTo
    },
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
    filters: {
      minUsd: Number(sp.get("minUsd") || 0) || 0,
      minScore: Number(sp.get("minScore") || 0) || 0,
      query: sp.get("query") || "",
      kind: sp.get("kind") || "",
      flag: sp.get("flag") || ""
    },
    count: selected.length,
    signals: selected,
    whaleClusters: selected.filter((signal) => signal.kind === "cluster"),
    oracleWatch: {
      updatedAt: watch.summary.updatedAt,
      fetchedAt: watch.fetchedAt,
      summary: {
        ...watch.summary,
        returned: disputes.length,
        available: watch.opportunities.length
      },
      sources: watch.sources,
      filters: {
        status,
        min_volume: minVolume.value,
        min_spread: minSpread.value,
        limit: disputeLimit
      },
      count: disputes.length,
      opportunities: disputes
    },
    disputes,
    disclaimer:
      "Public read-only prediction-market analytics. Not financial advice. No trading, custody, or execution."
  };

  return jsonResponse(response, 200, responseHeaders);
}

/* ------------------------------------------------------------------ */
/* Real-Time Push Alerts (Discord Webhooks + Telegram + Public Funnel) */
/* ------------------------------------------------------------------ */

const DISCORD_WEBHOOK_RE =
  /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/;
const TELEGRAM_CHAT_ID_RE = /^(?:-?\d{5,20}|@[A-Za-z0-9_]{5,32})$/;
const ALERT_SUB_PREFIX = "alert:sub:";
const ALERT_SEEN_PREFIX = "seen:";
const PUBLIC_SEEN_PREFIX = "seen:public:";
const PUBLIC_CHANNEL_LAST_TS_KEY = "public_channel_last_ts";
const SEEN_TTL_SECONDS = 6 * 3600;
const PUBLIC_CHANNEL_COOLDOWN_SECONDS = 3600;
const PUBLIC_CHANNEL_MIN_SCORE = 72;
const MAX_SIGNALS_PER_TICK = 10;
const MAX_ALERTS_PER_SUB_PER_TICK = 5;
const MAX_UMA_ALERTS_PER_TICK = 5;
const MAX_UMA_ALERTS_PER_SUB_PER_TICK = 3;
const UMA_SEEN_PREFIX = "uma:seen:";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function truncateText(text, max) {
  const str = String(text ?? "");
  if (str.length <= max) return str;
  return `${str.slice(0, Math.max(0, max - 1))}…`;
}

async function deriveSubId(apiKey) {
  return (await sha256Hex(apiKey)).slice(0, 16);
}

function validateAlertInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, status: 400, code: "invalid_payload", message: "Body must be a JSON object." };
  }

  const discordWebhookUrl =
    body.discordWebhookUrl === undefined || body.discordWebhookUrl === null
      ? ""
      : String(body.discordWebhookUrl).trim();
  const telegramChatId =
    body.telegramChatId === undefined || body.telegramChatId === null
      ? ""
      : String(body.telegramChatId).trim();

  if (discordWebhookUrl && !DISCORD_WEBHOOK_RE.test(discordWebhookUrl)) {
    return {
      ok: false,
      status: 400,
      code: "invalid_webhook_url",
      message:
        "discordWebhookUrl must match https://discord.com/api/webhooks/<id>/<token> (or discordapp.com)."
    };
  }

  if (telegramChatId && !TELEGRAM_CHAT_ID_RE.test(telegramChatId)) {
    return {
      ok: false,
      status: 400,
      code: "invalid_telegram_chat_id",
      message: "telegramChatId must be a numeric Telegram chat ID or @channel username."
    };
  }

  const enabled = body.enabled === undefined ? true : Boolean(body.enabled);
  if (!discordWebhookUrl && !telegramChatId) {
    return {
      ok: false,
      status: 400,
      code: "missing_destination",
      message: "Provide at least one alert destination: discordWebhookUrl or telegramChatId."
    };
  }

  const minScoreRaw = body.minScore === undefined || body.minScore === "" ? 70 : Number(body.minScore);
  if (!Number.isFinite(minScoreRaw) || minScoreRaw < 0 || minScoreRaw > 100) {
    return {
      ok: false,
      status: 400,
      code: "invalid_min_score",
      message: "minScore must be a number between 0 and 100."
    };
  }

  const minUsdRaw = body.minUsd === undefined || body.minUsd === "" ? 5000 : Number(body.minUsd);
  if (!Number.isFinite(minUsdRaw) || minUsdRaw < 0) {
    return {
      ok: false,
      status: 400,
      code: "invalid_min_usd",
      message: "minUsd must be a non-negative number."
    };
  }

  const query = body.query === undefined || body.query === null
    ? ""
    : String(body.query).trim().slice(0, 100);
  const umaAlerts = body.umaAlerts === undefined ? true : Boolean(body.umaAlerts);
  const umaMinScoreRaw =
    body.umaMinScore === undefined || body.umaMinScore === ""
      ? null
      : Number(body.umaMinScore);
  if (
    umaMinScoreRaw !== null &&
    (!Number.isFinite(umaMinScoreRaw) || umaMinScoreRaw < 0 || umaMinScoreRaw > 100)
  ) {
    return {
      ok: false,
      status: 400,
      code: "invalid_uma_min_score",
      message: "umaMinScore must be a number between 0 and 100."
    };
  }

  return {
    ok: true,
    config: {
      discordWebhookUrl: discordWebhookUrl || null,
      telegramChatId: telegramChatId || null,
      minScore: Math.round(minScoreRaw),
      minUsd: Math.round(minUsdRaw),
      query,
      umaAlerts,
      umaMinScore: umaMinScoreRaw === null ? null : Math.round(umaMinScoreRaw),
      enabled
    }
  };
}

function matchesAlertSubscription(signal, sub) {
  if (!sub || sub.enabled === false) return false;
  const minScore = Number.isFinite(Number(sub.minScore)) ? Number(sub.minScore) : 70;
  const minUsd = Number.isFinite(Number(sub.minUsd)) ? Number(sub.minUsd) : 5000;
  if (Number(signal.sharpScore || 0) < minScore) return false;
  if (Number(signal.notionalUsd || 0) < minUsd) return false;
  const query = String(sub.query || "").trim().toLowerCase();
  if (query) {
    const haystack = `${signal.question || ""} ${signal.outcome || ""} ${signal.slug || ""}`.toLowerCase();
    if (!haystack.includes(query)) return false;
  }
  return true;
}

function embedColorForScore(score) {
  const s = Number(score || 0);
  if (s >= 85) return 0xff5555; // high conviction crimson
  if (s >= 75) return 0xffb347; // sharp amber
  return 0xc8ff4d; // sharp acid
}

function formatWalletsForPro(signal) {
  if (signal.kind === "cluster" && Array.isArray(signal.wallets) && signal.wallets.length) {
    const top = signal.wallets
      .slice(0, 3)
      .map((w) => `\`${w.address}\` (${formatUsd(w.notionalUsd)})`)
      .join("\n");
    const more = signal.wallets.length > 3 ? `\n+${signal.wallets.length - 3} more wallets` : "";
    return `${signal.walletCount} wallets\n${top}${more}`;
  }
  if (signal.wallet) return `\`${signal.wallet}\``;
  return `${signal.walletCount || 1} wallet(s)`;
}

export function formatDiscordEmbed(signal, { isTest = false, baseUrl = BASE_URL } = {}) {
  const kindLabel = signal.kind === "cluster" ? "Whale Cluster" : "Whale Print";
  const prefix = isTest ? "[TEST] " : "";
  const liqPct =
    signal.liquidityRatio != null
      ? `${(Number(signal.liquidityRatio) * 100).toFixed(1)}%`
      : "n/a";
  const marketUrl = signal.slug
    ? `https://polymarket.com/event/${encodeURIComponent(signal.slug)}`
    : baseUrl;
  const flagsText =
    Array.isArray(signal.flags) && signal.flags.length
      ? signal.flags.map((f) => `\`${f}\``).join(" · ")
      : "NONE";

  return {
    username: "Sharp Whale Radar",
    embeds: [
      {
        title: `${prefix}[Score ${signal.sharpScore}/100] ${kindLabel}`,
        url: marketUrl,
        description: `**${truncateText(signal.question || "Polymarket Signal", 220)}**\n[Open Sharp Radar](${baseUrl})`,
        color: embedColorForScore(signal.sharpScore),
        fields: [
          { name: "Side", value: `${signal.side} ${signal.outcome || ""}`.trim(), inline: true },
          { name: "Notional", value: formatUsd(Number(signal.notionalUsd || 0)), inline: true },
          { name: "Price", value: Number(signal.price || 0).toFixed(3), inline: true },
          { name: "Liquidity %", value: liqPct, inline: true },
          { name: "Wallets", value: formatWalletsForPro(signal), inline: false },
          { name: "Flags", value: flagsText, inline: false }
        ],
        footer: {
          text: `Sharp v${VERSION} · ${baseUrl} · Read-only analytics, not financial advice`
        },
        timestamp: new Date((signal.lastTs || nowSec()) * 1000).toISOString()
      }
    ]
  };
}

export function formatTelegramHtml(
  signal,
  { isTest = false, publicChannel = false, baseUrl = BASE_URL } = {}
) {
  const kindLabel = signal.kind === "cluster" ? "WHALE CLUSTER" : "WHALE PRINT";
  const header = `${isTest ? "[TEST] " : ""}⚡ <b>SHARP ${kindLabel} · Score ${Number(signal.sharpScore || 0)}/100</b>`;
  const liqPct =
    signal.liquidityRatio != null
      ? `${(Number(signal.liquidityRatio) * 100).toFixed(1)}%`
      : "n/a";
  const flagsText =
    Array.isArray(signal.flags) && signal.flags.length ? signal.flags.join(", ") : "NONE";

  let walletLine;
  if (publicChannel) {
    const masked = signal.walletMasked || maskWallet(signal.wallet);
    walletLine =
      signal.kind === "cluster"
        ? `👥 <b>Wallets:</b> ${signal.walletCount} wallets (masked on public feed)`
        : `👛 <b>Wallet:</b> <code>${escapeHtml(masked || "masked")}</code>`;
  } else if (signal.kind === "cluster" && Array.isArray(signal.wallets) && signal.wallets.length) {
    const list = signal.wallets
      .slice(0, 3)
      .map((w) => `<code>${escapeHtml(w.address)}</code> (${formatUsd(w.notionalUsd)})`)
      .join(", ");
    walletLine = `👥 <b>Wallets (${signal.walletCount}):</b> ${list}`;
  } else {
    walletLine = `👛 <b>Wallet:</b> <code>${escapeHtml(signal.wallet || "n/a")}</code>`;
  }

  const lines = [
    header,
    `<b>${escapeHtml(truncateText(signal.question || "Polymarket Signal", 220))}</b>`,
    `📊 <b>${escapeHtml(signal.side)} ${escapeHtml(signal.outcome || "")}</b> · <b>${formatUsd(Number(signal.notionalUsd || 0))}</b> @ <code>${Number(signal.price || 0).toFixed(3)}</code>`,
    `💧 <b>Liquidity %:</b> ${escapeHtml(liqPct)}`,
    walletLine,
    `🏷 <b>Flags:</b> <code>${escapeHtml(flagsText)}</code>`
  ];

  if (publicChannel) {
    lines.push("");
    lines.push(
      `Instant unmasked alerts + Discord Webhook + API ($5/wk USDC): ${baseUrl}`
    );
  } else {
    lines.push(`🔗 <a href="${escapeHtml(baseUrl)}">Open Sharp Radar</a>`);
  }

  return lines.join("\n");
}

export function formatUmaDiscordEmbed(market, { isTest = false, baseUrl = BASE_URL } = {}) {
  const status = String(market.status || "proposed").toUpperCase();
  const flagsText =
    Array.isArray(market.flags) && market.flags.length
      ? market.flags.map((flag) => `\`${flag}\``).join(" · ")
      : "NONE";
  const resolution = market.resolutionSource
    ? truncateText(market.resolutionSource, 280)
    : "n/a";

  return {
    username: "Sharp OracleWatch",
    embeds: [
      {
        title: `${isTest ? "[TEST] " : ""}[${status}] ${truncateText(
          market.question || "Polymarket UMA market",
          180
        )}`,
        url: market.url || baseUrl,
        description: `Dispute score **${Number(market.disputeScore || 0)}/100**\n${flagsText}`,
        color: market.status === "disputed" ? 0xff6b6b : 0x4dd8ff,
        fields: [
          { name: "Challenge spread", value: `${Number(market.challengeSpreadPct || 0).toFixed(2)}%`, inline: true },
          { name: "Dispute rounds", value: String(Number(market.disputeRounds || 0)), inline: true },
          {
            name: "YES / NO",
            value: `${Number(market.yesPrice || 0).toFixed(3)} / ${Number(market.noPrice || 0).toFixed(3)}`,
            inline: true
          },
          { name: "Volume", value: formatUsd(Number(market.volumeUsd || 0)), inline: true },
          { name: "Liquidity", value: formatUsd(Number(market.liquidityUsd || 0)), inline: true },
          {
            name: "UMA bond",
            value: market.umaBond === null || market.umaBond === undefined
              ? "n/a"
              : formatUsd(Number(market.umaBond)),
            inline: true
          },
          { name: "Resolution source", value: resolution, inline: false }
        ],
        footer: {
          text: `Sharp v${VERSION} · OracleWatch · ${baseUrl} · Read-only analytics, not financial advice`
        },
        timestamp: isoOrNow(market.updatedAt)
      }
    ]
  };
}

export function formatUmaTelegramHtml(market, { isTest = false, baseUrl = BASE_URL } = {}) {
  const status = String(market.status || "proposed").toUpperCase();
  const flagsText =
    Array.isArray(market.flags) && market.flags.length ? market.flags.join(", ") : "NONE";
  const lines = [
    `${isTest ? "[TEST] " : ""}${market.status === "disputed" ? "🚨" : "⏳"} <b>SHARP ORACLEWATCH · ${escapeHtml(status)}</b>`,
    `<b>${escapeHtml(truncateText(market.question || "Polymarket UMA market", 220))}</b>`,
    `⚖️ <b>Dispute score:</b> ${Number(market.disputeScore || 0)}/100 · <b>Spread:</b> ${Number(
      market.challengeSpreadPct || 0
    ).toFixed(2)}% · <b>Rounds:</b> ${Number(market.disputeRounds || 0)}`,
    `📊 <b>YES / NO:</b> <code>${Number(market.yesPrice || 0).toFixed(3)}</code> / <code>${Number(
      market.noPrice || 0
    ).toFixed(3)}</code>`,
    `💵 <b>Volume:</b> ${formatUsd(Number(market.volumeUsd || 0))} · <b>Liquidity:</b> ${formatUsd(
      Number(market.liquidityUsd || 0)
    )} · <b>UMA bond:</b> ${
      market.umaBond === null || market.umaBond === undefined
        ? "n/a"
        : formatUsd(Number(market.umaBond))
    }`,
    `🏷 <b>Flags:</b> <code>${escapeHtml(flagsText)}</code>`
  ];
  if (market.resolutionSource) {
    lines.push(`📄 <b>Resolution source:</b> ${escapeHtml(truncateText(market.resolutionSource, 220))}`);
  }
  lines.push(`🔗 <a href="${escapeHtml(market.url || baseUrl)}">Open Polymarket market</a>`);
  lines.push(`<a href="${escapeHtml(baseUrl)}">Sharp OracleWatch</a>`);
  return lines.join("\n");
}

async function sendDiscordRaw(webhookUrl, payload) {
  if (!DISCORD_WEBHOOK_RE.test(String(webhookUrl || ""))) {
    return { channel: "discord", delivered: false, httpStatus: null, error: "Invalid Discord webhook URL" };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await globalThis.fetch(webhookUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": USER_AGENT
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (!response.ok) {
      let detail = "";
      try {
        detail = (await response.text()).slice(0, 160);
      } catch {
        /* ignore */
      }
      return {
        channel: "discord",
        delivered: false,
        httpStatus: response.status,
        error: detail || `Discord HTTP ${response.status}`
      };
    }
    return { channel: "discord", delivered: true, httpStatus: response.status };
  } catch (error) {
    return {
      channel: "discord",
      delivered: false,
      httpStatus: null,
      error: String(error?.message || error).slice(0, 160)
    };
  } finally {
    clearTimeout(timer);
  }
}

async function sendDiscordWebhook(webhookUrl, signal, { isTest = false, baseUrl = BASE_URL } = {}) {
  const payload = formatDiscordEmbed(signal, { isTest, baseUrl });
  return sendDiscordRaw(webhookUrl, payload);
}

async function sendTelegramMessage(botToken, chatId, html) {
  if (!botToken) {
    return {
      channel: "telegram",
      delivered: false,
      httpStatus: null,
      error: "SHARP_TG_BOT_TOKEN is not configured on this deployment."
    };
  }
  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await globalThis.fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": USER_AGENT
      },
      body: JSON.stringify({
        chat_id: chatId,
        text: html,
        parse_mode: "HTML",
        disable_web_page_preview: true
      }),
      signal: controller.signal
    });
    if (!response.ok) {
      let detail = "";
      try {
        detail = (await response.text()).slice(0, 160);
      } catch {
        /* ignore */
      }
      return {
        channel: "telegram",
        delivered: false,
        httpStatus: response.status,
        error: detail || `Telegram HTTP ${response.status}`
      };
    }
    return { channel: "telegram", delivered: true, httpStatus: response.status };
  } catch (error) {
    return {
      channel: "telegram",
      delivered: false,
      httpStatus: null,
      error: String(error?.message || error).slice(0, 160)
    };
  } finally {
    clearTimeout(timer);
  }
}

async function dispatchAlertToSubscriber(sub, signal, env, { isTest = false } = {}) {
  const baseUrl = env.PUBLIC_BASE_URL || BASE_URL;
  const results = [];
  if (sub.discordWebhookUrl) {
    results.push(await sendDiscordWebhook(sub.discordWebhookUrl, signal, { isTest, baseUrl }));
  }
  if (sub.telegramChatId) {
    const html = formatTelegramHtml(signal, { isTest, publicChannel: false, baseUrl });
    results.push(await sendTelegramMessage(env.SHARP_TG_BOT_TOKEN, sub.telegramChatId, html));
  }
  return results;
}

async function dispatchUmaAlertToSubscriber(sub, market, env, { isTest = false } = {}) {
  const baseUrl = env.PUBLIC_BASE_URL || BASE_URL;
  const results = [];
  if (sub.discordWebhookUrl) {
    results.push(
      await sendDiscordRaw(
        sub.discordWebhookUrl,
        formatUmaDiscordEmbed(market, { isTest, baseUrl })
      )
    );
  }
  if (sub.telegramChatId) {
    const html = formatUmaTelegramHtml(market, { isTest, baseUrl });
    results.push(await sendTelegramMessage(env.SHARP_TG_BOT_TOKEN, sub.telegramChatId, html));
  }
  return results;
}

async function handleGetProAlerts(request, env) {
  const auth = await authenticate(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);

  const subId = await deriveSubId(auth.key);
  const raw = await kvGet(env, `${ALERT_SUB_PREFIX}${subId}`);
  let alert = null;
  if (raw) {
    try {
      alert = JSON.parse(raw);
    } catch {
      alert = null;
    }
  }
  return jsonResponse({
    ok: true,
    subId,
    configured: Boolean(alert),
    storage: storageMode(env),
    telegramBotAvailable: Boolean(env.SHARP_TG_BOT_TOKEN),
    expiresAt: new Date(auth.payload.exp * 1000).toISOString(),
    alert
  });
}

async function handleSaveProAlerts(request, env) {
  const auth = await authenticate(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);

  let body;
  try {
    body = await readJson(request);
  } catch (error) {
    return errorResponse(error.status || 400, error.code || "invalid_json", error.message);
  }

  const validated = validateAlertInput(body);
  if (!validated.ok) {
    return errorResponse(validated.status, validated.code, validated.message);
  }

  const subId = await deriveSubId(auth.key);
  const now = nowSec();
  const ttl = Math.max(60, auth.payload.exp - now);
  const record = {
    subId,
    ...validated.config,
    tier: auth.payload.t,
    exp: auth.payload.exp,
    updatedAt: now
  };
  await kvPut(env, `${ALERT_SUB_PREFIX}${subId}`, record, { expirationTtl: ttl });

  return jsonResponse({
    ok: true,
    subId,
    configured: true,
    storage: storageMode(env),
    telegramBotAvailable: Boolean(env.SHARP_TG_BOT_TOKEN),
    expiresAt: new Date(auth.payload.exp * 1000).toISOString(),
    alert: record
  });
}

async function handleDeleteProAlerts(request, env) {
  const auth = await authenticate(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);

  const subId = await deriveSubId(auth.key);
  await kvDelete(env, `${ALERT_SUB_PREFIX}${subId}`);
  return jsonResponse({
    ok: true,
    subId,
    deleted: true,
    storage: storageMode(env)
  });
}

async function handleTestProAlerts(request, env) {
  const auth = await authenticate(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);

  const subId = await deriveSubId(auth.key);
  const raw = await kvGet(env, `${ALERT_SUB_PREFIX}${subId}`);
  if (!raw) {
    return errorResponse(
      404,
      "alert_not_configured",
      "Save a Discord webhook URL or Telegram chat ID via POST /api/pro/alerts before sending a test alert."
    );
  }

  let sub;
  try {
    sub = JSON.parse(raw);
  } catch {
    return errorResponse(500, "corrupt_alert_config", "Stored alert config could not be read.");
  }

  const now = nowSec();
  const testSignal = {
    id: `test:${subId}:${now}`,
    kind: "cluster",
    question: "Sharp Test Alert — Will BTC hit $150k before year end?",
    slug: "",
    outcome: "Yes",
    side: "BUY",
    price: 0.42,
    notionalUsd: 24500,
    liquidityUsd: 180000,
    liquidityRatio: 0.1361,
    wallet: "0x1111111111111111111111111111111111111111",
    walletMasked: "0x1111…1111",
    walletCount: 4,
    wallets: [
      { address: "0x1111111111111111111111111111111111111111", notionalUsd: 11200 },
      { address: "0x2222222222222222222222222222222222222222", notionalUsd: 7800 },
      { address: "0x3333333333333333333333333333333333333333", notionalUsd: 5500 }
    ],
    flags: ["CONVICTION_WHALE", "LIQUIDITY_SHOCK", "WALLET_CLUSTER"],
    sharpScore: 88,
    lastTs: now
  };

  const results = await dispatchAlertToSubscriber(sub, testSignal, env, { isTest: true });
  const delivered = results.some((r) => r.delivered);
  const primary = results.find((r) => r.delivered) || results[0] || { httpStatus: null };

  return jsonResponse(
    {
      ok: delivered,
      subId,
      delivered,
      httpStatus: primary.httpStatus ?? null,
      results
    },
    delivered ? 200 : 502
  );
}

export async function scheduled(event = {}, env = {}, ctx = {}) {
  const now = nowSec();
  const baseUrl = env.PUBLIC_BASE_URL || BASE_URL;
  const summary = {
    ok: true,
    now,
    storage: storageMode(env),
    signalsScanned: 0,
    activeSubscribers: 0,
    expiredSkipped: 0,
    alertsSent: 0,
    duplicatesSkipped: 0,
    umaEligibleSubscribers: 0,
    umaScanned: 0,
    umaCandidates: 0,
    umaAlertsSent: 0,
    umaDuplicatesSkipped: 0,
    publicChannelPosted: false,
    publicChannelRateLimited: false,
    whaleMirrorsPrewarmed: 0,
    errors: []
  };

  let snapshot;
  try {
    snapshot = await loadSnapshot(env);
  } catch (error) {
    summary.ok = false;
    summary.errors.push(`snapshot: ${String(error?.message || error).slice(0, 160)}`);
    return summary;
  }

  const signals = Array.isArray(snapshot?.signals) ? snapshot.signals : [];
  summary.signalsScanned = signals.length;

  // Load Pro subscribers from SHARP_KV (or memory fallback).
  const subKeys = await kvListKeys(env, ALERT_SUB_PREFIX);
  const activeSubs = [];
  for (const key of subKeys) {
    const raw = await kvGet(env, key);
    if (!raw) continue;
    let sub;
    try {
      sub = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!Number.isFinite(Number(sub.exp)) || Number(sub.exp) <= now) {
      summary.expiredSkipped += 1;
      continue;
    }
    if (sub.enabled === false) continue;
    if (!sub.discordWebhookUrl && !sub.telegramChatId) continue;
    activeSubs.push(sub);
  }
  summary.activeSubscribers = activeSubs.length;

  // Dispatch matching signals to active Pro subscribers with 6h signal dedup.
  if (activeSubs.length > 0 && signals.length > 0) {
    const perSubSent = new Map();
    let signalsProcessed = 0;

    for (const signal of signals) {
      if (signalsProcessed >= MAX_SIGNALS_PER_TICK) break;
      const matchingSubs = activeSubs.filter((sub) => {
        const sentCount = perSubSent.get(sub.subId) || 0;
        if (sentCount >= MAX_ALERTS_PER_SUB_PER_TICK) return false;
        return matchesAlertSubscription(signal, sub);
      });
      if (!matchingSubs.length) continue;

      const seenKey = `${ALERT_SEEN_PREFIX}${signal.id}`;
      const alreadySeen = await kvGet(env, seenKey);
      if (alreadySeen) {
        summary.duplicatesSkipped += 1;
        continue;
      }

      let sentForSignal = 0;
      for (const sub of matchingSubs) {
        const results = await dispatchAlertToSubscriber(sub, signal, env, { isTest: false });
        for (const res of results) {
          if (res.delivered) {
            sentForSignal += 1;
            summary.alertsSent += 1;
            perSubSent.set(sub.subId, (perSubSent.get(sub.subId) || 0) + 1);
          } else if (res.error) {
            summary.errors.push(`${sub.subId}:${res.channel}: ${res.error}`);
          }
        }
      }

      if (sentForSignal > 0) {
        await kvPut(env, seenKey, String(now), { expirationTtl: SEEN_TTL_SECONDS });
        signalsProcessed += 1;
      }
    }
  }

  // OracleWatch: UMA disputes + 2-hour challenge-window proposals.
  // Default-on for Pro alert subscribers; set umaAlerts:false to opt out.
  const umaSubs = activeSubs.filter(
    (sub) =>
      sub.umaAlerts !== false &&
      (sub.discordWebhookUrl || sub.telegramChatId)
  );
  summary.umaEligibleSubscribers = umaSubs.length;
  if (umaSubs.length > 0) {
    try {
      const watch = await loadOracleWatch(env);
      summary.umaScanned = watch.opportunities.length;
      const candidates = watch.opportunities.filter(
        (market) =>
          (market.status === "disputed" && market.volumeUsd >= 100000) ||
          (market.status === "proposed" &&
            market.challengeSpreadPct >= 5 &&
            market.volumeUsd >= 25000)
      );
      summary.umaCandidates = candidates.length;
      const perSubUmaSent = new Map();
      let processed = 0;

      for (const market of candidates) {
        if (processed >= MAX_UMA_ALERTS_PER_TICK) break;
        const matchingSubs = umaSubs.filter((sub) => {
          const sentCount = perSubUmaSent.get(sub.subId) || 0;
          if (sentCount >= MAX_UMA_ALERTS_PER_SUB_PER_TICK) return false;
          if (
            sub.umaMinScore !== null &&
            sub.umaMinScore !== undefined &&
            Number.isFinite(Number(sub.umaMinScore)) &&
            market.disputeScore < Number(sub.umaMinScore)
          ) {
            return false;
          }
          return true;
        });
        if (!matchingSubs.length) continue;

        const seenKey = `${UMA_SEEN_PREFIX}${market.id}:${market.status}:${market.disputeRounds}`;
        if (await kvGet(env, seenKey)) {
          summary.umaDuplicatesSkipped += 1;
          continue;
        }

        let sentForMarket = 0;
        for (const sub of matchingSubs) {
          const results = await dispatchUmaAlertToSubscriber(sub, market, env, {
            isTest: false
          });
          for (const res of results) {
            if (res.delivered) {
              sentForMarket += 1;
              summary.umaAlertsSent += 1;
              perSubUmaSent.set(sub.subId, (perSubUmaSent.get(sub.subId) || 0) + 1);
            } else if (res.error) {
              summary.errors.push(`${sub.subId}:${res.channel}: ${res.error}`);
            }
          }
        }

        if (sentForMarket > 0) {
          await kvPut(env, seenKey, String(now), { expirationTtl: SEEN_TTL_SECONDS });
          processed += 1;
        }
      }
    } catch (error) {
      summary.errors.push(`uma: ${String(error?.message || error).slice(0, 160)}`);
    }
  }

  // Free Public Telegram Alpha Funnel Channel (max 1 post per 60 min, sharpScore >= 72).
  if (env.PUBLIC_TG_CHANNEL_ID && env.SHARP_TG_BOT_TOKEN && signals.length > 0) {
    const lastTsRaw = await kvGet(env, PUBLIC_CHANNEL_LAST_TS_KEY);
    const lastTs = lastTsRaw ? Number(lastTsRaw) : 0;
    if (lastTs && now - lastTs < PUBLIC_CHANNEL_COOLDOWN_SECONDS) {
      summary.publicChannelRateLimited = true;
    } else {
      for (const signal of signals) {
        if (Number(signal.sharpScore || 0) < PUBLIC_CHANNEL_MIN_SCORE) continue;
        const pubSeenKey = `${PUBLIC_SEEN_PREFIX}${signal.id}`;
        if (await kvGet(env, pubSeenKey)) continue;
        const html = formatTelegramHtml(signal, {
          isTest: false,
          publicChannel: true,
          baseUrl
        });
        const res = await sendTelegramMessage(
          env.SHARP_TG_BOT_TOKEN,
          env.PUBLIC_TG_CHANNEL_ID,
          html
        );
        if (res.delivered) {
          summary.publicChannelPosted = true;
          await kvPut(env, PUBLIC_CHANNEL_LAST_TS_KEY, String(now), {
            expirationTtl: 24 * 3600
          });
          await kvPut(env, pubSeenKey, String(now), {
            expirationTtl: SEEN_TTL_SECONDS
          });
        } else if (res.error) {
          summary.errors.push(`public_channel: ${res.error}`);
        }
        break;
      }
    }
  }

  // Politely pre-warm top 5 ranked whale wallet mirrors into SHARP_KV (<= 5 fetches, skips fresh < 30m).
  if (isKvBound(env)) {
    try {
      const lb = await loadWhaleLeaderboard(env, { timePeriod: "week", limit: WALLET_MIRROR_PREWARM_LIMIT, sortBy: "PNL" });
      if (Array.isArray(lb?.whales) && lb.whales.length > 0) {
        const warm = await prewarmTopWhaleMirrors(lb.whales, env);
        summary.whaleMirrorsPrewarmed = warm.warmed;
      }
    } catch {
      /* best-effort mirror pre-warming; never fail cron tick */
    }
  }

  return summary;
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

function optionalNumberParam(params, name) {
  const raw = params.get(name);
  if (raw === null || raw === "") return { ok: true, value: 0 };
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return { ok: false, value: 0 };
  return { ok: true, value };
}

function disputesCsvResponse(markets, extraHeaders = {}) {
  const columns = [
    "rank",
    "id",
    "slug",
    "question",
    "status",
    "disputeScore",
    "challengeSpreadPct",
    "disputeRounds",
    "proposalCount",
    "yesPrice",
    "noPrice",
    "dominantPrice",
    "volumeUsd",
    "liquidityUsd",
    "umaBond",
    "umaReward",
    "endDate",
    "updatedAt",
    "resolutionSource",
    "flags",
    "url"
  ];
  const rows = [columns.join(",")];
  markets.forEach((market, index) => {
    const values = {
      rank: index + 1,
      id: market.id,
      slug: market.slug,
      question: market.question,
      status: market.status,
      disputeScore: market.disputeScore,
      challengeSpreadPct: market.challengeSpreadPct,
      disputeRounds: market.disputeRounds,
      proposalCount: market.proposalCount,
      yesPrice: market.yesPrice,
      noPrice: market.noPrice,
      dominantPrice: market.dominantPrice,
      volumeUsd: market.volumeUsd,
      liquidityUsd: market.liquidityUsd,
      umaBond: market.umaBond,
      umaReward: market.umaReward,
      endDate: market.endDate,
      updatedAt: market.updatedAt,
      resolutionSource: market.resolutionSource,
      flags: market.flags.join("|"),
      url: market.url
    };
    rows.push(columns.map((column) => csvCell(values[column])).join(","));
  });
  const date = new Date().toISOString().slice(0, 10);
  return new Response(rows.join("\n"), {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="sharp-disputes-${date}.csv"`,
      "cache-control": "no-store",
      ...CORS,
      ...extraHeaders
    }
  });
}

async function handleDisputes(request, env) {
  const url = new URL(request.url);
  const header = request.headers.get("authorization") || "";
  let auth = null;
  if (header) {
    auth = await authenticate(request, env);
    if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);
  }
  const pro = Boolean(auth?.ok);

  let watch;
  try {
    watch = await loadOracleWatch(env);
  } catch (error) {
    return errorResponse(
      502,
      "upstream_unavailable",
      "Polymarket UMA dispute data is temporarily unavailable. Try again in a moment.",
      { detail: String(error?.message || error).slice(0, 180) }
    );
  }

  let selected;
  let filters = null;
  if (pro) {
    const status = String(url.searchParams.get("status") || "all").toLowerCase();
    if (!["all", "disputed", "proposed"].includes(status)) {
      return errorResponse(
        400,
        "invalid_status",
        "status must be one of: all, disputed, proposed."
      );
    }
    const minVolume = optionalNumberParam(url.searchParams, "min_volume");
    if (!minVolume.ok) {
      return errorResponse(400, "invalid_min_volume", "min_volume must be a non-negative number.");
    }
    const minSpread = optionalNumberParam(url.searchParams, "min_spread");
    if (!minSpread.ok) {
      return errorResponse(400, "invalid_min_spread", "min_spread must be a non-negative number.");
    }
    const limit = intParam(url.searchParams.get("limit"), 50, 1, 50);
    selected = watch.opportunities
      .filter((market) => status === "all" || market.status === status)
      .filter((market) => market.volumeUsd >= minVolume.value)
      .filter((market) => market.challengeSpreadPct >= minSpread.value)
      .slice(0, limit);
    filters = {
      status,
      min_volume: minVolume.value,
      min_spread: minSpread.value,
      limit
    };
    if (String(url.searchParams.get("format") || "json").toLowerCase() === "csv") {
      return disputesCsvResponse(selected);
    }
  } else {
    selected = watch.opportunities.slice(0, 8);
  }

  const body = {
    ok: true,
    service: SERVICE,
    version: VERSION,
    tier: pro ? auth.payload.t : "free",
    updatedAt: watch.summary.updatedAt,
    fetchedAt: watch.fetchedAt,
    summary: {
      ...watch.summary,
      returned: selected.length,
      available: watch.opportunities.length
    },
    sources: watch.sources,
    filters,
    count: selected.length,
    opportunities: selected,
    disclaimer:
      "Public read-only UMA optimistic-oracle analytics. Not financial advice. No trading, custody, or execution."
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
      message:
        "Unlock all 50 UMA disputes, CSV export & instant Discord/Telegram dispute alerts with Pro.",
      plans: PLANS,
      checkout: "POST /api/checkout with { chain, plan, payerAddress? }",
      activate: "POST /api/activate with { checkoutToken, txHash }",
      proEndpoint: "GET /api/disputes with Authorization: Bearer sharp_..."
    };
  }

  return jsonResponse(body, 200, {
    "cache-control": pro ? "no-store" : "public, max-age=15"
  });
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

function csvResponse(signals, extraHeaders = {}) {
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
      ...CORS,
      ...extraHeaders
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
    stale: snapshot.stale === true,
    ...(snapshot.stale
      ? {
          staleAgeSeconds: snapshot.staleAgeSeconds,
          staleSource: snapshot.staleSource
        }
      : {}),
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
      checkout: "POST /api/checkout with { chain, plan, payerAddress? }",
      activate: "POST /api/activate with { checkoutToken, txHash }",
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
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    },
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
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    },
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
  },
  {
    name: "get_uma_disputes",
    description:
      "Free OracleWatch feed: live Polymarket UMA optimistic-oracle disputes and proposed resolutions, ranked by disputeScore with challenge spread, dispute rounds, YES/NO odds, volume, liquidity, UMA bond, and flags.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    },
    inputSchema: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: ["all", "disputed", "proposed"],
          default: "all",
          description: "Filter by UMA resolution status."
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 20,
          default: 8,
          description: "Number of OracleWatch opportunities to return (max 20)."
        },
        min_volume: {
          type: "number",
          minimum: 0,
          default: 0,
          description: "Minimum market volume in USD."
        }
      },
      additionalProperties: false
    }
  },
  {
    name: "sharp_scan_whales",
    description:
      "Free live Polymarket whale print scanner. Returns recent large single-wallet trades ranked by Sharp conviction score, filterable by min_usd, limit, and keyword query.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    },
    inputSchema: {
      type: "object",
      properties: {
        min_usd: {
          type: "number",
          minimum: 0,
          default: 0,
          description: "Minimum whale trade notional in USD."
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 25,
          default: 10,
          description: "Maximum number of whale prints to return (1-25)."
        },
        query: {
          type: "string",
          description: "Optional market question or slug keyword filter."
        }
      },
      additionalProperties: false
    }
  },
  {
    name: "sharp_scan_clusters",
    description:
      "Free Polymarket multi-wallet smart-money convergence detector. Returns coordinated wallet clusters entering the same market/side within a tight window.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    },
    inputSchema: {
      type: "object",
      properties: {
        min_wallets: {
          type: "integer",
          minimum: 2,
          maximum: 50,
          default: 2,
          description: "Minimum distinct wallets in the cluster."
        },
        min_usd: {
          type: "number",
          minimum: 0,
          default: 0,
          description: "Minimum combined cluster notional in USD."
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 20,
          default: 10,
          description: "Maximum number of clusters to return (1-20)."
        },
        query: {
          type: "string",
          description: "Optional market question or slug keyword filter."
        }
      },
      additionalProperties: false
    }
  },
  {
    name: "sharp_scan_uma_disputes",
    description:
      "Free Polymarket UMA Optimistic Oracle dispute & challenge-window radar. Ranked by disputeScore with YES/NO odds, challenge spread, rounds, volume, and UMA bond.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    },
    inputSchema: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: ["all", "disputed", "proposed"],
          default: "all",
          description: "Filter by UMA resolution status."
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 20,
          default: 10,
          description: "Maximum number of UMA disputes to return (1-20)."
        },
        min_volume: {
          type: "number",
          minimum: 0,
          default: 0,
          description: "Minimum market volume in USD."
        }
      },
      additionalProperties: false
    }
  },
  {
    name: "sharp_orderbook_sizing",
    description:
      "Live Polymarket CLOB V2 orderbook depth, VWAP fill simulation, slippage (bps), and optional EV / Quarter-Kelly position sizing for a market tokenId, conditionId, or slug.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    },
    inputSchema: {
      type: "object",
      properties: {
        tokenId: { type: "string", description: "Numeric Polymarket outcome tokenId / positionId." },
        slug: { type: "string", description: "Polymarket market slug (alternative to tokenId)." },
        conditionId: { type: "string", description: "Polymarket conditionId (alternative to tokenId)." },
        outcome: { type: "string", default: "Yes", description: "Outcome label when resolving by slug/conditionId." },
        side: { type: "string", enum: ["BUY", "SELL"], default: "BUY", description: "Order side to simulate." },
        usd: { type: "number", minimum: 1, default: 100, description: "Notional order size in USD to simulate." },
        true_prob: { type: "number", minimum: 0.001, maximum: 0.999, description: "Optional estimated true probability (0-1) to compute EV and Quarter-Kelly sizing." }
      },
      additionalProperties: false
    }
  },
  {
    name: "sharp_build_clob_v2_order",
    description:
      "Builds an unsigned non-custodial Polymarket CLOB V2 EIP-712 Order payload with Sharp's live builderCode (15 bps taker / 5 bps maker transparent disclosure) for local wallet signing.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true
    },
    inputSchema: {
      type: "object",
      properties: {
        tokenId: { type: "string", description: "Numeric Polymarket outcome tokenId / positionId." },
        slug: { type: "string", description: "Polymarket market slug (alternative to tokenId)." },
        conditionId: { type: "string", description: "Polymarket conditionId (alternative to tokenId)." },
        outcome: { type: "string", default: "Yes", description: "Outcome label when resolving by slug/conditionId." },
        side: { type: "string", enum: ["BUY", "SELL"], default: "BUY", description: "Order side." },
        price: { type: "number", minimum: 0.001, maximum: 0.999, description: "Limit price between 0 and 1." },
        usd: { type: "number", minimum: 0.01, description: "Order notional in USD (provide usd or shares)." },
        shares: { type: "number", minimum: 0.01, description: "Order share quantity (provide usd or shares)." },
        orderType: { type: "string", enum: ["GTC", "FAK"], default: "GTC", description: "Order time-in-force (GTC maker or FAK taker)." },
        signatureType: { type: "integer", enum: [0, 1, 2], default: 0, description: "Polymarket signatureType (0=EOA, 1=PolyProxy, 2=Safe)." },
        maker: { type: "string", description: "Optional Polygon maker address (0x...)." },
        signer: { type: "string", description: "Optional Polygon signer address (0x...)." }
      },
      required: ["price"],
      additionalProperties: false
    }
  },
  {
    name: "sharp_top_whales",
    description:
      "Returns the top profitable Polymarket whales from Data API v2 leaderboard (weekly, daily, monthly, or all-time) with PnL, volume, wallet address, and 1-click Copy Whale mirror URLs.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    },
    inputSchema: {
      type: "object",
      properties: {
        time_period: {
          type: "string",
          enum: ["day", "week", "month", "all"],
          default: "week",
          description: "Leaderboard time window."
        },
        sort_by: {
          type: "string",
          enum: ["PNL", "VOLUME"],
          default: "PNL",
          description: "Sort whales by PNL or VOLUME."
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 25,
          default: 15,
          description: "Number of top whales to return (1-25)."
        }
      },
      additionalProperties: false
    }
  },
  {
    name: "sharp_mirror_wallet",
    description:
      "Inspects any Polymarket 0x wallet's live open positions (market title, slug, outcome, tokenId, size, avgPrice, curPrice, cashPnl, percentPnl, endDate) plus ready-to-use CLOB V2 Quick Trade mirror parameters.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    },
    inputSchema: {
      type: "object",
      properties: {
        address: {
          type: "string",
          description: "Polygon/Polymarket wallet address (0x followed by 40 hex chars)."
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          default: 20,
          description: "Maximum open positions to return (1-50)."
        },
        sort_by: {
          type: "string",
          enum: ["CURRENT_VALUE", "CASHPNL", "PERCENTPNL", "SIZE"],
          default: "CURRENT_VALUE",
          description: "Position sort order."
        }
      },
      required: ["address"],
      additionalProperties: false
    }
  },
  {
    name: "sharp_perps_funding",
    description:
      "Free live Polymarket Perpetuals (89 markets) funding rates (1h & annualized APR), mark/index price, Open Interest (USD), and Long/Short trader counts across Pre-IPO, GPU & Commodity, Equities, Indices, and Crypto.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    },
    inputSchema: {
      type: "object",
      properties: {
        category: {
          type: "string",
          enum: ["all", "pre_ipo", "commodity", "equity", "crypto", "index"],
          default: "all",
          description: "Filter Polymarket Perps by category."
        },
        sort: {
          type: "string",
          enum: ["apr", "oi"],
          default: "apr",
          description: "Sort by absolute annualized funding APR (apr) or Open Interest USD (oi)."
        },
        symbol: {
          type: "string",
          description: "Optional symbol substring filter (e.g. H100, OPENAI, BTC, NVDA)."
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 100,
          default: 25,
          description: "Maximum Polymarket Perps markets to return (1-100)."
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

async function mcpHandleInBandX402(id, params, args, request, env, path, handler, queryKeys) {
  const metaPayment = params?._meta && typeof params._meta === "object" ? params._meta["x402/payment"] : undefined;
  const hdrSig = request.headers.get("PAYMENT-SIGNATURE");
  const hdrLegacy = request.headers.get("X-PAYMENT");
  if (metaPayment === undefined && !hdrSig && !hdrLegacy && args?.payWithX402 !== true) return null;
  const u = new URL(request.url);
  u.pathname = path;
  u.search = "";
  for (const k of queryKeys) {
    if (args[k] !== undefined && args[k] !== null && args[k] !== "") u.searchParams.set(k, String(args[k]));
  }
  const synthHeaders = new Headers({ Accept: "application/json" });
  if (metaPayment !== undefined && metaPayment !== null) {
    if (typeof metaPayment === "string" && metaPayment.trim()) synthHeaders.set("PAYMENT-SIGNATURE", metaPayment.trim());
    else if (typeof metaPayment === "object" && !Array.isArray(metaPayment)) synthHeaders.set("PAYMENT-SIGNATURE", x402Base64Json(metaPayment));
    else synthHeaders.set("PAYMENT-SIGNATURE", "invalid");
  } else if (hdrSig) {
    synthHeaders.set("PAYMENT-SIGNATURE", hdrSig);
  } else if (hdrLegacy) {
    synthHeaders.set("X-PAYMENT", hdrLegacy);
  }
  const res = await handler(new Request(u.toString(), { method: "GET", headers: synthHeaders }), env);
  let data = {};
  try { data = await res.json(); } catch { data = { ok: false, error: "invalid_x402_response" }; }
  if (res.status >= 200 && res.status < 300) {
    const out = mcpToolResult(data, false);
    const pr = res.headers.get("PAYMENT-RESPONSE") || res.headers.get("X-PAYMENT-RESPONSE");
    if (pr) {
      try { out._meta = { "x402/payment-response": x402DecodeJsonBase64(pr) }; } catch { out._meta = { "x402/payment-response": { raw: pr } }; }
    }
    return mcpOk(id, out);
  }
  const errOut = mcpToolResult(data, true);
  if (res.status === 402) errOut._meta = { "x402/error": data };
  return mcpOk(id, errOut);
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
        "Sharp exposes Polymarket whale prints (sharp_scan_whales), multi-wallet clusters (sharp_scan_clusters), top weekly whales leaderboard (sharp_top_whales), live wallet position mirroring (sharp_mirror_wallet), UMA OracleWatch disputes (sharp_scan_uma_disputes), Polymarket Perpetuals 89-market funding & OI (sharp_perps_funding), CLOB V2 orderbook EV/Quarter-Kelly sizing (sharp_orderbook_sizing), and unsigned non-custodial CLOB V2 order payloads with Sharp builderCode (sharp_build_clob_v2_order). Legacy get_sharp_signals, get_uma_disputes, and get_pro_signals remain supported."
    });
  }
  if (method === "ping") return mcpOk(id, {});
  if (method === "tools/list") return mcpOk(id, { tools: MCP_TOOLS });

  if (method === "tools/call") {
    const name = params?.name;
    const args = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};
    const allowedTools = [
      "get_sharp_signals",
      "get_pro_signals",
      "get_uma_disputes",
      "sharp_scan_whales",
      "sharp_scan_clusters",
      "sharp_scan_uma_disputes",
      "sharp_orderbook_sizing",
      "sharp_build_clob_v2_order",
      "sharp_top_whales",
      "sharp_mirror_wallet",
      "sharp_perps_funding"
    ];
    if (!allowedTools.includes(name)) {
      return mcpErr(id, -32602, `Unknown tool: ${String(name)}`);
    }

    if (name === "sharp_perps_funding") {
      const category = normalizePerpsCategory(args.category || "all");
      const allowedCats = ["all", "pre_ipo", "commodity", "equity", "crypto", "index"];
      if (!allowedCats.includes(category)) {
        return mcpErr(id, -32602, "category must be one of: all, pre_ipo, commodity, equity, crypto, index.");
      }
      const sort = String(args.sort || "apr").trim().toLowerCase();
      if (!["apr", "oi"].includes(sort)) {
        return mcpErr(id, -32602, "sort must be apr or oi.");
      }
      const symbol = typeof args.symbol === "string" ? args.symbol.trim() : "";
      const limit = intParam(args.limit, 25, 1, 100);
      const data = await loadPolymarketPerps(env, { useCache: true });
      const filtered = filterAndSortPerps(data, { category, sort, symbol, limit });
      return mcpOk(id, mcpToolResult({ tier: "free", ...filtered }));
    }

    if (name === "sharp_top_whales") {
      const timePeriod = String(args.time_period || "week").toLowerCase();
      if (!["day", "week", "month", "all"].includes(timePeriod)) {
        return mcpErr(id, -32602, "time_period must be one of: day, week, month, all.");
      }
      const sortBy = String(args.sort_by || "PNL").toUpperCase();
      if (!["PNL", "VOLUME"].includes(sortBy)) {
        return mcpErr(id, -32602, "sort_by must be PNL or VOLUME.");
      }
      const limit = intParam(args.limit, 15, 1, 25);
      const lb = await loadWhaleLeaderboard(env, { timePeriod, limit, sortBy });
      const whales = (lb.whales || []).map(enrichSharpMcpItem);
      return mcpOk(
        id,
        mcpToolResult({
          tier: "free",
          timePeriod: lb.timePeriod,
          sortBy: lb.sortBy,
          count: whales.length,
          whales,
          stale: lb.stale,
          degraded: lb.degraded,
          ...(lb.warning ? { warning: lb.warning } : {}),
          builder: getBuilderConfig(env),
          terminalUrl: SHARP_COPY_WHALES_URL
        })
      );
    }

    if (name === "sharp_mirror_wallet") {
      const address = String(args.address || "").trim();
      if (!BASE_ADDRESS_RE.test(address)) {
        return mcpErr(id, -32602, "address must be a valid 0x-prefixed 40-hex-character EVM wallet address.");
      }
      const limit = intParam(args.limit, 20, 1, 50);
      const sortBy = String(args.sort_by || "CURRENT_VALUE").toUpperCase();
      try {
        const mirror = await loadWalletMirror(address, env, { limit, sortBy });
        const positions = Array.isArray(mirror.positions)
          ? mirror.positions.map(enrichSharpMcpItem)
          : mirror.positions;
        const copyWhaleUrl = buildSharpCopyWhaleUrl(mirror.address || address);
        return mcpOk(
          id,
          mcpToolResult({
            tier: "free",
            ...mirror,
            positions,
            ...(copyWhaleUrl ? { copyWhaleUrl } : {}),
            terminalUrl: SHARP_COPY_WHALES_URL,
            builder: getBuilderConfig(env)
          })
        );
      } catch (err) {
        return mcpErr(id, -32603, `Failed to load wallet positions: ${String(err?.message || err).slice(0, 140)}`);
      }
    }

    if (name === "get_uma_disputes" || name === "sharp_scan_uma_disputes") {
      const defaultLimit = name === "sharp_scan_uma_disputes" ? 10 : 8;
      const status = String(args.status || "all").toLowerCase();
      if (!["all", "disputed", "proposed"].includes(status)) {
        return mcpErr(id, -32602, "status must be one of: all, disputed, proposed.");
      }
      const limit = intParam(args.limit, defaultLimit, 1, 20);
      const minVolume = Math.max(0, toNum(args.min_volume));
      let watch;
      try {
        watch = await loadOracleWatch(env);
      } catch {
        return mcpErr(id, -32603, "Polymarket UMA dispute data is temporarily unavailable.");
      }
      const opportunities = watch.opportunities
        .filter((market) => status === "all" || market.status === status)
        .filter((market) => market.volumeUsd >= minVolume)
        .slice(0, limit);
      return mcpOk(
        id,
        mcpToolResult({
          tier: "free",
          count: opportunities.length,
          summary: {
            ...watch.summary,
            returned: opportunities.length,
            available: watch.opportunities.length
          },
          filters: { status, limit, min_volume: minVolume },
          opportunities,
          ...(name === "sharp_scan_uma_disputes" ? { builder: getBuilderConfig(env) } : {})
        })
      );
    }

    if (name === "sharp_orderbook_sizing") {
      const side = String(args.side || "BUY").toUpperCase();
      if (!["BUY", "SELL"].includes(side)) {
        return mcpErr(id, -32602, "side must be BUY or SELL.");
      }
      const usd = Math.max(1, toNum(args.usd || 100));
      const trueProb =
        args.true_prob !== undefined && args.true_prob !== null && args.true_prob !== ""
          ? toNum(args.true_prob)
          : null;
      if (trueProb !== null && !(trueProb > 0 && trueProb < 1)) {
        return mcpErr(id, -32602, "true_prob must be strictly between 0 and 1.");
      }
      try {
        const resolved = await resolveTokenForTrade({
          tokenId: args.tokenId,
          slug: args.slug,
          conditionId: args.conditionId,
          outcome: args.outcome || "Yes"
        });
        const bookRes = await globalThis.fetch(
          `${POLY_CLOB_URL}/book?token_id=${encodeURIComponent(resolved.tokenId)}`,
          { headers: { "user-agent": USER_AGENT, accept: "application/json" } }
        );
        if (!bookRes.ok) {
          return mcpErr(id, -32603, `Polymarket CLOB orderbook returned HTTP ${bookRes.status}.`);
        }
        const book = await bookRes.json();
        const builder = getBuilderConfig(env);
        const analysis = analyzeClobOrderbook(book, {
          side,
          usd,
          trueProb,
          builderFeeBps: builder.takerFeeBps
        });
        const market = resolved.market ? enrichSharpMcpItem(resolved.market) : resolved.market;
        const quickTradeUrl = buildSharpQuickTradeUrl(resolved.market?.slug || args.slug);
        return mcpOk(
          id,
          mcpToolResult({
            tier: "free",
            market,
            ...(quickTradeUrl ? { quickTradeUrl } : {}),
            terminalUrl: SHARP_TERMINAL_URL,
            ...analysis,
            builder
          })
        );
      } catch (error) {
        const msg = String(error?.message || error);
        return mcpErr(id, error?.status === 400 ? -32602 : -32603, msg);
      }
    }

    if (name === "sharp_build_clob_v2_order") {
      const side = String(args.side || "BUY").toUpperCase();
      if (!["BUY", "SELL"].includes(side)) {
        return mcpErr(id, -32602, "side must be BUY or SELL.");
      }
      const price = toNum(args.price);
      if (!(price > 0 && price < 1)) {
        return mcpErr(id, -32602, "price must be strictly between 0 and 1.");
      }
      const orderType = String(args.orderType || "GTC").toUpperCase();
      if (!["GTC", "FAK"].includes(orderType)) {
        return mcpErr(id, -32602, "orderType must be GTC or FAK.");
      }
      const signatureType = Number(args.signatureType ?? 0);
      if (![0, 1, 2].includes(signatureType)) {
        return mcpErr(id, -32602, "signatureType must be 0, 1, or 2.");
      }
      const maker = String(args.maker || "").trim();
      const signer = String(args.signer || "").trim();
      if (maker && !BASE_ADDRESS_RE.test(maker)) {
        return mcpErr(id, -32602, "maker must be a valid 0x Polygon address.");
      }
      if (signer && !BASE_ADDRESS_RE.test(signer)) {
        return mcpErr(id, -32602, "signer must be a valid 0x Polygon address.");
      }
      try {
        const payload = await buildUnsignedClobV2Order(
          {
            tokenId: args.tokenId,
            slug: args.slug,
            conditionId: args.conditionId,
            outcome: args.outcome || "Yes",
            side,
            price,
            usd: args.usd !== undefined ? toNum(args.usd) : null,
            shares: args.shares !== undefined ? toNum(args.shares) : null,
            orderType,
            signatureType,
            maker,
            signer
          },
          env
        );
        const market = payload.market ? enrichSharpMcpItem(payload.market) : payload.market;
        const quickTradeUrl = buildSharpQuickTradeUrl(payload.market?.slug || args.slug);
        return mcpOk(
          id,
          mcpToolResult({
            ...payload,
            market,
            ...(quickTradeUrl ? { quickTradeUrl } : {}),
            terminalUrl: SHARP_TERMINAL_URL
          })
        );
      } catch (error) {
        const msg = String(error?.message || error);
        return mcpErr(id, error?.status === 400 ? -32602 : -32603, msg);
      }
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
        .map((signal) => enrichSharpMcpItem(publicSignal(signal, { pro: false })));
      return mcpOk(
        id,
        mcpToolResult({
          tier: "free",
          count: signals.length,
          stats: snapshot.stats,
          signals,
          terminalUrl: SHARP_TERMINAL_URL
        })
      );
    }

    if (name === "sharp_scan_whales") {
      const minUsd = Math.max(0, toNum(args.min_usd));
      const limit = intParam(args.limit, 10, 1, 25);
      const query = String(args.query || "").trim().toLowerCase();
      const whales = snapshot.signals
        .filter((s) => s.kind === "trade")
        .filter((s) => Number(s.notionalUsd || 0) >= minUsd)
        .filter(
          (s) =>
            !query ||
            String(s.question || "").toLowerCase().includes(query) ||
            String(s.slug || "").toLowerCase().includes(query)
        )
        .slice(0, limit)
        .map((s) => enrichSharpMcpItem(publicSignal(s, { pro: false })));
      return mcpOk(
        id,
        mcpToolResult({
          tier: "free",
          count: whales.length,
          filters: { min_usd: minUsd, limit, query: query || null },
          stats: snapshot.stats,
          whales,
          builder: getBuilderConfig(env),
          terminalUrl: SHARP_COPY_WHALES_URL
        })
      );
    }

    if (name === "sharp_scan_clusters") {
      const minWallets = intParam(args.min_wallets, 2, 2, 50);
      const minUsd = Math.max(0, toNum(args.min_usd));
      const limit = intParam(args.limit, 10, 1, 20);
      const query = String(args.query || "").trim().toLowerCase();
      const clusters = snapshot.signals
        .filter((s) => s.kind === "cluster")
        .filter((s) => Number(s.walletCount || 0) >= minWallets)
        .filter((s) => Number(s.notionalUsd || 0) >= minUsd)
        .filter(
          (s) =>
            !query ||
            String(s.question || "").toLowerCase().includes(query) ||
            String(s.slug || "").toLowerCase().includes(query)
        )
        .slice(0, limit)
        .map((s) => enrichSharpMcpItem(publicSignal(s, { pro: false })));
      return mcpOk(
        id,
        mcpToolResult({
          tier: "free",
          count: clusters.length,
          filters: { min_wallets: minWallets, min_usd: minUsd, limit, query: query || null },
          stats: snapshot.stats,
          clusters,
          builder: getBuilderConfig(env),
          terminalUrl: SHARP_TERMINAL_URL
        })
      );
    }

    const header = request.headers.get("authorization") || "";
    const headerKey = header.match(/^Bearer\s+(sharp_[A-Za-z0-9_\-.]+)$/i)?.[1];
    const token = headerKey || String(args.apiKey || "");
    if (!token) {
      const x402Out = await mcpHandleInBandX402(
        id, params, args, request, env, X402_WHALES_PATH, handleX402Whales,
        ["minUsd", "minScore", "query", "kind", "flag", "limit"]
      );
      if (x402Out) return x402Out;
      return mcpErr(
        id,
        -32001,
        "A Sharp Pro key is required (Authorization: Bearer sharp_... or arguments.apiKey), OR pay $0.01 USDC per call natively in-band via params._meta['x402/payment'] (call with payWithX402: true for the x402 v2 challenge)."
      );
    }
    const signingSecret = getSigningSecret(env);
    if (!signingSecret) {
      return mcpErr(id, -32603, "Pro auth is not configured on this deployment.");
    }
    const verified = await verifyKey(token, signingSecret);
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

async function isRootJsonRpcPost(request) {
  const ct = (request.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("application/json")) return true;
  try {
    const raw = (await request.clone().text()).trim();
    return (raw.startsWith("{") || raw.startsWith("[")) && raw.includes('"jsonrpc"');
  } catch {
    return false;
  }
}

const SHARP_TERMINAL_URL = "https://sharp.monis.dpdns.org/";
const SHARP_COPY_WHALES_URL = "https://sharp.monis.dpdns.org/copy-whales";

function buildSharpQuickTradeUrl(slug) {
  const s = String(slug || "").trim();
  return s ? `https://sharp.monis.dpdns.org/?slug=${encodeURIComponent(s)}` : null;
}

function buildSharpCopyWhaleUrl(addr) {
  const a = String(addr || "").trim();
  if (!a || a.includes("…") || a.includes("...")) return null;
  return `https://sharp.monis.dpdns.org/?tab=copy&whale=${encodeURIComponent(a)}`;
}

function enrichSharpMcpItem(item) {
  if (!item || typeof item !== "object") return item;
  const slug = item.slug || item.marketSlug || item.eventSlug || item.market?.slug || "";
  const addr = item.wallet || item.address || item.proxyWallet || "";
  const quickTradeUrl = buildSharpQuickTradeUrl(slug);
  const copyWhaleUrl = buildSharpCopyWhaleUrl(addr);
  if (!quickTradeUrl && !copyWhaleUrl) return item;
  return {
    ...item,
    ...(quickTradeUrl ? { quickTradeUrl } : {}),
    ...(copyWhaleUrl ? { copyWhaleUrl } : {})
  };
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
      "Prediction-market sharp-move, whale-cluster, and UMA OracleWatch intelligence from 100% public, read-only Polymarket data. Free headline tier; self-verifying on-chain USDC Pro passes.",
    contact: { name: "Sharp Radar", email: "tonicaeleana20071994@outlook.com", url: BASE_URL }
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
    "/api/disputes": {
      get: {
        summary: "OracleWatch — live UMA disputes and 2-hour challenge windows",
        description:
          "Free tier returns the top 8 UMA disputes/proposals plus the full aggregate summary. A valid Pro Bearer key returns up to 50 opportunities with status, min_volume, min_spread filters, and CSV export.",
        security: [{}, { bearerAuth: [] }],
        parameters: [
          {
            name: "status",
            in: "query",
            schema: { type: "string", enum: ["all", "disputed", "proposed"], default: "all" }
          },
          { name: "min_volume", in: "query", schema: { type: "number", minimum: 0 } },
          { name: "min_spread", in: "query", schema: { type: "number", minimum: 0 } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50 } },
          { name: "format", in: "query", schema: { type: "string", enum: ["json", "csv"] } }
        ],
        responses: {
          "200": { description: "OracleWatch envelope (JSON or CSV)" },
          "400": { description: "Invalid status or numeric filter" },
          "401": { description: "Supplied Pro key is missing, expired, or invalid" },
          "502": { description: "Polymarket UMA upstream unavailable" }
        }
      }
    },
    "/api/perps": {
      get: {
        summary: "Polymarket Perps (89 markets) live 1h & annualized funding APR, mark price, OI USD, and L/S trader counts",
        parameters: [
          { name: "category", in: "query", schema: { type: "string", enum: ["all", "pre_ipo", "commodity", "equity", "crypto", "index"] } },
          { name: "sort", in: "query", schema: { type: "string", enum: ["apr", "oi"] } },
          { name: "symbol", in: "query", schema: { type: "string" } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200 } }
        ],
        responses: {
          "200": { description: "Polymarket Perps funding & Open Interest feed" },
          "400": { description: "Invalid sort parameter" }
        }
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
    "/api/pro/alerts": {
      get: {
        summary: "Get current Pro push alert subscription",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": { description: "Current alert config" },
          "401": { description: "Missing, expired, or invalid key" }
        }
      },
      post: {
        summary: "Create or update Pro Discord Webhook / Telegram push alert subscription",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  discordWebhookUrl: {
                    type: "string",
                    pattern: "^https://(discord\\.com|discordapp\\.com)/api/webhooks/\\d+/[A-Za-z0-9_-]+$"
                  },
                  telegramChatId: { type: "string" },
                  minScore: { type: "number", minimum: 0, maximum: 100, default: 70 },
                  minUsd: { type: "number", minimum: 0, default: 5000 },
                  query: { type: "string", default: "" },
                  umaAlerts: { type: "boolean", default: true },
                  umaMinScore: { type: ["number", "null"], minimum: 0, maximum: 100 },
                  enabled: { type: "boolean", default: true }
                }
              }
            }
          }
        },
        responses: {
          "200": { description: "Saved alert subscription" },
          "400": { description: "Invalid webhook URL, chat ID, or thresholds" },
          "401": { description: "Missing, expired, or invalid key" }
        }
      },
      delete: {
        summary: "Delete Pro push alert subscription",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": { description: "Subscription removed" },
          "401": { description: "Missing, expired, or invalid key" }
        }
      }
    },
    "/api/pro/alerts/test": {
      post: {
        summary: "Send a real formatted test alert to the registered Discord/Telegram destination",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": { description: "Test alert delivered" },
          "401": { description: "Missing, expired, or invalid key" },
          "404": { description: "No alert subscription configured" },
          "502": { description: "Upstream webhook/Telegram delivery failed" }
        }
      }
    },
    "/.well-known/x402": {
      get: {
        summary: "x402 v2+v1 pay-per-call discovery for GET /api/x402/whales ($0.01 USDC on Base or Solana)"
      }
    },
    "/api/x402/whales": {
      get: {
        summary: "x402 pay-per-call full Pro-tier Polymarket whale clusters + UMA OracleWatch disputes dataset ($0.01 USDC)",
        description:
          "Returns HTTP 402 + base64 PAYMENT-REQUIRED when called without PAYMENT-SIGNATURE (or legacy X-PAYMENT). Retry with a PayAI-verified and settled Base (eip155:8453) or Solana USDC payment to receive full Pro signals (up to 50, full wallets) and full OracleWatch disputes (up to 50) plus a PAYMENT-RESPONSE receipt header.",
        parameters: [
          { name: "minUsd", in: "query", schema: { type: "number", minimum: 0 } },
          { name: "minScore", in: "query", schema: { type: "number", minimum: 0, maximum: 100 } },
          { name: "query", in: "query", schema: { type: "string" } },
          { name: "kind", in: "query", schema: { type: "string", enum: ["trade", "cluster"] } },
          { name: "flag", in: "query", schema: { type: "string" } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50 } },
          { name: "status", in: "query", schema: { type: "string", enum: ["all", "disputed", "proposed"] } },
          { name: "min_volume", in: "query", schema: { type: "number", minimum: 0 } },
          { name: "min_spread", in: "query", schema: { type: "number", minimum: 0 } },
          { name: "disputesLimit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50 } },
          { name: "dataset", in: "query", schema: { type: "string", enum: ["signals", "disputes"] } },
          { name: "format", in: "query", schema: { type: "string", enum: ["json", "csv"] } }
        ]
      }
    },
    "/api/checkout": {
      post: {
        summary: "Create a stateless HMAC-signed checkout intent with an exact 6-decimal USDC amount",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["chain"],
                properties: {
                  chain: { type: "string", enum: ["base", "solana"] },
                  plan: { type: "string", enum: ["pass7", "pro30"], default: "pro30" },
                  payerAddress: { type: "string" }
                }
              }
            }
          }
        },
        responses: {
          "201": { description: "Signed checkoutToken and exact 6-decimal USDC amount" },
          "400": { description: "Invalid chain, plan, or payerAddress" },
          "503": { description: "Checkout secret not configured" }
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
                required: ["checkoutToken", "txHash"],
                properties: {
                  checkoutToken: { type: "string" },
                  chain: { type: "string", enum: ["base", "solana"] },
                  txHash: { type: "string" }
                }
              }
            }
          }
        },
        responses: {
          "200": { description: "Signed Pro key" },
          "400": { description: "Missing checkoutToken or malformed txHash" },
          "403": { description: "Invalid or tampered checkoutToken" },
          "409": { description: "Transaction already redeemed" },
          "410": { description: "Checkout intent expired" },
          "422": { description: "Wrong recipient, exact amount mismatch, payer mismatch, failed, or out-of-window transaction" }
        }
      }
    },
    "/mcp": {
      post: {
        summary: "MCP streamable HTTP endpoint",
        description:
          "JSON-RPC 2.0 MCP server. Tools: get_sharp_signals (free), get_uma_disputes (free OracleWatch), get_pro_signals (Pro key).",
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
      DisputeOpportunity: {
        type: "object",
        properties: {
          id: { type: "string" },
          slug: { type: "string" },
          question: { type: "string" },
          status: { type: "string", enum: ["disputed", "proposed"] },
          umaResolutionStatuses: { type: "array", items: { type: "string" } },
          disputeRounds: { type: "integer", minimum: 0 },
          proposalCount: { type: "integer", minimum: 0 },
          yesPrice: { type: "number", minimum: 0, maximum: 1 },
          noPrice: { type: "number", minimum: 0, maximum: 1 },
          dominantPrice: { type: "number", minimum: 0, maximum: 1 },
          challengeSpreadPct: { type: "number", minimum: 0 },
          disputeScore: { type: "integer", minimum: 0, maximum: 100 },
          flags: { type: "array", items: { type: "string" } },
          volumeUsd: { type: "number", minimum: 0 },
          liquidityUsd: { type: "number", minimum: 0 },
          umaBond: { type: ["number", "null"] },
          umaReward: { type: ["number", "null"] },
          endDate: { type: ["string", "null"] },
          updatedAt: { type: ["string", "null"] },
          resolutionSource: { type: ["string", "null"] },
          url: { type: "string" }
        }
      },
      DisputeSummary: {
        type: "object",
        properties: {
          disputedCount: { type: "integer" },
          proposedCount: { type: "integer" },
          totalVolumeUsd: { type: "number" },
          highTensionCount: { type: "integer" },
          updatedAt: { type: "string", format: "date-time" },
          returned: { type: "integer" },
          available: { type: "integer" }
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
  "> Prediction-market sharp-move, whale-cluster, and UMA OracleWatch intelligence from 100% public, read-only Polymarket data.",
  "",
  "Sharp scans recent Polymarket trades, joins them to live market liquidity, and ranks whale trades,",
  "multi-wallet convergence clusters, liquidity shocks, longshot snipes, and near-expiry sweeps with a",
  "deterministic 0–100 sharpScore.",
  "",
  "OracleWatch scans live Polymarket UMA optimistic-oracle disputes and proposed resolutions, including",
  "the 2-hour challenge window, and ranks them with a deterministic 0–100 disputeScore.",
  "",
  "## Endpoints",
  "",
  `- GET ${BASE_URL}/api/health — service status`,
  `- GET ${BASE_URL}/api/signals — free top-8 headline feed (wallets masked)`,
  `- GET ${BASE_URL}/api/pro/signals — Pro feed, up to 50 signals, full wallets, filters, CSV`,
  `- GET ${BASE_URL}/api/disputes — OracleWatch UMA disputes/proposals; free top 8 + full summary, Pro up to 50 with ?status=all|disputed|proposed&min_volume=&min_spread=&format=csv`,
  `- GET ${BASE_URL}/api/leaderboard/whales — Top 15 weekly profitable Polymarket whales (Data API v2 leaderboard)`,
  `- GET ${BASE_URL}/api/wallet/mirror?address=0x... — Live open Polymarket positions for any 0x wallet with 1-click CLOB V2 mirror params`,
  `- GET ${BASE_URL}/api/perps — Live Polymarket Perpetuals (89 markets) funding rates (1h & annualized APR), mark price, OI USD, and L/S trader counts (?category=&sort=apr|oi&symbol=&limit=)`,
  `- GET ${BASE_URL}/perps — Server-rendered SEO directory for Polymarket Perps (89 markets) Top 25 by |APR| and OI`,
  `- GET ${BASE_URL}/.well-known/x402 — x402 v2+v1 discovery for pay-per-call agent access`,
  `- GET ${BASE_URL}/api/x402/whales — x402 pay-per-call full Pro whale clusters + UMA OracleWatch disputes dataset ($0.01 USDC on Base or Solana)`,
  `- GET/POST/DELETE ${BASE_URL}/api/pro/alerts — Pro real-time Discord Webhook & Telegram push alerts (*/2 * * * * cron)`,
  `- POST ${BASE_URL}/api/pro/alerts/test — send a live formatted test alert to registered destination`,
  `- POST ${BASE_URL}/api/checkout — create a stateless HMAC-signed checkout intent with an exact 6-decimal USDC amount (0 KV writes)`,
  `- POST ${BASE_URL}/api/activate — verify the exact bound Base or Solana USDC transfer using checkoutToken + txHash and return a signed key`,
  `- POST ${BASE_URL}/mcp — MCP JSON-RPC server (11 tools: get_sharp_signals, get_uma_disputes, get_pro_signals, sharp_scan_whales, sharp_scan_clusters, sharp_scan_uma_disputes, sharp_orderbook_sizing, sharp_build_clob_v2_order, sharp_top_whales, sharp_mirror_wallet, sharp_perps_funding)`,
  `- GET ${BASE_URL}/openapi.json — OpenAPI 3.1`,
  "",
  "## OracleWatch metrics",
  "",
  "- `challengeSpreadPct`: proposed markets = `(1 - dominantPrice) * 100` (edge left on the book during the challenge window); disputed markets = `min(yesPrice, noPrice) * 100` (contested uncertainty).",
  "- `disputeScore` (0–100): status, dispute rounds, log-scaled volume, liquidity, and active price tension.",
  "- Flags: `ACTIVE_DISPUTE`, `MULTI_ROUND_DISPUTE`, `CHALLENGE_WINDOW_SPREAD`, `HIGH_VOLUME`, `CONTESTED_BOOK`.",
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
  "Activate (2-step exact-amount checkout):",
  "```bash",
  "# 1. Create a signed checkout intent with an exact 6-decimal USDC amount",
  `curl -sS -X POST ${BASE_URL}/api/checkout \\`,
  '  -H "content-type: application/json" \\',
  '  -d \'{"chain":"base","plan":"pro30"}\'',
  "",
  "# 2. Send the exact returned USDC amount on-chain, then activate:",
  `curl -sS -X POST ${BASE_URL}/api/activate \\`,
  '  -H "content-type: application/json" \\',
  '  -d \'{"checkoutToken":"...","txHash":"0x..."}\'',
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
    "Polymarket whale, Copy Whales, UMA oracle disputes & Perps (89) API, MCP & alerts (USDC).",
  version: VERSION,
  websiteUrl: BASE_URL,
  remotes: [{ type: "streamable-http", url: `${BASE_URL}/mcp` }]
};

const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
<rect width="64" height="64" rx="14" fill="#c8ff4d"/>
<path d="M40 20c-3-3-7-4-11-3-5 1-8 4-8 8 0 5 4 7 10 8 5 1 7 2 7 4 0 2-2 4-6 4-4 0-7-2-9-5l-5 4c3 5 8 7 14 7 7 0 12-4 12-10 0-5-4-8-11-9-4-1-6-2-6-4 0-2 2-3 5-3 3 0 5 1 7 4z" fill="#08090a"/>
</svg>`;
const FAVICON_DATA_URI = `data:image/svg+xml,${encodeURIComponent(FAVICON_SVG.replace(/\s+/g, " ").trim())}`;
const PERP_SYMBOL_RE = /^[A-Za-z0-9._-]{2,32}$/;
const PERP_FLAGSHIP_SYMBOLS = new Set([
  "OPENAI-USD",
  "DEEPSEEK-USD",
  "ANDURIL-USD",
  "SPACEX-USD",
  "ANTHROPIC-USD",
  "PERPLEXITY-USD",
  "STRIPE-USD",
  "DATABRICKS-USD",
  "REVOLUT-USD",
  "RAMP-USD",
  "COGNITION-USD",
  "H100-USD",
  "H200-USD",
  "B200-USD",
  "B300-USD",
  "NVDA-USD",
  "BTC-USD",
  "ETH-USD"
]);

/* ------------------------------------------------------------------ */
/* Programmatic SEO Pages & Dynamic Sitemap (v2.3.0)                  */
/* ------------------------------------------------------------------ */

export function escHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escXml(value) {
  const clean = String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  return escHtml(clean);
}

function safeJsonLd(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function formatSignedUsd(n) {
  const num = Number(n || 0);
  if (!Number.isFinite(num)) return "$0";
  const sign = num > 0 ? "+" : num < 0 ? "-" : "";
  const abs = Math.abs(num);
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(2)}`;
}

function formatPriceCents(p) {
  const n = Number(p || 0);
  if (!Number.isFinite(n)) return "0.0¢";
  return `${(n * 100).toFixed(1)}¢`;
}

const SEO_PAGE_CSS = `
:root{--bg:#08090a;--panel:#0e0f11;--panel2:#13151a;--line:#24262b;--soft:rgba(255,255,255,.07);--text:#ece9df;--muted:#999ca2;--dim:#72767e;--acid:#c8ff4d;--amber:#ffb347;--red:#ff6b6b;--green:#5eead4;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--sans:Inter,ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;color:var(--text);background:radial-gradient(1000px 520px at 8% -10%,rgba(200,255,77,.09),transparent 62%),radial-gradient(840px 480px at 95% -5%,rgba(255,179,71,.07),transparent 58%),var(--bg);font-family:var(--sans);line-height:1.55;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
.top{position:sticky;top:0;z-index:20;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 24px;border-bottom:1px solid var(--soft);background:rgba(8,9,10,.86);backdrop-filter:blur(14px);flex-wrap:wrap}
.brand{display:inline-flex;align-items:center;gap:10px;font-family:var(--mono);font-size:12px;letter-spacing:.2em;font-weight:700}
.brand-dot{width:10px;height:10px;border-radius:3px;background:var(--acid);box-shadow:0 0 12px rgba(200,255,77,.5)}
.nav{display:flex;gap:16px;align-items:center;flex-wrap:wrap;font-size:13px;color:var(--muted)}
.nav a:hover,.nav a.active{color:var(--acid)}
.wrap{max-width:1160px;margin:0 auto;padding:34px 24px 64px}
.eyebrow{display:inline-block;font-family:var(--mono);font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:var(--acid);border:1px solid rgba(200,255,77,.28);background:rgba(200,255,77,.07);padding:4px 10px;border-radius:999px;margin-bottom:14px}
h1{margin:0 0 12px;font-size:clamp(28px,4.2vw,44px);line-height:1.08;letter-spacing:-.03em}
.lede{color:var(--muted);max-width:68ch;margin:0 0 22px;font-size:15.5px}
.cta-row{display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin:0 0 24px}
.btn{display:inline-flex;align-items:center;gap:8px;padding:10px 16px;border-radius:8px;font-size:13.5px;font-weight:600;border:1px solid var(--line);background:var(--panel2);color:var(--text);transition:border-color .15s ease,transform .12s ease}
.btn:hover{border-color:var(--acid)}
.btn.primary{background:var(--acid);color:#08090a;border-color:var(--acid)}
.btn.primary:hover{background:#d7ff78;border-color:#d7ff78}
.btn.sm{padding:6px 11px;font-size:12px;border-radius:6px}
.cli{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:12px 16px;margin:0 0 26px;font-family:var(--mono);font-size:12.5px;color:#d8f89a;overflow-x:auto;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.cli span{color:var(--dim);font-size:11px;text-transform:uppercase;letter-spacing:.12em}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:0 0 26px}
.kpi{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:14px 16px}
.kpi b{display:block;font-family:var(--mono);font-size:20px;color:var(--text);margin-bottom:2px}
.kpi span{font-size:11px;text-transform:uppercase;letter-spacing:.1em;color:var(--muted)}
.notice{background:rgba(255,179,71,.08);border:1px solid rgba(255,179,71,.3);color:#ffd28e;border-radius:10px;padding:12px 16px;margin:0 0 20px;font-size:13.5px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;overflow:hidden;margin-bottom:24px}
.table-wrap{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:13.5px}
th,td{padding:12px 14px;text-align:left;border-bottom:1px solid var(--soft);vertical-align:middle}
th{font-family:var(--mono);font-size:11px;text-transform:uppercase;letter-spacing:.1em;color:var(--muted);background:var(--panel2);white-space:nowrap}
tr:last-child td{border-bottom:0}
tr:hover td{background:rgba(255,255,255,.02)}
.mono{font-family:var(--mono)}
.pos{color:var(--acid)}
.neg{color:var(--red)}
.muted{color:var(--muted)}
.badge{display:inline-block;padding:3px 8px;border-radius:999px;font-family:var(--mono);font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase}
.badge.disputed{background:rgba(255,107,107,.14);color:var(--red);border:1px solid rgba(255,107,107,.35)}
.badge.proposed{background:rgba(255,179,71,.14);color:var(--amber);border:1px solid rgba(255,179,71,.35)}
.badge.outcome{background:rgba(200,255,77,.12);color:var(--acid);border:1px solid rgba(200,255,77,.28)}
.actions{display:flex;gap:8px;flex-wrap:wrap}
.flags{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}
.flag{font-family:var(--mono);font-size:10.5px;color:var(--muted);border:1px solid var(--line);padding:2px 6px;border-radius:4px}
.addr-pill{display:inline-block;font-family:var(--mono);font-size:12.5px;color:var(--muted);background:var(--panel);border:1px solid var(--line);padding:6px 10px;border-radius:8px;word-break:break-all;margin-bottom:16px}
.sym-link{color:var(--text);transition:color .15s ease}
.sym-link:hover{color:var(--acid);text-decoration:underline}
.breadcrumb{display:flex;align-items:center;gap:8px;font-family:var(--mono);font-size:12px;color:var(--muted);margin:0 0 14px;flex-wrap:wrap}
.breadcrumb a:hover{color:var(--acid)}
.title-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:0 0 12px}
.title-row h1{margin:0}
.kpi small{display:block;font-family:var(--mono);font-size:11px;color:var(--dim);margin-top:4px}
.related-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:12px;margin:0 0 28px}
.rel-card{display:block;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:12px 14px;transition:border-color .15s ease,transform .12s ease}
.rel-card:hover{border-color:var(--acid);transform:translateY(-1px)}
.rel-top{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;font-family:var(--mono);font-size:13px}
.rel-meta{display:flex;justify-content:space-between;gap:8px;font-family:var(--mono);font-size:11.5px;color:var(--muted)}
.snippet-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:14px;margin:0 0 28px}
.snippet{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:14px 16px;min-width:0}
.snippet-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}
.snippet-head span{font-family:var(--mono);font-size:11px;text-transform:uppercase;letter-spacing:.12em;color:var(--muted)}
.snippet pre{margin:0;padding:10px 12px;background:var(--panel2);border:1px solid var(--soft);border-radius:8px;overflow-x:auto;font-family:var(--mono);font-size:12px;color:#d8f89a;line-height:1.5;white-space:pre-wrap;word-break:break-word}
.faq-list{display:grid;gap:12px;margin:0 0 28px}
.faq-item{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:16px 18px}
.faq-item h3{margin:0 0 6px;font-size:15px;color:var(--text)}
.faq-item p{margin:0;font-size:13.5px;color:var(--muted)}
.foot{margin-top:44px;padding-top:20px;border-top:1px solid var(--soft);display:flex;justify-content:space-between;gap:14px;flex-wrap:wrap;font-size:12.5px;color:var(--muted)}
.foot a:hover{color:var(--acid)}
`;

function renderSeoShell({
  title,
  description,
  canonical,
  ogType = "website",
  ogImage = "",
  jsonLd,
  activeNav = "",
  bodyHtml,
  baseUrl = BASE_URL,
  noindex = false
}) {
  const base = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  const resolvedOgImage = String(ogImage || `${base}/og/default.svg`).trim();
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${escHtml(title)}</title>
  <meta name="description" content="${escHtml(description)}">
  <meta name="theme-color" content="#08090a">
${noindex ? '  <meta name="robots" content="noindex, follow">\n' : ""}  <link rel="canonical" href="${escHtml(canonical)}">
  <link rel="alternate" type="application/rss+xml" title="Sharp Polymarket Whales &amp; UMA Feed (RSS)" href="${escHtml(base)}/feed.xml">
  <link rel="alternate" type="application/feed+json" title="Sharp Polymarket Whales &amp; UMA Feed (JSON)" href="${escHtml(base)}/feed.json">
  <meta property="og:title" content="${escHtml(title)}">
  <meta property="og:description" content="${escHtml(description)}">
  <meta property="og:type" content="${escHtml(ogType)}">
  <meta property="og:url" content="${escHtml(canonical)}">
  <meta property="og:site_name" content="Sharp Radar">
  <meta property="og:image" content="${escHtml(resolvedOgImage)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escHtml(title)}">
  <meta name="twitter:description" content="${escHtml(description)}">
  <meta name="twitter:image" content="${escHtml(resolvedOgImage)}">
  <link rel="icon" type="image/svg+xml" href="${FAVICON_DATA_URI}">
  <script type="application/ld+json">${safeJsonLd(jsonLd)}</script>
  <style>${SEO_PAGE_CSS}</style>
</head>
<body>
  <header class="top">
    <a class="brand" href="/"><span class="brand-dot"></span>SHARP RADAR</a>
    <nav class="nav" aria-label="Primary">
      <a href="/"${activeNav === "home" ? ' class="active"' : ""}>Live Feed</a>
      <a href="/copy-whales"${activeNav === "copy-whales" ? ' class="active"' : ""}>Copy Whales</a>
      <a href="/uma-disputes"${activeNav === "uma-disputes" ? ' class="active"' : ""}>UMA Disputes</a>
      <a href="/perps"${activeNav === "perps" ? ' class="active"' : ""}>Perps (89)</a>
      <a href="/tma">Telegram Mini App</a>
      <a href="/llms.txt">API &amp; MCP</a>
    </nav>
  </header>
  <main class="wrap">
    ${bodyHtml}
    <footer class="foot">
      <span>Sharp Radar v${escHtml(VERSION)} · Public read-only Polymarket intelligence &amp; non-custodial CLOB V2 execution. Not financial advice.</span>
      <span class="actions">
        <a href="/">Dashboard</a>
        <a href="/copy-whales">Top Whales</a>
        <a href="/uma-disputes">UMA Disputes</a>
        <a href="/perps">Perps (89)</a>
        <a href="/feed.xml">RSS Feed</a>
        <a href="/feed.json">JSON Feed</a>
        <a href="/sitemap.xml">Sitemap</a>
        <a href="https://route.monis.dpdns.org/" rel="noopener">AgentRoute Bridge</a>
      </span>
    </footer>
  </main>
</body>
</html>`;
}

function renderCopyWhalesPage(lb, baseUrl = BASE_URL) {
  const base = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  const whales = Array.isArray(lb?.whales) ? lb.whales.slice(0, 15) : [];
  const totalPnl = whales.reduce((sum, w) => sum + Number(w.pnlUsd || 0), 0);
  const totalVol = whales.reduce((sum, w) => sum + Number(w.volumeUsd || 0), 0);
  const canonical = `${base}/copy-whales`;
  const title = "Top 15 Weekly Polymarket Whales — Copy Trade Leaderboard | Sharp Radar";
  const description =
    "Live Top 15 weekly Polymarket whales ranked by PnL. Inspect open positions and 1-click mirror trades on Sharp CLOB V2 with zero custody.";

  const rowsHtml = whales.length
    ? whales
        .map((w, idx) => {
          const rank = Number(w.rank || idx + 1);
          const addr = String(w.address || "").toLowerCase();
          const validAddr = BASE_ADDRESS_RE.test(addr);
          const pnl = Number(w.pnlUsd || 0);
          const vol = Number(w.volumeUsd || 0);
          const profileHref = validAddr ? `/whale/${encodeURIComponent(addr)}` : "/copy-whales";
          const mirrorHref = validAddr
            ? `/?tab=copy&wallet=${encodeURIComponent(addr)}`
            : "/?tab=copy";
          const nameLabel = escHtml(w.name || shortAddr(addr) || `Whale #${rank}`);
          const shortLabel = escHtml(w.shortAddress || shortAddr(addr) || "—");
          return `<tr>
            <td class="mono">#${rank}</td>
            <td>
              <div><a href="${profileHref}" style="font-weight:600">${nameLabel}</a>${w.verified ? ' <span class="badge outcome">Verified</span>' : ""}</div>
              <div class="mono muted" style="font-size:12px">${shortLabel}</div>
            </td>
            <td class="mono ${pnl >= 0 ? "pos" : "neg"}">${escHtml(formatSignedUsd(pnl))}</td>
            <td class="mono">${escHtml(formatUsd(Math.max(0, vol)))}</td>
            <td>
              <div class="actions">
                <a class="btn sm" href="${profileHref}">Positions</a>
                <a class="btn sm primary" href="${mirrorHref}">⚡ Mirror / Quick Trade on Sharp CLOB V2</a>
              </div>
            </td>
          </tr>`;
        })
        .join("\n")
    : `<tr><td colspan="5" class="muted">Leaderboard upstream is refreshing. Open the live dashboard to retry or query via CLI.</td></tr>`;

  const warningBanner = lb?.warning
    ? `<div class="notice">${escHtml(lb.warning)}</div>`
    : "";

  const bodyHtml = `
    <span class="eyebrow">Polymarket Weekly Leaderboard · Copy Whales</span>
    <h1>Top 15 Weekly Polymarket Whales</h1>
    <p class="lede">Live weekly Polymarket PnL leaders sourced directly from Polymarket Data API v2. Inspect any whale's open positions or 1-click mirror into non-custodial Sharp CLOB V2 execution.</p>
    <div class="cta-row">
      <a class="btn primary" href="/?tab=copy">⚡ Mirror / Quick Trade on Sharp CLOB V2</a>
      <a class="btn" href="/uma-disputes">⚖️ View UMA Disputes</a>
      <a class="btn" href="/tma">📱 Open Telegram Mini App</a>
    </div>
    <div class="cli">
      <code>npx @moni73/sharp-poly-cli top-whales</code>
      <span>Terminal / Agent CLI</span>
    </div>
    ${warningBanner}
    <section class="kpis" aria-label="Leaderboard summary">
      <div class="kpi"><b>${whales.length}</b><span>Weekly Whales Ranked</span></div>
      <div class="kpi"><b class="${totalPnl >= 0 ? "pos" : "neg"}">${escHtml(formatSignedUsd(totalPnl))}</b><span>Combined Weekly PnL</span></div>
      <div class="kpi"><b>${escHtml(formatUsd(Math.max(0, totalVol)))}</b><span>Combined Weekly Volume</span></div>
      <div class="kpi"><b>${escHtml(lb?.updatedAt ? lb.updatedAt.slice(0, 19).replace("T", " ") + " UTC" : "Live")}</b><span>Last Updated</span></div>
    </section>
    <section class="card">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Rank</th>
              <th>Whale Wallet</th>
              <th>Weekly PnL</th>
              <th>Weekly Volume</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    </section>`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "Sharp Radar — Top Weekly Polymarket Whales",
    applicationCategory: "FinanceApplication",
    operatingSystem: "Web",
    url: canonical,
    description,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }
  };

  return renderSeoShell({
    title,
    description,
    canonical,
    ogType: "website",
    jsonLd,
    activeNav: "copy-whales",
    bodyHtml,
    baseUrl: base
  });
}

function renderUmaDisputesPage(watch, baseUrl = BASE_URL) {
  const base = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  const opportunities = Array.isArray(watch?.opportunities) ? watch.opportunities.slice(0, 40) : [];
  const summary = watch?.summary || {
    total: opportunities.length,
    disputedCount: opportunities.filter((m) => m.status === "disputed").length,
    proposedCount: opportunities.filter((m) => m.status === "proposed").length,
    totalVolumeUsd: 0,
    highTensionCount: 0
  };
  const canonical = `${base}/uma-disputes`;
  const title = "Active Polymarket UMA Optimistic Oracle Disputes & Risk Scores | Sharp Radar";
  const description =
    "Track live Polymarket UMA Optimistic Oracle disputes, 2-hour challenge windows, dispute risk scores (0-100), and 1-click Quick Trade on Sharp CLOB V2.";

  const rowsHtml = opportunities.length
    ? opportunities
        .map((m) => {
          const status = String(m.status || "proposed").toLowerCase();
          const badgeClass = status === "disputed" ? "disputed" : "proposed";
          const score = Number(m.disputeScore || 0);
          const slug = String(m.slug || "").trim();
          const tradeHref = slug ? `/?slug=${encodeURIComponent(slug)}` : "/?tab=uma";
          const flagsHtml = Array.isArray(m.flags) && m.flags.length
            ? `<div class="flags">${m.flags.map((f) => `<span class="flag">${escHtml(f)}</span>`).join("")}</div>`
            : "";
          return `<tr>
            <td><span class="badge ${badgeClass}">${escHtml(status)}</span></td>
            <td class="mono"><strong class="${score >= 65 ? "neg" : "pos"}">${score}/100</strong></td>
            <td>
              <div style="font-weight:600">${escHtml(m.question || "Untitled UMA market")}</div>
              ${flagsHtml}
            </td>
            <td class="mono">YES ${escHtml(formatPriceCents(m.yesPrice))} / NO ${escHtml(formatPriceCents(m.noPrice))}</td>
            <td class="mono">${escHtml(Number(m.challengeSpreadPct || 0).toFixed(1))}%</td>
            <td class="mono">${escHtml(formatUsd(Math.max(0, Number(m.volumeUsd || 0))))}</td>
            <td>
              <div class="actions">
                <a class="btn sm primary" href="${tradeHref}">⚡ Quick Trade</a>
              </div>
            </td>
          </tr>`;
        })
        .join("\n")
    : `<tr><td colspan="7" class="muted">No active UMA disputed or proposed markets reported right now. Check the live dashboard or CLI for real-time updates.</td></tr>`;

  const warningBanner = watch?.warning
    ? `<div class="notice">${escHtml(watch.warning)}</div>`
    : "";

  const bodyHtml = `
    <span class="eyebrow">UMA Optimistic Oracle · OracleWatch</span>
    <h1>Active Polymarket UMA Disputes</h1>
    <p class="lede">Real-time tracking of Polymarket UMA Optimistic Oracle proposals, 2-hour challenge windows, multi-round disputes, and scored book tension. Jump straight into non-custodial Quick Trade execution.</p>
    <div class="cta-row">
      <a class="btn primary" href="/?tab=uma">⚡ Mirror / Quick Trade on Sharp CLOB V2</a>
      <a class="btn" href="/copy-whales">🐋 Top 15 Weekly Whales</a>
      <a class="btn" href="/api/disputes">JSON API</a>
    </div>
    <div class="cli">
      <code>npx @moni73/sharp-poly-cli uma</code>
      <span>Terminal / Agent CLI</span>
    </div>
    ${warningBanner}
    <section class="kpis" aria-label="UMA summary">
      <div class="kpi"><b class="neg">${Number(summary.disputedCount || 0)}</b><span>Active Disputed</span></div>
      <div class="kpi"><b>${Number(summary.proposedCount || 0)}</b><span>Proposed Windows</span></div>
      <div class="kpi"><b>${Number(summary.highTensionCount || 0)}</b><span>High Tension Books</span></div>
      <div class="kpi"><b>${escHtml(formatUsd(Math.max(0, Number(summary.totalVolumeUsd || 0))))}</b><span>Tracked Volume</span></div>
    </section>
    <section class="card">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Status</th>
              <th>Risk Score</th>
              <th>Market Question</th>
              <th>YES / NO</th>
              <th>Spread</th>
              <th>Volume</th>
              <th>Trade</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    </section>`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "Sharp Radar — Polymarket UMA Optimistic Oracle Disputes",
    applicationCategory: "FinanceApplication",
    operatingSystem: "Web",
    url: canonical,
    description,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }
  };

  return renderSeoShell({
    title,
    description,
    canonical,
    ogType: "website",
    jsonLd,
    activeNav: "uma-disputes",
    bodyHtml,
    baseUrl: base
  });
}

function renderWhaleProfilePage(address, mirror, baseUrl = BASE_URL) {
  const base = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  const addr = String(address || "").toLowerCase();
  const displayName = String(mirror?.name || shortAddr(addr) || addr);
  const positions = Array.isArray(mirror?.positions) ? mirror.positions : [];
  const summary = mirror?.summary || {
    openPositions: positions.length,
    totalValueUsd: 0,
    totalCostUsd: 0,
    totalUnrealizedPnlUsd: 0
  };
  const canonical = `${base}/whale/${addr}`;
  const mirrorDeepLink = `/?tab=copy&wallet=${encodeURIComponent(addr)}`;
  const title = `${displayName} (${shortAddr(addr)}) — Polymarket Whale Positions & PnL | Sharp Radar`;
  const description = `Inspect live Polymarket open positions, entry prices, and unrealized PnL for whale ${displayName} (${shortAddr(addr)}), and mirror positions 1-click on Sharp CLOB V2.`;

  const rowsHtml = positions.length
    ? positions
        .map((p) => {
          const pnl = Number(p.cashPnl || 0);
          const pct = Number(p.percentPnl || 0);
          const tradeHref = p.slug
            ? `/?slug=${encodeURIComponent(p.slug)}&outcome=${encodeURIComponent(p.outcome || "Yes")}`
            : mirrorDeepLink;
          return `<tr>
            <td>
              <div style="font-weight:600">${escHtml(p.title || p.question || "Polymarket Market")}</div>
              ${p.endDate ? `<div class="mono muted" style="font-size:11.5px">Ends ${escHtml(String(p.endDate).slice(0, 10))}</div>` : ""}
            </td>
            <td><span class="badge outcome">${escHtml(p.outcome || "Yes")}</span></td>
            <td class="mono">${escHtml(Number(p.size || 0).toLocaleString("en-US", { maximumFractionDigits: 2 }))}</td>
            <td class="mono">${escHtml(formatPriceCents(p.avgPrice))} → ${escHtml(formatPriceCents(p.curPrice))}</td>
            <td class="mono">${escHtml(formatUsd(Math.max(0, Number(p.currentValueUsd || 0))))}</td>
            <td class="mono ${pnl >= 0 ? "pos" : "neg"}">${escHtml(formatSignedUsd(pnl))} (${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%)</td>
            <td>
              <div class="actions">
                <a class="btn sm primary" href="${escHtml(base)}/?tab=copy&whale=${encodeURIComponent(addr)}">⚡ Mirror Trade</a>
                ${p.slug ? `<a class="btn sm" href="${tradeHref}">Quick Trade</a>` : ""}
              </div>
            </td>
          </tr>`;
        })
        .join("\n")
    : `<tr><td colspan="7" class="muted">No active open positions returned right now. Launch the live Mirror drawer on Sharp CLOB V2 to inspect recent fills.</td></tr>`;

  const warningBanner = mirror?.warning
    ? `<div class="notice">${escHtml(mirror.warning)}</div>`
    : "";

  const totalPnl = Number(summary.totalUnrealizedPnlUsd || 0);
  const bodyHtml = `
    <span class="eyebrow">Polymarket Whale Profile · Live Open Positions</span>
    <h1>${escHtml(displayName)}</h1>
    <div class="addr-pill">${escHtml(addr)}</div>
    <p class="lede">Live server-rendered Polymarket open positions, average entry prices, mark-to-market value, and unrealized PnL. Mirror any position non-custodially with Sharp CLOB V2.</p>
    <div class="cta-row">
      <a class="btn primary" href="${mirrorDeepLink}">⚡ Mirror Positions on Sharp CLOB V2</a>
      <a class="btn" href="/copy-whales">← Top 15 Weekly Whales</a>
      <a class="btn" href="/tma?tab=copy&amp;wallet=${encodeURIComponent(addr)}">📱 Open in Telegram</a>
    </div>
    <div class="cli">
      <code>npx @moni73/sharp-poly-cli mirror ${escHtml(addr)}</code>
      <span>Terminal / Agent CLI</span>
    </div>
    ${warningBanner}
    <section class="kpis" aria-label="Wallet portfolio summary">
      <div class="kpi"><b>${Number(summary.openPositions ?? positions.length)}</b><span>Open Positions</span></div>
      <div class="kpi"><b>${escHtml(formatUsd(Math.max(0, Number(summary.totalValueUsd || 0))))}</b><span>Current Value</span></div>
      <div class="kpi"><b>${escHtml(formatUsd(Math.max(0, Number(summary.totalCostUsd || 0))))}</b><span>Entry Cost</span></div>
      <div class="kpi"><b class="${totalPnl >= 0 ? "pos" : "neg"}">${escHtml(formatSignedUsd(totalPnl))}</b><span>Unrealized PnL</span></div>
    </section>
    <section class="card">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Market</th>
              <th>Outcome</th>
              <th>Shares</th>
              <th>Avg → Now</th>
              <th>Value</th>
              <th>Unrealized PnL</th>
              <th>Mirror</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    </section>`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    name: title,
    url: canonical,
    description,
    mainEntity: {
      "@type": "Person",
      name: displayName,
      identifier: addr
    }
  };

  return renderSeoShell({
    title,
    description,
    canonical,
    ogType: "profile",
    ogImage: `${base}/og/whale/${encodeURIComponent(addr)}.svg`,
    jsonLd,
    activeNav: "copy-whales",
    bodyHtml,
    baseUrl: base
  });
}

function renderWhaleInvalidPage(rawSegment, baseUrl = BASE_URL) {
  const base = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  const canonical = `${base}/copy-whales`;
  const title = "Invalid Polymarket Wallet Address | Sharp Radar";
  const description = "Wallet address must be a valid 42-character Polygon/EVM hex address (0x followed by 40 hex characters).";
  const bodyHtml = `
    <span class="eyebrow">400 · Invalid Wallet Address</span>
    <h1>Invalid Polymarket Wallet Address</h1>
    <p class="lede">The address <code>${escHtml(rawSegment || "(empty)")}</code> is not a valid 0x-prefixed 40-hex Polygon wallet address. Browse the live Top 15 Weekly Whales directory to pick a verified trader.</p>
    <div class="cta-row">
      <a class="btn primary" href="/copy-whales">🐋 Browse Top 15 Weekly Whales</a>
      <a class="btn" href="/">← Back to Sharp Dashboard</a>
    </div>`;
  return renderSeoShell({
    title,
    description,
    canonical,
    ogType: "website",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: "Sharp Radar",
      url: base
    },
    activeNav: "copy-whales",
    bodyHtml,
    baseUrl: base
  });
}

function formatPerpPrice(price) {
  const n = Number(price || 0);
  if (!Number.isFinite(n) || n <= 0) return "$0.00";
  if (n >= 1000) return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (n >= 1) return `$${n.toFixed(3)}`;
  return `$${n.toFixed(4)}`;
}

function formatSignedPct(n, decimals = 2) {
  const num = Number(n || 0);
  if (!Number.isFinite(num)) return "0.00%";
  return `${num > 0 ? "+" : ""}${num.toFixed(decimals)}%`;
}

function renderPerpsRowsHtml(markets) {
  if (!Array.isArray(markets) || !markets.length) {
    return `<tr><td colspan="7" class="muted">Polymarket Perps upstream is refreshing. Open the live dashboard or query via CLI.</td></tr>`;
  }
  return markets
    .map((m) => {
      const apr = Number(m.fundingAprPct || 0);
      const rate1hPct = Number(m.fundingRate1h || 0) * 100;
      const aprClass = apr > 0 ? "pos" : apr < 0 ? "neg" : "";
      const rawSym = String(m.symbol || m.displaySymbol || "").trim().toUpperCase();
      const perpHref = PERP_SYMBOL_RE.test(rawSym) ? `/perps/${encodeURIComponent(rawSym)}` : "/perps";
      const sym = escHtml(m.displaySymbol || m.symbol || "PERP");
      const catLabel = escHtml(perpsCategoryLabel(m.category));
      const lev = Number(m.maxLeverage || 0) > 0 ? ` · ${Number(m.maxLeverage)}x` : "";
      return `<tr>
        <td class="mono"><a class="sym-link" href="${escHtml(perpHref)}"><strong>${sym}</strong></a><div class="muted" style="font-size:11px">${escHtml(m.baseAsset || "")}${escHtml(lev)}</div></td>
        <td><span class="badge outcome">${catLabel}</span></td>
        <td class="mono">${escHtml(formatPerpPrice(m.markPrice))}</td>
        <td class="mono">${escHtml(formatUsd(Math.max(0, Number(m.oiUsd || 0))))}</td>
        <td class="mono"><span class="pos">${Number(m.longCount || 0)}L</span> / <span class="neg">${Number(m.shortCount || 0)}S</span></td>
        <td class="mono ${aprClass}">${escHtml(formatSignedPct(rate1hPct, 4))}</td>
        <td class="mono"><strong class="${aprClass}">${escHtml(formatSignedPct(apr, 2))}</strong></td>
      </tr>`;
    })
    .join("\n");
}

function renderPerpsPage(perpsData, baseUrl = BASE_URL) {
  const base = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  const byApr = filterAndSortPerps(perpsData, { sort: "apr", limit: 25 });
  const byOi = filterAndSortPerps(perpsData, { sort: "oi", limit: 25 });
  const stats = byApr.stats || computePerpsStats(perpsData?.markets || []);
  const totalCount = Number(stats.totalMarkets || byApr.totalMarkets || 0);
  const canonical = `${base}/perps`;
  const title = `Polymarket Perps Funding Rates & Open Interest (${totalCount || 89} Markets) | Sharp Radar`;
  const description =
    "Live Polymarket Perpetuals (89 markets) 1h & annualized funding APR, Open Interest (USD), and Long/Short trader counts across Pre-IPO, GPU & Commodity, Equities, and Crypto.";

  const warningBanner = perpsData?.warning
    ? `<div class="notice">${escHtml(perpsData.warning)}</div>`
    : "";

  const topAprText = stats.topAbsAprSymbol
    ? `${stats.topAbsAprSymbol} (${formatSignedPct(stats.topAbsAprPct, 1)})`
    : "—";

  const bodyHtml = `
    <span class="eyebrow">Polymarket Perpetuals · 1h Funding &amp; Open Interest</span>
    <h1>Polymarket Perps (${totalCount || 89} Live Markets)</h1>
    <p class="lede">Real-time 1-hour and annualized funding APR, mark price, Open Interest (USD), and Long/Short trader positioning across Pre-IPO (OpenAI, SpaceX, Anthropic), GPU &amp; Commodity (H100, B300, Gold), Equities, Indices, and Crypto perpetuals.</p>
    <div class="cta-row">
      <a class="btn primary" href="/?tab=perps">🔥 Open Interactive Perps Terminal</a>
      <a class="btn" href="/copy-whales">🐋 Copy Whales</a>
      <a class="btn" href="/uma-disputes">⚖️ UMA Disputes</a>
      <a class="btn" href="${escHtml(FUNDING_PERPS_PAGE_URL)}" target="_blank" rel="noopener">📊 Perps Funding Radar ↗</a>
    </div>
    <div class="cli">
      <code>npx @moni73/sharp-poly-cli perps</code>
      <span>Terminal / Agent CLI</span>
    </div>
    ${warningBanner}
    <section class="kpis" aria-label="Polymarket Perps summary">
      <div class="kpi"><b>${totalCount}</b><span>Live Perp Markets</span></div>
      <div class="kpi"><b>${escHtml(formatUsd(Math.max(0, Number(stats.totalOiUsd || 0))))}</b><span>Total Open Interest</span></div>
      <div class="kpi"><b><span class="pos">${Number(stats.totalLongCount || 0).toLocaleString("en-US")}L</span> / <span class="neg">${Number(stats.totalShortCount || 0).toLocaleString("en-US")}S</span></b><span>Active L/S Traders</span></div>
      <div class="kpi"><b class="${Number(stats.topAbsAprPct || 0) >= 0 ? "pos" : "neg"}">${escHtml(topAprText)}</b><span>Top |Funding APR|</span></div>
    </section>
    <h2 style="margin:24px 0 12px;font-size:20px">Top 25 Polymarket Perps by |Funding APR|</h2>
    <section class="card" style="margin-bottom:28px">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Symbol</th>
              <th>Category</th>
              <th>Mark Price</th>
              <th>OI USD</th>
              <th>L/S Traders</th>
              <th>1h Funding</th>
              <th>Annualized APR</th>
            </tr>
          </thead>
          <tbody>
            ${renderPerpsRowsHtml(byApr.markets)}
          </tbody>
        </table>
      </div>
    </section>
    <h2 style="margin:24px 0 12px;font-size:20px">Top 25 Polymarket Perps by Open Interest (OI USD)</h2>
    <section class="card">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Symbol</th>
              <th>Category</th>
              <th>Mark Price</th>
              <th>OI USD</th>
              <th>L/S Traders</th>
              <th>1h Funding</th>
              <th>Annualized APR</th>
            </tr>
          </thead>
          <tbody>
            ${renderPerpsRowsHtml(byOi.markets)}
          </tbody>
        </table>
      </div>
    </section>`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "Sharp Radar — Polymarket Perps Funding & Open Interest",
    applicationCategory: "FinanceApplication",
    operatingSystem: "Web",
    url: canonical,
    description,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }
  };

  return renderSeoShell({
    title,
    description,
    canonical,
    ogType: "website",
    jsonLd,
    activeNav: "perps",
    bodyHtml,
    baseUrl: base
  });
}

function formatLsRatio(longCount, shortCount) {
  const l = Math.max(0, Number(longCount || 0));
  const s = Math.max(0, Number(shortCount || 0));
  const total = l + s;
  if (total === 0) return "No active traders";
  if (s === 0) return `${l}:0 (100% Long)`;
  const ratio = (l / s).toFixed(2);
  const longPct = Math.round((l / total) * 100);
  return `${ratio}x L/S · ${longPct}% Long`;
}

function selectSitemapPerps(markets, limit = 40) {
  const list = Array.isArray(markets) ? markets : [];
  const bySym = new Map();
  for (const m of list) {
    const sym = String(m?.symbol || "").trim().toUpperCase();
    if (!PERP_SYMBOL_RE.test(sym) || bySym.has(sym)) continue;
    bySym.set(sym, { ...m, symbol: sym });
  }
  const unique = [...bySym.values()];
  if (unique.length <= limit) {
    return unique.sort((a, b) => Number(b.oiUsd || 0) - Number(a.oiUsd || 0));
  }

  const selected = [];
  const picked = new Set();
  const add = (m) => {
    if (!m || picked.has(m.symbol) || selected.length >= limit) return;
    picked.add(m.symbol);
    selected.push(m);
  };

  const flagships = unique
    .filter((m) => {
      const cat = String(m.category || "").toLowerCase();
      return cat === "pre_ipo" || cat === "commodity" || PERP_FLAGSHIP_SYMBOLS.has(m.symbol);
    })
    .sort(
      (a, b) =>
        Number(b.oiUsd || 0) - Number(a.oiUsd || 0) ||
        Math.abs(Number(b.fundingAprPct || 0)) - Math.abs(Number(a.fundingAprPct || 0))
    );
  for (const m of flagships) add(m);

  const byOi = [...unique].sort(
    (a, b) =>
      Number(b.oiUsd || 0) - Number(a.oiUsd || 0) ||
      Math.abs(Number(b.fundingAprPct || 0)) - Math.abs(Number(a.fundingAprPct || 0))
  );
  const byApr = [...unique].sort(
    (a, b) =>
      Math.abs(Number(b.fundingAprPct || 0)) - Math.abs(Number(a.fundingAprPct || 0)) ||
      Number(b.oiUsd || 0) - Number(a.oiUsd || 0)
  );

  let i = 0;
  let j = 0;
  while (selected.length < limit && (i < byOi.length || j < byApr.length)) {
    while (i < byOi.length && picked.has(byOi[i].symbol)) i += 1;
    if (i < byOi.length) {
      add(byOi[i]);
      i += 1;
    }
    while (j < byApr.length && picked.has(byApr[j].symbol)) j += 1;
    if (j < byApr.length) {
      add(byApr[j]);
      j += 1;
    }
  }

  return selected;
}

function renderPerpNotFoundPage(rawSegment, baseUrl = BASE_URL) {
  const base = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  const canonical = `${base}/perps`;
  const cleanSeg = String(rawSegment || "(empty)").slice(0, 64);
  const title = "Polymarket Perp Market Not Found | Sharp";
  const description =
    "Requested Polymarket perpetual symbol was not found. Browse all 89 live Polymarket Perps funding rates, mark prices, and Open Interest on Sharp Radar.";
  const bodyHtml = `
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <a href="/">Sharp Radar</a><span>/</span><a href="/perps">Perps (89)</a><span>/</span><span>Not Found</span>
    </nav>
    <span class="eyebrow">404 · Perpetual Market Not Found</span>
    <h1>Perp Market Not Found</h1>
    <p class="lede">We could not find an active Polymarket perpetual matching <code>${escHtml(cleanSeg)}</code>. Symbols must be 2–32 alphanumeric characters (e.g. <code>OPENAI-USD</code>, <code>H100-USD</code>, <code>DEEPSEEK-USD</code>, <code>BTC-USD</code>).</p>
    <div class="cta-row">
      <a class="btn primary" href="/perps">← Browse All 89 Polymarket Perps</a>
      <a class="btn" href="${escHtml(base)}/?tab=perps">🔥 Open Interactive Perps Terminal</a>
      <a class="btn" href="${escHtml(base)}/copy-whales">🐋 Copy Top Polymarket Whales</a>
    </div>`;
  return renderSeoShell({
    title,
    description,
    canonical,
    ogType: "website",
    noindex: true,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: title,
      url: canonical,
      description
    },
    activeNav: "perps",
    bodyHtml,
    baseUrl: base
  });
}

function renderPerpDetailPage(market, perpsData, baseUrl = BASE_URL) {
  const base = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  const sym = String(market?.symbol || "").trim().toUpperCase();
  const displaySym = String(market?.displaySymbol || sym).trim();
  const baseAsset = String(market?.baseAsset || sym.replace(/-USD$/, "")).trim();
  const cat = String(market?.category || "other").trim().toLowerCase();
  const catLabel = perpsCategoryLabel(cat);
  const markPrice = Number(market?.markPrice || 0);
  const indexPrice = Number(market?.indexPrice || markPrice);
  const markPriceFmt = formatPerpPrice(markPrice);
  const indexPriceFmt = formatPerpPrice(indexPrice);
  const apr = Number(market?.fundingAprPct || 0);
  const aprFmt = formatSignedPct(apr, 2);
  const rate1hPct = Number(market?.fundingRate1h || 0) * 100;
  const rate1hFmt = formatSignedPct(rate1hPct, 4);
  const aprClass = apr > 0 ? "pos" : apr < 0 ? "neg" : "";
  const oiUsd = Math.max(0, Number(market?.oiUsd || 0));
  const oiUsdFmt = formatUsd(oiUsd);
  const oiBase = Number(market?.openInterestBase || 0);
  const longCount = Math.max(0, Number(market?.longCount || 0));
  const shortCount = Math.max(0, Number(market?.shortCount || 0));
  const lsRatioText = formatLsRatio(longCount, shortCount);
  const maxLeverage = Number(market?.maxLeverage || 0);
  const totalMarketsRaw = Number(perpsData?.totalMarkets || perpsData?.markets?.length || 89);
  const terminalCount = totalMarketsRaw >= 50 ? totalMarketsRaw : 89;

  const canonical = `${base}/perps/${encodeURIComponent(sym)}`;
  const title = `${sym} Polymarket Perp Funding Rate (${aprFmt} APR), Mark Price & OI | Sharp`;
  const description = `Live ${sym} (${catLabel}) Polymarket perpetual funding rate: ${rate1hFmt}/hr (${aprFmt} APR), mark price ${markPriceFmt}, ${oiUsdFmt} open interest, and ${longCount}L / ${shortCount}S traders. Query via CLI or MCP.`;

  const cliCmd = `npx @moni73/sharp-poly-cli perps --symbol ${sym}`;
  const mcpCmd = `curl -sS -X POST ${base}/mcp -H "content-type: application/json" -d '${JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "sharp_perps_funding", arguments: { symbol: sym } }
  })}'`;

  const allMarkets = Array.isArray(perpsData?.markets) ? perpsData.markets : [];
  const related = allMarkets
    .filter((m) => {
      const rSym = String(m?.symbol || "").trim().toUpperCase();
      return (
        rSym &&
        rSym !== sym &&
        PERP_SYMBOL_RE.test(rSym) &&
        String(m?.category || "other").trim().toLowerCase() === cat
      );
    })
    .sort(
      (a, b) =>
        Number(b.oiUsd || 0) - Number(a.oiUsd || 0) ||
        Math.abs(Number(b.fundingAprPct || 0)) - Math.abs(Number(a.fundingAprPct || 0))
    )
    .slice(0, 6);

  const relatedHtml = related.length
    ? related
        .map((r) => {
          const rSym = String(r.symbol || "").trim().toUpperCase();
          const rDisplay = String(r.displaySymbol || rSym).trim();
          const rApr = Number(r.fundingAprPct || 0);
          const rAprClass = rApr > 0 ? "pos" : rApr < 0 ? "neg" : "";
          return `<a class="rel-card" href="/perps/${escHtml(encodeURIComponent(rSym))}">
            <div class="rel-top"><strong>${escHtml(rDisplay)}</strong><span class="${rAprClass}">${escHtml(formatSignedPct(rApr, 1))}</span></div>
            <div class="rel-meta"><span>${escHtml(formatPerpPrice(r.markPrice))}</span><span>OI ${escHtml(formatUsd(Math.max(0, Number(r.oiUsd || 0))))}</span></div>
          </a>`;
        })
        .join("\n")
    : `<div class="muted" style="font-size:13.5px">Explore all <a class="sym-link" href="/perps">Polymarket Perps markets</a>.</div>`;

  const displaySub =
    displaySym && displaySym.toUpperCase() !== sym
      ? `<div class="addr-pill">Display ticker: ${escHtml(displaySym)} · Base: ${escHtml(baseAsset)}${maxLeverage > 0 ? ` · Up to ${maxLeverage}x` : ""}</div>`
      : `<div class="addr-pill">Base Asset: ${escHtml(baseAsset)} · Settlement: 1h Funding${maxLeverage > 0 ? ` · Max Leverage: ${maxLeverage}x` : ""}</div>`;

  const warningBanner = perpsData?.warning
    ? `<div class="notice">${escHtml(perpsData.warning)}</div>`
    : "";

  const faqs = [
    {
      q: `What is the live Polymarket funding rate for ${sym}?`,
      a: `The live Polymarket 1-hour funding rate for ${sym} is ${rate1hFmt}, which annualizes to ${aprFmt} APR at a current mark price of ${markPriceFmt}.`
    },
    {
      q: `How much open interest is on ${sym}?`,
      a: `${sym} currently holds ${oiUsdFmt} in open interest across ${longCount} long and ${shortCount} short active traders (${lsRatioText}) in the ${catLabel} category.`
    },
    {
      q: `How do I query ${sym} via CLI or MCP?`,
      a: `Run "${cliCmd}" in any terminal, or call the "sharp_perps_funding" MCP tool at ${base}/mcp with {"symbol":"${sym}"}.`
    }
  ];

  const faqHtml = faqs
    .map(
      (item) => `<article class="faq-item">
        <h3>${escHtml(item.q)}</h3>
        <p>${escHtml(item.a)}</p>
      </article>`
    )
    .join("\n");

  const bodyHtml = `
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <a href="/">Sharp Radar</a><span>/</span><a href="/perps">Perps (89)</a><span>/</span><span>${escHtml(sym)}</span>
    </nav>
    <span class="eyebrow">Polymarket Perpetual · ${escHtml(catLabel)}</span>
    <div class="title-row">
      <h1>${escHtml(sym)} Polymarket Perp</h1>
      <span class="badge outcome">${escHtml(catLabel)}</span>
    </div>
    ${displaySub}
    <p class="lede">Live Polymarket perpetual funding rate, mark price, Open Interest (USD), and Long/Short trader positioning for <strong>${escHtml(sym)}</strong>. Updated continuously from public Polymarket Perpetuals telemetry with zero-custody CLI &amp; MCP access.</p>
    <div class="cta-row">
      <a class="btn primary" href="${escHtml(base)}/?tab=perps">🔥 Open All ${terminalCount} Perps Terminal</a>
      <a class="btn" href="${escHtml(base)}/copy-whales">🐋 Copy Top Polymarket Whales (CLOB V2)</a>
      <a class="btn" href="${escHtml(FUNDING_PERPS_PAGE_URL)}" target="_blank" rel="noopener">⚡ Compare Cross-Venue Funding</a>
      <a class="btn" href="/perps">← All Perps Directory</a>
    </div>
    ${warningBanner}
    <section class="kpis" aria-label="${escHtml(sym)} live market stats">
      <div class="kpi"><b>${escHtml(markPriceFmt)}</b><span>Mark Price</span><small>Index ${escHtml(indexPriceFmt)}</small></div>
      <div class="kpi"><b class="${aprClass}">${escHtml(rate1hFmt)}</b><span>1h Funding Rate</span><small>Settled hourly</small></div>
      <div class="kpi"><b class="${aprClass}">${escHtml(aprFmt)}</b><span>Annualized APR</span><small>${apr > 0 ? "Longs pay shorts" : apr < 0 ? "Shorts pay longs" : "Neutral funding"}</small></div>
      <div class="kpi"><b>${escHtml(oiUsdFmt)}</b><span>Open Interest (USD)</span><small>${oiBase > 0 ? `${escHtml(oiBase.toLocaleString("en-US", { maximumFractionDigits: 2 }))} ${escHtml(baseAsset)}` : "Live OI"}</small></div>
      <div class="kpi"><b><span class="pos">${longCount}L</span> / <span class="neg">${shortCount}S</span></b><span>L/S Traders &amp; Ratio</span><small>${escHtml(lsRatioText)}</small></div>
      <div class="kpi"><b><span class="badge outcome">${escHtml(catLabel)}</span></b><span>Category</span><small>${maxLeverage > 0 ? `Max ${maxLeverage}x leverage` : "Polymarket Perps"}</small></div>
    </section>
    <h2 style="margin:24px 0 12px;font-size:20px">Query ${escHtml(sym)} via CLI &amp; MCP</h2>
    <section class="snippet-grid" aria-label="CLI and MCP snippets">
      <div class="snippet">
        <div class="snippet-head">
          <span>Terminal / Agent CLI</span>
          <button type="button" class="btn sm copy-btn" data-copy="${escHtml(cliCmd)}">Copy CLI</button>
        </div>
        <pre><code>${escHtml(cliCmd)}</code></pre>
      </div>
      <div class="snippet">
        <div class="snippet-head">
          <span>MCP Tool · sharp_perps_funding</span>
          <button type="button" class="btn sm copy-btn" data-copy="${escHtml(mcpCmd)}">Copy MCP</button>
        </div>
        <pre><code>${escHtml(mcpCmd)}</code></pre>
      </div>
    </section>
    <h2 style="margin:24px 0 12px;font-size:20px">Related ${escHtml(catLabel)} Polymarket Perps</h2>
    <section class="related-grid" aria-label="Related ${escHtml(catLabel)} perpetual markets">
      ${relatedHtml}
    </section>
    <h2 style="margin:24px 0 12px;font-size:20px">${escHtml(sym)} Frequently Asked Questions</h2>
    <section class="faq-list" aria-label="${escHtml(sym)} FAQ">
      ${faqHtml}
    </section>
    <script>document.querySelectorAll('.copy-btn').forEach(function(b){b.addEventListener('click',function(){var t=b.getAttribute('data-copy')||'';if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(function(){var o=b.textContent;b.textContent='Copied';setTimeout(function(){b.textContent=o;},1200);}).catch(function(){});}});});</script>`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        name: title,
        url: canonical,
        description,
        isPartOf: {
          "@type": "WebSite",
          name: "Sharp Radar",
          url: base
        }
      },
      {
        "@type": "FAQPage",
        mainEntity: faqs.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.a
          }
        }))
      }
    ]
  };

  return renderSeoShell({
    title,
    description,
    canonical,
    ogType: "website",
    ogImage: `${base}/og/perps/${encodeURIComponent(sym)}.svg`,
    jsonLd,
    activeNav: "perps",
    bodyHtml,
    baseUrl: base
  });
}

/* ------------------------------------------------------------------ */
/* Dynamic 1200x630 Dark-Terminal SVG OpenGraph Cards (v2.4.1)        */
/* ------------------------------------------------------------------ */

function svgCleanText(value, maxLen = 64) {
  const clean = String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (maxLen > 0 && clean.length > maxLen) {
    return escHtml(`${clean.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`);
  }
  return escHtml(clean);
}

function ogHostLabel(baseUrl = BASE_URL) {
  try {
    return new URL(String(baseUrl || BASE_URL)).host || "sharp.monis.dpdns.org";
  } catch {
    return "sharp.monis.dpdns.org";
  }
}

function renderOgSvgFrame({ badge, title, subtitle, pillText = "", pillColor = "#c8ff4d", bodySvg, footerLeft, footerRight }) {
  const mono = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";
  const sans = "Inter,ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif";
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${svgCleanText(title, 96)}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0b0e12"/>
      <stop offset="55%" stop-color="#08090a"/>
      <stop offset="100%" stop-color="#0d110c"/>
    </linearGradient>
    <radialGradient id="glow1" cx="12%" cy="10%" r="55%">
      <stop offset="0%" stop-color="#c8ff4d" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="#c8ff4d" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glow2" cx="92%" cy="18%" r="48%">
      <stop offset="0%" stop-color="#ffb347" stop-opacity="0.10"/>
      <stop offset="100%" stop-color="#ffb347" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect width="1200" height="630" fill="url(#glow1)"/>
  <rect width="1200" height="630" fill="url(#glow2)"/>
  <rect x="28" y="28" width="1144" height="574" rx="22" fill="#0d0f13" fill-opacity="0.72" stroke="#24272e" stroke-width="1.5"/>
  <line x1="28" y1="98" x2="1172" y2="98" stroke="#1f232a" stroke-width="1"/>
  <line x1="28" y1="538" x2="1172" y2="538" stroke="#1f232a" stroke-width="1"/>
  <rect x="64" y="53" width="18" height="18" rx="5" fill="#c8ff4d"/>
  <text x="96" y="68" fill="#ece9df" font-family="${mono}" font-size="18" font-weight="700" letter-spacing="3.5">SHARP TERMINAL</text>
  <rect x="854" y="45" width="282" height="34" rx="17" fill="#c8ff4d" fill-opacity="0.10" stroke="#c8ff4d" stroke-opacity="0.38" stroke-width="1"/>
  <text x="995" y="67" text-anchor="middle" fill="#c8ff4d" font-family="${mono}" font-size="13" font-weight="700" letter-spacing="1.4">${svgCleanText(badge, 32)}</text>
  <text x="64" y="170" fill="#ece9df" font-family="${sans}" font-size="54" font-weight="800" letter-spacing="-1.2">${svgCleanText(title, 34)}</text>
  ${pillText ? `<rect x="896" y="128" width="240" height="44" rx="10" fill="${escHtml(pillColor)}" fill-opacity="0.12" stroke="${escHtml(pillColor)}" stroke-opacity="0.45" stroke-width="1.2"/><text x="1016" y="156" text-anchor="middle" fill="${escHtml(pillColor)}" font-family="${mono}" font-size="18" font-weight="700">${svgCleanText(pillText, 22)}</text>` : ""}
  <text x="64" y="210" fill="#999ca2" font-family="${sans}" font-size="22" font-weight="500">${svgCleanText(subtitle, 78)}</text>
  ${bodySvg}
  <text x="64" y="578" fill="#c8ff4d" font-family="${mono}" font-size="19" font-weight="700">${svgCleanText(footerLeft, 58)}</text>
  <text x="1136" y="578" text-anchor="end" fill="#999ca2" font-family="${mono}" font-size="16" font-weight="600">${svgCleanText(footerRight, 58)}</text>
</svg>`;
}

function renderDefaultOgSvg(baseUrl = BASE_URL) {
  const host = ogHostLabel(baseUrl);
  const mono = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";
  const sans = "Inter,ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif";
  const tiles = [
    { label: "WHALE RADAR", val: "Live Clusters", sub: "Smart-money convergence", accent: "#c8ff4d" },
    { label: "COPY WHALES", val: "Top 15 Weekly", sub: "1-click CLOB V2 mirror", accent: "#5eead4" },
    { label: "LIVE PERPS", val: "89 Markets", sub: "Pre-IPO · GPU · Crypto APR", accent: "#ffb347" },
    { label: "QUICK TRADE", val: "CLOB V2", sub: "Zero custody · Builder API", accent: "#ece9df" }
  ];
  const bodySvg = tiles
    .map((t, i) => {
      const x = 64 + i * 272;
      return `<rect x="${x}" y="254" width="252" height="236" rx="16" fill="#12151b" stroke="#252932" stroke-width="1.2"/>
  <rect x="${x + 22}" y="278" width="38" height="4" rx="2" fill="${t.accent}"/>
  <text x="${x + 22}" y="314" fill="#999ca2" font-family="${mono}" font-size="13" font-weight="700" letter-spacing="1.6">${svgCleanText(t.label, 20)}</text>
  <text x="${x + 22}" y="378" fill="${t.accent}" font-family="${sans}" font-size="30" font-weight="800">${svgCleanText(t.val, 18)}</text>
  <text x="${x + 22}" y="422" fill="#b7bac2" font-family="${sans}" font-size="16" font-weight="500">${svgCleanText(t.sub, 28)}</text>
  <text x="${x + 22}" y="466" fill="#6f737a" font-family="${mono}" font-size="12">PUBLIC · READ-ONLY · MCP</text>`;
    })
    .join("\n  ");

  return renderOgSvgFrame({
    badge: "POLYMARKET INTELLIGENCE",
    title: "Sharp Radar Terminal",
    subtitle: "Polymarket Whale Radar · Copy Whales · 89 Live Perps · CLOB V2 Quick Trade",
    pillText: "LIVE TELEMETRY",
    pillColor: "#c8ff4d",
    bodySvg,
    footerLeft: host,
    footerRight: "Whale Radar · Copy Whales · 89 Live Perps · CLOB V2"
  });
}

function renderPerpOgSvg(market, rawSymbol = "", baseUrl = BASE_URL) {
  const host = ogHostLabel(baseUrl);
  const mono = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";
  const sans = "Inter,ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif";

  if (!market) {
    const safeSym = PERP_SYMBOL_RE.test(String(rawSymbol || "").trim())
      ? String(rawSymbol).trim().toUpperCase()
      : "POLYMARKET PERPS";
    const bodySvg = `<rect x="64" y="254" width="1072" height="236" rx="16" fill="#12151b" stroke="#252932" stroke-width="1.2"/>
  <text x="100" y="330" fill="#c8ff4d" font-family="${mono}" font-size="16" font-weight="700" letter-spacing="1.6">89 LIVE POLYMARKET PERPETUAL MARKETS</text>
  <text x="100" y="388" fill="#ece9df" font-family="${sans}" font-size="34" font-weight="700">Live Mark Price · Annualized Funding APR · Open Interest · L/S Traders</text>
  <text x="100" y="438" fill="#999ca2" font-family="${mono}" font-size="18">Pre-IPO (OpenAI, Anthropic, SpaceX) · GPU Compute (H100, B200) · Equities · Crypto</text>`;
    return renderOgSvgFrame({
      badge: "POLYMARKET PERPS · 89",
      title: safeSym,
      subtitle: "Live Polymarket Perpetuals Funding Rates, Mark Price & Open Interest",
      pillText: "89 LIVE PERPS",
      pillColor: "#ffb347",
      bodySvg,
      footerLeft: `${host}/perps`,
      footerRight: "CLOB V2 · CLI & MCP Telemetry"
    });
  }

  const sym = String(market.symbol || market.displaySymbol || rawSymbol || "PERP").trim().toUpperCase();
  const catLabel = perpsCategoryLabel(market.category);
  const markPriceFmt = formatPerpPrice(market.markPrice);
  const indexPriceFmt = formatPerpPrice(market.indexPrice || market.markPrice);
  const apr = Number(market.fundingAprPct || 0);
  const aprFmt = formatSignedPct(apr, 2);
  const aprColor = apr > 0 ? "#5eead4" : apr < 0 ? "#ff6b6b" : "#ece9df";
  const rate1hFmt = formatSignedPct(Number(market.fundingRate1h || 0) * 100, 4);
  const oiUsdFmt = formatUsd(Math.max(0, Number(market.oiUsd || 0)));
  const longCount = Math.max(0, Number(market.longCount || 0));
  const shortCount = Math.max(0, Number(market.shortCount || 0));
  const lsText = `${longCount}L / ${shortCount}S`;
  const lsRatioText = formatLsRatio(longCount, shortCount);
  const maxLev = Number(market.maxLeverage || 0);
  const baseAsset = String(market.baseAsset || sym.replace(/-USD$/, "")).trim();

  const cards = [
    { label: "MARK PRICE", value: markPriceFmt, sub: `Index ${indexPriceFmt}`, color: "#ece9df" },
    { label: "FUNDING APR", value: aprFmt, sub: `1h rate ${rate1hFmt}`, color: aprColor },
    { label: "OPEN INTEREST", value: oiUsdFmt, sub: maxLev > 0 ? `Up to ${maxLev}x leverage` : "Live USD OI", color: "#c8ff4d" },
    { label: "LONG / SHORT", value: lsText, sub: lsRatioText, color: "#ffb347" }
  ];
  const bodySvg = cards
    .map((c, i) => {
      const x = 64 + i * 272;
      return `<rect x="${x}" y="254" width="252" height="236" rx="16" fill="#12151b" stroke="#252932" stroke-width="1.2"/>
  <text x="${x + 22}" y="302" fill="#999ca2" font-family="${mono}" font-size="13" font-weight="700" letter-spacing="1.6">${svgCleanText(c.label, 22)}</text>
  <text x="${x + 22}" y="378" fill="${c.color}" font-family="${mono}" font-size="34" font-weight="800">${svgCleanText(c.value, 16)}</text>
  <text x="${x + 22}" y="432" fill="#b7bac2" font-family="${mono}" font-size="15">${svgCleanText(c.sub, 28)}</text>`;
    })
    .join("\n  ");

  return renderOgSvgFrame({
    badge: "POLYMARKET PERPS",
    title: sym,
    subtitle: `${catLabel} Perpetual · Base ${baseAsset} · Live 1h Funding & Open Interest`,
    pillText: catLabel,
    pillColor: "#c8ff4d",
    bodySvg,
    footerLeft: `${host}/perps/${sym}`,
    footerRight: "89 Live Perps · Sharp Terminal"
  });
}

function renderWhaleOgSvg(address, mirror, baseUrl = BASE_URL) {
  const host = ogHostLabel(baseUrl);
  const mono = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";
  const sans = "Inter,ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif";
  const validAddr = BASE_ADDRESS_RE.test(String(address || "").trim());

  if (!validAddr) {
    const bodySvg = `<rect x="64" y="254" width="1072" height="236" rx="16" fill="#12151b" stroke="#252932" stroke-width="1.2"/>
  <text x="100" y="332" fill="#c8ff4d" font-family="${mono}" font-size="16" font-weight="700" letter-spacing="1.6">TOP WEEKLY POLYMARKET WHALES</text>
  <text x="100" y="392" fill="#ece9df" font-family="${sans}" font-size="36" font-weight="700">Inspect Live Open Positions &amp; Unrealized PnL</text>
  <text x="100" y="444" fill="#5eead4" font-family="${mono}" font-size="20" font-weight="700">Mirror Live on Sharp CLOB V2 · Zero Custody</text>`;
    return renderOgSvgFrame({
      badge: "COPY WHALES · CLOB V2",
      title: "Polymarket Whale Mirror",
      subtitle: "Live Open Positions · Entry Prices · 1-Click Non-Custodial Mirror",
      pillText: "COPY WHALES",
      pillColor: "#c8ff4d",
      bodySvg,
      footerLeft: `${host}/copy-whales`,
      footerRight: "Mirror Live on Sharp CLOB V2"
    });
  }

  const addr = String(address).trim().toLowerCase();
  const shortLabel = shortAddr(addr);
  const rawName = String(mirror?.name || "").trim();
  const hasNamedProfile = rawName && rawName.toLowerCase() !== shortLabel.toLowerCase() && rawName.toLowerCase() !== addr;
  const positions = Array.isArray(mirror?.positions) ? mirror.positions : [];
  const summary = mirror?.summary || {};
  const openCount = Number(summary.openPositions ?? positions.length ?? 0);
  const totalValueUsd = Math.max(0, Number(summary.totalValueUsd || 0));
  const totalPnl = Number(summary.totalUnrealizedPnlUsd || 0);
  const pnlColor = totalPnl > 0 ? "#5eead4" : totalPnl < 0 ? "#ff6b6b" : "#ece9df";
  const topPos = positions[0] || null;
  const topMarketTitle = topPos
    ? String(topPos.title || topPos.question || "Active Polymarket Position")
    : mirror?.degraded
      ? "Live positions refreshing — open Sharp CLOB V2 to mirror"
      : "No active open positions right now — open Sharp Copy Whales";
  const topMarketMeta = topPos
    ? `${String(topPos.outcome || "Yes")} · ${formatUsd(Math.max(0, Number(topPos.currentValueUsd || 0)))} · Entry ${formatPriceCents(topPos.avgPrice)} → ${formatPriceCents(topPos.curPrice)}`
    : "Mirror Live on Sharp CLOB V2 · Zero Custody Execution";

  const bodySvg = `<rect x="64" y="246" width="340" height="128" rx="14" fill="#12151b" stroke="#252932" stroke-width="1.2"/>
  <text x="88" y="282" fill="#999ca2" font-family="${mono}" font-size="13" font-weight="700" letter-spacing="1.6">OPEN POSITIONS</text>
  <text x="88" y="344" fill="#c8ff4d" font-family="${mono}" font-size="42" font-weight="800">${svgCleanText(String(openCount), 12)}</text>
  <rect x="430" y="246" width="340" height="128" rx="14" fill="#12151b" stroke="#252932" stroke-width="1.2"/>
  <text x="454" y="282" fill="#999ca2" font-family="${mono}" font-size="13" font-weight="700" letter-spacing="1.6">TOTAL POSITION VALUE</text>
  <text x="454" y="344" fill="#ece9df" font-family="${mono}" font-size="40" font-weight="800">${svgCleanText(formatUsd(totalValueUsd), 16)}</text>
  <rect x="796" y="246" width="340" height="128" rx="14" fill="#12151b" stroke="#252932" stroke-width="1.2"/>
  <text x="820" y="282" fill="#999ca2" font-family="${mono}" font-size="13" font-weight="700" letter-spacing="1.6">UNREALIZED PNL</text>
  <text x="820" y="344" fill="${pnlColor}" font-family="${mono}" font-size="40" font-weight="800">${svgCleanText(formatSignedUsd(totalPnl), 16)}</text>
  <rect x="64" y="394" width="1072" height="114" rx="14" fill="#12151b" stroke="#252932" stroke-width="1.2"/>
  <text x="88" y="428" fill="#ffb347" font-family="${mono}" font-size="13" font-weight="700" letter-spacing="1.6">TOP MARKET</text>
  <text x="88" y="466" fill="#ece9df" font-family="${sans}" font-size="25" font-weight="700">${svgCleanText(topMarketTitle, 64)}</text>
  <text x="88" y="494" fill="#999ca2" font-family="${mono}" font-size="15">${svgCleanText(topMarketMeta, 84)}</text>`;

  return renderOgSvgFrame({
    badge: "COPY WHALES · LIVE",
    title: hasNamedProfile ? `${rawName} (${shortLabel})` : shortLabel,
    subtitle: `Polymarket Whale ${shortLabel} · Mirror Live on Sharp CLOB V2`,
    pillText: "CLOB V2 MIRROR",
    pillColor: "#5eead4",
    bodySvg,
    footerLeft: `${host}/whale/${shortLabel}`,
    footerRight: "Mirror Live on Sharp CLOB V2"
  });
}

async function buildDynamicSitemapXml(env = {}, baseUrl = BASE_URL) {
  const base = String(env.PUBLIC_BASE_URL || baseUrl || BASE_URL).replace(/\/+$/, "");
  const entries = [
    { loc: `${base}/`, changefreq: "hourly", priority: "1.0" },
    { loc: `${base}/copy-whales`, changefreq: "hourly", priority: "0.9" },
    { loc: `${base}/uma-disputes`, changefreq: "hourly", priority: "0.9" },
    { loc: `${base}/perps`, changefreq: "hourly", priority: "0.9" },
    { loc: `${base}/tma`, changefreq: "daily", priority: "0.7" }
  ];
  const seen = new Set();
  let lbTimerId = null;
  let perpsTimerId = null;
  const lbTask = Promise.race([
    loadWhaleLeaderboard(env, { timePeriod: "week", sortBy: "PNL", limit: 15, useCache: true }),
    new Promise((_, reject) => {
      lbTimerId = setTimeout(() => reject(new Error("sitemap_leaderboard_timeout")), 3000);
    })
  ]);
  const perpsTask = Promise.race([
    loadPolymarketPerps(env, { useCache: true }),
    new Promise((_, reject) => {
      perpsTimerId = setTimeout(() => reject(new Error("sitemap_perps_timeout")), 3000);
    })
  ]);
  const [lbSettled, perpsSettled] = await Promise.allSettled([lbTask, perpsTask]);
  if (lbTimerId !== null) clearTimeout(lbTimerId);
  if (perpsTimerId !== null) clearTimeout(perpsTimerId);
  if (lbSettled.status === "fulfilled") {
    const lb = lbSettled.value;
    const whales = Array.isArray(lb?.whales) ? lb.whales : [];
    for (const w of whales) {
      const addr = String(w?.address || "").trim().toLowerCase();
      if (!BASE_ADDRESS_RE.test(addr) || seen.has(addr)) continue;
      seen.add(addr);
      entries.push({
        loc: `${base}/whale/${addr}`,
        changefreq: "hourly",
        priority: "0.8"
      });
    }
  }
  if (perpsSettled.status === "fulfilled") {
    const perps = perpsSettled.value;
    const topPerps = selectSitemapPerps(perps?.markets || [], 40);
    for (const m of topPerps) {
      const sym = String(m?.symbol || "").trim().toUpperCase();
      const locKey = `perp:${sym}`;
      if (!PERP_SYMBOL_RE.test(sym) || seen.has(locKey)) continue;
      seen.add(locKey);
      entries.push({
        loc: `${base}/perps/${encodeURIComponent(sym)}`,
        changefreq: "hourly",
        priority: "0.8"
      });
    }
  }

  const urlsXml = entries
    .map(
      (e) =>
        `  <url>\n    <loc>${escXml(e.loc)}</loc>\n    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority}</priority>\n  </url>`
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlsXml}\n</urlset>\n`;
}

/* ------------------------------------------------------------------ */
/* Live RSS 2.0 (/feed.xml) & JSON Feed 1.1 (/feed.json)              */
/* ------------------------------------------------------------------ */

function toSafeFeedDate(value, fallbackMs = Date.now()) {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value;
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    if (Number.isFinite(d.getTime())) return d;
  }
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) {
      const ms = n < 1e12 ? n * 1000 : n;
      const d = new Date(ms);
      if (Number.isFinite(d.getTime())) return d;
    }
    const d = new Date(value);
    if (Number.isFinite(d.getTime())) return d;
  }
  return new Date(fallbackMs);
}

function formatFeedPrice(price) {
  const n = Number(price);
  if (!Number.isFinite(n) || n <= 0) return "$0";
  if (n >= 1000) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toFixed(4)}`;
}

export async function buildSharpFeedItems(env = {}, baseUrl = BASE_URL, { maxItems = 25 } = {}) {
  const base = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  const nowMs = Date.now();
  const [snapRes, umaRes, perpsRes] = await Promise.allSettled([
    getSnapshot(env, { allowStale: true, persist: true }),
    loadOracleWatch(env),
    loadPolymarketPerps(env)
  ]);

  const signalItems = [];
  if (snapRes.status === "fulfilled" && Array.isArray(snapRes.value?.signals)) {
    const snap = snapRes.value;
    for (const sig of snap.signals) {
      if (!sig || typeof sig !== "object") continue;
      const rawWallet =
        (BASE_ADDRESS_RE.test(String(sig.wallet || "")) && String(sig.wallet).toLowerCase()) ||
        (Array.isArray(sig.wallets) &&
          BASE_ADDRESS_RE.test(String(sig.wallets[0]?.address || "")) &&
          String(sig.wallets[0].address).toLowerCase()) ||
        "";
      const url = rawWallet ? `${base}/whale/${rawWallet}` : `${base}/?tab=whales`;
      const kindLabel =
        sig.kind === "cluster"
          ? `CLUSTER ${Number(sig.walletCount || 0) || 1}W`
          : "WHALE";
      const side = String(sig.side || "BUY").toUpperCase();
      const outcome = String(sig.outcome || "YES");
      const priceCents = Math.round((Number(sig.price) || 0) * 100);
      const notional = formatUsd(Number(sig.notionalUsd || 0));
      const question = String(sig.question || "Polymarket Market").trim();
      const flags = Array.isArray(sig.flags) ? sig.flags.map((f) => String(f)).filter(Boolean) : [];
      const date = toSafeFeedDate(sig.lastTs || sig.firstTs || snap.fetchedAt, nowMs);
      const id = `sharp:signal:${String(sig.id || `${sig.conditionId || "mkt"}:${sig.lastTs || nowMs}`)}`;
      signalItems.push({
        id,
        url,
        title: `[${kindLabel}] ${side} ${outcome} ${notional} @ ${priceCents}c — ${question}`,
        content_text: `Sharp Score ${Number(sig.sharpScore || 0)}/100 | ${side} ${outcome} ${notional} at ${priceCents}c${
          flags.length ? ` | Flags: ${flags.join(", ")}` : ""
        }. Trade or mirror instantly via non-custodial CLOB V2 Quick Trade on Sharp (${url}).`,
        date_published: date.toISOString(),
        pubDate: date.toUTCString(),
        category: sig.kind === "cluster" ? "Whale Cluster" : "Whale Trade",
        tags: [
          "polymarket",
          "whales",
          sig.kind === "cluster" ? "cluster" : "trade",
          ...flags.slice(0, 3).map((f) => f.toLowerCase())
        ]
      });
    }
  }

  const umaItems = [];
  if (umaRes.status === "fulfilled" && Array.isArray(umaRes.value?.opportunities)) {
    const uma = umaRes.value;
    for (const d of uma.opportunities) {
      if (!d || typeof d !== "object") continue;
      const status = String(d.status || d.umaResolutionStatus || "disputed").toUpperCase();
      const question = String(d.question || "Polymarket UMA Dispute").trim();
      const yesCents = (Number(d.yesPrice || 0) * 100).toFixed(1);
      const noCents = (Number(d.noPrice || 0) * 100).toFixed(1);
      const spreadPct = Number(d.challengeSpreadPct || 0).toFixed(1);
      const score = Number(d.disputeScore || 0);
      const rounds = Number(d.disputeRounds || 0);
      const date = toSafeFeedDate(d.updatedAt || uma.fetchedAt, nowMs);
      const url = `${base}/uma-disputes`;
      umaItems.push({
        id: `sharp:uma:${String(d.id || d.slug || question.slice(0, 48))}`,
        url,
        title: `[UMA ${status}] ${question} (Dispute Score ${score})`,
        content_text: `UMA Optimistic Oracle ${status} | YES ${yesCents}c / NO ${noCents}c | Challenge Spread ${spreadPct}% | Rounds ${rounds}. Hedge or trade outcome odds via non-custodial CLOB V2 Quick Trade on Sharp (${url}).`,
        date_published: date.toISOString(),
        pubDate: date.toUTCString(),
        category: "UMA OracleWatch",
        tags: ["polymarket", "uma-disputes", status.toLowerCase()]
      });
    }
  }

  const perpsItems = [];
  if (perpsRes.status === "fulfilled" && Array.isArray(perpsRes.value?.markets)) {
    const perps = perpsRes.value;
    const sorted = [...perps.markets].sort(
      (a, b) =>
        Math.abs(Number(b?.fundingAprPct || 0)) - Math.abs(Number(a?.fundingAprPct || 0)) ||
        Number(b?.oiUsd || 0) - Number(a?.oiUsd || 0)
    );
    for (const m of sorted) {
      if (!m || !m.symbol) continue;
      const sym = String(m.symbol).toUpperCase();
      const apr = Number(m.fundingAprPct || 0);
      const aprStr = `${apr >= 0 ? "+" : ""}${apr.toFixed(1)}%`;
      const rate1h = `${Number(m.fundingRate1h || 0) >= 0 ? "+" : ""}${(Number(m.fundingRate1h || 0) * 100).toFixed(4)}%`;
      const cat = String(m.category || "other").toLowerCase();
      const url = `${base}/perps/${encodeURIComponent(sym)}`;
      const date = toSafeFeedDate(m.timestamp || perps.fetchedAt, nowMs);
      perpsItems.push({
        id: `sharp:perps:${sym}`,
        url,
        title: `[PERPS ${sym}] ${aprStr} APR Funding | Mark ${formatFeedPrice(m.markPrice)} | OI ${formatUsd(m.oiUsd)}`,
        content_text: `Polymarket Perps (${perpsCategoryLabel(cat)}) | 1h Funding ${rate1h} (${aprStr} APR) | Open Interest ${formatUsd(m.oiUsd)} | Longs ${Number(m.longCount || 0)} / Shorts ${Number(m.shortCount || 0)}. Inspect funding & execute via non-custodial CLOB V2 Quick Trade on Sharp (${url}).`,
        date_published: date.toISOString(),
        pubDate: date.toUTCString(),
        category: "Polymarket Perps",
        tags: ["polymarket", "perps", cat, sym.toLowerCase()]
      });
    }
  }

  const cap = Math.max(1, Math.min(25, Number(maxItems) || 25));
  const selected = [];
  const seenIds = new Set();
  const pushBatch = (list, limit) => {
    let added = 0;
    for (const item of list) {
      if (selected.length >= cap || added >= limit) break;
      if (seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      selected.push(item);
      added += 1;
    }
  };

  // Balanced mix first: up to 15 whale/cluster signals, 5 UMA disputes, 5 perps
  pushBatch(signalItems, 15);
  pushBatch(umaItems, 5);
  pushBatch(perpsItems, 5);
  // Top up any remaining slots up to 25
  pushBatch(signalItems, cap);
  pushBatch(umaItems, cap);
  pushBatch(perpsItems, cap);

  if (selected.length === 0) {
    const fallbackDate = new Date(nowMs);
    selected.push({
      id: "sharp:status:live-feed",
      url: `${base}/?tab=whales`,
      title: "Sharp Live Polymarket Whale, UMA OracleWatch & Perps Feed",
      content_text: `Real-time Polymarket whale trades, wallet convergence clusters, UMA Optimistic Oracle disputes, and 89 Polymarket Perps markets. Execute directly via non-custodial CLOB V2 Quick Trade on Sharp (${base}/?tab=whales).`,
      date_published: fallbackDate.toISOString(),
      pubDate: fallbackDate.toUTCString(),
      category: "Sharp Status",
      tags: ["polymarket", "whales", "uma", "perps"]
    });
  }

  return {
    items: selected,
    buildDate: new Date(nowMs)
  };
}

export function renderSharpRssXml(items, baseUrl = BASE_URL, buildDate = new Date()) {
  const base = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  const list = Array.isArray(items) ? items : [];
  const safeBuildDate = toSafeFeedDate(buildDate, Date.now()).toUTCString();
  const itemXml = list
    .map((item) => {
      const cat = item.category ? `\n      <category>${escXml(item.category)}</category>` : "";
      return `    <item>
      <title>${escXml(item.title)}</title>
      <link>${escXml(item.url)}</link>
      <guid isPermaLink="false">${escXml(item.id)}</guid>
      <pubDate>${escXml(item.pubDate || toSafeFeedDate(item.date_published, Date.now()).toUTCString())}</pubDate>${cat}
      <description>${escXml(item.content_text)}</description>
    </item>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escXml("Sharp — Polymarket Whales, UMA Disputes & Perps Live Feed")}</title>
    <link>${escXml(`${base}/`)}</link>
    <description>${escXml("Real-time Polymarket whale trades, wallet convergence clusters, UMA Optimistic Oracle disputes, and Polymarket Perps funding with non-custodial CLOB V2 Quick Trade on Sharp.")}</description>
    <language>en-us</language>
    <lastBuildDate>${escXml(safeBuildDate)}</lastBuildDate>
    <atom:link href="${escXml(`${base}/feed.xml`)}" rel="self" type="application/rss+xml"/>
${itemXml}
  </channel>
</rss>
`;
}

export function renderSharpJsonFeed(items, baseUrl = BASE_URL) {
  const base = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  const list = Array.isArray(items) ? items : [];
  return {
    version: "https://jsonfeed.org/version/1.1",
    title: "Sharp — Polymarket Whales, UMA Disputes & Perps Live Feed",
    home_page_url: `${base}/`,
    feed_url: `${base}/feed.json`,
    description:
      "Real-time Polymarket whale trades, wallet convergence clusters, UMA Optimistic Oracle disputes, and Polymarket Perps funding with non-custodial CLOB V2 Quick Trade on Sharp.",
    language: "en-US",
    items: list.map((item) => ({
      id: String(item.id || ""),
      url: String(item.url || `${base}/?tab=whales`),
      title: String(item.title || ""),
      content_text: String(item.content_text || ""),
      date_published: String(item.date_published || new Date().toISOString()),
      tags: Array.isArray(item.tags) ? item.tags.map((t) => String(t)) : []
    }))
  };
}

/* ------------------------------------------------------------------ */
/* Router                                                              */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Polymarket CLOB V2 Builder Attribution & Non-Custodial Quick-Trade  */
/* ------------------------------------------------------------------ */

function parseFeeBps(raw, fallback, max) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(max, Math.round(n));
}

export function getBuilderConfig(env = {}) {
  const rawCode = String(env.POLY_BUILDER_CODE || "").trim();
  const validCode = POLY_BYTES32_RE.test(rawCode) ? rawCode.toLowerCase() : POLY_ZERO_BYTES32;
  const builderCodeActive = validCode !== POLY_ZERO_BYTES32;
  const takerFeeBps = parseFeeBps(env.POLY_BUILDER_TAKER_FEE_BPS, 15, 100);
  const makerFeeBps = parseFeeBps(env.POLY_BUILDER_MAKER_FEE_BPS, 5, 50);
  const remoteRelayerSignerEnabled = Boolean(
    env.POLY_BUILDER_API_KEY && env.POLY_BUILDER_SECRET && env.POLY_BUILDER_PASSPHRASE
  );
  const perpsAddr = String(env.POLY_BUILDER_PERPS_ADDRESS || PAY_BASE).trim();
  return {
    protocol: "clob-v2",
    chainId: 137,
    builderCode: validCode,
    builderCodeActive,
    takerFeeBps,
    makerFeeBps,
    remoteRelayerSignerEnabled,
    perpsBuilderAddress: BASE_ADDRESS_RE.test(perpsAddr) ? perpsAddr : PAY_BASE,
    contracts: POLY_EXCHANGES,
    disclosure:
      `Non-custodial Polymarket CLOB V2 order routing. Client wallet signs EIP-712 orders locally; Sharp never holds private keys or funds. Transparent builder fee: ${(takerFeeBps / 100).toFixed(2)}% taker / ${(makerFeeBps / 100).toFixed(2)}% maker (${takerFeeBps}/${makerFeeBps} bps).`
  };
}

function b64DecodeStdOrUrl(value) {
  const normalized = String(value || "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const pad = normalized.length % 4 ? "=".repeat(4 - (normalized.length % 4)) : "";
  const bin = atob(normalized + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function b64UrlEncodeWithPadding(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_");
}

export async function signPolymarketHmac(secretBase64, timestamp, method, path, bodyStr = "") {
  const keyBytes = b64DecodeStdOrUrl(secretBase64);
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const message = `${timestamp}${String(method).toUpperCase()}${path}${bodyStr}`;
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return b64UrlEncodeWithPadding(new Uint8Array(sig));
}

async function handleBuilderConfig(request, env) {
  const cfg = getBuilderConfig(env);
  return jsonResponse({
    ok: true,
    service: SERVICE,
    version: VERSION,
    ...cfg
  }, 200, { "cache-control": "public, max-age=60" });
}

async function handleBuilderSign(request, env) {
  const apiKey = String(env.POLY_BUILDER_API_KEY || "").trim();
  const secret = String(env.POLY_BUILDER_SECRET || "").trim();
  const passphrase = String(env.POLY_BUILDER_PASSPHRASE || "").trim();
  if (!apiKey || !secret || !passphrase) {
    return errorResponse(
      503,
      "builder_signer_unconfigured",
      "Remote Polymarket Builder HMAC signer credentials are not configured on this Worker."
    );
  }
  const requiredToken = String(env.POLY_BUILDER_SIGNING_TOKEN || "").trim();
  if (requiredToken) {
    const authHeader = request.headers.get("authorization") || "";
    const supplied = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!supplied || !timingSafeEqual(new TextEncoder().encode(supplied), new TextEncoder().encode(requiredToken))) {
      return errorResponse(401, "unauthorized", "Valid Bearer token required for builder signing.");
    }
  }
  const ip = (request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || "anon")
    .split(",")[0]
    .trim()
    .slice(0, 64);
  const bucket = Math.floor(nowSec() / BUILDER_SIGN_WINDOW_SECONDS);
  const rlKey = `builder:rl:${ip}:${bucket}`;
  const count = Number((await kvGet(env, rlKey)) || 0);
  if (count >= BUILDER_SIGN_RATE_LIMIT) {
    return errorResponse(429, "rate_limited", "Builder signing rate limit exceeded. Try again in 1 minute.");
  }
  await kvPut(env, rlKey, String(count + 1), { expirationTtl: BUILDER_SIGN_WINDOW_SECONDS * 2 });

  const body = await readJson(request);
  if (!body || typeof body !== "object") {
    return errorResponse(400, "invalid_json", "Send JSON { method, path, body }.");
  }
  const method = String(body.method || "").trim().toUpperCase();
  if (!["GET", "POST", "DELETE", "PUT"].includes(method)) {
    return errorResponse(400, "invalid_method", "method must be GET, POST, PUT, or DELETE.");
  }
  const reqPath = String(body.path || "").trim();
  if (!reqPath.startsWith("/") || reqPath.includes("..") || reqPath.length > 256) {
    return errorResponse(400, "invalid_path", "path must be a valid Polymarket API path starting with '/'.");
  }
  const allowed = BUILDER_SIGN_ALLOWED_PREFIXES.some((prefix) => reqPath.startsWith(prefix));
  if (!allowed) {
    return errorResponse(403, "disallowed_path", "Path is not permitted for builder HMAC signing.");
  }
  const bodyStr =
    body.body === undefined || body.body === null
      ? ""
      : typeof body.body === "string"
        ? body.body
        : JSON.stringify(body.body);
  if (bodyStr.length > 32768) {
    return errorResponse(413, "payload_too_large", "body exceeds 32 KiB limit.");
  }
  const timestamp = String(nowSec());
  const signature = await signPolymarketHmac(secret, timestamp, method, reqPath, bodyStr);
  return jsonResponse({
    POLY_BUILDER_API_KEY: apiKey,
    POLY_BUILDER_PASSPHRASE: passphrase,
    POLY_BUILDER_SIGNATURE: signature,
    POLY_BUILDER_TIMESTAMP: timestamp
  }, 200, { "cache-control": "no-store" });
}

function resolveExchangeDomain(book) {
  if (book && String(book.version || "").toLowerCase() === "v2") {
    return {
      marketVersion: "v2",
      domain: {
        name: "Polymarket CTF Exchange",
        version: POLY_EXCHANGES.v2.version,
        chainId: 137,
        verifyingContract: POLY_EXCHANGES.v2.verifyingContract
      }
    };
  }
  const negRisk = Boolean(book?.neg_risk);
  const target = negRisk ? POLY_EXCHANGES.ctfNegRisk : POLY_EXCHANGES.ctf;
  return {
    marketVersion: "ctf",
    domain: {
      name: "Polymarket CTF Exchange",
      version: target.version,
      chainId: 137,
      verifyingContract: target.verifyingContract
    }
  };
}

async function handleTradeContext(request, env, { fetchImpl = globalThis.fetch } = {}) {
  const url = new URL(request.url);
  let tokenId = (url.searchParams.get("tokenId") || url.searchParams.get("assetId") || "").trim();
  const conditionId = (url.searchParams.get("conditionId") || "").trim();
  const slug = (url.searchParams.get("slug") || "").trim();
  const outcomeHint = (url.searchParams.get("outcome") || "Yes").trim();

  let market = null;
  if (!tokenId && (conditionId || slug)) {
    const gUrl = new URL(GAMMA_URL);
    if (conditionId) gUrl.searchParams.set("condition_ids", conditionId);
    else gUrl.searchParams.set("slug", slug);
    gUrl.searchParams.set("limit", "1");
    const res = await fetchImpl(gUrl.toString(), {
      headers: { "user-agent": USER_AGENT, accept: "application/json" }
    });
    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows) && rows.length) {
        market = rows[0];
        const outcomes = parseList(market.outcomes).map((v) => String(v || ""));
        const posIds = parseList(market.positionIds).map((v) => String(v || "").trim()).filter(Boolean);
        const clobIds = parseList(market.clobTokenIds).map((v) => String(v || "").trim()).filter(Boolean);
        const ids = posIds.length ? posIds : clobIds;
        let idx = outcomes.findIndex((o) => o.toLowerCase() === outcomeHint.toLowerCase());
        if (idx < 0) idx = 0;
        tokenId = ids[idx] || ids[0] || "";
      }
    }
  }

  if (!tokenId || !/^\d{1,90}$/.test(tokenId)) {
    return errorResponse(
      400,
      "missing_token_id",
      "Could not resolve a numeric Polymarket outcome tokenId/positionId. Pass tokenId, conditionId, or slug."
    );
  }

  let bookUrl = `${POLY_CLOB_URL}/book?token_id=${encodeURIComponent(tokenId)}`;
  let bookRes = await fetchImpl(bookUrl, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" }
  });
  if (bookRes.status === 404 && (conditionId || slug)) {
    const gUrl = new URL(GAMMA_URL);
    if (conditionId) gUrl.searchParams.set("condition_ids", conditionId);
    else gUrl.searchParams.set("slug", slug);
    gUrl.searchParams.set("limit", "1");
    const gRes = await fetchImpl(gUrl.toString(), {
      headers: { "user-agent": USER_AGENT, accept: "application/json" }
    }).catch(() => null);
    if (gRes && gRes.ok) {
      const rows = await gRes.json().catch(() => null);
      if (Array.isArray(rows) && rows.length) {
        market = market || rows[0];
        const outcomes = parseList(rows[0].outcomes).map((v) => String(v || ""));
        const clobIds = parseList(rows[0].clobTokenIds).map((v) => String(v || "").trim()).filter(Boolean);
        const posIds = parseList(rows[0].positionIds).map((v) => String(v || "").trim()).filter(Boolean);
        let idx = outcomes.findIndex((o) => o.toLowerCase() === outcomeHint.toLowerCase());
        if (idx < 0) idx = 0;
        const candidates = [clobIds[idx], clobIds[0], posIds[idx], posIds[0]].filter(
          (id) => id && id !== tokenId && /^\d{1,90}$/.test(id)
        );
        for (const altId of new Set(candidates)) {
          const altUrl = `${POLY_CLOB_URL}/book?token_id=${encodeURIComponent(altId)}`;
          const altRes = await fetchImpl(altUrl, {
            headers: { "user-agent": USER_AGENT, accept: "application/json" }
          });
          if (altRes.ok) {
            tokenId = altId;
            bookUrl = altUrl;
            bookRes = altRes;
            break;
          }
        }
      }
    }
  }
  if (!bookRes.ok) {
    return errorResponse(502, "clob_book_error", `Polymarket CLOB orderbook returned HTTP ${bookRes.status}.`);
  }
  const book = await bookRes.json();
  const bids = Array.isArray(book.bids)
    ? book.bids
        .map((b) => ({ price: toNum(b.price), size: toNum(b.size) }))
        .filter((b) => b.price > 0 && b.size > 0)
        .sort((a, b) => b.price - a.price)
    : [];
  const asks = Array.isArray(book.asks)
    ? book.asks
        .map((a) => ({ price: toNum(a.price), size: toNum(a.size) }))
        .filter((a) => a.price > 0 && a.size > 0)
        .sort((a, b) => a.price - b.price)
    : [];
  const bestBid = bids[0]?.price ?? null;
  const bestAsk = asks[0]?.price ?? null;
  const midpoint = bestBid !== null && bestAsk !== null ? round4((bestBid + bestAsk) / 2) : bestAsk ?? bestBid;
  const spread = bestBid !== null && bestAsk !== null ? round4(Math.max(0, bestAsk - bestBid)) : null;
  const bidDepthUsd = round2(bids.slice(0, 10).reduce((acc, b) => acc + b.price * b.size, 0));
  const askDepthUsd = round2(asks.slice(0, 10).reduce((acc, a) => acc + a.price * a.size, 0));
  const { marketVersion, domain } = resolveExchangeDomain(book);
  const builder = getBuilderConfig(env);

  return jsonResponse({
    ok: true,
    assetId: String(book.asset_id || tokenId),
    marketVersion,
    negRisk: Boolean(book.neg_risk),
    tickSize: String(book.tick_size || "0.01"),
    minOrderSize: String(book.min_order_size || "5"),
    bestBid,
    bestAsk,
    midpoint,
    spread,
    bidDepthUsd,
    askDepthUsd,
    bids: bids.slice(0, 8),
    asks: asks.slice(0, 8),
    domain,
    market: market
      ? {
          question: String(market.question || ""),
          slug: String(market.slug || ""),
          outcomes: parseList(market.outcomes),
          clobTokenIds: parseList(market.clobTokenIds),
          positionIds: parseList(market.positionIds)
        }
      : null,
    builder
  }, 200, { "cache-control": "no-store" });
}

async function handleTradeAuth(request, env, { fetchImpl = globalThis.fetch } = {}) {
  const body = await readJson(request);
  if (!body || typeof body !== "object") {
    return errorResponse(400, "invalid_json", "Send JSON { address, signature, timestamp, nonce }.");
  }
  const address = String(body.address || "").trim();
  const signature = String(body.signature || "").trim();
  const timestamp = String(body.timestamp || "").trim();
  const nonce = String(body.nonce ?? "0").trim();
  if (!BASE_ADDRESS_RE.test(address) || !/^0x[0-9a-fA-F]{128,132}$/.test(signature) || !/^\d{9,13}$/.test(timestamp)) {
    return errorResponse(400, "invalid_l1_auth", "Valid Polygon address, EIP-712 ClobAuth signature, and timestamp required.");
  }
  const l1Headers = {
    POLY_ADDRESS: address,
    POLY_SIGNATURE: signature,
    POLY_TIMESTAMP: timestamp,
    POLY_NONCE: nonce,
    "user-agent": USER_AGENT,
    accept: "application/json"
  };
  let upstream = await fetchImpl(`${POLY_CLOB_URL}/auth/derive-api-key`, {
    method: "GET",
    headers: l1Headers
  });
  if (!upstream.ok && (upstream.status === 400 || upstream.status === 404)) {
    upstream = await fetchImpl(`${POLY_CLOB_URL}/auth/api-key`, {
      method: "POST",
      headers: l1Headers
    });
  }
  const text = await upstream.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { raw: text.slice(0, 300) };
  }
  if (!upstream.ok) {
    return errorResponse(upstream.status, "clob_auth_failed", parsed?.error || `Polymarket auth failed (HTTP ${upstream.status}).`, parsed);
  }
  return jsonResponse({ ok: true, credentials: parsed }, 200, { "cache-control": "no-store" });
}

async function handleTradeSubmit(request, env, { fetchImpl = globalThis.fetch } = {}) {
  const body = await readJson(request);
  if (!body || typeof body !== "object" || !body.payload || typeof body.payload !== "object") {
    return errorResponse(400, "invalid_json", "Send JSON { headers: { POLY_* }, payload: { order, orderType, owner } }.");
  }
  const h = body.headers || {};
  const required = ["POLY_ADDRESS", "POLY_SIGNATURE", "POLY_TIMESTAMP", "POLY_API_KEY", "POLY_PASSPHRASE"];
  for (const k of required) {
    if (!String(h[k] || "").trim()) {
      return errorResponse(400, "missing_l2_header", `Missing required CLOB L2 header: ${k}.`);
    }
  }
  const order = body.payload.order || {};
  if (!order.signature || !order.tokenId || !order.maker || !order.signer) {
    return errorResponse(400, "invalid_order", "Signed CLOB V2 order must include maker, signer, tokenId, and signature.");
  }
  const wireBody = typeof body.rawBody === "string" ? body.rawBody : JSON.stringify(body.payload);
  const upstream = await fetchImpl(`${POLY_CLOB_URL}/order`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      "user-agent": USER_AGENT,
      POLY_ADDRESS: String(h.POLY_ADDRESS),
      POLY_SIGNATURE: String(h.POLY_SIGNATURE),
      POLY_TIMESTAMP: String(h.POLY_TIMESTAMP),
      POLY_API_KEY: String(h.POLY_API_KEY),
      POLY_PASSPHRASE: String(h.POLY_PASSPHRASE)
    },
    body: wireBody
  });
  const text = await upstream.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { raw: text.slice(0, 300) };
  }
  if (!upstream.ok) {
    return errorResponse(
      upstream.status,
      "clob_order_rejected",
      parsed?.error || parsed?.errorMsg || `Polymarket CLOB rejected order (HTTP ${upstream.status}).`,
      parsed
    );
  }
  return jsonResponse({ ok: true, result: parsed }, 200, { "cache-control": "no-store" });
}

/* ------------------------------------------------------------------ */
/* CLOB V2 Orderbook Sizing & Unsigned EIP-712 Order Helpers (MCP)    */
/* ------------------------------------------------------------------ */

const CLOB_V2_EIP712_TYPES = Object.freeze({
  Order: [
    { name: "salt", type: "uint256" },
    { name: "maker", type: "address" },
    { name: "signer", type: "address" },
    { name: "tokenId", type: "uint256" },
    { name: "makerAmount", type: "uint256" },
    { name: "takerAmount", type: "uint256" },
    { name: "side", type: "uint8" },
    { name: "signatureType", type: "uint8" },
    { name: "timestamp", type: "uint256" },
    { name: "metadata", type: "bytes32" },
    { name: "builder", type: "bytes32" }
  ]
});

async function resolveTokenForTrade(
  { tokenId = "", slug = "", conditionId = "", outcome = "Yes" } = {},
  { fetchImpl = globalThis.fetch } = {}
) {
  let resolvedId = String(tokenId || "").trim();
  let market = null;
  const cleanSlug = String(slug || "").trim();
  const cleanCond = String(conditionId || "").trim();
  const outcomeHint = String(outcome || "Yes").trim();

  if (!resolvedId && (cleanCond || cleanSlug)) {
    const gUrl = new URL(GAMMA_URL);
    if (cleanCond) gUrl.searchParams.set("condition_ids", cleanCond);
    else gUrl.searchParams.set("slug", cleanSlug);
    gUrl.searchParams.set("limit", "1");
    const res = await fetchImpl(gUrl.toString(), {
      headers: { "user-agent": USER_AGENT, accept: "application/json" }
    });
    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows) && rows.length) {
        const m = rows[0];
        const outcomes = parseList(m.outcomes).map((v) => String(v || ""));
        const posIds = parseList(m.positionIds).map((v) => String(v || "").trim()).filter(Boolean);
        const clobIds = parseList(m.clobTokenIds).map((v) => String(v || "").trim()).filter(Boolean);
        const ids = posIds.length ? posIds : clobIds;
        let idx = outcomes.findIndex((o) => o.toLowerCase() === outcomeHint.toLowerCase());
        if (idx < 0) idx = 0;
        resolvedId = ids[idx] || ids[0] || "";
        market = {
          question: String(m.question || ""),
          slug: String(m.slug || cleanSlug),
          outcomes,
          clobTokenIds: clobIds,
          positionIds: posIds
        };
      }
    }
  }
  if (!resolvedId || !/^\d{1,90}$/.test(resolvedId)) {
    const err = new Error(
      "Could not resolve a numeric Polymarket outcome tokenId/positionId. Pass tokenId, conditionId, or slug."
    );
    err.status = 400;
    throw err;
  }
  return { tokenId: resolvedId, market };
}

function tickPrecision(tickSize) {
  const table = {
    "0.1": { price: 1, size: 2, amount: 3 },
    "0.01": { price: 2, size: 2, amount: 4 },
    "0.005": { price: 3, size: 2, amount: 5 },
    "0.0025": { price: 4, size: 2, amount: 6 },
    "0.001": { price: 3, size: 2, amount: 5 },
    "0.0001": { price: 4, size: 2, amount: 6 }
  };
  return table[String(tickSize || "0.01")] || { price: 2, size: 2, amount: 4 };
}

function floorDecimals(val, decimals) {
  const f = 10 ** decimals;
  return Math.floor((Number(val) + 1e-12) * f) / f;
}

function randomSalt48() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let n = 0;
  for (const b of bytes) n = n * 256 + b;
  return Math.max(1, n);
}

export function analyzeClobOrderbook(
  book,
  { side = "BUY", usd = 100, trueProb = null, builderFeeBps = 15 } = {}
) {
  const bids = (Array.isArray(book?.bids) ? book.bids : [])
    .map((b) => ({ price: toNum(b.price), size: toNum(b.size) }))
    .filter((b) => b.price > 0 && b.size > 0)
    .sort((a, b) => b.price - a.price);
  const asks = (Array.isArray(book?.asks) ? book.asks : [])
    .map((a) => ({ price: toNum(a.price), size: toNum(a.size) }))
    .filter((a) => a.price > 0 && a.size > 0)
    .sort((a, b) => a.price - b.price);

  const bestBid = bids[0]?.price ?? null;
  const bestAsk = asks[0]?.price ?? null;
  const midpoint =
    bestBid !== null && bestAsk !== null ? round4((bestBid + bestAsk) / 2) : bestAsk ?? bestBid;
  const spread = bestBid !== null && bestAsk !== null ? round4(Math.max(0, bestAsk - bestBid)) : null;
  const bidDepthUsd = round2(bids.slice(0, 15).reduce((acc, b) => acc + b.price * b.size, 0));
  const askDepthUsd = round2(asks.slice(0, 15).reduce((acc, a) => acc + a.price * a.size, 0));

  const upperSide = String(side || "BUY").toUpperCase() === "SELL" ? "SELL" : "BUY";
  const levels = upperSide === "SELL" ? bids : asks;
  let remUsd = Math.max(0, toNum(usd));
  let totalShares = 0;
  let totalUsd = 0;
  let worstPrice = null;
  for (const lvl of levels) {
    if (remUsd <= 0) break;
    const lvlUsd = lvl.price * lvl.size;
    const takeUsd = Math.min(remUsd, lvlUsd);
    const takeShares = takeUsd / lvl.price;
    totalUsd += takeUsd;
    totalShares += takeShares;
    remUsd -= takeUsd;
    worstPrice = lvl.price;
  }
  const vwap = totalShares > 0 ? round4(totalUsd / totalShares) : null;
  const refPrice = upperSide === "SELL" ? bestBid : bestAsk;
  const slippageBps =
    vwap !== null && refPrice ? round2((Math.abs(vwap - refPrice) / refPrice) * 10000) : null;
  const estBuilderFeeUsd = round4(totalUsd * (builderFeeBps / 10000));

  let ev = null;
  if (trueProb !== null && trueProb > 0 && trueProb < 1 && vwap && vwap > 0 && vwap < 1) {
    const effectivePrice = Math.min(0.9999, vwap * (1 + builderFeeBps / 10000));
    const edge = upperSide === "BUY" ? trueProb - effectivePrice : effectivePrice - trueProb;
    const evPerDollar =
      upperSide === "BUY"
        ? trueProb / effectivePrice - 1
        : (1 - trueProb) / (1 - effectivePrice) - 1;
    const fullKelly =
      upperSide === "BUY"
        ? Math.max(0, (trueProb - effectivePrice) / (1 - effectivePrice))
        : Math.max(0, (effectivePrice - trueProb) / effectivePrice);
    ev = {
      trueProb: round4(trueProb),
      effectivePrice: round4(effectivePrice),
      edgePct: round2(edge * 100),
      expectedRoiPct: round2(evPerDollar * 100),
      fullKellyPct: round2(fullKelly * 100),
      quarterKellyPct: round2(fullKelly * 25)
    };
  }

  const { marketVersion, domain } = resolveExchangeDomain(book);
  return {
    assetId: String(book?.asset_id || ""),
    marketVersion,
    negRisk: Boolean(book?.neg_risk),
    tickSize: String(book?.tick_size || "0.01"),
    minOrderSize: String(book?.min_order_size || "5"),
    domain,
    bestBid,
    bestAsk,
    midpoint,
    spread,
    bidDepthUsd,
    askDepthUsd,
    simulation: {
      side: upperSide,
      requestedUsd: round2(usd),
      filledUsd: round2(totalUsd),
      filledShares: round4(totalShares),
      vwap,
      worstPrice,
      slippageBps,
      unfilledUsd: round2(remUsd),
      estBuilderFeeUsd,
      builderFeeBps
    },
    ev,
    topBids: bids.slice(0, 5),
    topAsks: asks.slice(0, 5)
  };
}

async function buildUnsignedClobV2Order(
  {
    tokenId = "",
    slug = "",
    conditionId = "",
    outcome = "Yes",
    side = "BUY",
    price,
    usd = null,
    shares = null,
    orderType = "GTC",
    signatureType = 0,
    maker = "",
    signer = ""
  },
  env = {},
  { fetchImpl = globalThis.fetch } = {}
) {
  const resolved = await resolveTokenForTrade({ tokenId, slug, conditionId, outcome }, { fetchImpl });
  const bookRes = await fetchImpl(
    `${POLY_CLOB_URL}/book?token_id=${encodeURIComponent(resolved.tokenId)}`,
    { headers: { "user-agent": USER_AGENT, accept: "application/json" } }
  );
  if (!bookRes.ok) {
    const err = new Error(`Polymarket CLOB orderbook returned HTTP ${bookRes.status}.`);
    err.status = 502;
    throw err;
  }
  const book = await bookRes.json();
  const tickSize = String(book.tick_size || "0.01");
  const prec = tickPrecision(tickSize);
  const cleanPrice = floorDecimals(price, prec.price);
  if (!(cleanPrice > 0 && cleanPrice < 1)) {
    const err = new Error(`Price must be strictly between 0 and 1 after tick rounding (${tickSize}).`);
    err.status = 400;
    throw err;
  }
  let cleanShares;
  if (shares !== null && shares !== undefined && shares > 0) {
    cleanShares = floorDecimals(shares, prec.size);
  } else if (usd !== null && usd !== undefined && usd > 0) {
    cleanShares = floorDecimals(Number(usd) / cleanPrice, prec.size);
  } else {
    const err = new Error("Provide either usd or shares (> 0).");
    err.status = 400;
    throw err;
  }
  const minOrderSize = toNum(book.min_order_size || 5);
  if (cleanShares < minOrderSize) {
    const err = new Error(
      `Order size ${cleanShares} shares is below Polymarket minimum (${minOrderSize} shares) for this market.`
    );
    err.status = 400;
    throw err;
  }
  const cleanUsd = floorDecimals(cleanShares * cleanPrice, prec.amount);
  const usdAtomic = String(Math.round(cleanUsd * 1e6));
  const sharesAtomic = String(Math.round(cleanShares * 1e6));
  const upperSide = String(side || "BUY").toUpperCase() === "SELL" ? "SELL" : "BUY";
  const { marketVersion, domain } = resolveExchangeDomain(book);
  const builderCfg = getBuilderConfig(env);
  const feeBps = orderType === "FAK" ? builderCfg.takerFeeBps : builderCfg.makerFeeBps;
  const zeroAddr = "0x0000000000000000000000000000000000000000";
  const order = {
    salt: randomSalt48(),
    maker: maker || signer || zeroAddr,
    signer: signer || zeroAddr,
    tokenId: resolved.tokenId,
    makerAmount: upperSide === "BUY" ? usdAtomic : sharesAtomic,
    takerAmount: upperSide === "BUY" ? sharesAtomic : usdAtomic,
    side: upperSide,
    signatureType,
    timestamp: String(Date.now()),
    metadata: POLY_ZERO_BYTES32,
    builder: builderCfg.builderCode,
    expiration: "0"
  };
  const baseUrl = String(env.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
  return {
    tier: "free",
    nonCustodial: true,
    assetId: resolved.tokenId,
    market: resolved.market,
    marketVersion,
    tickSize,
    minOrderSize,
    orderType,
    amounts: {
      side: upperSide,
      price: cleanPrice,
      shares: cleanShares,
      notionalUsd: round4(cleanUsd),
      makerAmount: order.makerAmount,
      takerAmount: order.takerAmount
    },
    order,
    eip712: {
      primaryType: "Order",
      domain,
      types: CLOB_V2_EIP712_TYPES,
      message: {
        ...order,
        side: upperSide === "SELL" ? 1 : 0
      }
    },
    builder: {
      builderCode: builderCfg.builderCode,
      builderCodeActive: builderCfg.builderCodeActive,
      takerFeeBps: builderCfg.takerFeeBps,
      makerFeeBps: builderCfg.makerFeeBps,
      feeBps,
      estBuilderFeeUsd: round4(cleanUsd * (feeBps / 10000)),
      disclosure: builderCfg.disclosure
    },
    submitEndpoint: `${baseUrl}/api/trade/submit`
  };
}

/* ------------------------------------------------------------------ */
/* Interactive Telegram Bot Webhook (POST /tg/webhook)                */
/* ------------------------------------------------------------------ */

const TG_BOT_USERNAME = "shoptest36339_bot";

async function callTelegramApi(botToken, method, payload) {
  const url = `https://api.telegram.org/bot${botToken}/${method}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await globalThis.fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": USER_AGENT
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const text = await res.text().catch(() => "");
    return { ok: res.ok, status: res.status, body: text.slice(0, 300) };
  } catch (err) {
    return { ok: false, status: 0, body: String(err?.message || err).slice(0, 160) };
  } finally {
    clearTimeout(timer);
  }
}

function tgOpenButton(label, baseUrl, isPrivate, suffix = "") {
  const tmaUrl = `${baseUrl}/tma${suffix}`;
  return isPrivate
    ? { text: label, web_app: { url: tmaUrl } }
    : { text: label, url: tmaUrl };
}

function tgStartKeyboard(baseUrl, isPrivate) {
  return {
    inline_keyboard: [
      [tgOpenButton("⚡ Open Radar & Quick Trade", baseUrl, isPrivate)],
      [
        { text: "🐋 Live Whales", callback_data: "whales" },
        { text: "⚖️ UMA Disputes", callback_data: "uma" }
      ],
      [
        { text: "🏆 Top Whales", callback_data: "top" },
        { text: "🎯 Clusters", callback_data: "clusters" }
      ],
      [
        { text: "➕ Add to Group", url: `https://t.me/${TG_BOT_USERNAME}?startgroup=true` },
        { text: "🔥 Perps (89)", callback_data: "perps" }
      ]
    ]
  };
}

function tgStartText(env) {
  const cfg = getBuilderConfig(env);
  return [
    "⚡ <b>Sharp · Polymarket Radar</b>",
    "",
    "Live Polymarket whale prints, multi-wallet convergence clusters, Copy Whales, UMA Optimistic Oracle disputes, Polymarket Perps (89), and non-custodial CLOB V2 Quick Trade.",
    "",
    "<b>Commands</b>",
    "• /whales — Top 5 live whale prints",
    "• /top — Top weekly profitable Polymarket whales",
    "• /mirror <code>0x...</code> — Inspect &amp; mirror any wallet's live open positions",
    "• /clusters — Top 3 multi-wallet convergence signals",
    "• /uma — Active UMA Optimistic Oracle disputes",
    "• /perps — Top 5 Polymarket Perps (89 markets) by |Funding APR|",
    "• /help — Show commands &amp; Quick Trade launcher",
    "",
    `<i>Non-custodial CLOB V2 routing (${cfg.takerFeeBps} bps taker / ${cfg.makerFeeBps} bps maker). Wallet signs locally; Sharp never holds keys.</i>`
  ].join("\n");
}

function formatTgWhalesHtml(snapshot) {
  const trades = (snapshot?.signals || []).filter((s) => s.kind === "trade");
  const list = (trades.length ? trades : snapshot?.signals || []).slice(0, 5);
  if (!list.length) {
    return "🐋 <b>Live Polymarket Whales</b>\n\nNo whale prints above threshold in the latest window. Tap Refresh in a moment.";
  }
  const lines = ["🐋 <b>Top 5 Live Polymarket Whale Prints</b>", ""];
  list.forEach((s, i) => {
    const q = escapeHtml(truncateText(s.question || "Polymarket market", 90));
    const side = escapeHtml(String(s.side || "BUY"));
    const outcome = escapeHtml(String(s.outcome || ""));
    const price = Number(s.price || 0).toFixed(3);
    const wallet = escapeHtml(String(s.walletMasked || maskWallet(s.wallet) || "whale"));
    const score = Number(s.sharpScore || 0);
    lines.push(
      `${i + 1}. <b>${q}</b>\n   ${side} ${outcome} · <b>${formatUsd(Number(s.notionalUsd || 0))}</b> @ <code>${price}</code> · Score <b>${score}/100</b> · <code>${wallet}</code>`
    );
  });
  return lines.join("\n");
}

function formatTgClustersHtml(snapshot) {
  const clusters = (snapshot?.signals || []).filter((s) => s.kind === "cluster").slice(0, 3);
  if (!clusters.length) {
    return "🎯 <b>Multi-Wallet Convergence Clusters</b>\n\nNo 3+ wallet convergence clusters active in the latest scan window. Check /whales for live single-wallet prints.";
  }
  const lines = ["🎯 <b>Top 3 Multi-Wallet Convergence Clusters</b>", ""];
  clusters.forEach((c, i) => {
    const q = escapeHtml(truncateText(c.question || "Polymarket market", 90));
    const side = escapeHtml(String(c.side || "BUY"));
    const outcome = escapeHtml(String(c.outcome || ""));
    const price = Number(c.price || 0).toFixed(3);
    lines.push(
      `${i + 1}. <b>${q}</b>\n   👥 <b>${Number(c.walletCount || 0)} wallets</b> · ${side} ${outcome} · <b>${formatUsd(Number(c.notionalUsd || 0))}</b> @ <code>${price}</code> · Score <b>${Number(c.sharpScore || 0)}/100</b>`
    );
  });
  return lines.join("\n");
}

function formatTgUmaHtml(watch) {
  const list = (watch?.opportunities || []).slice(0, 5);
  if (!list.length) {
    return "⚖️ <b>UMA Optimistic Oracle Disputes</b>\n\nNo active disputed or proposed UMA markets detected right now.";
  }
  const lines = ["⚖️ <b>Active UMA Optimistic Oracle Radar</b>", ""];
  list.forEach((m, i) => {
    const q = escapeHtml(truncateText(m.question || "UMA market", 90));
    const icon = m.status === "disputed" ? "🚨" : "⏳";
    const status = escapeHtml(String(m.status || "proposed").toUpperCase());
    const yesP = Number(m.yesPrice || 0).toFixed(2);
    const noP = Number(m.noPrice || 0).toFixed(2);
    lines.push(
      `${i + 1}. ${icon} <b>${q}</b>\n   Risk <b>${Number(m.disputeScore || 0)}/100</b> (${status}) · YES <code>${yesP}</code> / NO <code>${noP}</code> · Vol ${formatUsd(Number(m.volumeUsd || 0))}`
    );
  });
  return lines.join("\n");
}

function formatTgTopWhalesHtml(lb) {
  const list = (lb?.whales || []).slice(0, 10);
  if (!list.length) {
    return "🏆 <b>Top Weekly Polymarket Whales</b>\n\nLeaderboard is temporarily unavailable. Tap Refresh in a moment.";
  }
  const lines = ["🏆 <b>Top Weekly Profitable Polymarket Whales</b>", ""];
  list.forEach((w, i) => {
    const name = escapeHtml(truncateText(w.name || w.shortAddress || "Whale", 28));
    const pnl = `${w.pnlUsd >= 0 ? "+" : "-"}${formatUsd(Math.abs(w.pnlUsd))}`;
    const vol = formatUsd(w.volumeUsd);
    lines.push(
      `${w.rank || i + 1}. <b>${name}</b> · <b>${pnl}</b> PnL · Vol ${vol}\n   <code>${escapeHtml(w.address)}</code>`
    );
  });
  lines.push("", "<i>Tap a whale below or run /mirror 0x... to inspect live open positions.</i>");
  return lines.join("\n");
}

function formatTgMirrorHtml(mirror) {
  const titleName = escapeHtml(truncateText(mirror?.name || mirror?.shortAddress || "Wallet", 32));
  const addr = escapeHtml(mirror?.address || "");
  const pos = (mirror?.positions || []).slice(0, 5);
  if (!pos.length) {
    return [
      `🪞 <b>Wallet Mirror · ${titleName}</b>`,
      `<code>${addr}</code>`,
      "",
      "No active open Polymarket positions right now. Tap below to inspect on Sharp or pick another whale from /top."
    ].join("\n");
  }
  const totalVal = formatUsd(Number(mirror?.summary?.totalValueUsd || 0));
  const totalPnl = Number(mirror?.summary?.totalUnrealizedPnlUsd || 0);
  const pnlSign = totalPnl >= 0 ? "+" : "-";
  const lines = [
    `🪞 <b>Wallet Mirror · ${titleName}</b>`,
    `<code>${addr}</code>`,
    `Open Value: <b>${totalVal}</b> · Unrealized PnL: <b>${pnlSign}${formatUsd(Math.abs(totalPnl))}</b>`,
    ""
  ];
  pos.forEach((p, i) => {
    const q = escapeHtml(truncateText(p.title || "Polymarket market", 72));
    const out = escapeHtml(String(p.outcome || "Yes"));
    const px = Number(p.curPrice || 0).toFixed(3);
    const avg = Number(p.avgPrice || 0).toFixed(3);
    const pSign = Number(p.cashPnl || 0) >= 0 ? "+" : "-";
    lines.push(
      `${i + 1}. <b>${q}</b>\n   <b>${out}</b> · Val <b>${formatUsd(p.currentValueUsd)}</b> · Avg <code>${avg}</code> → Now <code>${px}</code> · PnL <b>${pSign}${formatUsd(Math.abs(p.cashPnl))}</b>`
    );
  });
  return lines.join("\n");
}

function formatTgPerpsHtml(perpsView) {
  const list = (perpsView?.markets || []).slice(0, 5);
  const totalMarkets = Number(perpsView?.totalMarkets || list.length || 0);
  const totalOi = formatUsd(Number(perpsView?.stats?.totalOiUsd || 0));
  if (!list.length) {
    return "🔥 <b>Polymarket Perps Funding Radar</b>\n\nPolymarket Perps feed is refreshing. Tap Refresh in a moment.";
  }
  const lines = [
    `🔥 <b>Top 5 Polymarket Perps by |Funding APR|</b> (${totalMarkets} markets · OI ${totalOi})`,
    ""
  ];
  list.forEach((m, i) => {
    const sym = escapeHtml(String(m.displaySymbol || m.symbol || "PERP"));
    const cat = escapeHtml(perpsCategoryLabel(m.category));
    const apr = formatSignedPct(Number(m.fundingAprPct || 0), 2);
    const rate1h = formatSignedPct(Number(m.fundingRate1h || 0) * 100, 4);
    const px = escapeHtml(formatPerpPrice(m.markPrice));
    const oi = formatUsd(Number(m.oiUsd || 0));
    lines.push(
      `${i + 1}. <b>${sym}</b> (${cat}) · APR <b>${escapeHtml(apr)}</b> (1h <code>${escapeHtml(rate1h)}</code>)\n   Mark <code>${px}</code> · OI <b>${oi}</b> · ${Number(m.longCount || 0)}L/${Number(m.shortCount || 0)}S`
    );
  });
  return lines.join("\n");
}

async function buildTgView(action, env, baseUrl, isPrivate, arg = "") {
  if (action === "perps") {
    const raw = await loadPolymarketPerps(env, { useCache: true });
    const view = filterAndSortPerps(raw, { sort: "apr", limit: 5 });
    return {
      text: formatTgPerpsHtml(view),
      reply_markup: {
        inline_keyboard: [
          [
            tgOpenButton("⚡ Open Perps & Quick Trade", baseUrl, isPrivate, "?tab=perps"),
            { text: "🔄 Refresh", callback_data: "perps" }
          ],
          [
            { text: "🐋 Live Whales", callback_data: "whales" },
            { text: "⚖️ UMA Disputes", callback_data: "uma" }
          ]
        ]
      }
    };
  }
  if (action === "top") {
    const lb = await loadWhaleLeaderboard(env, { timePeriod: "week", limit: 10, sortBy: "PNL" });
    const top3Btns = (lb.whales || []).slice(0, 3).map((w) => ({
      text: `🪞 #${w.rank} ${truncateText(w.name || w.shortAddress, 14)}`,
      callback_data: `mirror:${w.address}`
    }));
    const keyboard = [
      [
        tgOpenButton("⚡ Mirror on Sharp", baseUrl, isPrivate, "?tab=copy"),
        { text: "🔄 Refresh", callback_data: "top" }
      ]
    ];
    if (top3Btns.length) keyboard.push(top3Btns);
    keyboard.push([{ text: "🐋 Live Whales", callback_data: "whales" }]);
    return {
      text: formatTgTopWhalesHtml(lb),
      reply_markup: { inline_keyboard: keyboard }
    };
  }
  if (action === "mirror") {
    const addr = String(arg || "").trim();
    if (!BASE_ADDRESS_RE.test(addr)) {
      return {
        text: [
          "🪞 <b>Mirror Any Polymarket Whale Wallet</b>",
          "",
          "Usage: <code>/mirror 0xYourTargetWhaleAddress</code>",
          "",
          "Or tap <b>🏆 Top Whales</b> to browse this week's top profitable wallets."
        ].join("\n"),
        reply_markup: {
          inline_keyboard: [
            [
              tgOpenButton("⚡ Mirror on Sharp", baseUrl, isPrivate, "?tab=copy"),
              { text: "🏆 Top Whales", callback_data: "top" }
            ]
          ]
        }
      };
    }
    const mirror = await loadWalletMirror(addr, env, { limit: 5, sortBy: "CURRENT_VALUE" });
    return {
      text: formatTgMirrorHtml(mirror),
      reply_markup: {
        inline_keyboard: [
          [
            tgOpenButton("⚡ Mirror on Sharp", baseUrl, isPrivate, `?tab=copy&wallet=${encodeURIComponent(mirror.address)}`),
            { text: "🔄 Refresh", callback_data: `mirror:${mirror.address}` }
          ],
          [{ text: "🏆 Top Whales", callback_data: "top" }]
        ]
      }
    };
  }
  if (action === "whales") {
    const snapshot = await getSnapshot(env);
    return {
      text: formatTgWhalesHtml(snapshot),
      reply_markup: {
        inline_keyboard: [
          [
            tgOpenButton("⚡ Quick Trade", baseUrl, isPrivate),
            { text: "🔄 Refresh", callback_data: "whales" }
          ],
          [{ text: "⚖️ UMA Disputes", callback_data: "uma" }]
        ]
      }
    };
  }
  if (action === "clusters") {
    const snapshot = await getSnapshot(env);
    return {
      text: formatTgClustersHtml(snapshot),
      reply_markup: {
        inline_keyboard: [
          [
            tgOpenButton("⚡ Open Radar", baseUrl, isPrivate),
            { text: "🔄 Refresh", callback_data: "clusters" }
          ]
        ]
      }
    };
  }
  if (action === "uma") {
    const watch = await loadOracleWatch(env);
    return {
      text: formatTgUmaHtml(watch),
      reply_markup: {
        inline_keyboard: [
          [
            tgOpenButton("⚡ Quick Trade", baseUrl, isPrivate),
            { text: "🔄 Refresh", callback_data: "uma" }
          ],
          [{ text: "🐋 Live Whales", callback_data: "whales" }]
        ]
      }
    };
  }
  return {
    text: tgStartText(env),
    reply_markup: tgStartKeyboard(baseUrl, isPrivate)
  };
}

async function handleTgInlineQuery(env, iq, baseUrl) {
  const q = String(iq?.query || "").trim().toLowerCase();
  const [snapRes, umaRes] = await Promise.allSettled([getSnapshot(env), loadOracleWatch(env)]);
  const signals = snapRes.status === "fulfilled" ? snapRes.value?.signals || [] : [];
  const disputes = umaRes.status === "fulfilled" ? umaRes.value?.opportunities || [] : [];

  const matches = (str) => !q || String(str || "").toLowerCase().includes(q);
  const results = [];

  for (const s of signals.filter((x) => matches(x.question) || matches(x.slug)).slice(0, 5)) {
    const title = `🐋 ${truncateText(s.question || "Polymarket Whale", 65)}`;
    const desc = `${s.side} ${s.outcome || ""} · ${formatUsd(Number(s.notionalUsd || 0))} @ ${Number(s.price || 0).toFixed(3)} · Score ${Number(s.sharpScore || 0)}/100`;
    const html = [
      `🐋 <b>${escapeHtml(truncateText(s.question || "Polymarket Whale", 180))}</b>`,
      `📊 <b>${escapeHtml(s.side)} ${escapeHtml(s.outcome || "")}</b> · <b>${formatUsd(Number(s.notionalUsd || 0))}</b> @ <code>${Number(s.price || 0).toFixed(3)}</code>`,
      `⚡ Sharp Score: <b>${Number(s.sharpScore || 0)}/100</b> · Wallet: <code>${escapeHtml(s.walletMasked || maskWallet(s.wallet) || "whale")}</code>`
    ].join("\n");
    results.push({
      type: "article",
      id: `w-${String(s.id || results.length).slice(-48)}`,
      title,
      description: desc.slice(0, 120),
      input_message_content: {
        message_text: html,
        parse_mode: "HTML",
        disable_web_page_preview: true
      },
      reply_markup: {
        inline_keyboard: [[{ text: "⚡ Quick Trade on Sharp", url: `${baseUrl}/tma` }]]
      }
    });
  }

  for (const m of disputes.filter((x) => matches(x.question) || matches(x.slug)).slice(0, 5)) {
    const title = `⚖️ UMA ${String(m.status || "").toUpperCase()}: ${truncateText(m.question || "UMA market", 55)}`;
    const desc = `Risk ${Number(m.disputeScore || 0)}/100 · YES ${Number(m.yesPrice || 0).toFixed(2)} / NO ${Number(m.noPrice || 0).toFixed(2)} · Vol ${formatUsd(Number(m.volumeUsd || 0))}`;
    const html = [
      `⚖️ <b>UMA ${escapeHtml(String(m.status || "").toUpperCase())} · Risk ${Number(m.disputeScore || 0)}/100</b>`,
      `<b>${escapeHtml(truncateText(m.question || "UMA market", 180))}</b>`,
      `YES <code>${Number(m.yesPrice || 0).toFixed(2)}</code> / NO <code>${Number(m.noPrice || 0).toFixed(2)}</code> · Vol ${formatUsd(Number(m.volumeUsd || 0))}`
    ].join("\n");
    results.push({
      type: "article",
      id: `u-${String(m.id || results.length).slice(-48)}`,
      title,
      description: desc.slice(0, 120),
      input_message_content: {
        message_text: html,
        parse_mode: "HTML",
        disable_web_page_preview: true
      },
      reply_markup: {
        inline_keyboard: [[{ text: "⚡ Quick Trade on Sharp", url: `${baseUrl}/tma` }]]
      }
    });
  }

  await callTelegramApi(env.SHARP_TG_BOT_TOKEN, "answerInlineQuery", {
    inline_query_id: iq.id,
    results: results.slice(0, 10),
    cache_time: 20,
    is_personal: false
  });
}

async function handleTgWebhook(request, env) {
  const botToken = String(env.SHARP_TG_BOT_TOKEN || "").trim();
  if (!botToken) {
    return errorResponse(503, "tg_not_configured", "SHARP_TG_BOT_TOKEN is not configured on this Worker.");
  }
  const expectedSecret = String(env.SHARP_TG_WEBHOOK_SECRET || "").trim();
  const suppliedSecret = String(request.headers.get("x-telegram-bot-api-secret-token") || "").trim();
  if (
    !expectedSecret ||
    !suppliedSecret ||
    !timingSafeEqual(new TextEncoder().encode(suppliedSecret), new TextEncoder().encode(expectedSecret))
  ) {
    return errorResponse(401, "tg_unauthorized", "Missing or invalid X-Telegram-Bot-Api-Secret-Token.");
  }

  const update = await readJson(request);
  if (!update || typeof update !== "object" || Array.isArray(update)) {
    return errorResponse(400, "invalid_update", "Body must be a Telegram update JSON object.");
  }

  const baseUrl = String(env.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
  try {
    if (update.inline_query) {
      await handleTgInlineQuery(env, update.inline_query, baseUrl);
      return jsonResponse({ ok: true, handled: "inline_query" });
    }

    if (update.callback_query) {
      const cb = update.callback_query;
      const rawData = String(cb.data || "").trim();
      const data = rawData.toLowerCase();
      let action = "start";
      let arg = "";
      if (data.startsWith("mirror:")) {
        action = "mirror";
        arg = rawData.slice(7).trim();
      } else if (["whales", "clusters", "uma", "top", "perps"].includes(data)) {
        action = data;
      }
      const chat = cb.message?.chat;
      const isPrivate = !chat?.type || chat.type === "private";
      await callTelegramApi(botToken, "answerCallbackQuery", { callback_query_id: cb.id });
      if (chat?.id) {
        const view = await buildTgView(action, env, baseUrl, isPrivate, arg);
        let edited = { ok: false };
        if (cb.message?.message_id) {
          edited = await callTelegramApi(botToken, "editMessageText", {
            chat_id: chat.id,
            message_id: cb.message.message_id,
            text: view.text,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: view.reply_markup
          });
        }
        if (!edited.ok) {
          await callTelegramApi(botToken, "sendMessage", {
            chat_id: chat.id,
            text: view.text,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: view.reply_markup
          });
        }
      }
      return jsonResponse({ ok: true, handled: `callback:${action}` });
    }

    const msg = update.message;
    if (msg && msg.chat?.id) {
      const rawText = String(msg.text || "").trim();
      const cmdMatch = rawText.match(/^\/([a-zA-Z0-9_]+)(?:@[a-zA-Z0-9_]+)?(?:\s+(.*))?$/);
      const cmd = cmdMatch ? cmdMatch[1].toLowerCase() : "";
      const cmdArg = cmdMatch && cmdMatch[2] ? cmdMatch[2].trim() : "";
      const isPrivate = !msg.chat?.type || msg.chat.type === "private";
      let action = null;
      let arg = "";
      if (cmd === "start" || cmd === "help") action = "start";
      else if (cmd === "whales") action = "whales";
      else if (cmd === "clusters") action = "clusters";
      else if (cmd === "uma") action = "uma";
      else if (cmd === "perps") action = "perps";
      else if (cmd === "top" || cmd === "leaderboard") action = "top";
      else if (cmd === "mirror") {
        action = "mirror";
        arg = cmdArg.split(/\s+/)[0] || "";
      }
      else if (isPrivate && rawText) action = "start";

      if (action) {
        const view = await buildTgView(action, env, baseUrl, isPrivate, arg);
        await callTelegramApi(botToken, "sendMessage", {
          chat_id: msg.chat.id,
          text: view.text,
          parse_mode: "HTML",
          disable_web_page_preview: true,
          reply_markup: view.reply_markup
        });
        return jsonResponse({ ok: true, handled: `command:${action}` });
      }
    }
    return jsonResponse({ ok: true, handled: "ignored" });
  } catch (err) {
    console.error("sharp_tg_webhook_err", String(err?.message || err));
    return jsonResponse({ ok: false, error: "tg_handler_error" }, 200);
  }
}

const PAGE_HTML = "__PAGE_HTML__";

export async function fetch(request, env = {}, ctx = {}) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }

  try {
    if (path === "/" || path === "/index.html") {
      if (request.method === "POST" && path === "/" && (await isRootJsonRpcPost(request))) {
        return await handleMcp(request, env);
      }
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for the dashboard.");
      }
      const isTma = url.searchParams.get("tma") === "1";
      return new Response(PAGE_HTML, { status: 200, headers: isTma ? TMA_HTML_HEADERS : HTML_HEADERS });
    }

    if (path === "/tma" || path === "/miniapp") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for the Telegram Mini App.");
      }
      return new Response(PAGE_HTML, { status: 200, headers: TMA_HTML_HEADERS });
    }

    if (path === "/copy-whales") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for the Copy Whales directory.");
      }
      const baseUrl = String(env.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
      let lb;
      try {
        lb = await loadWhaleLeaderboard(env, { timePeriod: "week", sortBy: "PNL", limit: 15, useCache: true });
      } catch (err) {
        lb = { ok: true, whales: [], updatedAt: new Date().toISOString(), warning: err?.message || "Leaderboard temporarily unavailable." };
      }
      return new Response(renderCopyWhalesPage(lb, baseUrl), {
        status: 200,
        headers: { ...HTML_HEADERS, "cache-control": "public, max-age=120" }
      });
    }

    if (path === "/uma-disputes") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for UMA disputes.");
      }
      const baseUrl = String(env.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
      let watch;
      try {
        watch = await loadOracleWatch(env, { useCache: true });
      } catch (err) {
        watch = {
          opportunities: [],
          summary: { total: 0, disputedCount: 0, proposedCount: 0, totalVolumeUsd: 0, highTensionCount: 0 },
          warning: err?.message || "UMA dispute upstream temporarily unavailable."
        };
      }
      return new Response(renderUmaDisputesPage(watch, baseUrl), {
        status: 200,
        headers: { ...HTML_HEADERS, "cache-control": "public, max-age=60" }
      });
    }

    if (path === "/perps") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for Polymarket Perps.");
      }
      const baseUrl = String(env.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
      let perps;
      try {
        perps = await loadPolymarketPerps(env, { useCache: true });
      } catch (err) {
        perps = {
          ok: true,
          markets: [],
          stats: computePerpsStats([]),
          warning: err?.message || "Polymarket Perps upstream temporarily unavailable."
        };
      }
      return new Response(renderPerpsPage(perps, baseUrl), {
        status: 200,
        headers: { ...HTML_HEADERS, "cache-control": "public, max-age=60" }
      });
    }

    if (path.startsWith("/perps/")) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for Polymarket Perps.");
      }
      const baseUrl = String(env.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
      let rawSegment = path.slice("/perps/".length);
      try {
        rawSegment = decodeURIComponent(rawSegment);
      } catch {
        /* keep raw malformed percent-encoding for clean 404 rendering */
      }
      if (!PERP_SYMBOL_RE.test(rawSegment)) {
        return new Response(renderPerpNotFoundPage(rawSegment, baseUrl), {
          status: 404,
          headers: { ...HTML_HEADERS, "cache-control": "no-store" }
        });
      }
      const reqSym = rawSegment.trim().toUpperCase();
      let perps;
      try {
        perps = await loadPolymarketPerps(env, { useCache: true });
      } catch {
        perps = { ok: true, markets: [], stats: computePerpsStats([]) };
      }
      const markets = Array.isArray(perps?.markets) ? perps.markets : [];
      const market =
        markets.find((m) => String(m?.symbol || "").trim().toUpperCase() === reqSym) ||
        markets.find((m) => String(m?.displaySymbol || "").trim().toUpperCase() === reqSym);
      if (!market) {
        return new Response(renderPerpNotFoundPage(reqSym, baseUrl), {
          status: 404,
          headers: { ...HTML_HEADERS, "cache-control": "no-store" }
        });
      }
      return new Response(renderPerpDetailPage(market, perps, baseUrl), {
        status: 200,
        headers: { ...HTML_HEADERS, "cache-control": "public, max-age=60" }
      });
    }

    if (path === "/whale" || path.startsWith("/whale/")) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for whale profiles.");
      }
      const baseUrl = String(env.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
      let rawSegment = path === "/whale" ? "" : path.slice("/whale/".length);
      try {
        rawSegment = decodeURIComponent(rawSegment);
      } catch {
        /* keep raw malformed percent-encoding for clean 400 rendering */
      }
      if (!BASE_ADDRESS_RE.test(rawSegment)) {
        return new Response(renderWhaleInvalidPage(rawSegment, baseUrl), {
          status: 400,
          headers: { ...HTML_HEADERS, "cache-control": "no-store" }
        });
      }
      const addr = rawSegment.toLowerCase();
      let mirror;
      try {
        mirror = await loadWalletMirror(addr, env, { limit: 25, sortBy: "CURRENT_VALUE", includeRedeemable: false, ctx });
      } catch (err) {
        mirror = {
          ok: true,
          address: addr,
          shortAddress: shortAddr(addr),
          name: shortAddr(addr),
          positions: [],
          summary: { openPositions: 0, totalValueUsd: 0, totalCostUsd: 0, totalUnrealizedPnlUsd: 0 },
          warning: err?.message || "Live positions upstream temporarily rate-limited; use Mirror on Sharp CLOB V2 to retry."
        };
      }
      return new Response(renderWhaleProfilePage(addr, mirror, baseUrl), {
        status: 200,
        headers: { ...HTML_HEADERS, "cache-control": "public, max-age=60" }
      });
    }

    if (path === "/og/default.svg") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for OpenGraph images.");
      }
      const baseUrl = String(env.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
      return new Response(renderDefaultOgSvg(baseUrl), {
        status: 200,
        headers: OG_SVG_HEADERS
      });
    }

    if (path.startsWith("/og/perps/") && path.endsWith(".svg")) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for OpenGraph images.");
      }
      const baseUrl = String(env.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
      let rawSegment = path.slice("/og/perps/".length, -".svg".length);
      try {
        rawSegment = decodeURIComponent(rawSegment);
      } catch {
        /* keep raw segment for graceful fallback */
      }
      let market = null;
      if (PERP_SYMBOL_RE.test(rawSegment)) {
        const reqSym = rawSegment.trim().toUpperCase();
        try {
          const perps = await loadPolymarketPerps(env, { useCache: true });
          const markets = Array.isArray(perps?.markets) ? perps.markets : [];
          market =
            markets.find((m) => String(m?.symbol || "").trim().toUpperCase() === reqSym) ||
            markets.find((m) => String(m?.displaySymbol || "").trim().toUpperCase() === reqSym) ||
            null;
        } catch {
          market = null;
        }
      }
      return new Response(renderPerpOgSvg(market, rawSegment, baseUrl), {
        status: 200,
        headers: OG_SVG_HEADERS
      });
    }

    if (path.startsWith("/og/whale/") && path.endsWith(".svg")) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for OpenGraph images.");
      }
      const baseUrl = String(env.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
      let rawSegment = path.slice("/og/whale/".length, -".svg".length);
      try {
        rawSegment = decodeURIComponent(rawSegment);
      } catch {
        /* keep raw segment for graceful fallback */
      }
      let mirror = null;
      if (BASE_ADDRESS_RE.test(rawSegment)) {
        const addr = rawSegment.toLowerCase();
        try {
          mirror = await loadWalletMirror(addr, env, { limit: 10, sortBy: "CURRENT_VALUE", includeRedeemable: false, ctx });
        } catch {
          mirror = { ok: true, address: addr, shortAddress: shortAddr(addr), name: shortAddr(addr), positions: [], degraded: true, summary: { openPositions: 0, totalValueUsd: 0, totalCostUsd: 0, totalUnrealizedPnlUsd: 0 } };
        }
      }
      return new Response(renderWhaleOgSvg(rawSegment, mirror, baseUrl), {
        status: 200,
        headers: OG_SVG_HEADERS
      });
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
          disputes: "/api/disputes",
          perps: "/api/perps",
          perpsPage: "/perps",
          whaleLeaderboard: "/api/leaderboard/whales",
          walletMirror: "/api/wallet/mirror",
          builderConfig: "/api/builder/config",
          builderSign: "POST /api/builder/sign",
          tradeContext: "/api/trade/context",
          tradeAuth: "POST /api/trade/auth",
          tradeSubmit: "POST /api/trade/submit",
          telegramMiniApp: "/tma",
          proAlerts: "/api/pro/alerts",
          proAlertsTest: "POST /api/pro/alerts/test",
          x402Discovery: "/.well-known/x402",
          x402Whales: "/api/x402/whales",
          checkout: "POST /api/checkout",
          activate: "POST /api/activate",
          mcp: "POST /mcp",
          openapi: "/openapi.json",
          llms: "/llms.txt"
        }
      });
    }

    if (path === "/api/health" || path === "/health") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for health.");
      }
      if (request.method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...CORS }
        });
      }
      const kvBound = isKvBound(env);
      const builder = getBuilderConfig(env);
      return jsonResponse({
        ok: true,
        service: SERVICE,
        version: VERSION,
        now: new Date().toISOString(),
        signingSecret: Boolean(getCheckoutSecret(env)),
        replayProtection: kvBound,
        storage: storageMode(env),
        builder: {
          protocol: builder.protocol,
          builderCodeActive: builder.builderCodeActive,
          takerFeeBps: builder.takerFeeBps,
          makerFeeBps: builder.makerFeeBps,
          remoteRelayerSignerEnabled: builder.remoteRelayerSignerEnabled
        },
        alerts: {
          enabled: true,
          cron: "*/2 * * * *",
          telegramConfigured: Boolean(env.SHARP_TG_BOT_TOKEN),
          publicChannelConfigured: Boolean(env.SHARP_TG_BOT_TOKEN && env.PUBLIC_TG_CHANNEL_ID)
        },
        oracleWatch: {
          enabled: true,
          cacheSeconds: Number(env.ORACLEWATCH_TTL_SECONDS || UMA_CACHE_SECONDS),
          mcpTool: "get_uma_disputes",
          upstreams: {
            disputed: UMA_DISPUTED_URL,
            proposed: UMA_PROPOSED_URL
          }
        },
        snapshotTtlSeconds: Number(env.SNAPSHOT_TTL_SECONDS || 25),
        upstreams: {
          trades: TRADES_URL,
          markets: GAMMA_URL,
          baseRpc: BASE_RPCS[0],
          solanaRpc: SOL_RPCS[0]
        },
        pricing: PLANS,
        x402Discovery: "/.well-known/x402",
        x402Endpoints: ["/api/x402/whales"],
        x402PriceAtomic: X402_WHALES_PRICE_ATOMIC,
        disclosure:
          "Public read-only Polymarket analytics. Not financial advice. No trading or custody."
      });
    }

    if (path === "/api/signals") {
      if (request.method !== "GET") {
        return errorResponse(405, "method_not_allowed", "Use GET for signals.");
      }
      return await handleSignals(request, env, { pro: false });
    }

    if (path === "/api/disputes") {
      if (request.method !== "GET") {
        return errorResponse(405, "method_not_allowed", "Use GET for UMA disputes.");
      }
      return await handleDisputes(request, env);
    }

    if (path === "/api/perps") {
      if (request.method !== "GET") {
        return errorResponse(405, "method_not_allowed", "Use GET for Polymarket Perps.");
      }
      return await handlePerps(request, env);
    }

    if (path === "/api/leaderboard/whales") {
      if (request.method !== "GET") {
        return errorResponse(405, "method_not_allowed", "Use GET for the whale leaderboard.");
      }
      return await handleWhaleLeaderboard(request, env, ctx);
    }

    if (path === "/api/wallet/mirror") {
      if (request.method !== "GET") {
        return errorResponse(405, "method_not_allowed", "Use GET for wallet position mirroring.");
      }
      return await handleWalletMirror(request, env, ctx);
    }

    if (path === "/api/builder/config") {
      if (request.method !== "GET") {
        return errorResponse(405, "method_not_allowed", "Use GET for builder config.");
      }
      return await handleBuilderConfig(request, env);
    }

    if (path === "/api/builder/sign") {
      if (request.method !== "POST") {
        return errorResponse(405, "method_not_allowed", "Use POST for builder HMAC signing.");
      }
      return await handleBuilderSign(request, env);
    }

    if (path === "/api/trade/context") {
      if (request.method !== "GET") {
        return errorResponse(405, "method_not_allowed", "Use GET for CLOB V2 trade context.");
      }
      return await handleTradeContext(request, env);
    }

    if (path === "/api/trade/auth") {
      if (request.method !== "POST") {
        return errorResponse(405, "method_not_allowed", "Use POST for non-custodial CLOB L1 auth.");
      }
      return await handleTradeAuth(request, env);
    }

    if (path === "/api/trade/submit") {
      if (request.method !== "POST") {
        return errorResponse(405, "method_not_allowed", "Use POST to submit a signed CLOB V2 order.");
      }
      return await handleTradeSubmit(request, env);
    }

    if (path === "/tg/webhook") {
      if (request.method !== "POST") {
        return errorResponse(405, "method_not_allowed", "Use POST for Telegram webhook updates.");
      }
      return await handleTgWebhook(request, env);
    }

    if (path === "/api/pro/signals") {
      if (request.method !== "GET") {
        return errorResponse(405, "method_not_allowed", "Use GET for signals.");
      }
      return await handleSignals(request, env, { pro: true });
    }

    if (path === "/.well-known/x402") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for x402 discovery.");
      }
      return await handleX402Discovery(request, env);
    }

    if (path === "/api/x402/whales") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET or HEAD for the x402 whales dataset.");
      }
      return await handleX402Whales(request, env);
    }

    if (path === "/api/pro/alerts") {
      if (request.method === "GET") return await handleGetProAlerts(request, env);
      if (request.method === "POST") return await handleSaveProAlerts(request, env);
      if (request.method === "DELETE") return await handleDeleteProAlerts(request, env);
      return errorResponse(405, "method_not_allowed", "Use GET, POST, or DELETE for alerts.");
    }

    if (path === "/api/pro/alerts/test") {
      if (request.method !== "POST") {
        return errorResponse(405, "method_not_allowed", "Use POST to send a test alert.");
      }
      return await handleTestProAlerts(request, env);
    }

    if (path === "/api/checkout") {
      if (request.method !== "POST") {
        return errorResponse(405, "method_not_allowed", "Use POST to create a checkout intent.");
      }
      return await handleCheckout(request, env);
    }

    if (path === "/api/activate") {
      if (request.method !== "POST") {
        return errorResponse(405, "method_not_allowed", "Use POST to activate a pass.");
      }
      return await handleActivate(request, env);
    }

    if (path === "/mcp") {
      if (request.method === "DELETE") {
        return new Response(null, { status: 204, headers: CORS });
      }
      if (request.method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: { ...CORS, "content-type": "application/json; charset=utf-8" }
        });
      }
      if (request.method === "GET") {
        const baseUrl = String(env.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
        return jsonResponse(
          {
            ok: true,
            protocol: "mcp-jsonrpc-2.0",
            protocolVersion: "2025-03-26",
            transport: "streamable-http",
            endpoint: `${baseUrl}/mcp`,
            method: "POST",
            discovery: `${baseUrl}/.well-known/mcp.json`,
            serverInfo: { name: SERVICE, version: VERSION },
            auth: "none",
            toolsCount: MCP_TOOLS.length,
            tools: MCP_TOOLS.map((t) => t.name),
            usage: `Send JSON-RPC 2.0 POST requests to ${baseUrl}/mcp (initialize, tools/list, tools/call).`
          },
          200,
          { "cache-control": "public, max-age=300" }
        );
      }
      if (request.method !== "POST") {
        return errorResponse(405, "method_not_allowed", "Use POST for MCP JSON-RPC.");
      }
      return await handleMcp(request, env);
    }

    if (path === "/openapi.json") {
      return jsonResponse(OPENAPI, 200, { "cache-control": "public, max-age=300" });
    }
    if (path === "/llms.txt") {
      return textResponse(
        LLMS_TXT +
        "\n## Agent Discovery\n- Official MCP Registry: org.dpdns.monis/sharp-radar\n- npm stdio bridge: npx -y sharp-radar-mcp\n- A2A 0.3.0 Agent Card: https://sharp.monis.dpdns.org/.well-known/agent-card.json\n- Execution Rail (0.25% swap/bridge): https://route.monis.dpdns.org/mcp\n",
        "text/plain"
      );
    }
    if (path === "/robots.txt") {
      return textResponse(ROBOTS_TXT, "text/plain");
    }
    if (path === "/.well-known/security.txt" || path === "/security.txt") {
      return textResponse(
        "Contact: https://github.com/adityawirawan002/sharp-radar/security\nPreferred-Languages: en\nCanonical: https://sharp.monis.dpdns.org/.well-known/security.txt\nPolicy: https://sharp.monis.dpdns.org/llms.txt\nExpires: 2027-12-31T23:59:59Z\n",
        "text/plain"
      );
    }
    if (path === "/.well-known/mcp.json") {
      const builder = getBuilderConfig(env);
      return jsonResponse({
        name: "org.dpdns.monis/sharp-radar",
        title: "Sharp Polymarket Whale & Sharp-Move MCP",
        transport: "streamable-http",
        protocolVersion: "2025-03-26",
        endpoint: "https://sharp.monis.dpdns.org/mcp",
        auth: "none",
        tools: MCP_TOOLS.map((t) => t.name),
        builder: {
          protocol: builder.protocol,
          builderCodeActive: builder.builderCodeActive,
          takerFeeBps: builder.takerFeeBps,
          makerFeeBps: builder.makerFeeBps
        },
        registry: "https://registry.modelcontextprotocol.io/v0.1/servers/org.dpdns.monis%2Fsharp-radar/versions/latest",
        glama: "https://glama.ai/mcp/connectors/io.github.adityawirawan002/sharp",
        executionRail: "https://route.monis.dpdns.org"
      }, 200, { "cache-control": "public, max-age=300" });
    }
    if (path === "/.well-known/402index-verify.txt") {
      return new Response("4f7d776051f1fb55c5dfa61fc2c26fe15e04fd3309c1903fd0d650da1f26538c", {
        status: 200,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300", "access-control-allow-origin": "*" }
      });
    }
    if (path === "/.well-known/glama.json") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for Glama metadata.");
      }
      if (request.method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=3600", ...CORS }
        });
      }
      return jsonResponse({ $schema: "https://glama.ai/mcp/schemas/connector.json", maintainers: ["adityawirawan002"] }, 200, { "cache-control": "public, max-age=3600" });
    }
    if (path === "/.well-known/agent-card.json" || path === "/.well-known/agent.json") {
      return jsonResponse({
        protocolVersion: "0.3.0",
        name: "Sharp Radar",
        description: "Live Polymarket whale clusters, sharp-money convergence alerts, and UMA Optimistic Oracle dispute tracker with keyless Streamable HTTP MCP and x402 USDC access.",
        url: "https://sharp.monis.dpdns.org",
        version: VERSION,
        provider: { organization: "Moni", url: "https://monis.dpdns.org" },
        documentationUrl: "https://sharp.monis.dpdns.org/llms.txt",
        capabilities: { streaming: false, pushNotifications: false, x402: true, mcp: true },
        defaultInputModes: ["application/json", "text/plain"],
        defaultOutputModes: ["application/json"],
        endpoints: { mcp: "https://sharp.monis.dpdns.org/mcp", x402: "https://sharp.monis.dpdns.org/.well-known/x402" },
        skills: [
          { id: "whale-clusters", name: "Polymarket Whale Clusters", description: "Detect coordinated smart-money wallets entering binary markets." },
          { id: "uma-disputes", name: "UMA OracleWatch Disputes", description: "Track live Optimistic Oracle proposals and 2-hour challenge windows." },
          { id: "polymarket-perps", name: "Polymarket Perps Funding", description: "Track 89 Polymarket Perpetuals markets by 1h/annualized funding APR, mark price, OI USD, and L/S traders." }
        ]
      }, 200, { "cache-control": "public, max-age=300" });
    }
    if (path === "/e4c9a17b3f5248d0a6e18c4b9d20f73a.txt") {
      return textResponse("e4c9a17b3f5248d0a6e18c4b9d20f73a", "text/plain");
    }
    if (path === "/a94e7c3f8b214d609e5f1a3c7d82b4e6.txt") {
      return textResponse("a94e7c3f8b214d609e5f1a3c7d82b4e6", "text/plain");
    }
    if (path === "/sitemap.xml") {
      const baseUrl = String(env.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
      const xml = await buildDynamicSitemapXml(env, baseUrl);
      return textResponse(xml, "application/xml");
    }
    if (path === "/feed.xml") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET or HEAD for /feed.xml.");
      }
      if (request.method === "HEAD") {
        return new Response(null, { status: 200, headers: FEED_RSS_HEADERS });
      }
      const baseUrl = String(env.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
      const { items, buildDate } = await buildSharpFeedItems(env, baseUrl, { maxItems: 25 });
      return new Response(renderSharpRssXml(items, baseUrl, buildDate), {
        status: 200,
        headers: FEED_RSS_HEADERS
      });
    }
    if (path === "/feed.json") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET or HEAD for /feed.json.");
      }
      if (request.method === "HEAD") {
        return new Response(null, { status: 200, headers: FEED_JSON_HEADERS });
      }
      const baseUrl = String(env.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
      const { items } = await buildSharpFeedItems(env, baseUrl, { maxItems: 25 });
      return new Response(JSON.stringify(renderSharpJsonFeed(items, baseUrl), null, 2), {
        status: 200,
        headers: FEED_JSON_HEADERS
      });
    }
    if (path === "/server.json") {
      return jsonResponse(SERVER_JSON, 200, { "cache-control": "public, max-age=300" });
    }
    if (path === "/favicon.svg" || path === "/favicon.ico") {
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
export const exportsScheduled = true;

export default { fetch, scheduled };
