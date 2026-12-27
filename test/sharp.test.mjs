import test, { afterEach } from "node:test";
import assert from "node:assert/strict";

import worker, {
  buildSignals,
  scoreSignal,
  signKey,
  verifyKey,
  signCheckoutToken,
  verifyCheckoutToken,
  verifyBasePayment,
  verifySolanaPayment,
  loadSnapshot,
  __resetSnapshotCache,
  loadOracleWatch,
  __resetOracleWatchCache,
  __resetLeaderboardCache,
  loadWalletMirror,
  prewarmTopWhaleMirrors,
  loadPolymarketPerps,
  __resetPerpsCache,
  normalizeDisputeMarket,
  __resetMemoryStore,
  formatDiscordEmbed,
  formatTelegramHtml,
  resetX402FeePayerCache,
  renderSharpRssXml,
  renderSharpJsonFeed
} from "../dist/worker.mjs";

const SECRET = "sharp-test-secret-0123456789abcdef";
const ENV = { SIGNING_SECRET: SECRET };
const NOW = 1_800_000_000;

const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const PAY_BASE = "0x9FEBfE0faE405d8A150E4734bf65B02565B28D3C";
const USDC_SOL = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const PAY_SOL = "AWLoj1kvKdq5BGWVa4BVhUyyp7RUpwYDBS6sfUdHa8DA";
const TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
  __resetSnapshotCache();
  __resetOracleWatchCache();
  __resetMemoryStore();
});

function request(path, init = {}) {
  return new Request(`https://sharp.test${path}`, init);
}

function jsonRequest(path, body, headers = {}) {
  return request(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
}

function tamperKey(key) {
  const index = 8;
  const replacement = key[index] === "A" ? "B" : "A";
  return key.slice(0, index) + replacement + key.slice(index + 1);
}

function responseJson(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" }
  });
}

function trade({
  wallet = "0x" + "1".repeat(40),
  conditionId = "0x" + "a".repeat(64),
  outcome = "Yes",
  side = "BUY",
  size = 1000,
  price = 0.5,
  ts = NOW - 30,
  tx = "0x" + "b".repeat(64),
  title = "Test market"
} = {}) {
  return {
    proxy_wallet: wallet,
    side,
    token_id: "123",
    condition_id: conditionId,
    size,
    price,
    timestamp: ts,
    title,
    slug: "test-market",
    outcome,
    outcome_index: 0,
    transaction_hash: tx
  };
}

function market({
  conditionId = "0x" + "a".repeat(64),
  question = "Test market?",
  liquidity = 100000,
  volume24hr = 500000,
  endDate = new Date((NOW + 48 * 3600) * 1000).toISOString(),
  outcomes = ["Yes", "No"],
  outcomePrices = ["0.5", "0.5"]
} = {}) {
  return {
    id: "1",
    conditionId,
    question,
    slug: "test-market",
    liquidity: String(liquidity),
    volume24hr,
    endDate,
    outcomes: JSON.stringify(outcomes),
    outcomePrices: JSON.stringify(outcomePrices)
  };
}

function mockPolymarket(trades, markets = []) {
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("data-api.polymarket.com/v2/trades")) {
      return responseJson({
        data: trades,
        pagination: { limit: 1000, offset: 0, has_more: false, next_cursor: null }
      });
    }
    if (url.includes("gamma-api.polymarket.com/markets")) {
      return responseJson(markets);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
}

function disputeMarket({
  id = "1001",
  slug = "uma-test-market",
  question = "Will the UMA test market resolve YES?",
  status = "disputed",
  statuses,
  yes = "0.272",
  no = "0.728",
  volume = 500000,
  liquidity = 120000,
  bond = "750",
  reward = "150",
  endDate = "2026-12-31T00:00:00Z",
  updatedAt = "2026-12-13T12:00:00Z",
  resolutionSource = "https://example.com/uma-resolution-source"
} = {}) {
  const defaultStatuses = status === "disputed"
    ? ["proposed", "disputed"]
    : ["proposed"];
  return {
    id,
    slug,
    question,
    umaResolutionStatus: status,
    umaResolutionStatuses: JSON.stringify(statuses || defaultStatuses),
    umaBond: bond,
    umaReward: reward,
    outcomePrices: JSON.stringify([yes, no]),
    outcomes: JSON.stringify(["Yes", "No"]),
    volumeNum: volume,
    liquidityNum: liquidity,
    endDate,
    updatedAt,
    resolutionSource
  };
}

function mockDisputes(disputed = [], proposed = [], options = {}) {
  const { failDisputed = false, failProposed = false, onFetch = null } = options;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (onFetch) onFetch(url, init);
    if (url.includes("gamma-api.polymarket.com/markets")) {
      const parsed = new URL(url);
      const status = parsed.searchParams.get("uma_resolution_status");
      if (status === "disputed") {
        if (failDisputed) return new Response("disputed upstream down", { status: 503 });
        return responseJson(disputed);
      }
      if (status === "proposed") {
        if (failProposed) return new Response("proposed upstream down", { status: 503 });
        return responseJson(proposed);
      }
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
}

function padAddress(address) {
  return "0x" + address.slice(2).toLowerCase().padStart(64, "0");
}

function baseLog({
  to = PAY_BASE,
  from = "0x1111111111111111111111111111111111111111",
  amount = 5_000_000,
  contract = USDC_BASE
} = {}) {
  return {
    address: contract,
    topics: [
      TRANSFER_TOPIC,
      padAddress(from),
      padAddress(to)
    ],
    data: "0x" + BigInt(amount).toString(16).padStart(64, "0")
  };
}

function baseReceipt({
  to = PAY_BASE,
  from = "0x1111111111111111111111111111111111111111",
  amount = 5_000_000,
  status = "0x1",
  logs
} = {}) {
  return {
    status,
    blockNumber: "0x123",
    logs: logs || [baseLog({ to, from, amount })]
  };
}

function baseBlock(timestamp = Math.floor(Date.now() / 1000)) {
  return { timestamp: "0x" + timestamp.toString(16) };
}

function mockBaseRpc({ receipt = null, block = baseBlock(), status = 200, blockStatus = 200 } = {}) {
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (!url.includes("base")) throw new Error(`Unexpected fetch: ${url}`);
    if (status !== 200) return new Response("rpc down", { status });
    const body = JSON.parse(init.body);
    if (body.method === "eth_getTransactionReceipt") {
      return responseJson({ jsonrpc: "2.0", id: 1, result: receipt });
    }
    if (body.method === "eth_getBlockByNumber") {
      if (blockStatus !== 200) return new Response("block rpc down", { status: blockStatus });
      return responseJson({ jsonrpc: "2.0", id: 1, result: block });
    }
    return responseJson({ jsonrpc: "2.0", id: 1, result: null });
  };
}

function solTx({
  owner = PAY_SOL,
  payer = null,
  feePayer = null,
  amount = 5_000_000,
  pre = 0,
  err = null,
  blockTime = Math.floor(Date.now() / 1000)
} = {}) {
  const preBalances = [];
  if (pre > 0) {
    preBalances.push({
      accountIndex: 0,
      mint: USDC_SOL,
      owner,
      uiTokenAmount: { amount: String(pre), decimals: 6 }
    });
  }
  const postBalances = [
    {
      accountIndex: 0,
      mint: USDC_SOL,
      owner,
      uiTokenAmount: { amount: String(pre + amount), decimals: 6 }
    }
  ];
  if (payer) {
    preBalances.push({
      accountIndex: 1,
      mint: USDC_SOL,
      owner: payer,
      uiTokenAmount: { amount: String(amount + 500_000), decimals: 6 }
    });
    postBalances.push({
      accountIndex: 1,
      mint: USDC_SOL,
      owner: payer,
      uiTokenAmount: { amount: "500000", decimals: 6 }
    });
  }
  return {
    slot: 123,
    blockTime,
    meta: { err, preTokenBalances: preBalances, postTokenBalances: postBalances },
    transaction: feePayer
      ? { message: { accountKeys: [{ pubkey: feePayer, signer: true, writable: true }] } }
      : {}
  };
}

function mockSolanaRpc({ tx = null, status = 200 } = {}) {
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (!url.includes("solana")) throw new Error(`Unexpected fetch: ${url}`);
    if (status !== 200) return new Response("rpc down", { status });
    const body = JSON.parse(init.body);
    if (body.method === "getTransaction") {
      return responseJson({ jsonrpc: "2.0", id: 1, result: tx });
    }
    return responseJson({ jsonrpc: "2.0", id: 1, result: null });
  };
}

/* ------------------------------------------------------------------ */
/* Signal engine                                                       */
/* ------------------------------------------------------------------ */

test("buildSignals detects a 3-wallet convergence cluster", () => {
  const conditionId = "0x" + "c".repeat(64);
  const trades = [
    trade({ wallet: "0x" + "a".repeat(40), conditionId, size: 6000, price: 0.5, ts: NOW - 90 }),
    trade({ wallet: "0x" + "b".repeat(40), conditionId, size: 6000, price: 0.52, ts: NOW - 60 }),
    trade({ wallet: "0x" + "c".repeat(40), conditionId, size: 6000, price: 0.49, ts: NOW - 20 })
  ];
  const result = buildSignals({
    trades,
    markets: new Map([[conditionId, market({ conditionId })]]),
    now: NOW
  });
  const cluster = result.signals.find((signal) => signal.kind === "cluster");
  assert.ok(cluster, "cluster signal should exist");
  assert.equal(cluster.walletCount, 3);
  assert.equal(cluster.wallets.length, 3);
  assert.ok(cluster.flags.includes("WALLET_CLUSTER"));
  assert.ok(cluster.flags.includes("WHALE_TRADE"));
  assert.ok(cluster.sharpScore >= 0 && cluster.sharpScore <= 100);
  assert.equal(result.stats.clusters, 1);
});

test("buildSignals does not flag a 2-wallet group as a cluster", () => {
  const conditionId = "0x" + "d".repeat(64);
  const trades = [
    trade({ wallet: "0x" + "a".repeat(40), conditionId, size: 1200, price: 0.5, ts: NOW - 30 }),
    trade({ wallet: "0x" + "b".repeat(40), conditionId, size: 1200, price: 0.5, ts: NOW - 20 })
  ];
  const result = buildSignals({
    trades,
    markets: new Map([[conditionId, market({ conditionId })]]),
    now: NOW
  });
  assert.equal(result.signals.filter((signal) => signal.kind === "cluster").length, 0);
});

test("buildSignals emits every conviction flag for a large longshot near expiry", () => {
  const conditionId = "0x" + "e".repeat(64);
  const trades = [
    trade({
      wallet: "0x" + "f".repeat(40),
      conditionId,
      size: 60000,
      price: 0.1,
      ts: NOW - 15
    })
  ];
  const result = buildSignals({
    trades,
    markets: new Map([
      [
        conditionId,
        market({
          conditionId,
          liquidity: 50000,
          endDate: new Date((NOW + 2 * 3600) * 1000).toISOString()
        })
      ]
    ]),
    now: NOW
  });
  const signal = result.signals[0];
  assert.ok(signal);
  for (const flag of [
    "CONVICTION_WHALE",
    "LIQUIDITY_SHOCK",
    "LONGSHOT_SNIPE",
    "NEAR_EXPIRY_SWEEP",
    "WHALE_TRADE"
  ]) {
    assert.ok(signal.flags.includes(flag), `missing ${flag}`);
  }
  assert.ok(signal.sharpScore >= 0 && signal.sharpScore <= 100);
  assert.equal(signal.sharpScore, buildSignals({
    trades,
    markets: new Map([
      [
        conditionId,
        market({
          conditionId,
          liquidity: 50000,
          endDate: new Date((NOW + 2 * 3600) * 1000).toISOString()
        })
      ]
    ]),
    now: NOW
  }).signals[0].sharpScore, "score must be deterministic");
});

test("scoreSignal is bounded and monotonic in notional", () => {
  const small = scoreSignal({ notional: 1000, liquidity: 100000, now: NOW, lastTs: NOW });
  const large = scoreSignal({ notional: 50000, liquidity: 100000, now: NOW, lastTs: NOW });
  assert.ok(small.score >= 0 && small.score <= 100);
  assert.ok(large.score >= 0 && large.score <= 100);
  assert.ok(large.score > small.score);
  assert.ok(scoreSignal({ notional: 1e9, liquidity: 1, walletCount: 10, price: 0.01, now: NOW, lastTs: NOW }).score <= 100);
});

/* ------------------------------------------------------------------ */
/* OracleWatch (UMA)                                                   */
/* ------------------------------------------------------------------ */

test("OracleWatch parses UMA JSON-string fields and computes deterministic metrics", () => {
  const disputed = normalizeDisputeMarket(
    disputeMarket({
      id: "d-1",
      slug: "uma-disputed-market",
      status: "disputed",
      statuses: ["proposed", "disputed", "proposed", "disputed", "disputed"],
      yes: "0.2",
      no: "0.8",
      volume: 250000,
      liquidity: 50000
    })
  );
  assert.ok(disputed);
  assert.equal(disputed.status, "disputed");
  assert.equal(disputed.disputeRounds, 3);
  assert.equal(disputed.proposalCount, 2);
  assert.equal(disputed.yesPrice, 0.2);
  assert.equal(disputed.noPrice, 0.8);
  assert.equal(disputed.dominantPrice, 0.8);
  assert.equal(disputed.challengeSpreadPct, 20);
  assert.equal(disputed.disputeScore, 74);
  assert.deepEqual(disputed.flags, [
    "ACTIVE_DISPUTE",
    "MULTI_ROUND_DISPUTE",
    "HIGH_VOLUME",
    "CONTESTED_BOOK"
  ]);
  assert.equal(disputed.url, "https://polymarket.com/event/uma-disputed-market");

  const proposed = normalizeDisputeMarket(
    disputeMarket({
      id: "p-1",
      slug: "uma-proposed-market",
      status: "proposed",
      statuses: ["proposed"],
      yes: "0.45",
      no: "0.55",
      volume: 30000,
      liquidity: 20000
    })
  );
  assert.ok(proposed);
  assert.equal(proposed.disputeRounds, 0);
  assert.equal(proposed.proposalCount, 1);
  assert.equal(proposed.challengeSpreadPct, 45);
  assert.equal(proposed.disputeScore, 39);
  assert.deepEqual(proposed.flags, ["CHALLENGE_WINDOW_SPREAD", "CONTESTED_BOOK"]);

  const malformed = normalizeDisputeMarket({
    id: "bad-1",
    slug: "bad-1",
    question: "Malformed UMA fields",
    umaResolutionStatus: "disputed",
    umaResolutionStatuses: "not-json",
    outcomePrices: "also-not-json",
    outcomes: "nope",
    volumeNum: "not-a-number",
    liquidityNum: null
  });
  assert.ok(malformed);
  assert.equal(malformed.disputeRounds, 1);
  assert.equal(malformed.proposalCount, 0);
  assert.equal(malformed.challengeSpreadPct, 0);
  assert.ok(malformed.disputeScore >= 0 && malformed.disputeScore <= 100);
});

test("OracleWatch fetches both UMA endpoints in parallel with the Sharp/2.4 User-Agent", async () => {
  const startedUrls = [];
  const seenHeaders = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const fetchImpl = async (url, init) => {
    startedUrls.push(String(url));
    seenHeaders.push(init.headers);
    if (startedUrls.length === 2) release();
    await gate;
    const parsed = new URL(String(url));
    const status = parsed.searchParams.get("uma_resolution_status");
    return responseJson([
      disputeMarket({
        id: `${status}-1`,
        slug: `${status}-market`,
        status
      })
    ]);
  };

  const watchPromise = loadOracleWatch({}, { fetchImpl, now: NOW * 1000, useCache: false });
  await Promise.race([
    gate,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("UMA endpoints were not fetched in parallel")), 500)
    )
  ]);
  assert.equal(startedUrls.length, 2, "both UMA endpoints must start before either resolves");
  release();
  const watch = await watchPromise;
  assert.equal(watch.opportunities.length, 2);
  assert.equal(watch.summary.disputedCount, 1);
  assert.equal(watch.summary.proposedCount, 1);
  assert.ok(watch.sources.disputed.ok);
  assert.ok(watch.sources.proposed.ok);
  for (const headers of seenHeaders) {
    assert.equal(headers["user-agent"], "Sharp/2.4 (+https://sharp.monis.dpdns.org)");
  }
  for (const url of startedUrls) {
    assert.match(url, /uma_resolution_status=(disputed|proposed)/);
    assert.match(url, /limit=50/);
    assert.match(url, /closed=false/);
    assert.match(url, /order=volume24hr/);
  }
});

test("OracleWatch tolerates one failed UMA endpoint and fails closed only when both fail", async () => {
  mockDisputes(
    [disputeMarket({ id: "d-1", slug: "d-1", status: "disputed", volume: 150000 })],
    [disputeMarket({ id: "p-1", slug: "p-1", status: "proposed", volume: 30000 })],
    { failProposed: true }
  );
  const partial = await loadOracleWatch({}, { useCache: false });
  assert.equal(partial.partial, true);
  assert.equal(partial.opportunities.length, 1);
  assert.equal(partial.sources.disputed.ok, true);
  assert.equal(partial.sources.proposed.ok, false);
  assert.ok(partial.errors.some((error) => error.startsWith("proposed:")));

  mockDisputes([], [], { failDisputed: true, failProposed: true });
  await assert.rejects(() => loadOracleWatch({}, { useCache: false }), /UMA dispute upstream unavailable/);
});

/* ------------------------------------------------------------------ */
/* HMAC keys                                                           */
/* ------------------------------------------------------------------ */

test("HMAC keys verify, reject tampering, and reject expiry", async () => {
  const payload = {
    v: 1,
    t: "pro",
    exp: NOW + 3600,
    iat: NOW,
    chain: "base",
    tx: "0x" + "a".repeat(64),
    amt: 15
  };
  const key = await signKey(payload, SECRET);
  assert.match(key, /^sharp_[A-Za-z0-9_\-.]+$/);

  const good = await verifyKey(key, SECRET, NOW);
  assert.equal(good.ok, true);
  assert.equal(good.payload.t, "pro");

  const tampered = tamperKey(key);
  assert.equal((await verifyKey(tampered, SECRET, NOW)).ok, false);

  const expired = await signKey({ ...payload, exp: NOW - 1 }, SECRET);
  const expiredResult = await verifyKey(expired, SECRET, NOW);
  assert.equal(expiredResult.ok, false);
  assert.equal(expiredResult.reason, "expired");

  assert.equal((await verifyKey(key, "wrong-secret", NOW)).ok, false);
});

/* ------------------------------------------------------------------ */
/* Free vs Pro enforcement                                             */
/* ------------------------------------------------------------------ */

function twelveTrades() {
  const trades = [];
  const markets = [];
  for (let i = 0; i < 12; i += 1) {
    const conditionId = "0x" + String(i + 1).padStart(2, "0").repeat(32);
    const wallet = "0x" + String(i + 1).padStart(2, "0").repeat(20);
    trades.push(
      trade({
        wallet,
        conditionId,
        size: 3000,
        price: 0.5,
        ts: NOW - 30 - i,
        tx: "0x" + String(i + 1).padStart(2, "0").repeat(32),
        title: i % 3 === 0 ? "Bitcoin Up or Down" : `Market ${i}`
      })
    );
    markets.push(market({ conditionId, question: i % 3 === 0 ? "Bitcoin Up or Down" : `Market ${i}` }));
  }
  return { trades, markets };
}

test("free feed returns 8 masked headline signals", async () => {
  const { trades, markets } = twelveTrades();
  mockPolymarket(trades, markets);
  __resetSnapshotCache();

  const response = await worker.fetch(request("/api/signals"), ENV);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.tier, "free");
  assert.equal(body.count, 8);
  assert.equal(body.signals.length, 8);
  for (const signal of body.signals) {
    assert.equal(signal.redacted, true);
    assert.ok(signal.wallet.includes("…"));
    assert.equal(signal.wallets, undefined);
    assert.equal(signal.tx, undefined);
    assert.ok(signal.walletsHidden >= 1);
    assert.ok(signal.sharpScore >= 0 && signal.sharpScore <= 100);
  }
});

test("retries a transient Polymarket trades failure once and returns fresh signals", async () => {
  const { trades, markets } = twelveTrades();
  let tradeCalls = 0;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("data-api.polymarket.com/v2/trades")) {
      tradeCalls += 1;
      if (tradeCalls === 1) {
        return new Response("rate limited", { status: 429 });
      }
      return responseJson({
        data: trades,
        pagination: { limit: 1000, offset: 0, has_more: false, next_cursor: null }
      });
    }
    if (url.includes("gamma-api.polymarket.com/markets")) {
      return responseJson(markets);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
  __resetSnapshotCache();

  const response = await worker.fetch(request("/api/signals"), ENV);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.stale, false);
  assert.equal(tradeCalls, 2);
  assert.ok(body.count > 0);
});

test("falls back to KV last-good snapshot with stale metadata when Polymarket is down", async () => {
  const { kv, map } = makeMockKv();
  const env = { ...ENV, SHARP_KV: kv };
  const { trades, markets } = twelveTrades();
  mockPolymarket(trades, markets);
  __resetSnapshotCache();

  const fresh = await worker.fetch(request("/api/signals"), env);
  assert.equal(fresh.status, 200);
  assert.equal((await fresh.json()).stale, false);
  assert.equal(map.has("snapshot:signals:v1"), true);

  // Cold isolate + upstream outage: in-memory cache is gone, KV snapshot remains.
  __resetSnapshotCache();
  globalThis.fetch = async () => {
    throw new Error("polymarket network down");
  };

  const stale = await worker.fetch(request("/api/signals"), env);
  assert.equal(stale.status, 200);
  const body = await stale.json();
  assert.equal(body.ok, true);
  assert.equal(body.stale, true);
  assert.equal(body.staleSource, "kv");
  assert.ok(body.staleAgeSeconds >= 0);
  assert.equal(body.signals.length, 8);
});

test("serves stale in-memory snapshot when Polymarket fails after snapshot TTL", async () => {
  const { trades, markets } = twelveTrades();
  mockPolymarket(trades, markets);
  __resetSnapshotCache();

  const realNow = Date.now;
  let offset = 0;
  Date.now = () => realNow() + offset;
  try {
    const fresh = await worker.fetch(request("/api/signals"), ENV);
    assert.equal(fresh.status, 200);

    offset = 30_000; // past the 25s snapshot TTL
    globalThis.fetch = async () => new Response("upstream down", { status: 503 });

    const stale = await worker.fetch(request("/api/signals"), ENV);
    assert.equal(stale.status, 200);
    const body = await stale.json();
    assert.equal(body.ok, true);
    assert.equal(body.stale, true);
    assert.equal(body.staleSource, "memory");
    assert.ok(body.staleAgeSeconds >= 29);
  } finally {
    Date.now = realNow;
  }
});

test("guards snapshot KV read/write failures on /api/signals", async () => {
  const { trades, markets } = twelveTrades();
  mockPolymarket(trades, markets);
  __resetSnapshotCache();
  const badKv = {
    async get() {
      throw new Error("kv get down");
    },
    async put() {
      throw new Error("kv put down");
    }
  };
  const env = { ...ENV, SHARP_KV: badKv };

  const fresh = await worker.fetch(request("/api/signals"), env);
  assert.equal(fresh.status, 200);
  assert.equal((await fresh.json()).ok, true);

  __resetSnapshotCache();
  globalThis.fetch = async () => new Response("upstream down", { status: 503 });
  const failed = await worker.fetch(request("/api/signals"), env);
  assert.equal(failed.status, 502);
  assert.equal((await failed.json()).error.code, "upstream_unavailable");
});

test("tolerates Gamma markets outage and still serves trade signals", async () => {
  const { trades } = twelveTrades();
  let gammaCalls = 0;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("data-api.polymarket.com/v2/trades")) {
      return responseJson({
        data: trades,
        pagination: { limit: 1000, offset: 0, has_more: false, next_cursor: null }
      });
    }
    if (url.includes("gamma-api.polymarket.com/markets")) {
      gammaCalls += 1;
      return new Response("gamma down", { status: 503 });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
  __resetSnapshotCache();

  const response = await worker.fetch(request("/api/signals"), ENV);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.sources.markets.ok, false);
  assert.ok(body.count > 0);
  assert.ok(gammaCalls >= 2, "markets fetch should retry transient failures once");
});

test("pro endpoint rejects missing, expired, and tampered keys", async () => {
  const { trades, markets } = twelveTrades();
  mockPolymarket(trades, markets);
  __resetSnapshotCache();

  const missing = await worker.fetch(request("/api/pro/signals"), ENV);
  assert.equal(missing.status, 401);
  assert.equal((await missing.json()).error.code, "missing_key");

  const realNow = Math.floor(Date.now() / 1000);
  const expiredKey = await signKey(
    { v: 1, t: "pro", exp: realNow - 10, iat: realNow - 100, chain: "base", tx: "0x" + "a".repeat(64), amt: 15 },
    SECRET
  );
  const expired = await worker.fetch(
    request("/api/pro/signals", { headers: { authorization: `Bearer ${expiredKey}` } }),
    ENV
  );
  assert.equal(expired.status, 401);
  assert.equal((await expired.json()).error.code, "key_expired");

  const goodKey = await signKey(
    { v: 1, t: "pro", exp: Math.floor(Date.now() / 1000) + 3600, iat: Math.floor(Date.now() / 1000), chain: "base", tx: "0x" + "a".repeat(64), amt: 15 },
    SECRET
  );
  const tampered = await worker.fetch(
    request("/api/pro/signals", {
      headers: { authorization: `Bearer ${tamperKey(goodKey)}` }
    }),
    ENV
  );
  assert.equal(tampered.status, 401);
  assert.equal((await tampered.json()).error.code, "invalid_key");
});

test("pro feed returns full wallets, 50-row cap, filters, and CSV", async () => {
  const { trades, markets } = twelveTrades();
  mockPolymarket(trades, markets);
  __resetSnapshotCache();

  const key = await signKey(
    { v: 1, t: "pro", exp: Math.floor(Date.now() / 1000) + 3600, iat: Math.floor(Date.now() / 1000), chain: "base", tx: "0x" + "a".repeat(64), amt: 15 },
    SECRET
  );
  const auth = { authorization: `Bearer ${key}` };

  const full = await worker.fetch(request("/api/pro/signals?limit=50", { headers: auth }), ENV);
  assert.equal(full.status, 200);
  const fullBody = await full.json();
  assert.equal(fullBody.tier, "pro");
  assert.equal(fullBody.count, 12);
  assert.equal(fullBody.signals[0].wallet.length, 42);
  assert.equal(fullBody.signals[0].wallets.length, 1);
  assert.equal(fullBody.key.tier, "pro");

  const filtered = await worker.fetch(
    request("/api/pro/signals?minUsd=4000&query=bitcoin", { headers: auth }),
    ENV
  );
  assert.equal(filtered.status, 200);
  const filteredBody = await filtered.json();
  assert.equal(filteredBody.count, 0);

  const csv = await worker.fetch(
    request("/api/pro/signals?format=csv&limit=5", { headers: auth }),
    ENV
  );
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  const text = await csv.text();
  assert.equal(text.split("\n").length, 6);
  assert.match(text.split("\n")[0], /^rank,id,kind,sharpScore/);
});

function fifteenDisputes() {
  const disputed = Array.from({ length: 10 }, (_, i) =>
    disputeMarket({
      id: `d-${i}`,
      slug: `disputed-${i}`,
      question: `Disputed UMA market ${i}?`,
      status: "disputed",
      statuses: ["proposed", "disputed"],
      yes: "0.272",
      no: "0.728",
      volume: 200000 + i * 1000,
      liquidity: 100000 + i * 5000
    })
  );
  const proposed = Array.from({ length: 5 }, (_, i) =>
    disputeMarket({
      id: `p-${i}`,
      slug: `proposed-${i}`,
      question: `Proposed UMA market ${i}?`,
      status: "proposed",
      statuses: ["proposed"],
      yes: "0.45",
      no: "0.55",
      volume: 50000 + i * 1000,
      liquidity: 25000
    })
  );
  return { disputed, proposed };
}

test("/api/disputes free tier returns top 8 plus the full aggregate summary", async () => {
  const { disputed, proposed } = fifteenDisputes();
  mockDisputes(disputed, proposed);
  __resetOracleWatchCache();

  const response = await worker.fetch(request("/api/disputes"), ENV);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.version, "2.4.0");
  assert.equal(body.tier, "free");
  assert.equal(body.count, 8);
  assert.equal(body.opportunities.length, 8);
  assert.equal(body.summary.disputedCount, 10);
  assert.equal(body.summary.proposedCount, 5);
  assert.equal(body.summary.totalVolumeUsd, 2305000);
  assert.equal(body.summary.highTensionCount, 15);
  assert.equal(body.summary.returned, 8);
  assert.equal(body.summary.available, 15);
  assert.ok(body.summary.updatedAt);
  assert.match(body.upgrade.message, /unlocks? all 50/i);
  assert.ok(body.sources.disputed.ok);
  assert.ok(body.sources.proposed.ok);

  // Free tier ignores Pro filters and CSV format.
  const freeCsv = await worker.fetch(
    request("/api/disputes?format=csv&status=proposed&limit=50"),
    ENV
  );
  assert.equal(freeCsv.status, 200);
  assert.match(freeCsv.headers.get("content-type"), /application\/json/);
  const freeCsvBody = await freeCsv.json();
  assert.equal(freeCsvBody.tier, "free");
  assert.equal(freeCsvBody.count, 8);
});

test("/api/disputes Pro tier gates, filters, caps at 50, and exports CSV", async () => {
  const { disputed, proposed } = fifteenDisputes();
  mockDisputes(disputed, proposed);
  __resetOracleWatchCache();

  const key = await makeProKey(3600, "d");
  const auth = { authorization: `Bearer ${key}` };

  const invalid = await worker.fetch(
    request("/api/disputes", { headers: { authorization: "Bearer sharp_bad.bad" } }),
    ENV
  );
  assert.equal(invalid.status, 401);

  const all = await worker.fetch(request("/api/disputes?limit=50", { headers: auth }), ENV);
  assert.equal(all.status, 200);
  const allBody = await all.json();
  assert.equal(allBody.tier, "pro");
  assert.equal(allBody.count, 15);
  assert.equal(allBody.key.tier, "pro");

  const onlyDisputed = await worker.fetch(
    request("/api/disputes?status=disputed", { headers: auth }),
    ENV
  );
  const onlyDisputedBody = await onlyDisputed.json();
  assert.equal(onlyDisputedBody.count, 10);
  assert.ok(onlyDisputedBody.opportunities.every((market) => market.status === "disputed"));

  const proposedMinVolume = await worker.fetch(
    request("/api/disputes?status=proposed&min_volume=51000", { headers: auth }),
    ENV
  );
  const proposedMinVolumeBody = await proposedMinVolume.json();
  assert.equal(proposedMinVolumeBody.count, 4);
  assert.ok(proposedMinVolumeBody.opportunities.every((market) => market.volumeUsd >= 51000));

  const minVolume = await worker.fetch(
    request("/api/disputes?min_volume=205000", { headers: auth }),
    ENV
  );
  assert.equal((await minVolume.json()).count, 5);

  const minSpread = await worker.fetch(
    request("/api/disputes?status=proposed&min_spread=46", { headers: auth }),
    ENV
  );
  assert.equal((await minSpread.json()).count, 0);

  const limit = await worker.fetch(request("/api/disputes?limit=3", { headers: auth }), ENV);
  assert.equal((await limit.json()).count, 3);

  const csv = await worker.fetch(
    request("/api/disputes?format=csv&status=proposed&limit=3", { headers: auth }),
    ENV
  );
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  assert.match(csv.headers.get("content-disposition"), /sharp-disputes-/);
  const text = await csv.text();
  assert.equal(text.split("\n").length, 4);
  assert.match(text.split("\n")[0], /^rank,id,slug,question,status,disputeScore/);
  assert.match(text.split("\n")[1], /proposed/);

  const badStatus = await worker.fetch(
    request("/api/disputes?status=bogus", { headers: auth }),
    ENV
  );
  assert.equal(badStatus.status, 400);
  assert.equal((await badStatus.json()).error.code, "invalid_status");

  const badVolume = await worker.fetch(
    request("/api/disputes?min_volume=-1", { headers: auth }),
    ENV
  );
  assert.equal(badVolume.status, 400);
  assert.equal((await badVolume.json()).error.code, "invalid_min_volume");
});

/* ------------------------------------------------------------------ */
/* 2-Step Signed Checkout & Base / Solana Activation Security          */
/* ------------------------------------------------------------------ */

async function createCheckout(body, env = ENV) {
  const res = await worker.fetch(jsonRequest("/api/checkout", body), env);
  const data = await res.json();
  return { res, data };
}

test("POST /api/checkout creates stateless signed intent with 0 KV writes and validates inputs", async () => {
  let kvGets = 0;
  let kvPuts = 0;
  const kvEnv = {
    PRO_HMAC_SECRET: SECRET,
    SHARP_KV: {
      async get() {
        kvGets += 1;
        return null;
      },
      async put() {
        kvPuts += 1;
      }
    }
  };

  const { res, data } = await createCheckout(
    { chain: "base", plan: "pass7", payerAddress: "0xAbCdEf0123456789aBcDeF0123456789AbCdEf01" },
    kvEnv
  );
  assert.equal(res.status, 201);
  assert.equal(data.ok, true);
  assert.equal(kvGets, 0, "checkout must perform 0 KV reads");
  assert.equal(kvPuts, 0, "checkout must perform 0 KV writes");
  assert.match(data.intentId, /^pi_[0-9a-f]{16}$/);
  assert.equal(data.chain, "base");
  assert.equal(data.plan, "pass7");
  assert.equal(data.receiver, PAY_BASE);
  assert.equal(data.usdcContract, USDC_BASE);
  assert.equal(data.payerAddress, "0xabcdef0123456789abcdef0123456789abcdef01");
  assert.ok(data.exactAmountMicros >= 5_000_001 && data.exactAmountMicros <= 5_009_999);
  assert.match(data.exactAmountUsdc, /^5\.00\d{4}$/);
  assert.ok(data.expiresAtUnix > Math.floor(Date.now() / 1000) + 1700);

  const verified = await verifyCheckoutToken(data.checkoutToken, SECRET);
  assert.equal(verified.ok, true);
  assert.equal(verified.payload.exactAmountMicros, data.exactAmountMicros);

  // Validation & fail-closed checks
  const badChain = await createCheckout({ chain: "ethereum" }, kvEnv);
  assert.equal(badChain.res.status, 400);
  assert.equal(badChain.data.error.code, "invalid_chain");

  const badPlan = await createCheckout({ chain: "base", plan: "lifetime" }, kvEnv);
  assert.equal(badPlan.res.status, 400);
  assert.equal(badPlan.data.error.code, "invalid_plan");

  const badPayer = await createCheckout({ chain: "base", payerAddress: "not-an-address" }, kvEnv);
  assert.equal(badPayer.res.status, 400);
  assert.equal(badPayer.data.error.code, "invalid_payer_address");

  const noSecret = await createCheckout({ chain: "base" }, {});
  assert.equal(noSecret.res.status, 503);
  assert.equal(noSecret.data.error.code, "signing_secret_missing");
});

test("Security: /api/activate rejects missing, tampered, wrong-secret, and expired checkoutTokens", async () => {
  const txHash = "0x" + "1".repeat(64);

  // 1) Missing checkoutToken -> 400 checkout_intent_required (no legacy bypass)
  const unbound = await worker.fetch(jsonRequest("/api/activate", { chain: "base", txHash }), ENV);
  assert.equal(unbound.status, 400);
  assert.equal((await unbound.json()).error.code, "checkout_intent_required");

  // 2) Tampered checkoutToken -> 403 invalid_checkout_token
  const { data: chk } = await createCheckout({ chain: "base", plan: "pass7" });
  const [pB64, sB64] = chk.checkoutToken.split(".");
  const tamperedToken = `${pB64}.${sB64.slice(0, -2)}${sB64.endsWith("AA") ? "BB" : "AA"}`;
  const tamperedRes = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: tamperedToken, txHash }),
    ENV
  );
  assert.equal(tamperedRes.status, 403);
  assert.equal((await tamperedRes.json()).error.code, "invalid_checkout_token");

  // 3) Signed with wrong secret -> 403 invalid_checkout_token
  const wrongSecretToken = await signCheckoutToken(
    {
      v: 1,
      id: "pi_0123456789abcdef",
      chain: "base",
      plan: "pass7",
      exactAmountMicros: 5_001_234,
      payerAddress: null,
      iat: Math.floor(Date.now() / 1000) - 5,
      exp: Math.floor(Date.now() / 1000) + 1795,
      n: "fedcba9876543210"
    },
    "wrong-secret-key"
  );
  const wrongRes = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: wrongSecretToken, txHash }),
    ENV
  );
  assert.equal(wrongRes.status, 403);
  assert.equal((await wrongRes.json()).error.code, "invalid_checkout_token");

  // 4) Expired checkoutToken -> 410 intent_expired
  const expiredToken = await signCheckoutToken(
    {
      v: 1,
      id: "pi_abcdef0123456789",
      chain: "base",
      plan: "pass7",
      exactAmountMicros: 5_001_234,
      payerAddress: null,
      iat: Math.floor(Date.now() / 1000) - 3600,
      exp: Math.floor(Date.now() / 1000) - 10,
      n: "0123456789abcdef"
    },
    SECRET
  );
  const expiredRes = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: expiredToken, txHash }),
    ENV
  );
  assert.equal(expiredRes.status, 410);
  assert.equal((await expiredRes.json()).error.code, "intent_expired");
});

test("Base: valid 2-step checkout ($5.00xxxx pass7) issues a 7-day pass", async () => {
  const payer = "0x2222222222222222222222222222222222222222";
  const { res: cRes, data: chk } = await createCheckout({
    chain: "base",
    plan: "pass7",
    payerAddress: payer
  });
  assert.equal(cRes.status, 201);

  mockBaseRpc({
    receipt: baseReceipt({ amount: chk.exactAmountMicros, from: payer }),
    block: baseBlock(Math.floor(Date.now() / 1000))
  });
  const response = await worker.fetch(
    jsonRequest("/api/activate", {
      checkoutToken: chk.checkoutToken,
      chain: "base",
      txHash: "0x" + "a".repeat(64)
    }),
    ENV
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.tier, "pass");
  assert.equal(body.expiresInDays, 7);
  assert.equal(body.exactAmountMicros, chk.exactAmountMicros);
  assert.equal(body.exactAmountUsdc, chk.exactAmountUsdc);
  assert.match(body.apiKey, /^sharp_/);
  const verified = await verifyKey(body.apiKey, SECRET);
  assert.equal(verified.ok, true);
  assert.equal(verified.payload.t, "pass");
});

test("Base: valid 2-step checkout ($15.00xxxx pro30) issues a 30-day Pro pass", async () => {
  const { data: chk } = await createCheckout({ chain: "base", plan: "pro30" });
  mockBaseRpc({
    receipt: baseReceipt({ amount: chk.exactAmountMicros }),
    block: baseBlock(Math.floor(Date.now() / 1000))
  });
  const response = await worker.fetch(
    jsonRequest("/api/activate", {
      checkoutToken: chk.checkoutToken,
      txHash: "0x" + "b".repeat(64)
    }),
    ENV
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.tier, "pro");
  assert.equal(body.expiresInDays, 30);
  assert.equal(body.exactAmountMicros, chk.exactAmountMicros);
});

test("Base: wrong recipient, round/wrong amount, historical tx, wrong payer, missing block timestamp, failed tx, and not found are rejected", async () => {
  const txHash = "0x" + "c".repeat(64);
  const boundPayer = "0x3333333333333333333333333333333333333333";
  const { data: chk } = await createCheckout({
    chain: "base",
    plan: "pro30",
    payerAddress: boundPayer
  });

  // Wrong recipient
  mockBaseRpc({
    receipt: baseReceipt({ to: "0x" + "9".repeat(40), from: boundPayer, amount: chk.exactAmountMicros }),
    block: baseBlock()
  });
  let response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash }),
    ENV
  );
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error.code, "wrong_recipient");

  // Wrong payerAddress -> 422 payer_mismatch
  mockBaseRpc({
    receipt: baseReceipt({
      from: "0x4444444444444444444444444444444444444444",
      amount: chk.exactAmountMicros
    }),
    block: baseBlock()
  });
  response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash }),
    ENV
  );
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error.code, "payer_mismatch");

  // Round $15.000000 instead of exact $15.00xxxx -> 422 exact_amount_mismatch
  mockBaseRpc({
    receipt: baseReceipt({ from: boundPayer, amount: 15_000_000 }),
    block: baseBlock()
  });
  response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash }),
    ENV
  );
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error.code, "exact_amount_mismatch");

  // Historical tx predating checkout -> 422 tx_predates_checkout
  mockBaseRpc({
    receipt: baseReceipt({ from: boundPayer, amount: chk.exactAmountMicros }),
    block: baseBlock(Math.floor(Date.now() / 1000) - 300)
  });
  response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash }),
    ENV
  );
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error.code, "tx_predates_checkout");

  // Block timestamp RPC failure must FAIL CLOSED when checkout window is enforced
  mockBaseRpc({
    receipt: baseReceipt({ from: boundPayer, amount: chk.exactAmountMicros }),
    blockStatus: 503
  });
  response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash }),
    ENV
  );
  assert.equal(response.status, 502);
  assert.equal((await response.json()).error.code, "block_timestamp_unavailable");

  // Reverted tx
  mockBaseRpc({ receipt: baseReceipt({ status: "0x0" }), block: baseBlock() });
  response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash }),
    ENV
  );
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error.code, "tx_failed");

  // Not found
  mockBaseRpc({ receipt: null, block: baseBlock() });
  response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash }),
    ENV
  );
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, "tx_not_found");
});

test("Base: malformed hash and RPC outage fail closed", async () => {
  const { data: chk } = await createCheckout({ chain: "base", plan: "pass7" });
  let response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash: "0x1234" }),
    ENV
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "invalid_tx_hash");

  mockBaseRpc({ status: 503 });
  response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash: "0x" + "d".repeat(64) }),
    ENV
  );
  assert.equal(response.status, 502);
  assert.equal((await response.json()).error.code, "rpc_unavailable");
});

test("Base: verifyBasePayment also works directly", async () => {
  mockBaseRpc({ receipt: baseReceipt({ amount: 5_000_000 }), block: baseBlock() });
  const proof = await verifyBasePayment("0x" + "e".repeat(64));
  assert.equal(proof.ok, true);
  assert.equal(proof.amountUsdc, 5);
  assert.equal(proof.chain, "base");
});

/* ------------------------------------------------------------------ */
/* Solana activation                                                   */
/* ------------------------------------------------------------------ */

const SOL_SIG = "5".repeat(88);
const SOL_PAYER = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

test("Solana: valid 2-step checkout ($5.00xxxx pass7) issues a 7-day pass", async () => {
  const { data: chk } = await createCheckout({
    chain: "solana",
    plan: "pass7",
    payerAddress: SOL_PAYER
  });
  mockSolanaRpc({ tx: solTx({ amount: chk.exactAmountMicros, pre: 1_000_000, payer: SOL_PAYER }) });
  const response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash: SOL_SIG }),
    ENV
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.tier, "pass");
  assert.equal(body.expiresInDays, 7);
  assert.equal(body.exactAmountMicros, chk.exactAmountMicros);
});

test("Solana: valid 2-step checkout ($15.00xxxx pro30 via feePayer match) issues a 30-day Pro pass", async () => {
  const { data: chk } = await createCheckout({
    chain: "solana",
    plan: "pro30",
    payerAddress: SOL_PAYER
  });
  mockSolanaRpc({ tx: solTx({ amount: chk.exactAmountMicros, pre: 2_000_000, feePayer: SOL_PAYER }) });
  const response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash: SOL_SIG }),
    ENV
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.tier, "pro");
  assert.equal(body.expiresInDays, 30);
  assert.equal(body.exactAmountMicros, chk.exactAmountMicros);
});

test("Solana: wrong recipient, round/wrong amount, wrong payer, historical tx, missing blockTime, failed tx, and not found are rejected", async () => {
  const { data: chk } = await createCheckout({
    chain: "solana",
    plan: "pro30",
    payerAddress: SOL_PAYER
  });

  mockSolanaRpc({ tx: solTx({ owner: "9".repeat(44), amount: chk.exactAmountMicros, payer: SOL_PAYER }) });
  let response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash: SOL_SIG }),
    ENV
  );
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error.code, "wrong_recipient");

  // Wrong payer -> 422 payer_mismatch
  mockSolanaRpc({
    tx: solTx({
      amount: chk.exactAmountMicros,
      payer: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU"
    })
  });
  response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash: SOL_SIG }),
    ENV
  );
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error.code, "payer_mismatch");

  // Round $15.000000 instead of exact $15.00xxxx -> 422 exact_amount_mismatch
  mockSolanaRpc({ tx: solTx({ amount: 15_000_000, payer: SOL_PAYER }) });
  response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash: SOL_SIG }),
    ENV
  );
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error.code, "exact_amount_mismatch");

  // Historical tx before checkout -> 422 tx_predates_checkout
  mockSolanaRpc({
    tx: solTx({
      amount: chk.exactAmountMicros,
      payer: SOL_PAYER,
      blockTime: Math.floor(Date.now() / 1000) - 300
    })
  });
  response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash: SOL_SIG }),
    ENV
  );
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error.code, "tx_predates_checkout");

  // Missing blockTime must FAIL CLOSED
  mockSolanaRpc({ tx: solTx({ amount: chk.exactAmountMicros, payer: SOL_PAYER, blockTime: null }) });
  response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash: SOL_SIG }),
    ENV
  );
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error.code, "block_timestamp_unavailable");

  mockSolanaRpc({ tx: solTx({ err: { InstructionError: [0, "Custom"] } }) });
  response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash: SOL_SIG }),
    ENV
  );
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error.code, "tx_failed");

  mockSolanaRpc({ tx: null });
  response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash: SOL_SIG }),
    ENV
  );
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, "tx_not_found");
});

test("Solana: malformed signature and RPC outage fail closed", async () => {
  const { data: chk } = await createCheckout({ chain: "solana", plan: "pass7" });
  let response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash: "0OIl" }),
    ENV
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "invalid_tx_hash");

  mockSolanaRpc({ status: 503 });
  response = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash: SOL_SIG }),
    ENV
  );
  assert.equal(response.status, 502);
  assert.equal((await response.json()).error.code, "rpc_unavailable");
});

test("Solana: verifySolanaPayment also works directly", async () => {
  mockSolanaRpc({ tx: solTx({ amount: 5_000_000 }) });
  const proof = await verifySolanaPayment(SOL_SIG);
  assert.equal(proof.ok, true);
  assert.equal(proof.amountUsdc, 5);
  assert.equal(proof.chain, "solana");
});

test("KV replay protection blocks ALL reuse with 409 tx_already_used and NEVER leaks apiKey", async () => {
  const store = new Map();
  let putCount = 0;
  const kvEnv = {
    ...ENV,
    SHARP_KV: {
      async get(key) {
        return store.get(key) || null;
      },
      async put(key, value) {
        putCount += 1;
        store.set(key, value);
      }
    }
  };

  const { data: chk } = await createCheckout({ chain: "base", plan: "pass7" }, kvEnv);
  assert.equal(putCount, 0, "POST /api/checkout must not write to KV");

  mockBaseRpc({ receipt: baseReceipt({ amount: chk.exactAmountMicros }), block: baseBlock() });
  const txHash = "0x" + "f".repeat(64);

  const first = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash }),
    kvEnv
  );
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.replayProtection, true);
  assert.equal(firstBody.replayed, false);
  assert.equal(putCount, 1);
  assert.ok(store.has(`tx:base:${txHash.toLowerCase()}`));
  assert.ok(!store.get(`tx:base:${txHash.toLowerCase()}`).includes(firstBody.apiKey));

  // Second attempt with the same txHash (even immediately while key is active!) MUST return 409 and NEVER leak apiKey
  const second = await worker.fetch(
    jsonRequest("/api/activate", { checkoutToken: chk.checkoutToken, txHash }),
    kvEnv
  );
  assert.equal(second.status, 409);
  const secondBody = await second.json();
  assert.equal(secondBody.ok, false);
  assert.equal(secondBody.error.code, "tx_already_used");
  assert.equal(secondBody.apiKey, undefined);
  assert.ok(!JSON.stringify(secondBody).includes(firstBody.apiKey));
});

/* ------------------------------------------------------------------ */
/* MCP                                                                 */
/* ------------------------------------------------------------------ */

test("MCP initialize, tools/list, free preview, and Pro tool auth", async () => {
  const { trades, markets } = twelveTrades();
  mockPolymarket(trades, markets);
  __resetSnapshotCache();

  const init = await worker.fetch(
    jsonRequest("/mcp", { jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
    ENV
  );
  assert.equal(init.status, 200);
  const initBody = await init.json();
  assert.equal(initBody.result.protocolVersion, "2025-03-26");
  assert.equal(initBody.result.serverInfo.name, "sharp");

  const list = await worker.fetch(
    jsonRequest("/mcp", { jsonrpc: "2.0", id: 2, method: "tools/list" }),
    ENV
  );
  const listBody = await list.json();
  assert.equal(listBody.result.tools.length, 11);
  assert.deepEqual(
    listBody.result.tools.map((tool) => tool.name),
    [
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
    ]
  );

  const free = await worker.fetch(
    jsonRequest("/mcp", {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "get_sharp_signals", arguments: { limit: 5 } }
    }),
    ENV
  );
  const freeBody = await free.json();
  assert.equal(freeBody.result.structuredContent.count, 5);
  assert.equal(freeBody.result.structuredContent.signals[0].redacted, true);

  const noKey = await worker.fetch(
    jsonRequest("/mcp", {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "get_pro_signals", arguments: {} }
    }),
    ENV
  );
  const noKeyBody = await noKey.json();
  assert.equal(noKeyBody.error.code, -32001);

  const key = await signKey(
    { v: 1, t: "pro", exp: Math.floor(Date.now() / 1000) + 3600, iat: Math.floor(Date.now() / 1000), chain: "base", tx: "0x" + "a".repeat(64), amt: 15 },
    SECRET
  );
  const pro = await worker.fetch(
    jsonRequest(
      "/mcp",
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "get_pro_signals", arguments: { limit: 50 } }
      },
      { authorization: `Bearer ${key}` }
    ),
    ENV
  );
  const proBody = await pro.json();
  assert.equal(proBody.result.structuredContent.count, 12);
  assert.equal(proBody.result.structuredContent.signals[0].wallet.length, 42);

  const notification = await worker.fetch(
    jsonRequest("/mcp", { jsonrpc: "2.0", method: "notifications/initialized" }),
    ENV
  );
  assert.equal(notification.status, 202);
});

test("MCP get_uma_disputes is free, filterable, and does not require the Sharp snapshot", async () => {
  const { disputed, proposed } = fifteenDisputes();
  mockDisputes(disputed, proposed);
  __resetOracleWatchCache();

  const call = await worker.fetch(
    jsonRequest("/mcp", {
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: {
        name: "get_uma_disputes",
        arguments: { status: "proposed", limit: 2, min_volume: 51000 }
      }
    }),
    ENV
  );
  assert.equal(call.status, 200);
  const body = await call.json();
  const payload = body.result.structuredContent;
  assert.equal(payload.tier, "free");
  assert.equal(payload.count, 2);
  assert.equal(payload.opportunities.length, 2);
  assert.ok(payload.opportunities.every((market) => market.status === "proposed"));
  assert.ok(payload.opportunities.every((market) => market.volumeUsd >= 51000));
  assert.equal(payload.summary.disputedCount, 10);
  assert.equal(payload.summary.proposedCount, 5);
  assert.equal(payload.filters.status, "proposed");
  assert.equal(payload.filters.limit, 2);
  assert.equal(payload.filters.min_volume, 51000);

  const badStatus = await worker.fetch(
    jsonRequest("/mcp", {
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: { name: "get_uma_disputes", arguments: { status: "settled" } }
    }),
    ENV
  );
  const badBody = await badStatus.json();
  assert.equal(badBody.error.code, -32602);
});

/* ------------------------------------------------------------------ */
/* Static discovery routes                                             */
/* ------------------------------------------------------------------ */

test("discovery and health routes respond", async () => {
  const health = await worker.fetch(request("/api/health"), ENV);
  assert.equal(health.status, 200);
  const healthBody = await health.json();
  assert.equal(healthBody.ok, true);
  assert.equal(healthBody.version, "2.4.0");
  assert.equal(healthBody.signingSecret, true);
  assert.equal(healthBody.storage, "memory");

  const openapi = await worker.fetch(request("/openapi.json"), ENV);
  assert.equal(openapi.status, 200);
  const openapiBody = await openapi.json();
  assert.equal(openapiBody.openapi, "3.1.0");
  assert.ok(openapiBody.paths["/api/checkout"]);
  assert.ok(openapiBody.paths["/api/activate"]);
  assert.ok(openapiBody.paths["/api/pro/alerts"]);
  assert.ok(openapiBody.paths["/api/pro/alerts/test"]);
  assert.ok(openapiBody.paths["/api/disputes"]);

  const llms = await worker.fetch(request("/llms.txt"), ENV);
  assert.equal(llms.status, 200);
  const llmsText = await llms.text();
  assert.match(llmsText, /# Sharp/);
  assert.match(llmsText, /OracleWatch/);
  assert.match(llmsText, /get_uma_disputes/);
  assert.match(llmsText, /\/api\/checkout/);

  const robots = await worker.fetch(request("/robots.txt"), ENV);
  assert.match(await robots.text(), /Sitemap: https:\/\/sharp\.monis\.dpdns\.org\/sitemap\.xml/);

  const sitemap = await worker.fetch(request("/sitemap.xml"), ENV);
  assert.match(await sitemap.text(), /<loc>https:\/\/sharp\.monis\.dpdns\.org\/<\/loc>/);

  const server = await worker.fetch(request("/server.json"), ENV);
  const serverBody = await server.json();
  assert.equal(serverBody.name, "io.github.adityawirawan002/sharp");
  assert.equal(serverBody.version, "2.4.0");
  assert.ok(serverBody.description.length <= 100, `server.json description too long: ${serverBody.description.length}`);

  const page = await worker.fetch(request("/"), ENV);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Sharp feed/);
  assert.match(html, /OracleWatch \(UMA\)/);
  assert.match(html, /Real-Time Push Alerts/);
  assert.match(html, /id="alert-discord"/);
  assert.equal(typeof worker.fetch, "function");
  assert.equal(typeof worker.scheduled, "function");
});

/* ------------------------------------------------------------------ */
/* Real-Time Push Alerts & Cron Scheduler (v2.1.0)                     */
/* ------------------------------------------------------------------ */

function makeMockKv() {
  const map = new Map();
  return {
    map,
    kv: {
      async get(key) {
        return map.has(key) ? map.get(key) : null;
      },
      async put(key, value) {
        map.set(key, String(value));
      },
      async delete(key) {
        map.delete(key);
      },
      async list({ prefix = "" } = {}) {
        const keys = [...map.keys()]
          .filter((k) => k.startsWith(prefix))
          .map((name) => ({ name }));
        return { keys, list_complete: true };
      }
    }
  };
}

async function makeProKey(ttlSec = 3600, txSuffix = "a") {
  const now = Math.floor(Date.now() / 1000);
  return signKey(
    {
      v: 1,
      t: "pro",
      exp: now + ttlSec,
      iat: now,
      chain: "base",
      tx: "0x" + txSuffix.repeat(64),
      amt: 15
    },
    SECRET
  );
}

const VALID_DISCORD_WEBHOOK =
  "https://discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789-a";

test("Pro alerts endpoints enforce auth, block SSRF webhook URLs, and support GET/POST/DELETE", async () => {
  const { kv } = makeMockKv();
  const kvEnv = { ...ENV, SHARP_KV: kv };

  // Health reports kv storage when bound
  const healthRes = await worker.fetch(request("/api/health"), kvEnv);
  assert.equal((await healthRes.json()).storage, "kv");

  // Unauthenticated calls rejected with 401
  assert.equal((await worker.fetch(request("/api/pro/alerts"), kvEnv)).status, 401);
  assert.equal(
    (await worker.fetch(jsonRequest("/api/pro/alerts", { discordWebhookUrl: VALID_DISCORD_WEBHOOK }), kvEnv)).status,
    401
  );
  assert.equal(
    (await worker.fetch(request("/api/pro/alerts", { method: "DELETE" }), kvEnv)).status,
    401
  );
  assert.equal(
    (await worker.fetch(jsonRequest("/api/pro/alerts/test", {}), kvEnv)).status,
    401
  );

  const key = await makeProKey(3600, "1");
  const auth = { authorization: `Bearer ${key}` };

  // Initially unconfigured
  const initial = await worker.fetch(request("/api/pro/alerts", { headers: auth }), kvEnv);
  assert.equal(initial.status, 200);
  const initialBody = await initial.json();
  assert.equal(initialBody.configured, false);
  assert.equal(initialBody.alert, null);
  assert.equal(initialBody.storage, "kv");
  assert.equal(initialBody.subId.length, 16);

  // Reject SSRF & non-Discord webhook URLs
  for (const badUrl of [
    "http://169.254.169.254/latest/meta-data/",
    "https://evil.example/api/webhooks/123/abc",
    "https://discord.com.evil.com/api/webhooks/123/abc",
    "http://discord.com/api/webhooks/12345/abcdef",
    "https://discord.com/api/webhooks/12345/abc?extra=1"
  ]) {
    const res = await worker.fetch(
      jsonRequest("/api/pro/alerts", { discordWebhookUrl: badUrl }, auth),
      kvEnv
    );
    assert.equal(res.status, 400, `expected 400 for ${badUrl}`);
    assert.equal((await res.json()).error.code, "invalid_webhook_url");
  }

  // Reject missing destinations
  const noDest = await worker.fetch(
    jsonRequest("/api/pro/alerts", { minScore: 75 }, auth),
    kvEnv
  );
  assert.equal(noDest.status, 400);
  assert.equal((await noDest.json()).error.code, "missing_destination");

  // Save valid Discord webhook subscription
  const saved = await worker.fetch(
    jsonRequest(
      "/api/pro/alerts",
      {
        discordWebhookUrl: VALID_DISCORD_WEBHOOK,
        minScore: 75,
        minUsd: 8000,
        query: "bitcoin",
        enabled: true
      },
      auth
    ),
    kvEnv
  );
  assert.equal(saved.status, 200);
  const savedBody = await saved.json();
  assert.equal(savedBody.ok, true);
  assert.equal(savedBody.configured, true);
  assert.equal(savedBody.alert.discordWebhookUrl, VALID_DISCORD_WEBHOOK);
  assert.equal(savedBody.alert.minScore, 75);
  assert.equal(savedBody.alert.minUsd, 8000);
  assert.equal(savedBody.alert.query, "bitcoin");

  // GET returns stored config
  const loaded = await worker.fetch(request("/api/pro/alerts", { headers: auth }), kvEnv);
  assert.equal(loaded.status, 200);
  const loadedBody = await loaded.json();
  assert.equal(loadedBody.configured, true);
  assert.equal(loadedBody.alert.discordWebhookUrl, VALID_DISCORD_WEBHOOK);
  assert.equal(loadedBody.subId, savedBody.subId);

  // DELETE removes config
  const del = await worker.fetch(
    request("/api/pro/alerts", { method: "DELETE", headers: auth }),
    kvEnv
  );
  assert.equal(del.status, 200);
  assert.equal((await del.json()).deleted, true);

  const afterDel = await worker.fetch(request("/api/pro/alerts", { headers: auth }), kvEnv);
  assert.equal((await afterDel.json()).configured, false);
});

test("POST /api/pro/alerts/test dispatches a valid Discord rich embed payload", async () => {
  const { kv } = makeMockKv();
  const kvEnv = { ...ENV, SHARP_KV: kv };
  const key = await makeProKey(3600, "2");
  const auth = { authorization: `Bearer ${key}` };

  await worker.fetch(
    jsonRequest("/api/pro/alerts", { discordWebhookUrl: VALID_DISCORD_WEBHOOK }, auth),
    kvEnv
  );

  const deliveredPayloads = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === VALID_DISCORD_WEBHOOK) {
      deliveredPayloads.push(JSON.parse(init.body));
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  const res = await worker.fetch(jsonRequest("/api/pro/alerts/test", {}, auth), kvEnv);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.delivered, true);
  assert.equal(body.httpStatus, 204);
  assert.equal(deliveredPayloads.length, 1);

  const payload = deliveredPayloads[0];
  assert.equal(payload.username, "Sharp Whale Radar");
  assert.equal(Array.isArray(payload.embeds), true);
  assert.equal(payload.embeds.length, 1);
  const embed = payload.embeds[0];
  assert.match(embed.title, /^\[TEST\] \[Score 88\/100\]/);
  assert.equal(typeof embed.color, "number");
  assert.match(embed.description, /https:\/\/sharp\.monis\.dpdns\.org/);
  const fieldNames = embed.fields.map((f) => f.name);
  assert.deepEqual(fieldNames, ["Side", "Notional", "Price", "Liquidity %", "Wallets", "Flags"]);
});

test("scheduled() dispatches matching signals once, skips duplicates on 2nd run, and skips expired Pro keys", async () => {
  const { kv, map } = makeMockKv();
  const kvEnv = { ...ENV, SHARP_KV: kv, TRADE_PAGES: "1", MARKET_PAGES: "1" };

  // Active subscriber
  const activeKey = await makeProKey(3600, "3");
  const saveRes = await worker.fetch(
    jsonRequest(
      "/api/pro/alerts",
      {
        discordWebhookUrl: VALID_DISCORD_WEBHOOK,
        minScore: 70,
        minUsd: 5000,
        query: "btc"
      },
      { authorization: `Bearer ${activeKey}` }
    ),
    kvEnv
  );
  assert.equal(saveRes.status, 200);

  // Inject an expired Pro subscriber into KV
  const expiredWebhook =
    "https://discord.com/api/webhooks/999999999999999999/ExpiredToken_1234567890";
  map.set(
    "alert:sub:deadbeef00000001",
    JSON.stringify({
      subId: "deadbeef00000001",
      discordWebhookUrl: expiredWebhook,
      telegramChatId: null,
      minScore: 50,
      minUsd: 1000,
      query: "",
      enabled: true,
      tier: "pro",
      exp: Math.floor(Date.now() / 1000) - 120
    })
  );

  const nowTs = Math.floor(Date.now() / 1000);
  const condId = "0x" + "7".repeat(64);
  const sampleTrades = [
    trade({
      wallet: "0x" + "1".repeat(40),
      conditionId: condId,
      size: 20000,
      price: 0.4,
      ts: nowTs - 40,
      tx: "0x" + "e".repeat(64),
      title: "Will BTC hit $150k?"
    }),
    trade({
      wallet: "0x" + "2".repeat(40),
      conditionId: condId,
      size: 15000,
      price: 0.4,
      ts: nowTs - 30,
      tx: "0x" + "d".repeat(64),
      title: "Will BTC hit $150k?"
    }),
    trade({
      wallet: "0x" + "3".repeat(40),
      conditionId: condId,
      size: 15000,
      price: 0.4,
      ts: nowTs - 20,
      tx: "0x" + "c".repeat(64),
      title: "Will BTC hit $150k?"
    })
  ];
  const sampleMarkets = [
    market({
      conditionId: condId,
      question: "Will BTC hit $150k?",
      liquidity: 80000,
      endDate: new Date((nowTs + 4 * 3600) * 1000).toISOString()
    })
  ];

  const sentUrls = [];
  const sentPayloads = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("data-api.polymarket.com/v2/trades")) {
      return responseJson({
        data: sampleTrades,
        pagination: { limit: 1000, offset: 0, has_more: false, next_cursor: null }
      });
    }
    if (url.includes("gamma-api.polymarket.com/markets")) {
      return responseJson(sampleMarkets);
    }
    if (url === VALID_DISCORD_WEBHOOK || url === expiredWebhook) {
      sentUrls.push(url);
      sentPayloads.push(JSON.parse(init.body));
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  // First cron tick: dispatches to active subscriber only, skips expired
  const firstRun = await worker.scheduled({}, kvEnv, {});
  assert.equal(firstRun.ok, true);
  assert.equal(firstRun.activeSubscribers, 1);
  assert.equal(firstRun.expiredSkipped, 1);
  assert.ok(firstRun.alertsSent >= 1, "expected at least one alert dispatched");
  assert.ok(sentUrls.every((u) => u === VALID_DISCORD_WEBHOOK), "expired subscriber must not receive alerts");
  assert.match(sentPayloads[0].embeds[0].description, /Will BTC hit \$150k\?/);

  const countAfterFirst = sentUrls.length;

  // Second cron tick with identical snapshot: 100% deduplicated
  const secondRun = await worker.scheduled({}, kvEnv, {});
  assert.equal(secondRun.ok, true);
  assert.equal(secondRun.alertsSent, 0);
  assert.ok(secondRun.duplicatesSkipped >= 1, "expected duplicate signals skipped");
  assert.equal(sentUrls.length, countAfterFirst, "no duplicate Discord webhooks on 2nd run");
});

test("scheduled() enforces 60-minute rate limit on public Telegram alpha funnel channel", async () => {
  const { kv, map } = makeMockKv();
  const kvEnv = {
    ...ENV,
    SHARP_KV: kv,
    SHARP_TG_BOT_TOKEN: "123456:TEST_BOT_TOKEN",
    PUBLIC_TG_CHANNEL_ID: "@sharp_alpha_funnel",
    TRADE_PAGES: "1",
    MARKET_PAGES: "1"
  };

  const nowTs = Math.floor(Date.now() / 1000);
  const fullWallet = "0x1234567890abcdef1234567890abcdef12345678";
  const condId = "0x" + "8".repeat(64);
  const sampleTrades = [
    trade({
      wallet: fullWallet,
      conditionId: condId,
      size: 200000,
      price: 0.12,
      ts: nowTs - 15,
      tx: "0x" + "9".repeat(64),
      title: "Will ETH flip $10k?"
    })
  ];
  const sampleMarkets = [
    market({
      conditionId: condId,
      question: "Will ETH flip $10k?",
      liquidity: 50000,
      endDate: new Date((nowTs + 3 * 3600) * 1000).toISOString()
    })
  ];

  const tgMessages = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("data-api.polymarket.com/v2/trades")) {
      return responseJson({
        data: sampleTrades,
        pagination: { limit: 1000, offset: 0, has_more: false, next_cursor: null }
      });
    }
    if (url.includes("gamma-api.polymarket.com/markets")) {
      return responseJson(sampleMarkets);
    }
    if (url.includes("api.telegram.org/bot123456:TEST_BOT_TOKEN/sendMessage")) {
      tgMessages.push(JSON.parse(init.body));
      return responseJson({ ok: true, result: { message_id: tgMessages.length } });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  // First run posts exactly 1 masked alert with CTA
  const run1 = await worker.scheduled({}, kvEnv, {});
  assert.equal(run1.ok, true);
  assert.equal(run1.publicChannelPosted, true);
  assert.equal(run1.publicChannelRateLimited, false);
  assert.equal(tgMessages.length, 1);
  assert.equal(tgMessages[0].chat_id, "@sharp_alpha_funnel");
  assert.equal(tgMessages[0].parse_mode, "HTML");
  assert.ok(!tgMessages[0].text.includes(fullWallet), "public channel must mask full wallet");
  assert.ok(tgMessages[0].text.includes("0x1234…5678"), "public channel should show masked wallet");
  assert.ok(
    tgMessages[0].text.includes(
      "Instant unmasked alerts + Discord Webhook + API ($5/wk USDC): https://sharp.monis.dpdns.org"
    )
  );
  assert.ok(map.has("public_channel_last_ts"));

  // Second run within 60 min is rate-limited
  const run2 = await worker.scheduled({}, kvEnv, {});
  assert.equal(run2.ok, true);
  assert.equal(run2.publicChannelPosted, false);
  assert.equal(run2.publicChannelRateLimited, true);
  assert.equal(tgMessages.length, 1);
});

test("scheduled() dispatches deduped OracleWatch UMA alerts and honors umaAlerts opt-out", async () => {
  const { kv, map } = makeMockKv();
  const kvEnv = { ...ENV, SHARP_KV: kv, TRADE_PAGES: "1", MARKET_PAGES: "1" };
  const optOutWebhook =
    "https://discord.com/api/webhooks/222222222222222222/OptOutToken_1234567890";

  const umaKey = await makeProKey(3600, "6");
  const optOutKey = await makeProKey(3600, "7");
  const enabledSave = await worker.fetch(
    jsonRequest(
      "/api/pro/alerts",
      {
        discordWebhookUrl: VALID_DISCORD_WEBHOOK,
        minScore: 0,
        minUsd: 0,
        umaAlerts: true
      },
      { authorization: `Bearer ${umaKey}` }
    ),
    kvEnv
  );
  assert.equal(enabledSave.status, 200);
  const optOutSave = await worker.fetch(
    jsonRequest(
      "/api/pro/alerts",
      {
        discordWebhookUrl: optOutWebhook,
        minScore: 0,
        minUsd: 0,
        umaAlerts: false
      },
      { authorization: `Bearer ${optOutKey}` }
    ),
    kvEnv
  );
  assert.equal(optOutSave.status, 200);

  const disputed = [
    disputeMarket({
      id: "u-1",
      slug: "u-1",
      question: "High-volume disputed UMA market?",
      status: "disputed",
      statuses: ["proposed", "disputed"],
      yes: "0.3",
      no: "0.7",
      volume: 150000
    }),
    disputeMarket({
      id: "u-2",
      slug: "u-2",
      question: "Low-volume disputed UMA market?",
      status: "disputed",
      statuses: ["proposed", "disputed"],
      yes: "0.3",
      no: "0.7",
      volume: 90000
    })
  ];
  const proposed = [
    disputeMarket({
      id: "u-3",
      slug: "u-3",
      question: "Proposed UMA market with a 6% challenge spread?",
      status: "proposed",
      statuses: ["proposed"],
      yes: "0.06",
      no: "0.94",
      volume: 30000
    }),
    disputeMarket({
      id: "u-4",
      slug: "u-4",
      question: "Proposed UMA market with a 4% challenge spread?",
      status: "proposed",
      statuses: ["proposed"],
      yes: "0.04",
      no: "0.96",
      volume: 50000
    }),
    disputeMarket({
      id: "u-5",
      slug: "u-5",
      question: "Proposed UMA market with low volume?",
      status: "proposed",
      statuses: ["proposed"],
      yes: "0.08",
      no: "0.92",
      volume: 20000
    })
  ];

  const sentPayloads = [];
  const sentUrls = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("data-api.polymarket.com/v2/trades")) {
      return responseJson({
        data: [],
        pagination: { limit: 1000, offset: 0, has_more: false, next_cursor: null }
      });
    }
    if (url.includes("gamma-api.polymarket.com/markets")) {
      const parsed = new URL(url);
      const status = parsed.searchParams.get("uma_resolution_status");
      if (status === "disputed") return responseJson(disputed);
      if (status === "proposed") return responseJson(proposed);
      return responseJson([]);
    }
    if (url === VALID_DISCORD_WEBHOOK || url === optOutWebhook) {
      sentUrls.push(url);
      sentPayloads.push(JSON.parse(init.body));
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  const first = await worker.scheduled({}, kvEnv, {});
  assert.equal(first.ok, true);
  assert.equal(first.umaEligibleSubscribers, 1);
  assert.equal(first.umaScanned, 5);
  assert.equal(first.umaCandidates, 2);
  assert.equal(first.umaAlertsSent, 2);
  assert.equal(first.alertsSent, 0);
  assert.equal(sentPayloads.length, 2);
  assert.ok(sentUrls.every((url) => url === VALID_DISCORD_WEBHOOK), "opted-out subscriber must not receive UMA alerts");
  assert.ok(sentPayloads.every((payload) => payload.username === "Sharp OracleWatch"));
  const titles = sentPayloads.map((payload) => payload.embeds[0].title);
  assert.ok(titles.some((title) => title.includes("[DISPUTED]")));
  assert.ok(titles.some((title) => title.includes("[PROPOSED]")));
  const seenKeys = [...map.keys()].filter((key) => key.startsWith("uma:seen:"));
  assert.equal(seenKeys.length, 2);

  const second = await worker.scheduled({}, kvEnv, {});
  assert.equal(second.ok, true);
  assert.equal(second.umaAlertsSent, 0);
  assert.equal(second.umaDuplicatesSkipped, 2);
  assert.equal(sentPayloads.length, 2, "no duplicate UMA Discord webhooks on 2nd run");
});

test("x402 v2+v1 discovery (/.well-known/x402), 402 challenge, fail-closed verify/settle, Base & Solana whales+OracleWatch settlement, and replay protection", async () => {
  __resetSnapshotCache();
  __resetOracleWatchCache();
  __resetMemoryStore();
  resetX402FeePayerCache();

  const { trades, markets } = twelveTrades();
  const { disputed, proposed } = fifteenDisputes();
  const { kv, map } = makeMockKv();
  const env = {
    ...ENV,
    SHARP_KV: kv,
    PUBLIC_BASE_URL: "https://sharp.monis.dpdns.org"
  };
  const liveFeePayer = "LivePayAIFeePayer11111111111111111111111111";
  const buyerBase = "0x2222222222222222222222222222222222222222";
  const baseTx = "0x" + "ab".repeat(32);
  const solSig = "5SolanaX402SettledSig1111111111111111111111111111111";
  const solSig2 = "5SolanaX402CsvSig11111111111111111111111111111111111";

  let supportedCalls = 0;
  let failSupported = false;
  let verifyResponse = { isValid: true };
  let settleResponse = null;
  let throwOn = null;
  const facilitatorCalls = [];

  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.startsWith("https://facilitator.payai.network")) {
      const path = new URL(url).pathname;
      if (path === "/supported") {
        supportedCalls += 1;
        if (failSupported) return responseJson({ error: "down" }, 503);
        return responseJson({
          kinds: [
            {
              x402Version: 2,
              scheme: "exact",
              network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
              extra: { feePayer: liveFeePayer }
            }
          ]
        });
      }
      facilitatorCalls.push({
        path,
        body: init?.body ? JSON.parse(init.body) : null
      });
      if (throwOn && path === `/${throwOn}`) {
        throw new Error("facilitator network down");
      }
      if (path === "/verify") return responseJson(verifyResponse);
      if (path === "/settle") {
        return responseJson(
          settleResponse ?? { success: true, transaction: baseTx, payer: buyerBase }
        );
      }
      return responseJson({}, 404);
    }
    if (url.includes("data-api.polymarket.com/v2/trades")) {
      return responseJson({
        data: trades,
        pagination: { limit: 1000, offset: 0, has_more: false, next_cursor: null }
      });
    }
    if (url.includes("gamma-api.polymarket.com/markets")) {
      const parsed = new URL(url);
      const status = parsed.searchParams.get("uma_resolution_status");
      if (status === "disputed") return responseJson(disputed);
      if (status === "proposed") return responseJson(proposed);
      return responseJson(markets);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  // 1) Discovery (0 KV writes, public 300s cache, live /supported feePayer)
  const discRes = await worker.fetch(request("/.well-known/x402"), env);
  assert.equal(discRes.status, 200);
  assert.equal(discRes.headers.get("access-control-allow-origin"), "*");
  assert.equal(discRes.headers.get("cache-control"), "public, max-age=300");
  assert.match(discRes.headers.get("access-control-allow-headers"), /PAYMENT-SIGNATURE/);
  assert.match(discRes.headers.get("access-control-allow-headers"), /X-PAYMENT/);
  assert.match(discRes.headers.get("access-control-expose-headers"), /PAYMENT-REQUIRED/);
  assert.match(discRes.headers.get("access-control-expose-headers"), /PAYMENT-RESPONSE/);
  assert.match(discRes.headers.get("access-control-expose-headers"), /X-PAYMENT-RESPONSE/);
  assert.equal(map.size, 0, "Discovery must perform 0 KV writes");
  assert.equal(supportedCalls, 1);

  const disc = await discRes.json();
  assert.equal(disc.x402Version, 2);
  assert.equal(disc.feePayer, liveFeePayer);
  assert.deepEqual(disc.resources, ["https://sharp.monis.dpdns.org/api/x402/whales"]);
  assert.equal(disc.endpoints.length, 1);
  assert.equal(disc.endpoints[0].price.amountAtomic, "10000");
  assert.equal(disc.endpoints[0].price.amountUsd, "0.01");
  assert.equal(disc.endpoints[0].accepts.length, 2);
  assert.equal(disc.endpoints[0].accepts[0].network, "eip155:8453");
  assert.equal(disc.endpoints[0].accepts[0].amount, "10000");
  assert.equal(disc.endpoints[0].accepts[0].asset, USDC_BASE);
  assert.equal(disc.endpoints[0].accepts[0].payTo, PAY_BASE);
  assert.deepEqual(
    {
      name: disc.endpoints[0].accepts[0].extra.name,
      version: disc.endpoints[0].accepts[0].extra.version
    },
    { name: "USD Coin", version: "2" }
  );
  assert.equal(
    disc.endpoints[0].accepts[1].network,
    "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp"
  );
  assert.equal(disc.endpoints[0].accepts[1].amount, "10000");
  assert.equal(disc.endpoints[0].accepts[1].asset, USDC_SOL);
  assert.equal(disc.endpoints[0].accepts[1].payTo, PAY_SOL);
  assert.equal(disc.endpoints[0].accepts[1].extra.feePayer, liveFeePayer);

  // 2) No payment header -> 402 + base64 PAYMENT-REQUIRED (0 KV writes)
  const chalRes = await worker.fetch(request("/api/x402/whales"), env);
  assert.equal(chalRes.status, 402);
  const chalHeader = chalRes.headers.get("payment-required");
  assert.ok(chalHeader, "402 response must include PAYMENT-REQUIRED header");
  const decodedHeader = JSON.parse(Buffer.from(chalHeader, "base64").toString("utf8"));
  const chalBody = await chalRes.json();
  assert.equal(chalBody.x402Version, 2);
  assert.equal(chalBody.resource.url, "https://sharp.monis.dpdns.org/api/x402/whales");
  assert.equal(chalBody.accepts.length, 2);
  assert.equal(chalBody.accepts[0].amount, "10000");
  assert.equal(chalBody.accepts[1].amount, "10000");
  assert.deepEqual(decodedHeader, chalBody);
  assert.equal(map.size, 0, "402 challenge must perform 0 KV writes");
  assert.equal(facilitatorCalls.length, 0);

  // 3) Malformed base64 & unsupported network -> 402
  const badB64Res = await worker.fetch(
    request("/api/x402/whales", {
      headers: { "PAYMENT-SIGNATURE": "%%%not-base64%%%" }
    }),
    env
  );
  assert.equal(badB64Res.status, 402);
  assert.equal((await badB64Res.json()).error.code, "invalid_payment_payload");

  const badNetHeader = Buffer.from(
    JSON.stringify({ x402Version: 2, network: "eip155:137", payload: {} })
  ).toString("base64");
  const badNetRes = await worker.fetch(
    request("/api/x402/whales", {
      headers: { "PAYMENT-SIGNATURE": badNetHeader }
    }),
    env
  );
  assert.equal(badNetRes.status, 402);
  assert.equal((await badNetRes.json()).error.code, "unsupported_network");

  // 4) Invalid dataset filters are rejected before any verify/settle call
  const baseSigHeader = Buffer.from(
    JSON.stringify({
      x402Version: 2,
      accepted: { network: "eip155:8453", scheme: "exact" },
      payload: { signature: "0xdeadbeef", payer: buyerBase }
    })
  ).toString("base64");
  const badFilterRes = await worker.fetch(
    request("/api/x402/whales?status=bogus", {
      headers: { "PAYMENT-SIGNATURE": baseSigHeader }
    }),
    env
  );
  assert.equal(badFilterRes.status, 400);
  assert.equal((await badFilterRes.json()).error.code, "invalid_status");
  assert.equal(facilitatorCalls.length, 0);

  // 5) Fail-closed verify (invalid, then network error) -> 402, 0 KV writes
  verifyResponse = { isValid: false, invalidReason: "invalid_signature" };
  const verifyFailRes = await worker.fetch(
    request("/api/x402/whales", {
      headers: { "PAYMENT-SIGNATURE": baseSigHeader }
    }),
    env
  );
  assert.equal(verifyFailRes.status, 402);
  assert.equal((await verifyFailRes.json()).error.code, "payment_verification_failed");
  assert.equal(map.size, 0, "Failed verify must perform 0 KV writes");

  throwOn = "verify";
  const verifyThrowRes = await worker.fetch(
    request("/api/x402/whales", {
      headers: { "PAYMENT-SIGNATURE": baseSigHeader }
    }),
    env
  );
  assert.equal(verifyThrowRes.status, 402);
  assert.equal((await verifyThrowRes.json()).error.code, "payment_verification_failed");
  throwOn = null;

  // 6) Fail-closed settle (failure, missing tx, network error) -> 402, 0 KV writes
  verifyResponse = { isValid: true };
  settleResponse = { success: false, errorReason: "insufficient_funds" };
  const settleFailRes = await worker.fetch(
    request("/api/x402/whales", {
      headers: { "PAYMENT-SIGNATURE": baseSigHeader }
    }),
    env
  );
  assert.equal(settleFailRes.status, 402);
  assert.equal((await settleFailRes.json()).error.code, "payment_settlement_failed");

  settleResponse = { success: true };
  const missingTxRes = await worker.fetch(
    request("/api/x402/whales", {
      headers: { "PAYMENT-SIGNATURE": baseSigHeader }
    }),
    env
  );
  assert.equal(missingTxRes.status, 402);
  assert.equal((await missingTxRes.json()).error.code, "payment_settlement_failed");
  assert.equal(map.size, 0, "Failed settle must perform 0 KV writes");

  throwOn = "settle";
  const settleThrowRes = await worker.fetch(
    request("/api/x402/whales", {
      headers: { "PAYMENT-SIGNATURE": baseSigHeader }
    }),
    env
  );
  assert.equal(settleThrowRes.status, 402);
  assert.equal((await settleThrowRes.json()).error.code, "payment_settlement_failed");
  throwOn = null;

  // 7) Valid Base v2 -> 200 + full Pro signals + OracleWatch disputes + PAYMENT-RESPONSE
  settleResponse = {
    success: true,
    transaction: baseTx.toUpperCase(),
    payer: buyerBase
  };
  facilitatorCalls.length = 0;
  const baseRes = await worker.fetch(
    request("/api/x402/whales", {
      headers: { "PAYMENT-SIGNATURE": baseSigHeader }
    }),
    env
  );
  assert.equal(baseRes.status, 200);
  assert.equal(baseRes.headers.get("cache-control"), "no-store");
  assert.equal(facilitatorCalls.length, 2);
  assert.equal(facilitatorCalls[0].path, "/verify");
  assert.equal(facilitatorCalls[1].path, "/settle");
  assert.equal(facilitatorCalls[0].body.x402Version, 2);
  assert.equal(facilitatorCalls[0].body.paymentRequirements.amount, "10000");
  assert.equal(facilitatorCalls[0].body.paymentRequirements.network, "eip155:8453");
  assert.equal(facilitatorCalls[0].body.paymentRequirements.asset, USDC_BASE);
  assert.equal(facilitatorCalls[0].body.paymentRequirements.payTo, PAY_BASE);
  const baseReceiptHdr = baseRes.headers.get("payment-response");
  assert.ok(baseReceiptHdr, "200 response must include PAYMENT-RESPONSE header");
  const baseReceipt = JSON.parse(Buffer.from(baseReceiptHdr, "base64").toString("utf8"));
  assert.equal(baseReceipt.success, true);
  assert.equal(baseReceipt.transaction, baseTx);
  assert.equal(baseReceipt.amount, "10000");
  assert.equal(baseReceipt.asset, USDC_BASE);
  assert.equal(baseReceipt.payTo, PAY_BASE);

  const baseBody = await baseRes.json();
  assert.equal(baseBody.ok, true);
  assert.equal(baseBody.tier, "pro");
  assert.equal(baseBody.access, "x402");
  assert.equal(baseBody.paymentMethod, "x402");
  assert.equal(baseBody.payment.chain, "base");
  assert.equal(baseBody.payment.transaction, baseTx);
  assert.equal(baseBody.payment.amountAtomic, "10000");
  assert.equal(baseBody.payment.amountUsdc, 0.01);
  assert.equal(baseBody.count, 12);
  assert.equal(baseBody.signals.length, 12);
  assert.equal(baseBody.signals[0].wallet.length, 42);
  assert.ok(baseBody.signals[0].wallets.length >= 1);
  assert.equal(baseBody.signals[0].redacted, undefined);
  assert.ok(Array.isArray(baseBody.whaleClusters));
  assert.ok(baseBody.whaleClusters.every((signal) => signal.kind === "cluster"));
  assert.equal(baseBody.disputes.length, 15);
  assert.equal(baseBody.oracleWatch.count, 15);
  assert.equal(baseBody.oracleWatch.summary.disputedCount, 10);
  assert.equal(baseBody.oracleWatch.summary.proposedCount, 5);
  assert.equal(baseBody.oracleWatch.opportunities.length, 15);
  assert.equal(map.size, 1);

  // 8) Replay of the same settled Base txHash -> 409 tx_already_used
  const replayRes = await worker.fetch(
    request("/api/x402/whales", {
      headers: { "PAYMENT-SIGNATURE": baseSigHeader }
    }),
    env
  );
  assert.equal(replayRes.status, 409);
  const replayBody = await replayRes.json();
  assert.equal(replayBody.error.code, "tx_already_used");
  assert.equal(replayBody.signals, undefined);
  assert.equal(map.size, 1);

  // 9) Valid Solana v1 (legacy X-PAYMENT) with Pro filters -> 200 + full datasets + receipts
  const solV1Header = Buffer.from(
    JSON.stringify({
      x402Version: 1,
      network: "solana",
      payload: { transaction: "base64-signed-sol-tx" }
    })
  ).toString("base64");
  settleResponse = {
    success: true,
    transaction: solSig,
    payer: "SolPayerWallet1111111111111111111111111111"
  };
  facilitatorCalls.length = 0;
  const solRes = await worker.fetch(
    request("/api/x402/whales?status=disputed&min_volume=205000&disputesLimit=5&limit=3", {
      headers: { "X-PAYMENT": solV1Header }
    }),
    env
  );
  assert.equal(solRes.status, 200);
  assert.equal(facilitatorCalls[0].body.x402Version, 1);
  assert.equal(facilitatorCalls[0].body.paymentRequirements.maxAmountRequired, "10000");
  assert.equal(facilitatorCalls[0].body.paymentRequirements.network, "solana");
  assert.equal(facilitatorCalls[0].body.paymentRequirements.asset, USDC_SOL);
  assert.equal(facilitatorCalls[0].body.paymentRequirements.payTo, PAY_SOL);
  assert.equal(
    facilitatorCalls[0].body.paymentRequirements.extra.feePayer,
    liveFeePayer
  );
  assert.ok(solRes.headers.get("payment-response"));
  assert.ok(solRes.headers.get("x-payment-response"));
  const solBody = await solRes.json();
  assert.equal(solBody.payment.chain, "solana");
  assert.equal(solBody.payment.version, 1);
  assert.equal(solBody.payment.transaction, solSig);
  assert.equal(solBody.payment.amountAtomic, "10000");
  assert.equal(solBody.signals.length, 3);
  assert.equal(solBody.disputes.length, 5);
  assert.ok(
    solBody.disputes.every(
      (market) => market.status === "disputed" && market.volumeUsd >= 205000
    )
  );
  assert.equal(solBody.oracleWatch.count, 5);
  assert.equal(solBody.oracleWatch.filters.status, "disputed");
  assert.equal(solBody.oracleWatch.filters.min_volume, 205000);
  assert.equal(map.size, 2);

  // 10) CSV export with PAYMENT-RESPONSE header
  settleResponse = { success: true, transaction: solSig2 };
  const csvRes = await worker.fetch(
    request("/api/x402/whales?format=csv&dataset=disputes", {
      headers: { "X-PAYMENT": solV1Header }
    }),
    env
  );
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers.get("content-type"), /text\/csv/);
  assert.ok(csvRes.headers.get("payment-response"));
  assert.ok(csvRes.headers.get("x-payment-response"));
  assert.match(await csvRes.text(), /^rank,id,slug,question,status,disputeScore/);

  // 11) Discovery falls back to the static PayAI feePayer when /supported fails
  resetX402FeePayerCache();
  failSupported = true;
  const fallbackDisc = await (
    await worker.fetch(request("/.well-known/x402"), env)
  ).json();
  assert.equal(fallbackDisc.feePayer, "CjNFTjvBhbJJd2B5ePPMHRLx1ELZpa8dwQgGL727eKww");

  // 12) Landing page mentions x402 agent billing
  const landingHtml = await (await worker.fetch(request("/"), env)).text();
  assert.match(landingHtml, /Automated Agent Billing \(x402\)/);
  assert.match(landingHtml, /\/\.well-known\/x402/);
  assert.match(landingHtml, /\/api\/x402\/whales/);
  assert.match(landingHtml, /\$0\.01 USDC/);
});

/* ------------------------------------------------------------------ */
/* CLOB V2 Builder Attribution, Remote Signer & Quick-Trade            */
/* ------------------------------------------------------------------ */

test("CLOB V2 builder config, remote HMAC signer, trade context, and Telegram Mini-App", async () => {
  const { createHmac } = await import("node:crypto");
  const sampleSecret = Buffer.from("super-secret-builder-hmac-key-32").toString("base64");
  const sampleCode = "0x" + "ab".repeat(32);

  // 1) Builder config default (inactive zero bytes32) vs active bytes32
  const cfgDefault = await (await worker.fetch(request("/api/builder/config"), ENV)).json();
  assert.equal(cfgDefault.ok, true);
  assert.equal(cfgDefault.protocol, "clob-v2");
  assert.equal(cfgDefault.chainId, 137);
  assert.equal(cfgDefault.builderCodeActive, false);
  assert.equal(cfgDefault.takerFeeBps, 15);
  assert.equal(cfgDefault.makerFeeBps, 5);
  assert.equal(cfgDefault.remoteRelayerSignerEnabled, false);

  const activeEnv = {
    ...ENV,
    POLY_BUILDER_CODE: sampleCode,
    POLY_BUILDER_TAKER_FEE_BPS: "15",
    POLY_BUILDER_MAKER_FEE_BPS: "5",
    POLY_BUILDER_API_KEY: "test-builder-key",
    POLY_BUILDER_SECRET: sampleSecret,
    POLY_BUILDER_PASSPHRASE: "test-builder-pass"
  };
  const cfgActive = await (await worker.fetch(request("/api/builder/config"), activeEnv)).json();
  assert.equal(cfgActive.builderCodeActive, true);
  assert.equal(cfgActive.builderCode, sampleCode);
  assert.equal(cfgActive.remoteRelayerSignerEnabled, true);
  assert.equal("secret" in cfgActive, false);

  // 2) Remote Builder HMAC Signer: unconfigured -> 503
  const signUnconf = await worker.fetch(
    request("/api/builder/sign", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ method: "POST", path: "/submit", body: "{}" })
    }),
    ENV
  );
  assert.equal(signUnconf.status, 503);

  // 3) Disallowed path -> 403
  const signBadPath = await worker.fetch(
    request("/api/builder/sign", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ method: "DELETE", path: "/auth/api-key", body: "" })
    }),
    activeEnv
  );
  assert.equal(signBadPath.status, 403);

  // 4) Valid HMAC signing matches Node crypto.createHmac
  const signBody = JSON.stringify({ tx: "0xdeadbeef" });
  const signRes = await worker.fetch(
    request("/api/builder/sign", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ method: "POST", path: "/submit", body: signBody })
    }),
    activeEnv
  );
  assert.equal(signRes.status, 200);
  const signed = await signRes.json();
  assert.equal(signed.POLY_BUILDER_API_KEY, "test-builder-key");
  assert.equal(signed.POLY_BUILDER_PASSPHRASE, "test-builder-pass");
  const expectedHmac = createHmac("sha256", Buffer.from(sampleSecret, "base64"))
    .update(`${signed.POLY_BUILDER_TIMESTAMP}POST/submit${signBody}`)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  assert.equal(signed.POLY_BUILDER_SIGNATURE, expectedHmac);

  // 5) Optional Bearer token gating on /api/builder/sign
  const gatedEnv = { ...activeEnv, POLY_BUILDER_SIGNING_TOKEN: "top-secret-token" };
  const unauthSign = await worker.fetch(
    request("/api/builder/sign", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ method: "POST", path: "/submit", body: "{}" })
    }),
    gatedEnv
  );
  assert.equal(unauthSign.status, 401);

  // 6) GET /api/trade/context resolves Protocol V2 domain version "3" + book metrics
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => {
      if (String(url).includes("clob.polymarket.com/book")) {
        return new Response(
          JSON.stringify({
            asset_id: "123456789012345",
            version: "v2",
            neg_risk: false,
            tick_size: "0.01",
            min_order_size: "5",
            bids: [{ price: "0.51", size: "200" }],
            asks: [{ price: "0.53", size: "150" }]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response("not found", { status: 404 });
    };
    const ctxRes = await worker.fetch(request("/api/trade/context?tokenId=123456789012345"), activeEnv);
    assert.equal(ctxRes.status, 200);
    const ctx = await ctxRes.json();
    assert.equal(ctx.marketVersion, "v2");
    assert.equal(ctx.domain.version, "3");
    assert.equal(ctx.domain.verifyingContract, "0xe3333700cA9d93003F00f0F71f8515005F6c00Aa");
    assert.equal(ctx.bestBid, 0.51);
    assert.equal(ctx.bestAsk, 0.53);
    assert.equal(ctx.spread, 0.02);
    assert.equal(ctx.builder.builderCode, sampleCode);
  } finally {
    globalThis.fetch = origFetch;
  }

  // 7) POST /api/trade/auth and /api/trade/submit validate inputs fail-closed
  const badAuth = await worker.fetch(
    request("/api/trade/auth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: "not-an-address" })
    }),
    activeEnv
  );
  assert.equal(badAuth.status, 400);

  const badSubmit = await worker.fetch(
    request("/api/trade/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ headers: {}, payload: { order: {} } })
    }),
    activeEnv
  );
  assert.equal(badSubmit.status, 400);

  // 8) Telegram Mini-App route /tma allows telegram.org framing and includes Quick Trade modal
  const tmaRes = await worker.fetch(request("/tma"), activeEnv);
  assert.equal(tmaRes.status, 200);
  assert.equal(tmaRes.headers.get("x-frame-options"), null);
  assert.match(tmaRes.headers.get("content-security-policy") || "", /web\.telegram\.org/);
  const tmaHtml = await tmaRes.text();
  assert.match(tmaHtml, /id="qt-modal"/);
  assert.match(tmaHtml, /Quick Trade · CLOB V2/);
});

test("MCP sharp_* Polymarket tools and /.well-known/mcp.json work end-to-end", async () => {
  const activeCode = "0xa5fb30003b1d2a747f6bfe19a75976b0ef9641641d351e20ee205c81adad1a88";
  const activeEnv = {
    ...ENV,
    POLY_BUILDER_CODE: activeCode,
    POLY_BUILDER_TAKER_FEE_BPS: "15",
    POLY_BUILDER_MAKER_FEE_BPS: "5"
  };

  // /.well-known/mcp.json exposes all tools and builder status
  const wkRes = await worker.fetch(request("/.well-known/mcp.json"), activeEnv);
  assert.equal(wkRes.status, 200);
  const wk = await wkRes.json();
  assert.equal(wk.endpoint, "https://sharp.monis.dpdns.org/mcp");
  assert.ok(wk.tools.includes("sharp_scan_whales"));
  assert.ok(wk.tools.includes("sharp_build_clob_v2_order"));
  assert.equal(wk.builder.builderCodeActive, true);

  // Prepare mocked snapshot + UMA + CLOB orderbook
  const { trades, markets } = twelveTrades();
  const clusterCond = "0x" + "cc".repeat(32);
  for (let i = 0; i < 3; i += 1) {
    trades.push(
      trade({
        wallet: "0x" + `a${i}`.repeat(20),
        conditionId: clusterCond,
        size: 4000,
        price: 0.55,
        ts: NOW - 20 - i * 5,
        tx: "0x" + `c${i}`.repeat(32),
        title: "Cluster Convergence Market"
      })
    );
  }
  markets.push(market({ conditionId: clusterCond, question: "Cluster Convergence Market" }));
  const { disputed, proposed } = fifteenDisputes();
  const origFetch = globalThis.fetch;
  __resetSnapshotCache();
  __resetOracleWatchCache();
  try {
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("data-api.polymarket.com")) {
        return responseJson({
          data: trades,
          pagination: { limit: 1000, offset: 0, has_more: false, next_cursor: null }
        });
      }
      if (u.includes("uma_resolution_status=disputed")) {
        return new Response(JSON.stringify(disputed), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (u.includes("uma_resolution_status=proposed")) {
        return new Response(JSON.stringify(proposed), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (u.includes("gamma-api.polymarket.com")) {
        return new Response(JSON.stringify(markets), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (u.includes("clob.polymarket.com/book")) {
        return new Response(
          JSON.stringify({
            asset_id: "987654321012345",
            version: "v2",
            neg_risk: false,
            tick_size: "0.01",
            min_order_size: "5",
            bids: [{ price: "0.49", size: "500" }],
            asks: [
              { price: "0.50", size: "100" },
              { price: "0.52", size: "500" }
            ]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response("not found", { status: 404 });
    };

    // 1) sharp_scan_whales
    const whalesRes = await worker.fetch(
      jsonRequest("/mcp", {
        jsonrpc: "2.0",
        id: 101,
        method: "tools/call",
        params: { name: "sharp_scan_whales", arguments: { min_usd: 1000, limit: 5 } }
      }),
      activeEnv
    );
    const whalesBody = await whalesRes.json();
    assert.ok(whalesBody.result.structuredContent.count > 0);
    assert.equal(whalesBody.result.structuredContent.whales[0].kind, "trade");
    assert.equal(whalesBody.result.structuredContent.builder.builderCode, activeCode);

    // 2) sharp_scan_clusters
    const clustersRes = await worker.fetch(
      jsonRequest("/mcp", {
        jsonrpc: "2.0",
        id: 102,
        method: "tools/call",
        params: { name: "sharp_scan_clusters", arguments: { min_wallets: 2, limit: 5 } }
      }),
      activeEnv
    );
    const clustersBody = await clustersRes.json();
    assert.ok(clustersBody.result.structuredContent.count >= 1);
    assert.equal(clustersBody.result.structuredContent.clusters[0].kind, "cluster");
    assert.equal(clustersBody.result.structuredContent.clusters[0].walletCount, 3);
    assert.equal(clustersBody.result.structuredContent.builder.builderCodeActive, true);

    // 3) sharp_scan_uma_disputes
    const umaRes = await worker.fetch(
      jsonRequest("/mcp", {
        jsonrpc: "2.0",
        id: 103,
        method: "tools/call",
        params: { name: "sharp_scan_uma_disputes", arguments: { status: "disputed", limit: 4 } }
      }),
      activeEnv
    );
    const umaBody = await umaRes.json();
    assert.equal(umaBody.result.structuredContent.count, 4);
    assert.equal(umaBody.result.structuredContent.opportunities[0].status, "disputed");

    // 4) sharp_orderbook_sizing
    const bookRes = await worker.fetch(
      jsonRequest("/mcp", {
        jsonrpc: "2.0",
        id: 104,
        method: "tools/call",
        params: {
          name: "sharp_orderbook_sizing",
          arguments: { tokenId: "987654321012345", side: "BUY", usd: 102, true_prob: 0.65 }
        }
      }),
      activeEnv
    );
    const bookBody = await bookRes.json();
    const bookData = bookBody.result.structuredContent;
    assert.equal(bookData.marketVersion, "v2");
    assert.equal(bookData.simulation.filledUsd, 102);
    assert.equal(bookData.simulation.filledShares, 200);
    assert.ok(bookData.ev.edgePct > 10);
    assert.ok(bookData.ev.quarterKellyPct > 0);

    // 5) sharp_build_clob_v2_order
    const orderRes = await worker.fetch(
      jsonRequest("/mcp", {
        jsonrpc: "2.0",
        id: 105,
        method: "tools/call",
        params: {
          name: "sharp_build_clob_v2_order",
          arguments: {
            tokenId: "987654321012345",
            side: "BUY",
            price: 0.52,
            shares: 20,
            orderType: "FAK"
          }
        }
      }),
      activeEnv
    );
    const orderBody = await orderRes.json();
    const orderData = orderBody.result.structuredContent;
    assert.equal(orderData.nonCustodial, true);
    assert.equal(orderData.order.builder, activeCode);
    assert.equal(orderData.order.makerAmount, "10400000");
    assert.equal(orderData.order.takerAmount, "20000000");
    assert.equal(orderData.eip712.primaryType, "Order");
    assert.equal(orderData.eip712.domain.version, "3");
    assert.equal(orderData.eip712.message.builder, activeCode);
    assert.equal(orderData.builder.feeBps, 15);
    assert.match(orderData.builder.disclosure, /15\/5 bps/);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("POST /tg/webhook enforces secret auth and handles /start, /whales, /clusters, /uma, callback_query, and inline_query", async () => {
  const tgEnv = {
    ...ENV,
    SHARP_TG_BOT_TOKEN: "123456:TEST_BOT_TOKEN",
    SHARP_TG_WEBHOOK_SECRET: "tg-secret-token-xyz-999",
    POLY_BUILDER_CODE: "0xa5fb30003b1d2a747f6bfe19a75976b0ef9641641d351e20ee205c81adad1a88"
  };

  // 1) 401 on missing or wrong secret token
  const noSecret = await worker.fetch(
    jsonRequest("/tg/webhook", { update_id: 1, message: { chat: { id: 10 }, text: "/start" } }),
    tgEnv
  );
  assert.equal(noSecret.status, 401);

  const badSecret = await worker.fetch(
    jsonRequest(
      "/tg/webhook",
      { update_id: 1, message: { chat: { id: 10 }, text: "/start" } },
      { "x-telegram-bot-api-secret-token": "wrong-secret" }
    ),
    tgEnv
  );
  assert.equal(badSecret.status, 401);

  const { trades, markets } = twelveTrades();
  const clusterCond = "0x" + "dd".repeat(32);
  for (let i = 0; i < 3; i += 1) {
    trades.push(
      trade({
        wallet: "0x" + `b${i}`.repeat(20),
        conditionId: clusterCond,
        size: 3500,
        price: 0.5,
        ts: NOW - 15 - i * 5,
        tx: "0x" + `d${i}`.repeat(32),
        title: "TG Cluster Market"
      })
    );
  }
  markets.push(market({ conditionId: clusterCond, question: "TG Cluster Market" }));
  const { disputed, proposed } = fifteenDisputes();
  const tgCalls = [];
  const origFetch = globalThis.fetch;
  __resetSnapshotCache();
  __resetOracleWatchCache();
  try {
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.startsWith("https://api.telegram.org/bot")) {
        const method = u.split("/").pop();
        const payload = init.body ? JSON.parse(init.body) : {};
        tgCalls.push({ method, payload });
        return new Response(JSON.stringify({ ok: true, result: { message_id: 99 } }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      if (u.includes("data-api.polymarket.com")) {
        return responseJson({
          data: trades,
          pagination: { limit: 1000, offset: 0, has_more: false, next_cursor: null }
        });
      }
      if (u.includes("uma_resolution_status=disputed")) {
        return new Response(JSON.stringify(disputed), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (u.includes("uma_resolution_status=proposed")) {
        return new Response(JSON.stringify(proposed), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (u.includes("gamma-api.polymarket.com")) {
        return new Response(JSON.stringify(markets), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response("not found", { status: 404 });
    };

    const hdr = { "x-telegram-bot-api-secret-token": tgEnv.SHARP_TG_WEBHOOK_SECRET };

    // 2) /start in private chat -> WebApp button + callbacks + Add to Group
    const startRes = await worker.fetch(
      jsonRequest("/tg/webhook", { update_id: 2, message: { chat: { id: 1001, type: "private" }, text: "/start" } }, hdr),
      tgEnv
    );
    assert.equal(startRes.status, 200);
    const startCall = tgCalls.at(-1);
    assert.equal(startCall.method, "sendMessage");
    assert.match(startCall.payload.text, /Sharp · Polymarket Radar/);
    assert.equal(
      startCall.payload.reply_markup.inline_keyboard[0][0].web_app.url,
      "https://sharp.monis.dpdns.org/tma"
    );
    assert.equal(startCall.payload.reply_markup.inline_keyboard[1][0].callback_data, "whales");
    assert.equal(startCall.payload.reply_markup.inline_keyboard[1][1].callback_data, "uma");
    assert.equal(startCall.payload.reply_markup.inline_keyboard[2][0].callback_data, "top");
    assert.match(startCall.payload.reply_markup.inline_keyboard[3][0].url, /startgroup=true/);

    // 3) /whales
    const whalesRes = await worker.fetch(
      jsonRequest("/tg/webhook", { update_id: 3, message: { chat: { id: 1001, type: "private" }, text: "/whales" } }, hdr),
      tgEnv
    );
    assert.equal(whalesRes.status, 200);
    const whalesCall = tgCalls.at(-1);
    assert.equal(whalesCall.method, "sendMessage");
    assert.match(whalesCall.payload.text, /Top 5 Live Polymarket Whale Prints/);
    assert.equal(whalesCall.payload.reply_markup.inline_keyboard[0][1].callback_data, "whales");

    // 4) /clusters
    const clustersRes = await worker.fetch(
      jsonRequest("/tg/webhook", { update_id: 4, message: { chat: { id: 1001, type: "private" }, text: "/clusters" } }, hdr),
      tgEnv
    );
    assert.equal(clustersRes.status, 200);
    assert.match(tgCalls.at(-1).payload.text, /Top 3 Multi-Wallet Convergence Clusters/);
    assert.match(tgCalls.at(-1).payload.text, /3 wallets/);

    // 5) /uma
    const umaRes = await worker.fetch(
      jsonRequest("/tg/webhook", { update_id: 5, message: { chat: { id: 1001, type: "private" }, text: "/uma" } }, hdr),
      tgEnv
    );
    assert.equal(umaRes.status, 200);
    const umaCall = tgCalls.at(-1);
    assert.match(umaCall.payload.text, /Active UMA Optimistic Oracle Radar/);
    assert.match(umaCall.payload.text, /Risk/);

    // 6) callback_query ("whales") -> answerCallbackQuery + editMessageText
    const cbRes = await worker.fetch(
      jsonRequest(
        "/tg/webhook",
        {
          update_id: 6,
          callback_query: {
            id: "cbq-1",
            data: "whales",
            message: { message_id: 55, chat: { id: 1001, type: "private" } }
          }
        },
        hdr
      ),
      tgEnv
    );
    assert.equal(cbRes.status, 200);
    assert.equal(tgCalls.at(-2).method, "answerCallbackQuery");
    assert.equal(tgCalls.at(-2).payload.callback_query_id, "cbq-1");
    assert.equal(tgCalls.at(-1).method, "editMessageText");
    assert.match(tgCalls.at(-1).payload.text, /Top 5 Live Polymarket Whale Prints/);

    // 7) inline_query -> answerInlineQuery with Quick Trade button
    const iqRes = await worker.fetch(
      jsonRequest(
        "/tg/webhook",
        {
          update_id: 7,
          inline_query: { id: "iq-99", query: "" }
        },
        hdr
      ),
      tgEnv
    );
    assert.equal(iqRes.status, 200);
    const iqCall = tgCalls.at(-1);
    assert.equal(iqCall.method, "answerInlineQuery");
    assert.equal(iqCall.payload.inline_query_id, "iq-99");
    assert.ok(iqCall.payload.results.length > 0);
    assert.equal(
      iqCall.payload.results[0].reply_markup.inline_keyboard[0][0].text,
      "⚡ Quick Trade on Sharp"
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

/* ------------------------------------------------------------------ */
/* Copy Whales: Leaderboard, Wallet Mirror, MCP & Telegram (v2.2.0)    */
/* ------------------------------------------------------------------ */

test("GET /api/leaderboard/whales, /api/wallet/mirror, MCP sharp_top_whales & sharp_mirror_wallet, and TG /top & /mirror", async () => {
  const origFetch = globalThis.fetch;
  const whaleAddr = "0xad5353afe30c2da57709e2704ef3ccdcf67eef24";
  const activeCode = "0xa5fb30003b1d2a747f6bfe19a75976b0ef9641641d351e20ee205c81adad1a88";
  const env = {
    POLY_BUILDER_CODE: activeCode,
    SHARP_TG_BOT_TOKEN: "test-bot-token",
    SHARP_TG_WEBHOOK_SECRET: "test-tg-secret-22"
  };
  let lbCalls = 0;
  let failLb = false;
  const tgCalls = [];

  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith("https://api.telegram.org/bot")) {
      const method = u.split("/").pop();
      tgCalls.push({ method, payload: JSON.parse(init.body || "{}") });
      return new Response(JSON.stringify({ ok: true, result: { message_id: 99 } }), { status: 200 });
    }
    if (u.startsWith("https://data-api.polymarket.com/v2/leaderboard")) {
      lbCalls += 1;
      if (failLb) return new Response("upstream down", { status: 503 });
      return new Response(
        JSON.stringify({
          data: [
            {
              rank: 1,
              user_id: whaleAddr,
              user_name: "xtxpleasecallme",
              pnl: 875890.42,
              volume: 4210000.1,
              x_username: "xtxwhale",
              verified: true
            },
            {
              rank: 2,
              user_id: "0x4bff30af91642dc7d2b19a8664378fe55c45fc26",
              user_name: "Sassy-Bucket",
              pnl: 2063635.98,
              volume: 14178183.24,
              verified: false
            }
          ]
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (u.startsWith("https://data-api.polymarket.com/v2/positions")) {
      return new Response(
        JSON.stringify({
          data: [
            {
              proxy_wallet: whaleAddr,
              token_id: "6638895201070039547671726076818069674458322142629985177641367819559425166288",
              opposite_token_id: "1111111111111111111111111111111111111111111111111111111111111111",
              condition_id: "0xa01d48a973e40770719dab42faf1aeae5da4376d9eca46e77265c7551d1be0f7",
              current_size: 25174.306,
              avg_price: 0.9415,
              entry_cost_usdc: 23701.6,
              current_price: 0.996,
              current_value: 25073.61,
              unrealized_pnl: 1370.29,
              total_pnl: 1370.29,
              percent_pnl: 5.78,
              status: "OPEN",
              redeemable: false,
              title: "Will Delcy Rodríguez be the leader of Venezuela end of 2026?",
              slug: "will-delcy-rodrguez-be-the-leader-of-venezuela-end-of-2026",
              event_slug: "venezuela-leader-end-of-2026",
              outcome: "No",
              opposite_outcome: "Yes",
              end_date: "2027-01-01",
              name: "xtxpleasecallme"
            },
            {
              proxy_wallet: whaleAddr,
              token_id: "999999999999",
              condition_id: "0x0000000000000000000000000000000000000000000000000000000000000001",
              current_size: 5000,
              avg_price: 0.5,
              current_price: 0.0,
              current_value: 0.0,
              unrealized_pnl: -2500,
              percent_pnl: -100,
              status: "REDEEMABLE",
              redeemable: true,
              title: "Expired resolved market",
              slug: "expired-market",
              outcome: "Yes",
              end_date: "2026-11-01"
            }
          ]
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    return new Response("not found", { status: 404 });
  };

  try {
    __resetLeaderboardCache();

    // 1) GET /api/leaderboard/whales
    const lbRes = await worker.fetch(new Request("https://sharp.monis.dpdns.org/api/leaderboard/whales?limit=15"), env);
    assert.equal(lbRes.status, 200);
    const lbBody = await lbRes.json();
    assert.equal(lbBody.ok, true);
    assert.equal(lbBody.version, "2.4.0");
    assert.equal(lbBody.count, 2);
    assert.equal(lbBody.whales[0].address, whaleAddr);
    assert.equal(lbBody.whales[0].name, "xtxpleasecallme");
    assert.equal(lbBody.builder.builderCode, activeCode);
    assert.equal(lbCalls, 1);

    // 2) Graceful fallback when upstream hiccups (different period with no cache -> degraded 200)
    failLb = true;
    const degradedRes = await worker.fetch(new Request("https://sharp.monis.dpdns.org/api/leaderboard/whales?period=day&limit=5"), env);
    assert.equal(degradedRes.status, 200);
    const degradedBody = await degradedRes.json();
    assert.equal(degradedBody.ok, true);
    assert.equal(degradedBody.degraded, true);
    assert.deepEqual(degradedBody.whales, []);
    failLb = false;

    // 3) GET /api/wallet/mirror validates address
    const badMirror = await worker.fetch(new Request("https://sharp.monis.dpdns.org/api/wallet/mirror?address=not-an-address"), env);
    assert.equal(badMirror.status, 400);
    const badBody = await badMirror.json();
    assert.equal(badBody.error.code, "invalid_address");

    // 4) GET /api/wallet/mirror returns live OPEN positions (filtering REDEEMABLE by default) with Quick Trade params
    const mirrorRes = await worker.fetch(new Request(`https://sharp.monis.dpdns.org/api/wallet/mirror?address=${whaleAddr}`), env);
    assert.equal(mirrorRes.status, 200);
    const mirrorBody = await mirrorRes.json();
    assert.equal(mirrorBody.ok, true);
    assert.equal(mirrorBody.count, 1);
    assert.equal(mirrorBody.summary.redeemableFiltered, 1);
    assert.equal(mirrorBody.positions[0].outcome, "No");
    assert.equal(mirrorBody.positions[0].quickTrade.tokenId, mirrorBody.positions[0].tokenId);
    assert.equal(mirrorBody.positions[0].quickTrade.side, "BUY");
    assert.equal(mirrorBody.builder.builderCodeActive, true);

    // 5) MCP /.well-known/mcp.json & sharp_top_whales + sharp_mirror_wallet (10 tools total)
    const wellKnown = await (await worker.fetch(new Request("https://sharp.monis.dpdns.org/.well-known/mcp.json"), env)).json();
    assert.equal(wellKnown.tools.length, 11);
    assert.ok(wellKnown.tools.includes("sharp_top_whales"));
    assert.ok(wellKnown.tools.includes("sharp_mirror_wallet"));

    const mcpTop = await (
      await worker.fetch(
        jsonRequest("/mcp", {
          jsonrpc: "2.0",
          id: 91,
          method: "tools/call",
          params: { name: "sharp_top_whales", arguments: { time_period: "week", limit: 2 } }
        }),
        env
      )
    ).json();
    assert.equal(mcpTop.result.structuredContent.count, 2);
    assert.equal(mcpTop.result.structuredContent.whales[0].address, whaleAddr);

    const mcpMirror = await (
      await worker.fetch(
        jsonRequest("/mcp", {
          jsonrpc: "2.0",
          id: 92,
          method: "tools/call",
          params: { name: "sharp_mirror_wallet", arguments: { address: whaleAddr, limit: 10 } }
        }),
        env
      )
    ).json();
    assert.equal(mcpMirror.result.structuredContent.count, 1);
    assert.equal(mcpMirror.result.structuredContent.positions[0].outcome, "No");

    // 6) Telegram /top, /mirror <0x...>, and mirror:<0x...> callback
    const hdr = { "x-telegram-bot-api-secret-token": "test-tg-secret-22" };
    const topTg = await worker.fetch(
      jsonRequest("/tg/webhook", { update_id: 201, message: { chat: { id: 555, type: "private" }, text: "/top" } }, hdr),
      env
    );
    assert.equal(topTg.status, 200);
    assert.match(tgCalls.at(-1).payload.text, /Top Weekly Profitable Polymarket Whales/);
    assert.equal(tgCalls.at(-1).payload.reply_markup.inline_keyboard[0][0].text, "⚡ Mirror on Sharp");

    const mirrorTg = await worker.fetch(
      jsonRequest("/tg/webhook", { update_id: 202, message: { chat: { id: 555, type: "private" }, text: `/mirror ${whaleAddr}` } }, hdr),
      env
    );
    assert.equal(mirrorTg.status, 200);
    assert.match(tgCalls.at(-1).payload.text, /Wallet Mirror/);
    assert.match(tgCalls.at(-1).payload.text, /Venezuela/);
    assert.equal(tgCalls.at(-1).payload.reply_markup.inline_keyboard[0][0].text, "⚡ Mirror on Sharp");
    assert.match(tgCalls.at(-1).payload.reply_markup.inline_keyboard[0][0].web_app.url, new RegExp(whaleAddr));

    // 7) HTML dashboard includes Copy Whales tab
    const html = await (await worker.fetch(new Request("https://sharp.monis.dpdns.org/"), env)).text();
    assert.match(html, /id="tab-copy"/);
    assert.match(html, /Copy Whales/);
    assert.match(html, /⚡ Mirror Trade/);

    // 8) Wallet mirror gracefully falls back to /v2/trades?user=... when /v2/positions returns 429
    __resetLeaderboardCache();
    const prevFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.startsWith("https://data-api.polymarket.com/v2/positions")) {
        return new Response("rate limited", { status: 429 });
      }
      if (u.startsWith("https://data-api.polymarket.com/v2/trades")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                proxy_wallet: whaleAddr,
                side: "BUY",
                token_id: "336967631385756346985276",
                condition_id: "0x7b04850fb051002dcf0ff0f81125732a8529f194ad01a6c3cc38141cf27a0a96",
                size: 500,
                price: 0.4,
                timestamp: 1798219777,
                title: "Will Canza launch a token by December 31, 2027?",
                slug: "will-canza-launch-a-token-by-december-31-2027",
                event_slug: "will-canza-launch-a-token-by",
                outcome: "Yes",
                name: "xtxpleasecallme"
              }
            ]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (u.startsWith("https://gamma-api.polymarket.com/markets")) {
        return new Response(
          JSON.stringify([
            {
              conditionId: "0x7b04850fb051002dcf0ff0f81125732a8529f194ad01a6c3cc38141cf27a0a96",
              closed: false,
              outcomes: JSON.stringify(["Yes", "No"]),
              outcomePrices: JSON.stringify(["0.55", "0.45"]),
              clobTokenIds: JSON.stringify(["336967631385756346985276", "99999999999999999999"]),
              endDate: "2027-12-31T00:00:00Z"
            }
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return prevFetch(url);
    };
    const fbRes = await worker.fetch(new Request(`https://sharp.monis.dpdns.org/api/wallet/mirror?address=${whaleAddr}`), env);
    assert.equal(fbRes.status, 200);
    const fbBody = await fbRes.json();
    assert.equal(fbBody.ok, true);
    assert.equal(fbBody.source, "polymarket_v2_trades_fallback");
    assert.equal(fbBody.count, 1);
    assert.equal(fbBody.positions[0].curPrice, 0.55);
    assert.equal(fbBody.positions[0].cashPnl, 75);
  } finally {
    globalThis.fetch = origFetch;
    __resetLeaderboardCache();
  }
});

/* ------------------------------------------------------------------ */
/* Programmatic SEO Pages & Dynamic Sitemap (v2.3.0)                  */
/* ------------------------------------------------------------------ */

test("programmatic SEO routes: /copy-whales, /uma-disputes, /whale/:addr, invalid /whale, /, and dynamic /sitemap.xml", async () => {
  const origFetch = globalThis.fetch;
  __resetLeaderboardCache();
  __resetOracleWatchCache();
  __resetPerpsCache();

  const w1 = "0xad5353afe30c2da57709e2704ef3ccdcf67eef24";
  const w2 = "0x1111111111111111111111111111111111111111";
  const xssName = 'Whale <script>alert("xss")</script> & Sons';

  try {
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.startsWith("https://data-api.polymarket.com/v2/leaderboard")) {
        return new Response(
          JSON.stringify({
            data: [
              { rank: 1, user_id: w1, user_name: xssName, pnl: 184520.5, volume: 1250000, verified: true },
              { rank: 2, user_id: w2, user_name: "AlphaDesk", pnl: 92400.25, volume: 640000, verified: false }
            ]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (u.startsWith("https://data-api.polymarket.com/v2/positions")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                token_id: "123456789",
                opposite_token_id: "987654321",
                condition_id: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                title: 'Will ETH hit $5,000 by <Q4>?',
                slug: "will-eth-hit-5000",
                event_slug: "will-eth-hit-5000",
                outcome: "Yes",
                current_size: 4000,
                avg_price: 0.42,
                current_price: 0.61,
                current_value: 2440,
                entry_cost_usdc: 1680,
                unrealized_pnl: 760,
                percent_pnl: 45.24,
                status: "OPEN",
                redeemable: false,
                end_date: "2026-12-31T00:00:00Z"
              }
            ]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (u.includes("uma_resolution_status=disputed")) {
        return new Response(
          JSON.stringify([
            {
              id: "uma-1",
              slug: "fed-rate-cut-dispute",
              question: 'Will the Fed cut rates in <March>?',
              umaResolutionStatus: "disputed",
              umaResolutionStatuses: '["proposed","disputed"]',
              outcomes: '["Yes","No"]',
              outcomePrices: '["0.52","0.48"]',
              volumeNum: 420000,
              liquidityNum: 85000
            }
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (u.includes("uma_resolution_status=proposed")) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      return new Response("not found", { status: 404 });
    };

    // 1) Home page includes SoftwareApplication JSON-LD and canonical
    const homeRes = await worker.fetch(request("/"), ENV);
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.match(homeHtml, /<link rel="canonical" href="https:\/\/sharp\.monis\.dpdns\.org\/">/);
    assert.match(homeHtml, /"@type":"SoftwareApplication"/);

    // 2) GET /copy-whales — server-rendered Top 15 weekly whales, escaped HTML, JSON-LD, deep-links, CLI
    const cwRes = await worker.fetch(request("/copy-whales"), ENV);
    assert.equal(cwRes.status, 200);
    assert.match(cwRes.headers.get("content-type") || "", /text\/html/);
    assert.match(cwRes.headers.get("content-security-policy") || "", /cloudflareinsights\.com/);
    const cwHtml = await cwRes.text();
    assert.match(cwHtml, /<link rel="canonical" href="https:\/\/sharp\.monis\.dpdns\.org\/copy-whales">/);
    assert.match(cwHtml, /"@type":"WebApplication"/);
    assert.match(cwHtml, /npx @moni73\/sharp-poly-cli top-whales/);
    assert.match(cwHtml, new RegExp(`/whale/${w1}`));
    assert.match(cwHtml, new RegExp(`/\\?tab=copy&wallet=${w1}`));
    assert.doesNotMatch(cwHtml, /<script>alert\("xss"\)<\/script>/);
    assert.match(cwHtml, /Whale &lt;script&gt;alert\(&quot;xss&quot;\)&lt;\/script&gt; &amp; Sons/);

    // 3) GET /uma-disputes — server-rendered UMA disputes with risk score, Quick Trade link, CLI
    const umaRes = await worker.fetch(request("/uma-disputes"), ENV);
    assert.equal(umaRes.status, 200);
    assert.match(umaRes.headers.get("content-type") || "", /text\/html/);
    const umaHtml = await umaRes.text();
    assert.match(umaHtml, /<link rel="canonical" href="https:\/\/sharp\.monis\.dpdns\.org\/uma-disputes">/);
    assert.match(umaHtml, /"@type":"WebApplication"/);
    assert.match(umaHtml, /npx @moni73\/sharp-poly-cli uma/);
    assert.match(umaHtml, /Will the Fed cut rates in &lt;March&gt;\?/);
    assert.match(umaHtml, /\/\?slug=fed-rate-cut-dispute/);
    assert.match(umaHtml, /\/100/);

    // 4) GET /whale/<valid> — ProfilePage JSON-LD, live open positions, PnL, Mirror CTA (supports mixed-case checksummed 0x...)
    const w1Checksum = "0x" + w1.slice(2).toUpperCase();
    const wRes = await worker.fetch(request(`/whale/${w1Checksum}`), ENV);
    assert.equal(wRes.status, 200);
    assert.match(wRes.headers.get("content-type") || "", /text\/html/);
    const wHtml = await wRes.text();
    assert.match(wHtml, new RegExp(`<link rel="canonical" href="https://sharp\\.monis\\.dpdns\\.org/whale/${w1}">`));
    assert.match(wHtml, /"@type":"ProfilePage"/);
    assert.match(wHtml, /Will ETH hit \$5,000 by &lt;Q4&gt;\?/);
    assert.match(wHtml, new RegExp(`/\\?tab=copy&wallet=${w1}`));
    assert.match(wHtml, /Mirror Positions on Sharp CLOB V2/);
    assert.match(wHtml, new RegExp(`npx @moni73/sharp-poly-cli mirror ${w1}`));

    // 5) GET /whale/<invalid> — clean HTML 400 with escaped segment
    const badRes = await worker.fetch(request("/whale/not-a-valid-address"), ENV);
    assert.equal(badRes.status, 400);
    assert.match(badRes.headers.get("content-type") || "", /text\/html/);
    const badHtml = await badRes.text();
    assert.match(badHtml, /Invalid Polymarket Wallet Address/);
    assert.match(badHtml, /\/copy-whales/);

    // 6) GET /sitemap.xml — dynamic valid XML with static + live whale URLs
    const smRes = await worker.fetch(request("/sitemap.xml"), ENV);
    assert.equal(smRes.status, 200);
    assert.match(smRes.headers.get("content-type") || "", /application\/xml/);
    const smXml = await smRes.text();
    assert.match(smXml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
    assert.match(smXml, /<loc>https:\/\/sharp\.monis\.dpdns\.org\/<\/loc>/);
    assert.match(smXml, /<loc>https:\/\/sharp\.monis\.dpdns\.org\/copy-whales<\/loc>/);
    assert.match(smXml, /<loc>https:\/\/sharp\.monis\.dpdns\.org\/uma-disputes<\/loc>/);
    assert.match(smXml, /<loc>https:\/\/sharp\.monis\.dpdns\.org\/perps<\/loc>/);
    assert.match(smXml, /<loc>https:\/\/sharp\.monis\.dpdns\.org\/tma<\/loc>/);
    assert.match(smXml, new RegExp(`<loc>https://sharp\\.monis\\.dpdns\\.org/whale/${w1}</loc>`));
    assert.match(smXml, new RegExp(`<loc>https://sharp\\.monis\\.dpdns\\.org/whale/${w2}</loc>`));

    // 7) GET /sitemap.xml fallback when upstream fails — still returns valid XML with 5 static routes
    __resetLeaderboardCache();
    __resetPerpsCache();
    globalThis.fetch = async () => {
      throw new Error("upstream_down");
    };
    const smFallbackRes = await worker.fetch(request("/sitemap.xml"), ENV);
    assert.equal(smFallbackRes.status, 200);
    const smFallbackXml = await smFallbackRes.text();
    const locs = smFallbackXml.match(/<loc>[^<]+<\/loc>/g) || [];
    assert.equal(locs.length, 5);
    assert.match(smFallbackXml, /<loc>https:\/\/sharp\.monis\.dpdns\.org\/copy-whales<\/loc>/);
    assert.match(smFallbackXml, /<loc>https:\/\/sharp\.monis\.dpdns\.org\/uma-disputes<\/loc>/);
    assert.match(smFallbackXml, /<loc>https:\/\/sharp\.monis\.dpdns\.org\/perps<\/loc>/);
    assert.match(smFallbackXml, /<loc>https:\/\/sharp\.monis\.dpdns\.org\/tma<\/loc>/);
  } finally {
    globalThis.fetch = origFetch;
    __resetLeaderboardCache();
    __resetOracleWatchCache();
    __resetPerpsCache();
  }
});

test("Wave 37A conversion UX: mobile feed containment, hero Quick Trade CTA, and Polymarket fallback beside wallet connect", async () => {
  const res = await worker.fetch(new Request("https://sharp.monis.dpdns.org/"), ENV);
  assert.equal(res.status, 200);
  assert.ok(res.headers.get("content-security-policy")?.includes("default-src 'self'"));
  const html = await res.text();
  assert.match(html, /\.feed\{min-width:0;max-width:100%\}/);
  assert.match(html, /\.feed-switcher\{[^}]*flex-wrap:wrap[^}]*max-width:100%[^}]*min-width:0/);
  assert.match(html, /id="hero-qt-btn"[^>]*data-action="hero-quick-trade"/);
  assert.match(html, /⚡ Quick Trade \(CLOB V2\)/);
  const connectIdx = html.indexOf('id="qt-connect-btn"');
  const polyIdx = html.indexOf('id="qt-poly-link"');
  const submitIdx = html.indexOf('id="qt-submit-btn"');
  assert.ok(connectIdx > 0 && polyIdx > connectIdx && submitIdx > polyIdx, "qt-poly-link sits right beside qt-connect-btn");
});

/* ------------------------------------------------------------------ */
/* Polymarket Perps (89) — API, Fallback, SEO, MCP & Telegram (v2.4.0)*/
/* ------------------------------------------------------------------ */

test("Polymarket Perps: GET /api/perps, direct upstream fallback, GET /perps SSR, MCP sharp_perps_funding, and TG /perps", async () => {
  const origFetch = globalThis.fetch;
  __resetPerpsCache();

  const mockMarkets = [
    {
      instrumentId: 99,
      symbol: "H100-USD",
      displaySymbol: "H100-USD",
      baseAsset: "H100",
      category: "commodity",
      markPrice: 2.662,
      indexPrice: 2.69,
      lastPrice: 2.664,
      openInterestBase: 16000,
      oiUsd: 42592,
      longCount: 34,
      shortCount: 28,
      fundingRate1h: -0.00050636,
      fundingAprPct: -443.57,
      fundingInterval: "1h",
      intervalHours: 1,
      maxLeverage: 3
    },
    {
      instrumentId: 88,
      symbol: "OPENAI-USD",
      displaySymbol: "OPENAI-USD<script>alert(1)</script>",
      baseAsset: "OPENAI",
      category: "pre_ipo",
      markPrice: 300.5,
      indexPrice: 300.0,
      lastPrice: 300.5,
      openInterestBase: 5000,
      oiUsd: 1502500,
      longCount: 120,
      shortCount: 45,
      fundingRate1h: 0.000219,
      fundingAprPct: 191.84,
      fundingInterval: "1h",
      intervalHours: 1,
      maxLeverage: 5
    },
    {
      instrumentId: 10,
      symbol: "BTC-USD",
      displaySymbol: "BTC-USD",
      baseAsset: "BTC",
      category: "crypto",
      markPrice: 95000,
      indexPrice: 95010,
      lastPrice: 95005,
      openInterestBase: 85,
      oiUsd: 8075000,
      longCount: 600,
      shortCount: 310,
      fundingRate1h: 0.0000125,
      fundingAprPct: 10.95,
      fundingInterval: "1h",
      intervalHours: 1,
      maxLeverage: 50
    },
    {
      instrumentId: 20,
      symbol: "NVDA-USD",
      displaySymbol: "NVDA-USD",
      baseAsset: "NVDA",
      category: "equity",
      markPrice: 140.25,
      indexPrice: 140.2,
      lastPrice: 140.25,
      openInterestBase: 10000,
      oiUsd: 1402500,
      longCount: 95,
      shortCount: 40,
      fundingRate1h: -0.00008,
      fundingAprPct: -70.08,
      fundingInterval: "1h",
      intervalHours: 1,
      maxLeverage: 10
    },
    {
      instrumentId: 1,
      symbol: "SP500-USD",
      displaySymbol: "USA500-USD",
      baseAsset: "SP500",
      category: "index",
      markPrice: 7404.1,
      indexPrice: 7405.2,
      lastPrice: 7403.4,
      openInterestBase: 136.7,
      oiUsd: 1012140.47,
      longCount: 233,
      shortCount: 93,
      fundingRate1h: 0.00000625,
      fundingAprPct: 5.48,
      fundingInterval: "1h",
      intervalHours: 1,
      maxLeverage: 50
    },
    {
      instrumentId: 100,
      symbol: "B300-USD",
      displaySymbol: "B300-USD",
      baseAsset: "B300",
      category: "commodity",
      markPrice: 9.85,
      indexPrice: 9.9,
      lastPrice: 9.85,
      openInterestBase: 2600,
      oiUsd: 25610,
      longCount: 17,
      shortCount: 7,
      fundingRate1h: -0.00024013,
      fundingAprPct: -210.35,
      fundingInterval: "1h",
      intervalHours: 1,
      maxLeverage: 3
    }
  ];

  const tgCalls = [];
  const tgEnv = {
    ...ENV,
    SHARP_TG_BOT_TOKEN: "test-bot-token",
    SHARP_TG_WEBHOOK_SECRET: "tg-secret-perps"
  };

  globalThis.fetch = async (url, opts) => {
    const s = String(url);
    if (s.startsWith("https://funding.monis.dpdns.org/api/polymarket-perps")) {
      return new Response(
        JSON.stringify({
          ok: true,
          venue: "polymarket_perps",
          fetchedAt: "2026-12-25T20:50:00.000Z",
          totalMarkets: mockMarkets.length,
          markets: mockMarkets
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (s.startsWith("https://api.telegram.org/bot")) {
      const method = s.split("/").pop();
      const payload = JSON.parse(opts.body);
      tgCalls.push({ method, payload });
      return new Response(JSON.stringify({ ok: true, result: { message_id: 99 } }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    throw new Error(`unexpected fetch: ${s}`);
  };

  try {
    // 1) GET /api/perps default (sorted by |APR|, CORS *)
    const resAll = await worker.fetch(request("/api/perps"), ENV);
    assert.equal(resAll.status, 200);
    assert.equal(resAll.headers.get("access-control-allow-origin"), "*");
    const bodyAll = await resAll.json();
    assert.equal(bodyAll.ok, true);
    assert.equal(bodyAll.version, "2.4.0");
    assert.equal(bodyAll.source, "funding_radar");
    assert.equal(bodyAll.totalMarkets, 6);
    assert.equal(bodyAll.markets[0].symbol, "H100-USD");
    assert.equal(bodyAll.markets[1].symbol, "B300-USD");
    assert.equal(bodyAll.markets[2].symbol, "OPENAI-USD");

    // 2) GET /api/perps filtering & sorting (?category=pre_ipo, ?sort=oi, ?symbol=H100, ?limit=2)
    const resCat = await worker.fetch(request("/api/perps?category=pre_ipo&limit=5"), ENV);
    assert.equal(resCat.status, 200);
    const bodyCat = await resCat.json();
    assert.equal(bodyCat.count, 1);
    assert.equal(bodyCat.markets[0].symbol, "OPENAI-USD");

    const resOi = await worker.fetch(request("/api/perps?sort=oi&limit=2"), ENV);
    assert.equal(resOi.status, 200);
    const bodyOi = await resOi.json();
    assert.equal(bodyOi.count, 2);
    assert.equal(bodyOi.markets[0].symbol, "BTC-USD");
    assert.equal(bodyOi.markets[1].symbol, "OPENAI-USD");

    const resSym = await worker.fetch(request("/api/perps?symbol=nvda"), ENV);
    const bodySym = await resSym.json();
    assert.equal(bodySym.count, 1);
    assert.equal(bodySym.markets[0].symbol, "NVDA-USD");

    const resBadSort = await worker.fetch(request("/api/perps?sort=bogus"), ENV);
    assert.equal(resBadSort.status, 400);

    // 3) GET /perps SSR SEO page (dark theme, escHtml XSS protection, canonical, OG, JSON-LD, links, CLI)
    const pageRes = await worker.fetch(request("/perps"), ENV);
    assert.equal(pageRes.status, 200);
    const pageHtml = await pageRes.text();
    assert.match(pageHtml, /<title>Polymarket Perps Funding Rates &amp; Open Interest/);
    assert.match(pageHtml, /<link rel="canonical" href="https:\/\/sharp\.monis\.dpdns\.org\/perps">/);
    assert.match(pageHtml, /property="og:url" content="https:\/\/sharp\.monis\.dpdns\.org\/perps"/);
    assert.match(pageHtml, /"@type":"WebApplication"/);
    assert.match(pageHtml, /Top 25 Polymarket Perps by \|Funding APR\|/);
    assert.match(pageHtml, /Top 25 Polymarket Perps by Open Interest \(OI USD\)/);
    assert.match(pageHtml, /npx @moni73\/sharp-poly-cli perps/);
    assert.match(pageHtml, /href="\/copy-whales"/);
    assert.match(pageHtml, /href="\/uma-disputes"/);
    assert.match(pageHtml, /href="\/\?tab=perps"/);
    assert.match(pageHtml, /https:\/\/funding\.monis\.dpdns\.org\/polymarket-perps-funding/);
    assert.doesNotMatch(pageHtml, /<script>alert\(1\)<\/script>/i);
    assert.match(pageHtml, /OPENAI-USD&lt;script&gt;alert\(1\)&lt;\/script&gt;/i);

    // 4) MCP 11th tool sharp_perps_funding & /.well-known/mcp.json
    const wkRes = await worker.fetch(request("/.well-known/mcp.json"), ENV);
    const wk = await wkRes.json();
    assert.equal(wk.tools.length, 11);
    assert.ok(wk.tools.includes("sharp_perps_funding"));

    const mcpRes = await worker.fetch(
      jsonRequest("/mcp", {
        jsonrpc: "2.0",
        id: 42,
        method: "tools/call",
        params: {
          name: "sharp_perps_funding",
          arguments: { category: "commodity", sort: "apr", limit: 5 }
        }
      }),
      ENV
    );
    assert.equal(mcpRes.status, 200);
    const mcpBody = await mcpRes.json();
    assert.equal(mcpBody.result.isError, false);
    const sc = mcpBody.result.structuredContent;
    assert.equal(sc.tier, "free");
    assert.equal(sc.category, "commodity");
    assert.equal(sc.count, 2);
    assert.equal(sc.markets[0].symbol, "H100-USD");

    // 5) Telegram /perps command & callback_data: "perps"
    const tgHdr = { "x-telegram-bot-api-secret-token": "tg-secret-perps" };
    const tgCmdRes = await worker.fetch(
      jsonRequest("/tg/webhook", { update_id: 501, message: { chat: { id: 777, type: "private" }, text: "/perps" } }, tgHdr),
      tgEnv
    );
    assert.equal(tgCmdRes.status, 200);
    assert.equal((await tgCmdRes.json()).handled, "command:perps");
    const sendCall = tgCalls.find((c) => c.method === "sendMessage");
    assert.ok(sendCall);
    assert.match(sendCall.payload.text, /Top 5 Polymarket Perps by \|Funding APR\|/);
    assert.match(sendCall.payload.text, /H100-USD/);
    assert.equal(
      sendCall.payload.reply_markup.inline_keyboard[0][0].text,
      "⚡ Open Perps & Quick Trade"
    );
    assert.equal(
      sendCall.payload.reply_markup.inline_keyboard[0][0].web_app.url,
      "https://sharp.monis.dpdns.org/tma?tab=perps"
    );
    assert.equal(sendCall.payload.reply_markup.inline_keyboard[0][1].callback_data, "perps");

    tgCalls.length = 0;
    const tgCbRes = await worker.fetch(
      jsonRequest(
        "/tg/webhook",
        {
          update_id: 502,
          callback_query: {
            id: "cb-perps-1",
            data: "perps",
            message: { message_id: 55, chat: { id: 777, type: "private" } }
          }
        },
        tgHdr
      ),
      tgEnv
    );
    assert.equal(tgCbRes.status, 200);
    assert.equal((await tgCbRes.json()).handled, "callback:perps");
    assert.ok(tgCalls.some((c) => c.method === "answerCallbackQuery"));
    assert.ok(tgCalls.some((c) => c.method === "editMessageText" && /H100-USD/.test(c.payload.text)));

    // 6) Dashboard HTML (Web & TMA) contains Perps (89) tab & panel
    const dashHtml = await (await worker.fetch(request("/"), ENV)).text();
    assert.match(dashHtml, /id="tab-perps"/);
    assert.match(dashHtml, /id="panel-perps"/);
    assert.match(dashHtml, /Perps \(89\)/);
    assert.match(dashHtml, /https:\/\/funding\.monis\.dpdns\.org\/polymarket-perps-funding/);

    // 7) Fallback directly to api.perpetuals.polymarket.com when Funding Radar fails
    __resetPerpsCache();
    globalThis.fetch = async (url) => {
      const s = String(url);
      if (s.startsWith("https://funding.monis.dpdns.org/")) {
        return new Response("upstream_error", { status: 502 });
      }
      if (s.startsWith("https://api.perpetuals.polymarket.com/v1/info/instruments")) {
        return new Response(
          JSON.stringify([
            {
              instrument_id: 99,
              symbol: "H100-USD",
              display_symbol: "H100-USD",
              base_asset: "H100",
              category: "commodity",
              funding_interval: "1h",
              max_leverage: 3
            }
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (s.startsWith("https://api.perpetuals.polymarket.com/v1/info/tickers")) {
        return new Response(
          JSON.stringify([
            {
              instrument_id: 99,
              symbol: "H100-USD",
              mark_price: "2.662",
              index_price: "2.69",
              last_price: "2.664",
              open_interest: "15000",
              long_count: 34,
              short_count: 28,
              funding_rate: "-0.00050636"
            }
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      throw new Error(`unexpected fallback fetch: ${s}`);
    };
    const fbData = await loadPolymarketPerps(ENV, { useCache: false });
    assert.equal(fbData.ok, true);
    assert.equal(fbData.source, "polymarket_perps_direct");
    assert.equal(fbData.totalMarkets, 1);
    assert.equal(fbData.markets[0].symbol, "H100-USD");
    assert.equal(fbData.markets[0].fundingAprPct, -443.57);
    assert.equal(fbData.markets[0].oiUsd, 39930);
  } finally {
    globalThis.fetch = origFetch;
    __resetPerpsCache();
  }
});

test("Programmatic Perps SEO: GET /perps/<symbol>, case-insensitive canonicalization, 404 handling, /perps links, and expanded /sitemap.xml", async () => {
  const origFetch = globalThis.fetch;
  __resetPerpsCache();
  __resetLeaderboardCache();

  const w1 = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const seoMarkets = [
    {
      instrumentId: 88,
      symbol: "OPENAI-USD",
      displaySymbol: "OPENAI-USD<script>alert(1)</script>",
      baseAsset: "OPENAI",
      category: "pre_ipo",
      markPrice: 300.5,
      indexPrice: 300.0,
      lastPrice: 300.5,
      openInterestBase: 5000,
      oiUsd: 1502500,
      longCount: 120,
      shortCount: 45,
      fundingRate1h: 0.000219,
      fundingAprPct: 191.84,
      fundingInterval: "1h",
      intervalHours: 1,
      maxLeverage: 5
    },
    {
      instrumentId: 89,
      symbol: "DEEPSEEK-USD",
      displaySymbol: "DEEPSEEK-USD",
      baseAsset: "DEEPSEEK",
      category: "pre_ipo",
      markPrice: 48.25,
      indexPrice: 48.1,
      lastPrice: 48.25,
      openInterestBase: 12000,
      oiUsd: 579000,
      longCount: 64,
      shortCount: 32,
      fundingRate1h: 0.00011,
      fundingAprPct: 96.36,
      fundingInterval: "1h",
      intervalHours: 1,
      maxLeverage: 3
    },
    {
      instrumentId: 90,
      symbol: "ANDURIL-USD",
      displaySymbol: "ANDURIL-USD",
      baseAsset: "ANDURIL",
      category: "pre_ipo",
      markPrice: 62.0,
      indexPrice: 62.0,
      lastPrice: 62.0,
      openInterestBase: 4000,
      oiUsd: 248000,
      longCount: 28,
      shortCount: 14,
      fundingRate1h: -0.00005,
      fundingAprPct: -43.8,
      fundingInterval: "1h",
      intervalHours: 1,
      maxLeverage: 3
    },
    {
      instrumentId: 99,
      symbol: "H100-USD",
      displaySymbol: "H100-USD",
      baseAsset: "H100",
      category: "commodity",
      markPrice: 2.64,
      indexPrice: 2.68,
      lastPrice: 2.64,
      openInterestBase: 19673,
      oiUsd: 51938.81,
      longCount: 30,
      shortCount: 30,
      fundingRate1h: -0.00096013,
      fundingAprPct: -841.07,
      fundingInterval: "1h",
      intervalHours: 1,
      maxLeverage: 3
    },
    {
      instrumentId: 101,
      symbol: "B200-USD",
      displaySymbol: "B200-USD",
      baseAsset: "B200",
      category: "commodity",
      markPrice: 7.75,
      indexPrice: 7.78,
      lastPrice: 7.75,
      openInterestBase: 4479,
      oiUsd: 34715.62,
      longCount: 20,
      shortCount: 14,
      fundingRate1h: -0.00020833,
      fundingAprPct: -182.5,
      fundingInterval: "1h",
      intervalHours: 1,
      maxLeverage: 3
    }
  ];
  // Add 45 extra synthetic equity/crypto markets so total > 40 to verify sitemap top-40 cap + flagship guarantee
  for (let i = 1; i <= 45; i += 1) {
    seoMarkets.push({
      instrumentId: 200 + i,
      symbol: `ASSET${i}-USD`,
      displaySymbol: `ASSET${i}-USD`,
      baseAsset: `ASSET${i}`,
      category: i % 2 === 0 ? "equity" : "crypto",
      markPrice: 100 + i,
      indexPrice: 100 + i,
      lastPrice: 100 + i,
      openInterestBase: 10 * i,
      oiUsd: 1000 * i,
      longCount: 10 + i,
      shortCount: 5 + i,
      fundingRate1h: 0.000001 * i,
      fundingAprPct: Number((0.000001 * i * 24 * 365 * 100).toFixed(2)),
      fundingInterval: "1h",
      intervalHours: 1,
      maxLeverage: 10
    });
  }

  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.startsWith("https://funding.monis.dpdns.org/api/polymarket-perps")) {
      return new Response(
        JSON.stringify({
          ok: true,
          venue: "polymarket_perps",
          fetchedAt: "2026-12-25T21:30:00.000Z",
          totalMarkets: seoMarkets.length,
          markets: seoMarkets
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (s.startsWith("https://data-api.polymarket.com/v2/leaderboard")) {
      return new Response(
        JSON.stringify({ data: [{ rank: 1, user_id: w1, user_name: "WhaleAlpha", pnl: 50000, volume: 400000, verified: true }] }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    throw new Error(`unexpected fetch: ${s}`);
  };

  try {
    // 1) GET /perps/OPENAI-USD — 200, canonical, SEO title, inline SVG favicon, WebPage+FAQPage JSON-LD, stats, related links, CTAs, XSS escaping
    const res = await worker.fetch(request("/perps/OPENAI-USD"), ENV);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") || "", /text\/html/);
    const html = await res.text();
    assert.match(
      html,
      /<title>OPENAI-USD Polymarket Perp Funding Rate \(\+191\.84% APR\), Mark Price &amp; OI \| Sharp<\/title>/
    );
    assert.match(html, /<link rel="canonical" href="https:\/\/sharp\.monis\.dpdns\.org\/perps\/OPENAI-USD">/);
    assert.match(html, /property="og:url" content="https:\/\/sharp\.monis\.dpdns\.org\/perps\/OPENAI-USD"/);
    assert.match(html, /name="twitter:title"/);
    assert.match(html, /<link rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml,/);
    assert.match(html, /"@type":"WebPage"/);
    assert.match(html, /"@type":"FAQPage"/);
    assert.match(html, /What is the live Polymarket funding rate for OPENAI-USD\?/);
    assert.match(html, /How much open interest is on OPENAI-USD\?/);
    assert.match(html, /How do I query OPENAI-USD via CLI or MCP\?/);
    assert.match(html, /\$300\.500/);
    assert.match(html, /\+0\.0219%/);
    assert.match(html, /\+191\.84%/);
    assert.match(html, /120L<\/span> \/ <span class="neg">45S/);
    assert.match(html, /2\.67x L\/S/);
    assert.match(html, /Pre-IPO/);
    assert.match(html, /href="\/perps\/DEEPSEEK-USD"/);
    assert.match(html, /href="\/perps\/ANDURIL-USD"/);
    assert.match(html, /href="https:\/\/sharp\.monis\.dpdns\.org\/\?tab=perps"/);
    assert.match(html, /href="https:\/\/sharp\.monis\.dpdns\.org\/copy-whales"/);
    assert.match(html, /https:\/\/funding\.monis\.dpdns\.org\/polymarket-perps-funding/);
    assert.match(html, /npx @moni73\/sharp-poly-cli perps --symbol OPENAI-USD/);
    assert.match(html, /sharp_perps_funding/);
    assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/i);
    assert.match(html, /OPENAI-USD&lt;script&gt;alert\(1\)&lt;\/script&gt;/i);

    // 2) Case-insensitive GET /perps/openai-usd canonicalizes to /perps/OPENAI-USD
    const lowerRes = await worker.fetch(request("/perps/openai-usd"), ENV);
    assert.equal(lowerRes.status, 200);
    const lowerHtml = await lowerRes.text();
    assert.match(lowerHtml, /<link rel="canonical" href="https:\/\/sharp\.monis\.dpdns\.org\/perps\/OPENAI-USD">/);
    assert.match(lowerHtml, /<h1>OPENAI-USD Polymarket Perp<\/h1>/);

    // 3) Unknown GET /perps/NONEXISTENT-999 returns clean 404 HTML linking back to /perps
    const nfRes = await worker.fetch(request("/perps/NONEXISTENT-999"), ENV);
    assert.equal(nfRes.status, 404);
    assert.match(nfRes.headers.get("content-type") || "", /text\/html/);
    const nfHtml = await nfRes.text();
    assert.match(nfHtml, /Perp Market Not Found/);
    assert.match(nfHtml, /NONEXISTENT-999/);
    assert.match(nfHtml, /href="\/perps"/);
    assert.match(nfHtml, /noindex/);

    // 4) Invalid symbol with XSS payload returns clean escaped 404 HTML
    const xssRes = await worker.fetch(request("/perps/%3Cscript%3Ealert(1)%3C/script%3E"), ENV);
    assert.equal(xssRes.status, 404);
    const xssHtml = await xssRes.text();
    assert.doesNotMatch(xssHtml, /<script>alert\(1\)<\/script>/i);
    assert.match(xssHtml, /href="\/perps"/);

    // 5) GET /perps directory links rows directly to /perps/<SYMBOL>
    const dirRes = await worker.fetch(request("/perps"), ENV);
    assert.equal(dirRes.status, 200);
    const dirHtml = await dirRes.text();
    assert.match(dirHtml, /href="\/perps\/OPENAI-USD"/);
    assert.match(dirHtml, /href="\/perps\/H100-USD"/);
    assert.match(dirHtml, /href="\/perps\/B200-USD"/);

    // 6) GET /sitemap.xml includes top 40 /perps/<SYMBOL> URLs including Pre-IPO & GPU flagships
    const smRes = await worker.fetch(request("/sitemap.xml"), ENV);
    assert.equal(smRes.status, 200);
    const smXml = await smRes.text();
    const perpLocs = smXml.match(/<loc>https:\/\/sharp\.monis\.dpdns\.org\/perps\/[^<]+<\/loc>/g) || [];
    assert.equal(perpLocs.length, 40, `expected 40 perp URLs in sitemap, got ${perpLocs.length}`);
    assert.match(smXml, /<loc>https:\/\/sharp\.monis\.dpdns\.org\/perps\/OPENAI-USD<\/loc>/);
    assert.match(smXml, /<loc>https:\/\/sharp\.monis\.dpdns\.org\/perps\/DEEPSEEK-USD<\/loc>/);
    assert.match(smXml, /<loc>https:\/\/sharp\.monis\.dpdns\.org\/perps\/ANDURIL-USD<\/loc>/);
    assert.match(smXml, /<loc>https:\/\/sharp\.monis\.dpdns\.org\/perps\/H100-USD<\/loc>/);
    assert.match(smXml, /<loc>https:\/\/sharp\.monis\.dpdns\.org\/perps\/B200-USD<\/loc>/);
    assert.match(smXml, new RegExp(`<loc>https://sharp\\.monis\\.dpdns\\.org/whale/${w1}</loc>`));
  } finally {
    globalThis.fetch = origFetch;
    __resetPerpsCache();
    __resetLeaderboardCache();
  }
});

test("GET /api/wallet/mirror degrades gracefully to HTTP 200 on upstream 429/503, serves stale KV up to 24h, prewarms top 5, and serves IndexNow key", async () => {
  const origFetch = globalThis.fetch;
  __resetLeaderboardCache();
  const activeCode = "0xa5fb30003b1d2a747f6bfe19a75976b0ef9641641d351e20ee205c81adad1a88";
  const addrA = "0x4bff30af91642dc7d2b19a8664378fe55c45fc26";
  const addrB = "0x2222222222222222222222222222222222222222";

  try {
    // 1) Upstream 429 on /v2/positions + 503 on /v2/trades with NO KV snapshot -> polite 1 retry + graceful HTTP 200 degraded response
    let posAttempts = 0;
    let tradeAttempts = 0;
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.startsWith("https://data-api.polymarket.com/v2/positions")) {
        posAttempts += 1;
        return new Response("too many requests", { status: 429 });
      }
      if (u.startsWith("https://data-api.polymarket.com/v2/trades")) {
        tradeAttempts += 1;
        return new Response("service unavailable", { status: 503 });
      }
      throw new Error(`unexpected fetch: ${u}`);
    };
    const { kv: emptyKv } = makeMockKv();
    const envNoSnap = { POLY_BUILDER_CODE: activeCode, SHARP_KV: emptyKv };
    const degradedRes = await worker.fetch(
      new Request(`https://sharp.monis.dpdns.org/api/wallet/mirror?address=${addrA}&limit=3`),
      envNoSnap
    );
    assert.equal(degradedRes.status, 200);
    assert.equal(degradedRes.headers.get("cache-control"), "no-store");
    assert.equal(posAttempts, 2, "expected 1 polite retry on 429");
    assert.equal(tradeAttempts, 2, "expected 1 polite retry on 503");
    const degradedBody = await degradedRes.json();
    assert.equal(degradedBody.ok, true);
    assert.equal(degradedBody.degraded, true);
    assert.deepEqual(degradedBody.positions, []);
    assert.equal(degradedBody.positionCount, 0);
    assert.equal(degradedBody.warning, "Polymarket Data API temporarily rate-limited; retry shortly");
    assert.equal(degradedBody.retryAfterSec, 30);
    assert.equal(degradedBody.builder.builderCodeActive, true);

    // 2) Stale KV hit (6h old, well within 24h TTL) returns HTTP 200 with cached positions when upstream 429s
    __resetLeaderboardCache();
    const { kv: staleKv, map: staleMap } = makeMockKv();
    const staleSavedAt = Date.now() - 6 * 60 * 60 * 1000;
    const kvKey = `mirror:v1:${addrB}:CURRENT_VALUE:0`;
    staleMap.set(
      kvKey,
      JSON.stringify({
        savedAt: staleSavedAt,
        meta: {
          ok: true,
          address: addrB,
          shortAddress: "0x2222…2222",
          name: "StaleWhale",
          sortBy: "CURRENT_VALUE",
          source: "polymarket_v2_positions",
          summary: {
            openPositions: 1,
            totalFetched: 1,
            redeemableFiltered: 0,
            totalValueUsd: 1200,
            totalCostUsd: 1000,
            totalUnrealizedPnlUsd: 200
          },
          updatedAt: new Date(staleSavedAt).toISOString()
        },
        positions: [
          {
            tokenId: "987654321",
            title: "Will ETH close above $5k?",
            outcome: "Yes",
            size: 2000,
            curPrice: 0.6,
            currentValueUsd: 1200,
            cashPnl: 200
          }
        ]
      })
    );
    const envStale = { POLY_BUILDER_CODE: activeCode, SHARP_KV: staleKv };
    const staleRes = await worker.fetch(
      new Request(`https://sharp.monis.dpdns.org/api/wallet/mirror?address=${addrB}&limit=5`),
      envStale
    );
    assert.equal(staleRes.status, 200);
    const staleBody = await staleRes.json();
    assert.equal(staleBody.ok, true);
    assert.equal(staleBody.degraded, false);
    assert.equal(staleBody.stale, true);
    assert.equal(staleBody.cached, true);
    assert.equal(staleBody.source, "kv_cache");
    assert.equal(staleBody.positionCount, 1);
    assert.equal(staleBody.positions[0].title, "Will ETH close above $5k?");

    // 3) Stale-while-revalidate via ctx.waitUntil serves stale KV immediately without blocking
    __resetLeaderboardCache();
    const waitPromises = [];
    const swrRes = await worker.fetch(
      new Request(`https://sharp.monis.dpdns.org/api/wallet/mirror?address=${addrB}&limit=5`),
      envStale,
      { waitUntil: (p) => waitPromises.push(p) }
    );
    assert.equal(swrRes.status, 200);
    const swrBody = await swrRes.json();
    assert.equal(swrBody.stale, true);
    assert.equal(swrBody.revalidating, true);
    assert.equal(swrBody.positionCount, 1);
    assert.equal(waitPromises.length, 1);
    await Promise.all(waitPromises);

    // 4) prewarmTopWhaleMirrors skips <30m fresh entries, bounds to top 5 whales, and stores 24h TTL
    __resetLeaderboardCache();
    const { kv: warmKv, map: warmMap } = makeMockKv();
    const putTtls = [];
    const trackingKv = {
      ...warmKv,
      async put(key, value, opts) {
        putTtls.push({ key, ttl: opts?.expirationTtl });
        return warmKv.put(key, value, opts);
      }
    };
    const whales = Array.from({ length: 7 }, (_, i) => ({
      address: `0x${String(i + 1).repeat(40)}`
    }));
    // Mark whale #1 fresh (5 min ago) so it should be skipped
    const freshAt = Date.now() - 5 * 60 * 1000;
    warmMap.set(
      `mirror:v1:${whales[0].address}:CURRENT_VALUE:0`,
      JSON.stringify({ savedAt: freshAt, meta: { ok: true, address: whales[0].address }, positions: [] })
    );
    const warmedAddrs = [];
    globalThis.fetch = async (url) => {
      const u = new URL(String(url));
      if (u.pathname === "/v2/positions") {
        warmedAddrs.push(u.searchParams.get("user"));
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      throw new Error(`unexpected warm fetch: ${url}`);
    };
    const warmStats = await prewarmTopWhaleMirrors(whales, { SHARP_KV: trackingKv }, { retryDelayMs: 1 });
    assert.equal(warmStats.checked, 5, "bounded to top 5 whales");
    assert.equal(warmStats.skippedFresh, 1, "skips whale fresh within 30 min");
    assert.equal(warmStats.warmed, 4, "warms the remaining 4 of top 5 whales");
    assert.equal(warmedAddrs.length, 4);
    assert.ok(putTtls.every((p) => p.ttl === 86400), "stores KV snapshots with 24h TTL");

    // 5) GET /a94e7c3f8b214d609e5f1a3c7d82b4e6.txt serves exact IndexNow verification key
    const idxRes = await worker.fetch(new Request("https://sharp.monis.dpdns.org/a94e7c3f8b214d609e5f1a3c7d82b4e6.txt"), envNoSnap);
    assert.equal(idxRes.status, 200);
    assert.equal(idxRes.headers.get("content-type"), "text/plain; charset=utf-8");
    assert.equal(await idxRes.text(), "a94e7c3f8b214d609e5f1a3c7d82b4e6");
  } finally {
    globalThis.fetch = origFetch;
    __resetLeaderboardCache();
  }
});

/* ------------------------------------------------------------------ */
/* Dynamic SVG OpenGraph Cards & Whale Mirror Deep Links (Wave 18A)   */
/* ------------------------------------------------------------------ */

test("Dynamic SVG OG cards (/og/default.svg, /og/perps/<sym>.svg, /og/whale/<addr>.svg), OG meta tags, and /whale Mirror Trade deep links", async () => {
  const origFetch = globalThis.fetch;
  __resetPerpsCache();
  __resetLeaderboardCache();
  __resetOracleWatchCache();

  const whaleAddr = "0x4bff30af91642dc7d2b19a8664378fe55c45fc26";
  const mockMarkets = [
    {
      symbol: "OPENAI-USD",
      displaySymbol: "OPENAI-USD",
      baseAsset: "OPENAI",
      category: "pre_ipo",
      markPrice: 245.5,
      indexPrice: 244.8,
      fundingRate1h: 0.00025,
      fundingAprPct: 219.0,
      oiUsd: 4_850_000,
      openInterestBase: 19755,
      longCount: 42,
      shortCount: 19,
      maxLeverage: 10
    },
    {
      symbol: "XSS-TEST",
      displaySymbol: "XSS-TEST",
      baseAsset: '<script>alert("x")</script>&Co',
      category: "pre_ipo",
      markPrice: 12.345,
      indexPrice: 12.3,
      fundingRate1h: -0.0001,
      fundingAprPct: -87.6,
      oiUsd: 120_000,
      longCount: 5,
      shortCount: 9,
      maxLeverage: 5
    }
  ];
  const mockPositions = [
    {
      asset: "111111111111",
      conditionId: "0x" + "a".repeat(64),
      title: 'Will <script>alert(1)</script> OpenAI IPO & hit $500B?',
      slug: "openai-ipo-500b",
      outcome: "Yes",
      size: 12000,
      avgPrice: 0.42,
      curPrice: 0.65,
      initialValue: 5040,
      currentValue: 7800,
      cashPnl: 2760,
      percentPnl: 54.76,
      endDate: "2026-12-31T00:00:00Z",
      name: 'Alpha <Whale> & Co'
    },
    {
      asset: "222222222222",
      conditionId: "0x" + "b".repeat(64),
      title: "Will BTC close above $120K?",
      slug: "btc-120k",
      outcome: "Yes",
      size: 5000,
      avgPrice: 0.50,
      curPrice: 0.60,
      initialValue: 2500,
      currentValue: 3000,
      cashPnl: 500,
      percentPnl: 20.0,
      endDate: "2026-12-31T00:00:00Z"
    }
  ];

  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("funding.monis.dpdns.org/api/polymarket-perps")) {
      return new Response(
        JSON.stringify({
          ok: true,
          venue: "polymarket_perps",
          totalMarkets: 89,
          markets: mockMarkets,
          updatedAt: "2026-12-25T12:00:00.000Z"
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (u.includes("/v2/positions")) {
      if (u.includes("0x9999999999999999999999999999999999999999")) {
        return new Response("rate limited", { status: 429 });
      }
      return new Response(JSON.stringify({ data: mockPositions }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    if (u.includes("/v2/trades")) {
      return new Response("rate limited", { status: 429 });
    }
    if (u.includes("/v2/leaderboard")) {
      return new Response(
        JSON.stringify({
          data: [{ rank: 1, proxyWallet: whaleAddr, userName: "TopWhale", pnl: 45000, vol: 200000 }]
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (u.includes("gamma-api.polymarket.com")) {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    throw new Error(`unexpected fetch in Wave 18A test: ${u}`);
  };

  try {
    const env = { PUBLIC_BASE_URL: "https://sharp.monis.dpdns.org" };

    // 1) GET /og/default.svg
    const defRes = await worker.fetch(new Request("https://sharp.monis.dpdns.org/og/default.svg"), env);
    assert.equal(defRes.status, 200);
    assert.equal(defRes.headers.get("content-type"), "image/svg+xml; charset=utf-8");
    assert.equal(defRes.headers.get("cache-control"), "public, max-age=120");
    const defSvg = await defRes.text();
    assert.match(defSvg, /<svg[^>]*width="1200"[^>]*height="630"/);
    assert.match(defSvg, /Polymarket Whale Radar/);
    assert.match(defSvg, /Copy Whales/);
    assert.match(defSvg, /89 Live Perps/);
    assert.match(defSvg, /CLOB V2 Quick Trade/);
    assert.match(defSvg, /sharp\.monis\.dpdns\.org/);

    // 2) GET /og/perps/OPENAI-USD.svg — live stats + category + APR + OI + L/S counts
    const perpRes = await worker.fetch(new Request("https://sharp.monis.dpdns.org/og/perps/OPENAI-USD.svg"), env);
    assert.equal(perpRes.status, 200);
    assert.equal(perpRes.headers.get("content-type"), "image/svg+xml; charset=utf-8");
    assert.equal(perpRes.headers.get("cache-control"), "public, max-age=120");
    const perpSvg = await perpRes.text();
    assert.match(perpSvg, /width="1200" height="630"/);
    assert.match(perpSvg, /OPENAI-USD/);
    assert.match(perpSvg, /Pre-IPO/);
    assert.match(perpSvg, /\$245\.500/);
    assert.match(perpSvg, /\+219\.00%/);
    assert.match(perpSvg, /\$4\.85M/);
    assert.match(perpSvg, /42L \/ 19S/);

    // 3) XSS escaping on /og/perps/XSS-TEST.svg and graceful fallback on unknown/invalid symbol
    const xssPerpRes = await worker.fetch(new Request("https://sharp.monis.dpdns.org/og/perps/XSS-TEST.svg"), env);
    assert.equal(xssPerpRes.status, 200);
    const xssPerpSvg = await xssPerpRes.text();
    assert.doesNotMatch(xssPerpSvg, /<script>/i);
    assert.match(xssPerpSvg, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;&amp;co/i);

    const unknownPerpRes = await worker.fetch(new Request("https://sharp.monis.dpdns.org/og/perps/UNKNOWN-999.svg"), env);
    assert.equal(unknownPerpRes.status, 200);
    assert.equal(unknownPerpRes.headers.get("content-type"), "image/svg+xml; charset=utf-8");
    const unknownPerpSvg = await unknownPerpRes.text();
    assert.match(unknownPerpSvg, /UNKNOWN-999/);
    assert.match(unknownPerpSvg, /89 LIVE PERPS/);

    const badPerpRes = await worker.fetch(new Request("https://sharp.monis.dpdns.org/og/perps/%3Cscript%3Ealert(1)%3C%2Fscript%3E.svg"), env);
    assert.equal(badPerpRes.status, 200);
    const badPerpSvg = await badPerpRes.text();
    assert.doesNotMatch(badPerpSvg, /<script>/i);
    assert.match(badPerpSvg, /POLYMARKET PERPS/);

    // 4) GET /og/whale/0x...svg — shortened wallet, open positions, total value, XSS-escaped top market, CTA
    const whaleOgRes = await worker.fetch(new Request(`https://sharp.monis.dpdns.org/og/whale/${whaleAddr}.svg`), env);
    assert.equal(whaleOgRes.status, 200);
    assert.equal(whaleOgRes.headers.get("content-type"), "image/svg+xml; charset=utf-8");
    assert.equal(whaleOgRes.headers.get("cache-control"), "public, max-age=120");
    const whaleOgSvg = await whaleOgRes.text();
    assert.match(whaleOgSvg, /width="1200" height="630"/);
    assert.match(whaleOgSvg, /0x4bff…fc26/);
    assert.match(whaleOgSvg, />2</);
    assert.match(whaleOgSvg, /\$10\.8K/);
    assert.doesNotMatch(whaleOgSvg, /<script>/i);
    assert.match(whaleOgSvg, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(whaleOgSvg, /Mirror Live on Sharp CLOB V2/);

    // Graceful fallback for degraded/rate-limited wallet and invalid wallet address
    const degradedWhaleRes = await worker.fetch(
      new Request("https://sharp.monis.dpdns.org/og/whale/0x9999999999999999999999999999999999999999.svg"),
      env
    );
    assert.equal(degradedWhaleRes.status, 200);
    assert.equal(degradedWhaleRes.headers.get("content-type"), "image/svg+xml; charset=utf-8");
    const degradedWhaleSvg = await degradedWhaleRes.text();
    assert.match(degradedWhaleSvg, /0x9999…9999/);
    assert.match(degradedWhaleSvg, /Mirror Live on Sharp CLOB V2/);

    const invalidWhaleRes = await worker.fetch(new Request("https://sharp.monis.dpdns.org/og/whale/not-an-addr.svg"), env);
    assert.equal(invalidWhaleRes.status, 200);
    const invalidWhaleSvg = await invalidWhaleRes.text();
    assert.match(invalidWhaleSvg, /Mirror Live on Sharp CLOB V2/);

    // 5) OG/Twitter meta tags wired across /, /perps, /perps/OPENAI-USD, /copy-whales, /uma-disputes, /whale/0x...
    const homeHtml = await (await worker.fetch(new Request("https://sharp.monis.dpdns.org/"), env)).text();
    assert.match(homeHtml, /<meta property="og:image" content="https:\/\/sharp\.monis\.dpdns\.org\/og\/default\.svg">/);
    assert.match(homeHtml, /<meta property="og:image:width" content="1200">/);
    assert.match(homeHtml, /<meta property="og:image:height" content="630">/);
    assert.match(homeHtml, /<meta name="twitter:card" content="summary_large_image">/);
    assert.match(homeHtml, /<meta name="twitter:image" content="https:\/\/sharp\.monis\.dpdns\.org\/og\/default\.svg">/);
    assert.match(homeHtml, /qs\.get\("whale"\)/, "page.html reads ?whale= deep-link parameter");

    for (const staticPath of ["/perps", "/copy-whales", "/uma-disputes"]) {
      const html = await (await worker.fetch(new Request(`https://sharp.monis.dpdns.org${staticPath}`), env)).text();
      assert.match(html, /<meta property="og:image" content="https:\/\/sharp\.monis\.dpdns\.org\/og\/default\.svg">/, staticPath);
      assert.match(html, /<meta property="og:image:width" content="1200">/, staticPath);
      assert.match(html, /<meta property="og:image:height" content="630">/, staticPath);
      assert.match(html, /<meta name="twitter:card" content="summary_large_image">/, staticPath);
      assert.match(html, /<meta name="twitter:image" content="https:\/\/sharp\.monis\.dpdns\.org\/og\/default\.svg">/, staticPath);
    }

    const perpPageHtml = await (await worker.fetch(new Request("https://sharp.monis.dpdns.org/perps/OPENAI-USD"), env)).text();
    assert.match(perpPageHtml, /<meta property="og:image" content="https:\/\/sharp\.monis\.dpdns\.org\/og\/perps\/OPENAI-USD\.svg">/);
    assert.match(perpPageHtml, /<meta property="og:image:width" content="1200">/);
    assert.match(perpPageHtml, /<meta property="og:image:height" content="630">/);
    assert.match(perpPageHtml, /<meta name="twitter:card" content="summary_large_image">/);
    assert.match(perpPageHtml, /<meta name="twitter:image" content="https:\/\/sharp\.monis\.dpdns\.org\/og\/perps\/OPENAI-USD\.svg">/);

    const whalePageHtml = await (await worker.fetch(new Request(`https://sharp.monis.dpdns.org/whale/${whaleAddr}`), env)).text();
    assert.match(whalePageHtml, new RegExp(`<meta property="og:image" content="https://sharp\\.monis\\.dpdns\\.org/og/whale/${whaleAddr}\\.svg">`));
    assert.match(whalePageHtml, /<meta property="og:image:width" content="1200">/);
    assert.match(whalePageHtml, /<meta property="og:image:height" content="630">/);
    assert.match(whalePageHtml, /<meta name="twitter:card" content="summary_large_image">/);
    assert.match(whalePageHtml, new RegExp(`<meta name="twitter:image" content="https://sharp\\.monis\\.dpdns\\.org/og/whale/${whaleAddr}\\.svg">`));

    // 6) Every rendered open position row on /whale/<addr> has a 1-click [⚡ Mirror Trade] link to /?tab=copy&whale=<addr>
    const mirrorLinkMatches = whalePageHtml.match(
      new RegExp(`href="https://sharp\\.monis\\.dpdns\\.org/\\?tab=copy&whale=${whaleAddr}">⚡ Mirror Trade</a>`, "g")
    );
    assert.equal(mirrorLinkMatches?.length, 2, "expected 1-click Mirror Trade deep-link on every rendered position row");
  } finally {
    globalThis.fetch = origFetch;
    __resetPerpsCache();
    __resetLeaderboardCache();
    __resetOracleWatchCache();
  }
});

/* ------------------------------------------------------------------ */
/* Live read-only smoke                                                */
/* ------------------------------------------------------------------ */

test("live Polymarket smoke: real public data computes signals", { timeout: 120000 }, async () => {
  globalThis.fetch = realFetch;
  __resetSnapshotCache();

  const snapshot = await loadSnapshot({ TRADE_PAGES: "2", MARKET_PAGES: "1" });
  assert.ok(snapshot.stats.tradesScanned > 0, "expected live trades");
  assert.ok(snapshot.stats.marketsIndexed > 0, "expected live markets");
  assert.ok(Array.isArray(snapshot.signals), "signals must be an array");
  assert.ok(snapshot.signals.length > 0, "expected at least one live sharp signal");
  assert.equal(snapshot.sources.trades.ok, true);

  for (const signal of snapshot.signals.slice(0, 5)) {
    assert.ok(signal.sharpScore >= 0 && signal.sharpScore <= 100);
    assert.ok(signal.notionalUsd > 0);
    assert.ok(typeof signal.question === "string" && signal.question.length > 0);
    assert.ok(Array.isArray(signal.flags));
    assert.ok(["trade", "cluster"].includes(signal.kind));
  }

  console.log(
    `LIVE_SMOKE trades=${snapshot.stats.tradesScanned} markets=${snapshot.stats.marketsIndexed} signals=${snapshot.signals.length} top=${snapshot.signals[0].sharpScore} ${snapshot.signals[0].question.slice(0, 60)}`
  );
});

test("POST / JSON-RPC routes to MCP and HEAD/GET /mcp return 200 while non-JSON POST / and PUT /mcp stay 405", async () => {
  const initRes = await worker.fetch(
    new Request("https://sharp.monis.dpdns.org/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })
    }),
    ENV
  );
  assert.equal(initRes.status, 200);
  const initBody = await initRes.json();
  assert.equal(initBody.jsonrpc, "2.0");
  assert.equal(initBody.id, 1);
  assert.ok(initBody.result?.protocolVersion);

  const listRes = await worker.fetch(
    new Request("https://sharp.monis.dpdns.org/", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" })
    }),
    ENV
  );
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.ok(Array.isArray(listBody.result?.tools) && listBody.result.tools.length > 0);

  const nonJsonPost = await worker.fetch(
    new Request("https://sharp.monis.dpdns.org/", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "a=1"
    }),
    ENV
  );
  assert.equal(nonJsonPost.status, 405);

  const headMcp = await worker.fetch(new Request("https://sharp.monis.dpdns.org/mcp", { method: "HEAD" }), ENV);
  assert.equal(headMcp.status, 200);
  assert.equal(headMcp.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(headMcp.headers.get("access-control-allow-origin"), "*");
  assert.equal(await headMcp.text(), "");

  const getMcp = await worker.fetch(new Request("https://sharp.monis.dpdns.org/mcp", { method: "GET" }), ENV);
  assert.equal(getMcp.status, 200);
  assert.equal(getMcp.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(getMcp.headers.get("access-control-allow-origin"), "*");
  const mcpMeta = await getMcp.json();
  assert.equal(mcpMeta.ok, true);
  assert.equal(mcpMeta.protocol, "mcp-jsonrpc-2.0");
  assert.equal(mcpMeta.endpoint, "https://sharp.monis.dpdns.org/mcp");
  assert.equal(mcpMeta.method, "POST");
  assert.equal(mcpMeta.serverInfo.name, initBody.result.serverInfo.name);
  assert.equal(mcpMeta.toolsCount, listBody.result.tools.length);
  assert.ok(Array.isArray(mcpMeta.tools) && mcpMeta.tools.length === mcpMeta.toolsCount);

  const putMcp = await worker.fetch(new Request("https://sharp.monis.dpdns.org/mcp", { method: "PUT" }), ENV);
  assert.equal(putMcp.status, 405);
});

test("GET/HEAD /health alias and /.well-known/glama.json return 200 JSON with CORS", async () => {
  const [apiHealthRes, healthRes, healthHead, healthPost] = await Promise.all([
    worker.fetch(new Request("https://sharp.monis.dpdns.org/api/health"), ENV),
    worker.fetch(new Request("https://sharp.monis.dpdns.org/health"), ENV),
    worker.fetch(new Request("https://sharp.monis.dpdns.org/health", { method: "HEAD" }), ENV),
    worker.fetch(new Request("https://sharp.monis.dpdns.org/health", { method: "POST" }), ENV)
  ]);
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get("access-control-allow-origin"), "*");
  const apiHealth = await apiHealthRes.json();
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(health.service, apiHealth.service);
  assert.equal(health.version, apiHealth.version);
  assert.deepEqual(health.builder, apiHealth.builder);
  assert.equal(healthHead.status, 200);
  assert.equal(healthHead.headers.get("access-control-allow-origin"), "*");
  assert.equal(await healthHead.text(), "");
  assert.equal(healthPost.status, 405);

  const glamaGet = await worker.fetch(new Request("https://sharp.monis.dpdns.org/.well-known/glama.json"), ENV);
  assert.equal(glamaGet.status, 200);
  assert.equal(glamaGet.headers.get("access-control-allow-origin"), "*");
  const glama = await glamaGet.json();
  assert.equal(glama.$schema, "https://glama.ai/mcp/schemas/connector.json");
  assert.deepEqual(glama.maintainers, ["adityawirawan002"]);

  const glamaHead = await worker.fetch(new Request("https://sharp.monis.dpdns.org/.well-known/glama.json", { method: "HEAD" }), ENV);
  assert.equal(glamaHead.status, 200);
  assert.equal(glamaHead.headers.get("access-control-allow-origin"), "*");
  assert.equal(await glamaHead.text(), "");

  const glamaPost = await worker.fetch(new Request("https://sharp.monis.dpdns.org/.well-known/glama.json", { method: "POST" }), ENV);
  assert.equal(glamaPost.status, 405);
});

test("Live RSS 2.0 (/feed.xml), JSON Feed 1.1 (/feed.json), XML escaping, fallback, and HTML alternate discovery links", async () => {
  const whaleAddr = "0x1111111111111111111111111111111111111111";
  const origFetch = globalThis.fetch;
  __resetSnapshotCache();
  __resetOracleWatchCache();
  __resetPerpsCache();

  try {
    // 1) Mock live trades, markets, UMA dispute, and Polymarket Perps with XML-hostile chars
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("data-api.polymarket.com/v2/trades")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                proxy_wallet: whaleAddr,
                condition_id: "0xcond_feed_1",
                token_id: "tok_feed_1",
                side: "BUY",
                outcome: "Yes",
                price: 0.62,
                size: 40000,
                timestamp: Math.floor(Date.now() / 1000) - 60,
                transaction_hash: "0xtx_feed_1",
                title: `Will A & B <script>alert("xss")</script> 'win' 2026?`,
                slug: "will-a-b-win-2026"
              }
            ]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (u.includes("uma_resolution_status=disputed")) {
        return new Response(
          JSON.stringify([
            {
              id: "uma-feed-1",
              slug: "uma-feed-dispute",
              conditionId: "0xcond_uma_1",
              question: `Disputed <tag> & "quote" 'apos' UMA market?`,
              umaResolutionStatus: "disputed",
              umaResolutionStatuses: JSON.stringify(["proposed", "disputed"]),
              outcomePrices: JSON.stringify(["0.55", "0.45"]),
              volume24hr: 120000,
              liquidity: 80000,
              updatedAt: new Date().toISOString()
            }
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (u.includes("uma_resolution_status=proposed")) {
        return new Response(JSON.stringify([]), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (u.includes("gamma-api.polymarket.com/markets")) {
        return new Response(
          JSON.stringify([
            {
              conditionId: "0xcond_feed_1",
              question: `Will A & B <script>alert("xss")</script> 'win' 2026?`,
              slug: "will-a-b-win-2026",
              liquidity: 250000,
              endDate: new Date(Date.now() + 86400_000 * 3).toISOString()
            }
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (u.includes("funding.monis.dpdns.org/api/polymarket-perps")) {
        return new Response(
          JSON.stringify({
            ok: true,
            fetchedAt: new Date().toISOString(),
            markets: [
              {
                instrumentId: 1,
                symbol: "OPENAI-USD",
                displaySymbol: "OPENAI-USD",
                baseAsset: "OPENAI",
                category: "pre_ipo",
                markPrice: 410.5,
                oiUsd: 1500000,
                longCount: 150,
                shortCount: 90,
                fundingRate1h: 0.00012,
                fundingAprPct: 105.12
              }
            ]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    };

    // GET /feed.xml
    const rssRes = await worker.fetch(new Request("https://sharp.monis.dpdns.org/feed.xml"), ENV);
    assert.equal(rssRes.status, 200);
    assert.equal(rssRes.headers.get("content-type"), "application/rss+xml; charset=utf-8");
    assert.equal(rssRes.headers.get("access-control-allow-origin"), "*");
    assert.equal(rssRes.headers.get("cache-control"), "public, max-age=120, s-maxage=120");
    const xml = await rssRes.text();
    assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
    assert.ok(xml.includes('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">'));
    assert.ok(xml.includes('<atom:link href="https://sharp.monis.dpdns.org/feed.xml" rel="self" type="application/rss+xml"/>'));
    assert.ok(xml.includes("<guid isPermaLink=\"false\">"));
    assert.ok(xml.includes("<pubDate>"));
    assert.ok(xml.includes("non-custodial CLOB V2 Quick Trade"));
    assert.ok(xml.includes(`https://sharp.monis.dpdns.org/whale/${whaleAddr}`));
    assert.ok(xml.includes("https://sharp.monis.dpdns.org/uma-disputes"));
    assert.ok(xml.includes("https://sharp.monis.dpdns.org/perps/OPENAI-USD"));
    // Strict XML escaping — zero raw unescaped tags or ampersands
    assert.ok(!xml.includes("<script>"), "raw <script> leaked into RSS XML");
    assert.ok(!xml.includes("<tag>"), "raw <tag> leaked into RSS XML");
    assert.ok(xml.includes("&lt;script&gt;"));
    assert.ok(xml.includes("A &amp; B"));
    assert.ok(xml.includes("&quot;xss&quot;"));
    assert.ok(xml.includes("&#39;win&#39;"));

    // HEAD /feed.xml
    const headRss = await worker.fetch(new Request("https://sharp.monis.dpdns.org/feed.xml", { method: "HEAD" }), ENV);
    assert.equal(headRss.status, 200);
    assert.equal(headRss.headers.get("content-type"), "application/rss+xml; charset=utf-8");
    assert.equal(headRss.headers.get("access-control-allow-origin"), "*");
    assert.equal(headRss.headers.get("cache-control"), "public, max-age=120, s-maxage=120");
    assert.equal(await headRss.text(), "");

    // POST /feed.xml -> 405
    const postRss = await worker.fetch(new Request("https://sharp.monis.dpdns.org/feed.xml", { method: "POST" }), ENV);
    assert.equal(postRss.status, 405);

    // GET /feed.json
    const jsonRes = await worker.fetch(new Request("https://sharp.monis.dpdns.org/feed.json"), ENV);
    assert.equal(jsonRes.status, 200);
    assert.equal(jsonRes.headers.get("content-type"), "application/feed+json; charset=utf-8");
    assert.equal(jsonRes.headers.get("access-control-allow-origin"), "*");
    assert.equal(jsonRes.headers.get("cache-control"), "public, max-age=120, s-maxage=120");
    const feed = await jsonRes.json();
    assert.equal(feed.version, "https://jsonfeed.org/version/1.1");
    assert.equal(feed.home_page_url, "https://sharp.monis.dpdns.org/");
    assert.equal(feed.feed_url, "https://sharp.monis.dpdns.org/feed.json");
    assert.ok(Array.isArray(feed.items) && feed.items.length >= 3 && feed.items.length <= 25);
    for (const item of feed.items) {
      assert.ok(typeof item.id === "string" && item.id.length > 0);
      assert.ok(item.url.startsWith("https://sharp.monis.dpdns.org/"));
      assert.ok(typeof item.title === "string" && item.title.length > 0);
      assert.ok(item.content_text.includes("non-custodial CLOB V2 Quick Trade"));
      assert.ok(Number.isFinite(Date.parse(item.date_published)));
      assert.ok(Array.isArray(item.tags) && item.tags.length > 0);
    }

    // HEAD /feed.json & POST /feed.json
    const headJson = await worker.fetch(new Request("https://sharp.monis.dpdns.org/feed.json", { method: "HEAD" }), ENV);
    assert.equal(headJson.status, 200);
    assert.equal(headJson.headers.get("content-type"), "application/feed+json; charset=utf-8");
    assert.equal(headJson.headers.get("access-control-allow-origin"), "*");
    assert.equal(await headJson.text(), "");

    const postJson = await worker.fetch(new Request("https://sharp.monis.dpdns.org/feed.json", { method: "POST" }), ENV);
    assert.equal(postJson.status, 405);

    // 2) HTML <link rel="alternate"> auto-discovery on / and SSR pages (preserving CSP)
    for (const route of ["/", "/perps", "/uma-disputes", "/copy-whales"]) {
      const pageRes = await worker.fetch(new Request(`https://sharp.monis.dpdns.org${route}`), ENV);
      assert.equal(pageRes.status, 200, route);
      assert.ok(pageRes.headers.get("content-security-policy")?.includes("default-src 'self'"), route);
      const html = await pageRes.text();
      assert.ok(
        html.includes('<link rel="alternate" type="application/rss+xml" title="Sharp Polymarket Whales &amp; UMA Feed (RSS)" href="https://sharp.monis.dpdns.org/feed.xml">'),
        `missing RSS alternate link on ${route}`
      );
      assert.ok(
        html.includes('<link rel="alternate" type="application/feed+json" title="Sharp Polymarket Whales &amp; UMA Feed (JSON)" href="https://sharp.monis.dpdns.org/feed.json">'),
        `missing JSON Feed alternate link on ${route}`
      );
    }

    // 3) Graceful fallback when ALL upstreams fail (never 500!)
    __resetSnapshotCache();
    __resetOracleWatchCache();
    __resetPerpsCache();
    globalThis.fetch = async () => {
      throw new Error("simulated total upstream outage");
    };
    const fallbackRss = await worker.fetch(new Request("https://sharp.monis.dpdns.org/feed.xml"), ENV);
    assert.equal(fallbackRss.status, 200);
    const fallbackXml = await fallbackRss.text();
    assert.ok(fallbackXml.includes("<item>"));
    assert.ok(fallbackXml.includes("non-custodial CLOB V2 Quick Trade"));

    const fallbackJson = await worker.fetch(new Request("https://sharp.monis.dpdns.org/feed.json"), ENV);
    assert.equal(fallbackJson.status, 200);
    const fbFeed = await fallbackJson.json();
    assert.equal(fbFeed.version, "https://jsonfeed.org/version/1.1");
    assert.equal(fbFeed.items.length, 1);

    // 4) Direct control-char stripping check on renderSharpRssXml / renderSharpJsonFeed
    const ctrlXml = renderSharpRssXml([
      { id: "id:1", url: "https://sharp.monis.dpdns.org/?a=1&b=2", title: "Bad\u0000\u0007<Title>&'\"", content_text: "Desc", date_published: new Date().toISOString(), tags: ["test"] }
    ]);
    assert.ok(!ctrlXml.includes("\u0000") && !ctrlXml.includes("\u0007"));
    assert.ok(ctrlXml.includes("Bad&lt;Title&gt;&amp;&#39;&quot;"));
    const directFeed = renderSharpJsonFeed([]);
    assert.equal(directFeed.version, "https://jsonfeed.org/version/1.1");
  } finally {
    globalThis.fetch = origFetch;
    __resetSnapshotCache();
    __resetOracleWatchCache();
    __resetPerpsCache();
  }
});

test("Wave 43B MCP actionable deep-links across all 7 Sharp MCP tools", async () => {
  const origFetch = globalThis.fetch;
  __resetSnapshotCache();
  __resetLeaderboardCache();
  const whaleAddr = "0x111122223333444455556666777788889999aaaa";
  const marketSlug = "will-btc-hit-150k-2026";
  const clusterCond = "0x" + "7".repeat(64);
  const baseFixture = twelveTrades();
  const trades = [
    ...baseFixture.trades,
    ...[1, 2, 3].map((i) =>
      trade({
        conditionId: clusterCond,
        slug: "cluster-eth-etf-flow",
        wallet: `0x${String(i).repeat(40)}`,
        size: 12000,
        price: 0.45,
        ts: NOW - 15 - i,
        tx: "0x" + `d${i}`.repeat(32),
        title: "Cluster ETH ETF Flow"
      })
    )
  ];
  const markets = [
    ...baseFixture.markets,
    market({ conditionId: clusterCond, slug: "cluster-eth-etf-flow", question: "Cluster ETH ETF Flow" })
  ];
  try {
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("v1/leaderboard") || u.includes("v2/leaderboard") || u.includes("leaderboard")) {
        return responseJson([
          { rank: 1, user_id: whaleAddr, user_name: "AlphaWhale", pnl: 42000, volume: 180000 }
        ]);
      }
      if (u.includes("positions?user=")) {
        return responseJson([
          {
            token_id: "987654321012345",
            slug: marketSlug,
            event_slug: marketSlug,
            title: "Will BTC hit 150k?",
            outcome: "Yes",
            current_size: 250,
            avg_price: 0.45,
            current_price: 0.55,
            current_value: 137.5,
            redeemable: false
          }
        ]);
      }
      if (u.includes("data-api.polymarket.com")) {
        return responseJson({
          data: trades,
          pagination: { limit: 1000, offset: 0, has_more: false, next_cursor: null }
        });
      }
      if (u.includes("gamma-api.polymarket.com")) {
        if (u.includes(`slug=${marketSlug}`)) {
          return responseJson([
            {
              question: "Will BTC hit 150k?",
              slug: marketSlug,
              outcomes: JSON.stringify(["Yes", "No"]),
              clobTokenIds: JSON.stringify(["987654321012345", "987654321012346"]),
              positionIds: JSON.stringify(["987654321012345", "987654321012346"])
            }
          ]);
        }
        return responseJson(markets);
      }
      if (u.includes("clob.polymarket.com/book")) {
        return responseJson({
          asset_id: "987654321012345",
          version: "v2",
          neg_risk: false,
          tick_size: "0.01",
          min_order_size: "5",
          bids: [{ price: "0.49", size: "500" }],
          asks: [{ price: "0.50", size: "500" }]
        });
      }
      return new Response("not found", { status: 404 });
    };

    const callMcp = async (id, name, args) => {
      const res = await worker.fetch(
        jsonRequest("/mcp", { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } }),
        ENV
      );
      assert.equal(res.status, 200);
      return (await res.json()).result.structuredContent;
    };

    const sigs = await callMcp(431, "get_sharp_signals", { limit: 4 });
    assert.equal(sigs.terminalUrl, "https://sharp.monis.dpdns.org/");
    assert.ok(sigs.signals.length > 0);
    assert.equal(
      sigs.signals[0].quickTradeUrl,
      `https://sharp.monis.dpdns.org/?slug=${encodeURIComponent(sigs.signals[0].slug)}`
    );
    assert.equal(sigs.signals[0].copyWhaleUrl, undefined, "masked free wallet must not emit broken copyWhaleUrl");

    const whales = await callMcp(432, "sharp_scan_whales", { min_usd: 100, limit: 4 });
    assert.equal(whales.terminalUrl, "https://sharp.monis.dpdns.org/copy-whales");
    assert.ok(whales.whales.length > 0);
    assert.equal(
      whales.whales[0].quickTradeUrl,
      `https://sharp.monis.dpdns.org/?slug=${encodeURIComponent(whales.whales[0].slug)}`
    );

    const clusters = await callMcp(433, "sharp_scan_clusters", { min_wallets: 2, limit: 4 });
    assert.equal(clusters.terminalUrl, "https://sharp.monis.dpdns.org/");
    assert.ok(clusters.clusters.length >= 1);
    assert.equal(
      clusters.clusters[0].quickTradeUrl,
      `https://sharp.monis.dpdns.org/?slug=${encodeURIComponent(clusters.clusters[0].slug)}`
    );

    const top = await callMcp(434, "sharp_top_whales", { time_period: "week", limit: 3 });
    assert.equal(top.terminalUrl, "https://sharp.monis.dpdns.org/copy-whales");
    assert.equal(top.whales.length, 1);
    assert.equal(
      top.whales[0].copyWhaleUrl,
      `https://sharp.monis.dpdns.org/?tab=copy&whale=${encodeURIComponent(whaleAddr)}`
    );

    const mirror = await callMcp(435, "sharp_mirror_wallet", { address: whaleAddr, limit: 5 });
    assert.equal(mirror.terminalUrl, "https://sharp.monis.dpdns.org/copy-whales");
    assert.equal(
      mirror.copyWhaleUrl,
      `https://sharp.monis.dpdns.org/?tab=copy&whale=${encodeURIComponent(whaleAddr)}`
    );
    assert.equal(
      mirror.positions[0].quickTradeUrl,
      `https://sharp.monis.dpdns.org/?slug=${encodeURIComponent(marketSlug)}`
    );

    const sizing = await callMcp(436, "sharp_orderbook_sizing", { slug: marketSlug, side: "BUY", usd: 50 });
    assert.equal(sizing.terminalUrl, "https://sharp.monis.dpdns.org/");
    assert.equal(sizing.quickTradeUrl, `https://sharp.monis.dpdns.org/?slug=${encodeURIComponent(marketSlug)}`);
    assert.equal(sizing.market.quickTradeUrl, `https://sharp.monis.dpdns.org/?slug=${encodeURIComponent(marketSlug)}`);

    const order = await callMcp(437, "sharp_build_clob_v2_order", {
      slug: marketSlug,
      side: "BUY",
      price: 0.5,
      shares: 20,
      orderType: "GTC"
    });
    assert.equal(order.terminalUrl, "https://sharp.monis.dpdns.org/");
    assert.equal(order.quickTradeUrl, `https://sharp.monis.dpdns.org/?slug=${encodeURIComponent(marketSlug)}`);
    assert.equal(order.market.quickTradeUrl, `https://sharp.monis.dpdns.org/?slug=${encodeURIComponent(marketSlug)}`);
  } finally {
    globalThis.fetch = origFetch;
    __resetSnapshotCache();
    __resetLeaderboardCache();
  }
});
