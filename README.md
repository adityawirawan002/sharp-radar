# Sharp

> **Agent Discovery:** Official MCP Registry [`org.dpdns.monis/sharp-radar`](https://registry.modelcontextprotocol.io/v0.1/servers/org.dpdns.monis%2Fsharp-radar/versions/latest) · `npx -y sharp-radar-mcp` · [A2A 0.3.0 Agent Card](https://sharp.monis.dpdns.org/.well-known/agent-card.json) · [Glama Connector](https://glama.ai/mcp/connectors/io.github.adityawirawan002/sharp) · [x402 Manifest](https://sharp.monis.dpdns.org/.well-known/x402) · [AgentRoute](https://route.monis.dpdns.org/)

> **Official MCP Registry:** [`org.dpdns.monis/sharp-radar`](https://registry.modelcontextprotocol.io/v0.1/servers/org.dpdns.monis%2Fsharp-radar/versions/latest) · **Remote MCP (Streamable HTTP):** `https://sharp.monis.dpdns.org/mcp` · **Glama:** [Connector](https://glama.ai/mcp/connectors/io.github.adityawirawan002/sharp)
> **Quick Install (stdio):** `npx -y sharp-radar-mcp`
> **1-Click Execution:** Need to fund Polymarket (Polygon USDC) or swap SOL/Base collateral? Route non-custodially via [AgentRoute](https://route.monis.dpdns.org/?mode=bridge&fromChain=base&toChain=polygon&tokenIn=USDC&amount=100&src=sharp-gh) (`org.dpdns.monis/agentroute`).

[![sharp-radar MCP server](https://glama.ai/mcp/servers/adityawirawan002/sharp-radar/badges/score.svg)](https://glama.ai/mcp/servers/adityawirawan002/sharp-radar)
[![M8ven Trust](https://m8ven.ai/badge/mcp/adityawirawan002/sharp-radar)](https://m8ven.ai/mcp/adityawirawan002/sharp-radar?s=readme)
[![M8ven Score](https://m8ven.ai/badge/mcp/adityawirawan002-sharp-radar-eujjme?v=47cadf0de0528a3b5cbf8add5f68b14f)](https://m8ven.ai/mcp/adityawirawan002-sharp-radar-eujjme?s=readme)

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-adityawirawan002-sharp-radar-75fd5583/badge.svg)](https://www.tensorblock.co/mcp/servers/github-adityawirawan002-sharp-radar-75fd5583)

**Prediction-market sharp-move, whale-cluster, UMA OracleWatch, and real-time Discord/Telegram push alerts SaaS (v2.1.0).**

Live production instance: **https://sharp.monis.dpdns.org** (MCP: `https://sharp.monis.dpdns.org/mcp`)

Sharp scans 100% public, read-only Polymarket data and ranks recent order flow into a
deterministic 0–100 `sharpScore`, with real-time **Discord Webhook** and **Telegram** push
alerts every 2 minutes via Cloudflare Cron Triggers. It is a data product, not a trading bot:
no custody, no execution, no keys, no KYC, no Stripe.

## Glama MCP Directory

[![Sharp Radar MCP server](https://glama.ai/mcp/servers/adityawirawan002/sharp-radar/badge)](https://glama.ai/mcp/servers/adityawirawan002/sharp-radar)

Sharp exposes both a remote **Streamable HTTP MCP** endpoint (`https://sharp.monis.dpdns.org/mcp`)
and an embedded zero-dependency **stdio MCP bridge** (`bin/sharp-radar-mcp.mjs`) for Claude Desktop,
Cursor, Windsurf, Cline, and Codex. See the listing on
[Glama MCP](https://glama.ai/mcp/servers/adityawirawan002/sharp-radar).

## What it surfaces

- **Whale prints** — trades ≥ `$2,500`, with a `CONVICTION_WHALE` flag at ≥ `$5,000`.
- **Wallet convergence clusters** — 3–50 distinct wallets on the same market/outcome/side
  within a rolling window, with ≥ `$750` average notional per wallet. Near-certain
  outcomes (`price < 0.05` or `> 0.95`) are excluded from cluster signals.
- **Liquidity shocks** — notional ≥ 5% of the market's live liquidity.
- **Longshot snipes** — BUY at ≤ `0.15` with ≥ `$1,000` notional.
- **Near-expiry sweeps** — ≥ `$500` notional within 6 hours of market end.
- **Cluster breakdowns** — full wallet list, per-wallet notional, trade count, average
  price, first/last timestamps (Pro tier).

## OracleWatch (UMA) — v2.1.0

OracleWatch tracks the live Polymarket UMA Optimistic Oracle state:

```
GET https://gamma-api.polymarket.com/markets?limit=50&closed=false&uma_resolution_status=disputed&order=volume24hr&ascending=false
GET https://gamma-api.polymarket.com/markets?limit=50&closed=false&uma_resolution_status=proposed&order=volume24hr&ascending=false
```

Both endpoints are public, read-only, and fetched in parallel with a 30-second in-isolate
cache and `User-Agent: Sharp/2.1 (+https://sharp.monis.dpdns.org)`. The parser safely
decodes JSON-string fields (`umaResolutionStatuses`, `outcomePrices`, `outcomes`) and
counts `disputeRounds` / `proposalCount`.

Deterministic metrics:

- `yesPrice`, `noPrice`, `dominantPrice = max(yesPrice, noPrice)`.
- `challengeSpreadPct`:
  - `proposed`: `round((1 - dominantPrice) * 100, 2)` — the implied edge still on the
    orderbook during the 2-hour challenge window.
  - `disputed`: `round(min(yesPrice, noPrice) * 100, 2)` — contested uncertainty %.
- `disputeScore` (0–100 integer): status weight (`disputed` 35 / `proposed` 18), dispute
  rounds (7 each, capped at 4), log-scaled volume (up to 17), liquidity (up to 8), and
  active price tension (up to 12).
- Flags: `ACTIVE_DISPUTE`, `MULTI_ROUND_DISPUTE` (rounds ≥ 3), `CHALLENGE_WINDOW_SPREAD`
  (proposed & spread ≥ 2%), `HIGH_VOLUME` (volume ≥ $100k), `CONTESTED_BOOK`
  (dominantPrice ≤ 0.90).

The dashboard adds a **Whale Radar | OracleWatch (UMA)** feed switcher with a live badge
count, disputed/proposed pills, YES/NO odds, challenge spread, dispute rounds, volume,
liquidity, UMA bond, resolution-source link, and a Pro upsell footer.

## Tiers

| Tier | What you get | Price |
|---|---|---|
| Free | `GET /api/signals` — top 8 headline signals, wallet addresses masked, tx hashes hidden, no cluster breakdowns | $0 |
| Free | `GET /api/disputes` — top 8 UMA disputes/proposals + full aggregate summary; `get_uma_disputes` MCP tool | $0 |
| 7-Day Pass | `GET /api/pro/signals` + `POST /mcp` + **Real-Time Discord Webhook & Telegram Push Alerts** (`/api/pro/alerts`) — up to 50 signals, full wallets, tx hashes, filters, CSV; up to 50 UMA disputes with filters/CSV | **5 USDC / 7 days** |
| Pro 30 | Same, for a full month | **15 USDC / 30 days** |

Keys are stateless HMAC-SHA256 bearer tokens. Alert subscriptions are keyed deterministically by
`sha256(key).slice(0, 16)` in `SHARP_KV` (with in-memory fallback in local dev/tests) — no PII or
account table required.

## Live endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/` | Dark editorial “Sharp Money Radar” dashboard + USDC activation modal + Pro Push Alerts UI |
| `GET` | `/api/health` | Service/config health (`version`, `storage: "kv" \| "memory"`, alerts cron status) |
| `GET` | `/api/signals` | Free headline feed (8 rows, wallets masked) |
| `GET` | `/api/pro/signals` | Pro feed (Bearer key; 50 rows, full wallets, filters, CSV) |
| `GET` | `/api/disputes` | OracleWatch UMA disputes/proposals; free top 8 + summary, Pro 50 rows with `status`, `min_volume`, `min_spread`, CSV |
| `GET` | `/api/pro/alerts` | Fetch current Pro Discord Webhook / Telegram alert config |
| `POST` | `/api/pro/alerts` | Register/update Discord Webhook & Telegram push alerts (strict SSRF validation) |
| `DELETE` | `/api/pro/alerts` | Remove Pro push alert subscription |
| `POST` | `/api/pro/alerts/test` | Send a live formatted test alert (Discord Embed or Telegram HTML card) |
| `POST` | `/api/activate` | Verify a Base/Solana USDC transfer and issue a signed key (idempotent KV replay protection) |
| `POST` | `/mcp` | MCP 2025-03-26 JSON-RPC: `get_sharp_signals`, `get_uma_disputes`, `get_pro_signals` |
| `GET` | `/openapi.json` | OpenAPI 3.1 |
| `GET` | `/llms.txt` | Agent-readable API/pricing summary |
| `GET` | `/robots.txt`, `/sitemap.xml` | SEO |
| `GET` | `/server.json` | MCP registry metadata |

## Verified Polymarket data sources

Probed live on **2026-12-13**; every field below is real, not assumed.

### Trades

```
GET https://data-api.polymarket.com/v2/trades?limit=1000
```

Returns:

```json
{
  "data": [
    {
      "proxy_wallet": "0x...",
      "side": "BUY",
      "token_id": "...",
      "condition_id": "0x...",
      "size": 15.0,
      "price": 0.98,
      "timestamp": 1797158666,
      "title": "BNB Up or Down - December 13, 5:30AM-5:45AM ET",
      "slug": "bnb-updown-15m-1797157800",
      "outcome": "Up",
      "outcome_index": 0,
      "transaction_hash": "0x..."
    }
  ],
  "pagination": { "limit": 1000, "offset": 0, "has_more": true, "next_cursor": "..." }
}
```

Notes:

- **API v1 is retired.** `GET /trades` returns HTTP 410 with
  `{"error":"Data API v1 has been retired","migration":"https://data-api.polymarket.com/v2/"}`.
- v2 is **cursor-only**. `offset` is rejected; use `pagination.next_cursor`.
- Useful filters verified live: `limit`, `cursor`, `condition`, `condition_id`,
  `conditionId`, `user`, `side`, `takerOnly`.
- Notional is computed as `size × price` in USDC.

### Markets

```
GET https://gamma-api.polymarket.com/markets
  ?active=true&closed=false&limit=100&offset=0
  &order=volume24hr&ascending=false
```

Returns an array. Fields used:

- `conditionId`, `question`, `slug`
- `liquidity` (string, e.g. `"1232242.9333"`)
- `volume24hr` (number)
- `endDate` (ISO-8601)
- `outcomes` (JSON **string**, e.g. `"[\"Natus Vincere\", \"FURIA\"]"`)
- `outcomePrices` (JSON **string**, e.g. `"[\"0.385\", \"0.615\"]"`)

The Worker joins trades to markets by `condition_id === conditionId`. Markets outside
the top-volume page are enriched in one batch with
`GET /markets?condition_ids=<comma-separated>`.

## Pricing and activation

### Base mainnet

- USDC contract: `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`
- Sharp payTo: `0x9FEBfE0faE405d8A150E4734bf65B02565B28D3C`
- Verification: `eth_getTransactionReceipt` on
  `base.publicnode.com` / `mainnet.base.org` / `base.llamarpc.com`.
  The Worker finds the USDC `Transfer` log whose `topics[2]` is the exact payTo address,
  sums the amounts, checks receipt status, and checks the block timestamp.

### Solana mainnet

- USDC mint: `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`
- Sharp payTo: `AWLoj1kvKdq5BGWVa4BVhUyyp7RUpwYDBS6sfUdHa8DA`
- Verification: `getTransaction` with `encoding: "jsonParsed"` on
  `solana-rpc.publicnode.com` / `solana.api.pocket.network`.
  The Worker computes `postTokenBalances − preTokenBalances` for the exact mint + owner,
  rejects failed transactions, and checks `blockTime`.

### Activate

```bash
curl -sS -X POST https://sharp.monis.dpdns.org/api/activate \
  -H "content-type: application/json" \
  -d '{"chain":"base","txHash":"0x..."}'
```

or:

```bash
curl -sS -X POST https://sharp.monis.dpdns.org/api/activate \
  -H "content-type: application/json" \
  -d '{"chain":"solana","txHash":"<base58 signature>"}'
```

The amount received determines the pass:

- `>= 5 USDC` → 7-day pass
- `>= 15 USDC` → 30-day Pro
- `< 5 USDC` → HTTP 402
- wrong recipient / failed tx → HTTP 422
- tx older than 30 days → HTTP 422

The response contains `apiKey`, `tier`, `amountUsdc`, `expiresAt`, and usage examples.

### Replay protection

Stateless keys work with **no KV**. For stronger replay protection, bind a KV namespace
and uncomment the `[[kv_namespaces]]` block in `wrangler.toml`. The Worker then rejects a
second activation from the same `chain:txHash` with HTTP 409.

Because a public chain transaction is publicly visible, the first caller who submits a
given tx hash receives the key. Bind KV and claim promptly. A future version can require a
payer-signed challenge if stronger binding is needed.

## API examples

### Free

```bash
curl -sS https://sharp.monis.dpdns.org/api/signals | jq '.stats, .signals[0]'
```

### Pro

```bash
curl -sS https://sharp.monis.dpdns.org/api/pro/signals \
  -H "Authorization: Bearer sharp_..." \
  | jq '.stats, .signals[0]'
```

Filters:

```bash
curl -sS "https://sharp.monis.dpdns.org/api/pro/signals?minUsd=5000&minScore=70&query=bitcoin&limit=25" \
  -H "Authorization: Bearer sharp_..."
```

CSV:

```bash
curl -sS "https://sharp.monis.dpdns.org/api/pro/signals?format=csv&minScore=60" \
  -H "Authorization: Bearer sharp_..." -o sharp-signals.csv
```

### OracleWatch

Free tier — top 8 UMA disputes/proposals plus the full aggregate summary:

```bash
curl -sS https://sharp.monis.dpdns.org/api/disputes | jq '.summary, .opportunities[0]'
```

Pro tier — up to 50, filterable, CSV:

```bash
curl -sS "https://sharp.monis.dpdns.org/api/disputes?status=disputed&min_volume=100000&min_spread=2&limit=50" \
  -H "Authorization: Bearer sharp_..." | jq '.summary, .opportunities[0]'

curl -sS "https://sharp.monis.dpdns.org/api/disputes?status=all&format=csv" \
  -H "Authorization: Bearer sharp_..." -o sharp-disputes.csv
```

### MCP

Free preview works without auth:

```bash
curl -sS -X POST https://sharp.monis.dpdns.org/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_sharp_signals","arguments":{"limit":5}}}'
```

Pro tool:

```bash
curl -sS -X POST https://sharp.monis.dpdns.org/mcp \
  -H "content-type: application/json" \
  -H "Authorization: Bearer sharp_..." \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_pro_signals","arguments":{"minUsd":5000,"limit":20}}}'
```

Free OracleWatch tool:

```bash
curl -sS -X POST https://sharp.monis.dpdns.org/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_uma_disputes","arguments":{"status":"proposed","limit":8,"min_volume":25000}}}'
```

MCP client config:

```json
{
  "mcpServers": {
    "sharp": {
      "type": "streamable-http",
      "url": "https://sharp.monis.dpdns.org/mcp",
      "headers": { "Authorization": "Bearer sharp_..." }
    }
  }
}
```

### Embedded Stdio MCP Bridge (`bin/sharp-radar-mcp.mjs`)

For local stdio MCP hosts (Claude Desktop, Cursor, Windsurf, Cline, Codex):

```bash
node ./bin/sharp-radar-mcp.mjs --help
node ./bin/sharp-radar-mcp.mjs --signals --limit 5
node ./bin/sharp-radar-mcp.mjs --disputes --status disputed --limit 8
SHARP_PRO_KEY="sharp_..." node ./bin/sharp-radar-mcp.mjs --stdio
```

### Real-Time Push Alerts (Pro)

Configure a Discord Webhook (unlimited servers, zero Discord 100-server Stripe-KYC cap) and/or
Telegram chat ID:

```bash
curl -sS -X POST https://sharp.monis.dpdns.org/api/pro/alerts \
  -H "content-type: application/json" \
  -H "Authorization: Bearer sharp_..." \
  -d '{"discordWebhookUrl":"https://discord.com/api/webhooks/123456/token","minScore":75,"minUsd":5000,"query":""}'

# Verify delivery immediately:
curl -sS -X POST https://sharp.monis.dpdns.org/api/pro/alerts/test \
  -H "Authorization: Bearer sharp_..."
```

The Cloudflare Cron Trigger (`*/2 * * * *`) scans Polymarket signals, deduplicates sent signal IDs
in `SHARP_KV` (`seen:<id>`, 6h TTL), dispatches rich Discord Embeds / Telegram HTML cards to active
unexpired Pro subscribers, and (when `SHARP_TG_BOT_TOKEN` + `PUBLIC_TG_CHANNEL_ID` are set)
posts at most 1 masked `sharpScore >= 72` headline alert per 60 minutes to the public alpha channel.

The same Cron tick scans OracleWatch and dispatches deduped UMA alerts (`uma:seen:<id>:<status>:<rounds>`,
6h TTL) to Pro subscribers with UMA alerts enabled (default on; set `"umaAlerts": false` to opt out):
`disputed` markets with `volumeNum >= 100000`, or `proposed` markets with
`challengeSpreadPct >= 5` and `volumeNum >= 25000`.

## Build and test

```bash
cd /home/kkali/Pictures/moni/work/passive/sharp
npm test
```

The test script builds `dist/worker.mjs` and runs **33 tests**. On this Node 24 host the
live smoke test needs IPv4-first DNS; the npm script sets:

```
NODE_OPTIONS="--no-network-family-autoselection --dns-result-order=ipv4first"
```

Useful commands:

```bash
npm run build                 # inline page.html -> dist/worker.mjs + manifest
npm run live-preview          # read-only live Polymarket probe, prints top signals
npm run preview               # local Worker at http://127.0.0.1:8787
```

Current build: **~190.6 KiB**, zero runtime dependencies,
`exportsFetch: true`, `exportsScheduled: true`, well under the 500 KB cap.

### Test coverage

- Signal scoring bounds and determinism.
- 3-wallet cluster detection; 2-wallet groups rejected.
- All five conviction flags plus `WHALE_TRADE`.
- Free tier: 8 rows, masked wallets, no cluster breakdown.
- Pro auth: 401 missing, 401 expired, 401 tampered, 200 valid.
- Pro filters and CSV export.
- Base activation: $5 pass, $15 Pro, wrong recipient, insufficient, failed, not found,
  malformed hash, RPC outage.
- Solana activation: $5 pass, $15 Pro, wrong recipient, insufficient, failed, not found,
  malformed signature, RPC outage.
- Optional KV idempotent replay protection (`tx:<chain>:<hash>`) + expired reuse rejection (409).
- Pro push alerts CRUD (`/api/pro/alerts`), 401 auth enforcement, strict Discord webhook SSRF validation.
- `POST /api/pro/alerts/test` Discord rich embed payload & HTTP status verification.
- `scheduled()` cron handler: active Pro dispatch, 6h dedup on 2nd run, expired Pro key skip, and 60-min public Telegram alpha funnel rate limit with masked wallet + CTA.
- MCP initialize, tools/list, free tool, Pro tool auth.
- OracleWatch UMA parsing, `disputeScore` / `challengeSpreadPct`, and flags.
- `/api/disputes` free vs Pro gating, `status` / `min_volume` / `min_spread` filters, CSV.
- MCP `get_uma_disputes` free tool.
- Cron UMA dedup alerts and alert-worthy disputed/proposed thresholds.
- `/openapi.json`, `/llms.txt`, `/robots.txt`, `/sitemap.xml`, `/server.json`, `/`.
- Live read-only Polymarket smoke: real trades + markets → real signals.

## Self-Hosting & Deployment

Prerequisites: a Cloudflare account with the `monis.dpdns.org` zone active, and Wrangler
authenticated locally.

```bash
cd /home/kkali/Pictures/moni/work/passive/sharp
npm test

# Generate a strong signing secret, then paste it when prompted.
openssl rand -hex 32
npx wrangler secret put SIGNING_SECRET

npx wrangler deploy
```

`wrangler.toml` already declares:

```toml
name = "sharp"
main = "dist/worker.mjs"
routes = [{ pattern = "sharp.monis.dpdns.org", custom_domain = true }]
```

Wrangler creates the custom-domain DNS record and certificate. If the zone is not in the
same account, either add it first or temporarily deploy to the `workers.dev` URL and point
a CNAME at it.

Verify:

```bash
curl -sS https://sharp.monis.dpdns.org/api/health | jq
curl -sS https://sharp.monis.dpdns.org/api/signals | jq '.stats'
```

Bind `SHARP_KV` (required for persistent Pro push alerts, 6h dedup, public channel rate-limiting,
and idempotent `/api/activate` replay protection):

```bash
npx wrangler kv namespace create SHARP_KV
# paste the returned id into wrangler.toml, uncomment [[kv_namespaces]]

# Optional: enable Telegram Pro alerts + Public Alpha Funnel channel
npx wrangler secret put SHARP_TG_BOT_TOKEN
# and uncomment PUBLIC_TG_CHANNEL_ID in wrangler.toml [vars]

npx wrangler deploy
```

Logs:

```bash
npx wrangler tail sharp
```

## Architecture

```
src/worker.mjs      zero-dependency Worker: ingestion, signal engine, auth,
                    OracleWatch UMA engine, activation verifiers, push alerts + cron,
                    MCP, OpenAPI/llms/SEO
src/page.html       dashboard + Pro Push Alerts UI (inline CSS/JS, no external assets)
bin/sharp-radar-mcp.mjs  zero-dependency stdio MCP bridge & CLI
scripts/build.mjs   inlines page.html into dist/worker.mjs, verifies no imports,
                    writes dist/manifest.json (bytes, sha256, exportsFetch, exportsScheduled)
test/sharp.test.mjs node:test suite (33 tests, including a live smoke)
```

Runtime flow:

1. Fetch 3 pages of `/v2/trades` (up to 3,000 trades) and 1 page of top-volume markets.
2. Join by condition id; enrich unknown conditions in one batch.
3. Normalize, cluster, flag, and score.
4. Cache the snapshot in-isolate for 25 seconds.
5. Fetch disputed + proposed UMA markets in parallel, normalize metrics/flags, and cache
   OracleWatch for 30 seconds.
6. Serve free/pro JSON, CSV, MCP, and the dashboard from the same Worker.

No D1, no Durable Objects, no external npm packages, no build framework.

### Cloudflare plan note

The default scan is 3 pages of trades (~3,000 rows) plus the top-volume market page.
That is tuned for the **Workers Paid** plan (30 s CPU). On the Free plan (10 ms CPU),
set `TRADE_PAGES = "1"` and `MARKET_PAGES = "1"` in `wrangler.toml` `[vars]`, or bind
KV and precompute the snapshot with a Cron Trigger. Network I/O does not count toward
the CPU limit, but JSON parsing, clustering, and scoring do.

## Security and limitations

- **Public read-only data only.** No trading, order placement, custody, or execution.
- **Not financial advice.** Signals are probabilistic descriptions of order flow.
- **No private keys.** Only public receiving addresses are stored.
- **USDC only.** Send the exact USDC contract/mint on the selected chain. Other assets
  cannot be recovered.
- **Payments are final.** On-chain transfers are irreversible.
- **First-claim race.** A public tx hash can be claimed by the first caller unless KV
  replay protection is bound. Claim promptly after paying.
- **Secret rotation invalidates keys.** All stateless keys are signed with
  `SIGNING_SECRET`; rotating it invalidates every outstanding key.
- **Upstream dependency.** Polymarket can change or rate-limit its public APIs. v1 was
  retired; Sharp uses v2 and fails closed with HTTP 502 rather than inventing data.
- **No fabricated fields.** The schema above was verified against live responses on
  2026-12-13.

## Boundaries honored

Non-custodial, read-only public Polymarket data. Open-source MIT license (see [LICENSE](./LICENSE)). Companion MV3 browser extension: [sharp-polymarket-overlay](https://github.com/adityawirawan002/sharp-polymarket-overlay).

## Native In-Band MCP x402 Settlement ($0.01 USDC/call)

Autonomous AI agents can call `get_pro_signals` on `https://sharp.monis.dpdns.org/mcp` without an API key by passing `payWithX402: true` (to receive the Coinbase x402 v2 challenge in `_meta["x402/error"]`) and retrying with `params._meta["x402/payment"]` (or HTTP `PAYMENT-SIGNATURE`) settled atomically on Base or Solana USDC (also available directly over HTTP at `https://sharp.monis.dpdns.org/api/x402/whales`).
