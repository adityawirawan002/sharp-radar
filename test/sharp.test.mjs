import test, { afterEach } from "node:test";
import assert from "node:assert/strict";

import worker, {
  buildSignals,
  scoreSignal,
  signKey,
  verifyKey,
  verifyBasePayment,
  verifySolanaPayment,
  loadSnapshot,
  __resetSnapshotCache,
  loadOracleWatch,
  __resetOracleWatchCache,
  normalizeDisputeMarket,
  __resetMemoryStore,
  formatDiscordEmbed,
  formatTelegramHtml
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
  amount = 5_000_000,
  contract = USDC_BASE
} = {}) {
  return {
    address: contract,
    topics: [
      TRANSFER_TOPIC,
      padAddress("0x1111111111111111111111111111111111111111"),
      padAddress(to)
    ],
    data: "0x" + BigInt(amount).toString(16).padStart(64, "0")
  };
}

function baseReceipt({
  to = PAY_BASE,
  amount = 5_000_000,
  status = "0x1",
  logs
} = {}) {
  return {
    status,
    blockNumber: "0x123",
    logs: logs || [baseLog({ to, amount })]
  };
}

function baseBlock(timestamp = Math.floor(Date.now() / 1000) - 3600) {
  return { timestamp: "0x" + timestamp.toString(16) };
}

function mockBaseRpc({ receipt = null, block = baseBlock(), status = 200 } = {}) {
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (!url.includes("base")) throw new Error(`Unexpected fetch: ${url}`);
    if (status !== 200) return new Response("rpc down", { status });
    const body = JSON.parse(init.body);
    if (body.method === "eth_getTransactionReceipt") {
      return responseJson({ jsonrpc: "2.0", id: 1, result: receipt });
    }
    if (body.method === "eth_getBlockByNumber") {
      return responseJson({ jsonrpc: "2.0", id: 1, result: block });
    }
    return responseJson({ jsonrpc: "2.0", id: 1, result: null });
  };
}

function solTx({
  owner = PAY_SOL,
  amount = 5_000_000,
  pre = 0,
  err = null,
  blockTime = Math.floor(Date.now() / 1000) - 3600
} = {}) {
  const preBalances =
    pre > 0
      ? [
          {
            accountIndex: 0,
            mint: USDC_SOL,
            owner,
            uiTokenAmount: { amount: String(pre), decimals: 6 }
          }
        ]
      : [];
  const postBalances = [
    {
      accountIndex: 0,
      mint: USDC_SOL,
      owner,
      uiTokenAmount: { amount: String(pre + amount), decimals: 6 }
    }
  ];
  return {
    slot: 123,
    blockTime,
    meta: { err, preTokenBalances: preBalances, postTokenBalances: postBalances },
    transaction: {}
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

test("OracleWatch fetches both UMA endpoints in parallel with the Sharp/2.1 User-Agent", async () => {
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
    assert.equal(headers["user-agent"], "Sharp/2.1 (+https://sharp.monis.dpdns.org)");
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
  assert.equal(body.version, "2.1.0");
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
/* Base activation                                                     */
/* ------------------------------------------------------------------ */

test("Base: valid $5 payment issues a 7-day pass", async () => {
  mockBaseRpc({ receipt: baseReceipt({ amount: 5_000_000 }), block: baseBlock() });
  const response = await worker.fetch(
    jsonRequest("/api/activate", { chain: "base", txHash: "0x" + "a".repeat(64) }),
    ENV
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.tier, "pass");
  assert.equal(body.expiresInDays, 7);
  assert.equal(body.amountUsdc, 5);
  assert.match(body.apiKey, /^sharp_/);
  const verified = await verifyKey(body.apiKey, SECRET);
  assert.equal(verified.ok, true);
  assert.equal(verified.payload.t, "pass");
});

test("Base: valid $15 payment issues a 30-day Pro pass", async () => {
  mockBaseRpc({ receipt: baseReceipt({ amount: 15_000_000 }), block: baseBlock() });
  const response = await worker.fetch(
    jsonRequest("/api/activate", { chain: "base", txHash: "0x" + "b".repeat(64) }),
    ENV
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.tier, "pro");
  assert.equal(body.expiresInDays, 30);
  assert.equal(body.amountUsdc, 15);
});

test("Base: wrong recipient, insufficient amount, failed tx, and not found are rejected", async () => {
  const txHash = "0x" + "c".repeat(64);

  mockBaseRpc({
    receipt: baseReceipt({ to: "0x" + "9".repeat(40), amount: 15_000_000 }),
    block: baseBlock()
  });
  let response = await worker.fetch(
    jsonRequest("/api/activate", { chain: "base", txHash }),
    ENV
  );
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error.code, "wrong_recipient");

  mockBaseRpc({ receipt: baseReceipt({ amount: 1_000_000 }), block: baseBlock() });
  response = await worker.fetch(
    jsonRequest("/api/activate", { chain: "base", txHash }),
    ENV
  );
  assert.equal(response.status, 402);
  assert.equal((await response.json()).error.code, "insufficient_amount");

  mockBaseRpc({ receipt: baseReceipt({ status: "0x0" }), block: baseBlock() });
  response = await worker.fetch(
    jsonRequest("/api/activate", { chain: "base", txHash }),
    ENV
  );
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error.code, "tx_failed");

  mockBaseRpc({ receipt: null, block: baseBlock() });
  response = await worker.fetch(
    jsonRequest("/api/activate", { chain: "base", txHash }),
    ENV
  );
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, "tx_not_found");
});

test("Base: malformed hash and RPC outage fail closed", async () => {
  let response = await worker.fetch(
    jsonRequest("/api/activate", { chain: "base", txHash: "0x1234" }),
    ENV
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "invalid_tx_hash");

  mockBaseRpc({ status: 503 });
  response = await worker.fetch(
    jsonRequest("/api/activate", { chain: "base", txHash: "0x" + "d".repeat(64) }),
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

test("Solana: valid $5 SPL balance delta issues a 7-day pass", async () => {
  mockSolanaRpc({ tx: solTx({ amount: 5_000_000, pre: 1_000_000 }) });
  const response = await worker.fetch(
    jsonRequest("/api/activate", { chain: "solana", txHash: SOL_SIG }),
    ENV
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.tier, "pass");
  assert.equal(body.expiresInDays, 7);
  assert.equal(body.amountUsdc, 5);
});

test("Solana: valid $15 SPL balance delta issues a 30-day Pro pass", async () => {
  mockSolanaRpc({ tx: solTx({ amount: 15_000_000, pre: 2_000_000 }) });
  const response = await worker.fetch(
    jsonRequest("/api/activate", { chain: "solana", txHash: SOL_SIG }),
    ENV
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.tier, "pro");
  assert.equal(body.expiresInDays, 30);
  assert.equal(body.amountUsdc, 15);
});

test("Solana: wrong recipient, insufficient amount, failed tx, and not found are rejected", async () => {
  mockSolanaRpc({ tx: solTx({ owner: "9".repeat(44), amount: 15_000_000 }) });
  let response = await worker.fetch(
    jsonRequest("/api/activate", { chain: "solana", txHash: SOL_SIG }),
    ENV
  );
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error.code, "wrong_recipient");

  mockSolanaRpc({ tx: solTx({ amount: 1_000_000 }) });
  response = await worker.fetch(
    jsonRequest("/api/activate", { chain: "solana", txHash: SOL_SIG }),
    ENV
  );
  assert.equal(response.status, 402);
  assert.equal((await response.json()).error.code, "insufficient_amount");

  mockSolanaRpc({ tx: solTx({ err: { InstructionError: [0, "Custom"] } }) });
  response = await worker.fetch(
    jsonRequest("/api/activate", { chain: "solana", txHash: SOL_SIG }),
    ENV
  );
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error.code, "tx_failed");

  mockSolanaRpc({ tx: null });
  response = await worker.fetch(
    jsonRequest("/api/activate", { chain: "solana", txHash: SOL_SIG }),
    ENV
  );
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, "tx_not_found");
});

test("Solana: malformed signature and RPC outage fail closed", async () => {
  let response = await worker.fetch(
    jsonRequest("/api/activate", { chain: "solana", txHash: "0OIl" }),
    ENV
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "invalid_tx_hash");

  mockSolanaRpc({ status: 503 });
  response = await worker.fetch(
    jsonRequest("/api/activate", { chain: "solana", txHash: SOL_SIG }),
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

test("optional KV replay protection idempotently returns the same key and blocks expired reuse", async () => {
  const store = new Map();
  const kvEnv = {
    ...ENV,
    SHARP_KV: {
      async get(key) {
        return store.get(key) || null;
      },
      async put(key, value) {
        store.set(key, value);
      }
    }
  };
  mockBaseRpc({ receipt: baseReceipt({ amount: 5_000_000 }), block: baseBlock() });
  const txHash = "0x" + "f".repeat(64);

  const first = await worker.fetch(
    jsonRequest("/api/activate", { chain: "base", txHash }),
    kvEnv
  );
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.replayProtection, true);
  assert.equal(firstBody.replayed, false);
  assert.ok(store.has(`tx:base:${txHash.toLowerCase()}`));

  const second = await worker.fetch(
    jsonRequest("/api/activate", { chain: "base", txHash }),
    kvEnv
  );
  assert.equal(second.status, 200);
  const secondBody = await second.json();
  assert.equal(secondBody.replayed, true);
  assert.equal(secondBody.apiKey, firstBody.apiKey);
  assert.equal(secondBody.expiresAt, firstBody.expiresAt);

  // Once expired, reusing the same tx hash must fail closed with 409.
  const stored = JSON.parse(store.get(`tx:base:${txHash.toLowerCase()}`));
  stored.exp = Math.floor(Date.now() / 1000) - 10;
  store.set(`tx:base:${txHash.toLowerCase()}`, JSON.stringify(stored));
  const third = await worker.fetch(
    jsonRequest("/api/activate", { chain: "base", txHash }),
    kvEnv
  );
  assert.equal(third.status, 409);
  assert.equal((await third.json()).error.code, "tx_already_used");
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
  assert.equal(listBody.result.tools.length, 3);
  assert.deepEqual(
    listBody.result.tools.map((tool) => tool.name),
    ["get_sharp_signals", "get_pro_signals", "get_uma_disputes"]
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
  assert.equal(healthBody.version, "2.1.0");
  assert.equal(healthBody.signingSecret, true);
  assert.equal(healthBody.storage, "memory");

  const openapi = await worker.fetch(request("/openapi.json"), ENV);
  assert.equal(openapi.status, 200);
  const openapiBody = await openapi.json();
  assert.equal(openapiBody.openapi, "3.1.0");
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

  const robots = await worker.fetch(request("/robots.txt"), ENV);
  assert.match(await robots.text(), /Sitemap: https:\/\/sharp\.monis\.dpdns\.org\/sitemap\.xml/);

  const sitemap = await worker.fetch(request("/sitemap.xml"), ENV);
  assert.match(await sitemap.text(), /<loc>https:\/\/sharp\.monis\.dpdns\.org\/<\/loc>/);

  const server = await worker.fetch(request("/server.json"), ENV);
  const serverBody = await server.json();
  assert.equal(serverBody.name, "io.github.adityawirawan002/sharp");
  assert.equal(serverBody.version, "2.1.0");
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
/* Real-Time Push Alerts & Cron Scheduler (v2.0.0)                     */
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
