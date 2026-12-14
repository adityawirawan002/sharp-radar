#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import dns from "node:dns";
import net from "node:net";

if (typeof dns.setDefaultResultOrder === "function") {
  dns.setDefaultResultOrder("ipv4first");
}
if (typeof net.setDefaultAutoSelectFamilyAttemptTimeout === "function") {
  const current = typeof net.getDefaultAutoSelectFamilyAttemptTimeout === "function"
    ? net.getDefaultAutoSelectFamilyAttemptTimeout()
    : 250;
  if (current < 5000) net.setDefaultAutoSelectFamilyAttemptTimeout(5000);
}

export const VERSION = "2.1.0";
export const DEFAULT_ENDPOINT = "https://sharp.monis.dpdns.org/mcp";
export const DEFAULT_TIMEOUT_MS = 20000;

function isNotificationMessage(message) {
  if (!message || typeof message !== "object" || Array.isArray(message)) return false;
  const hasId = Object.prototype.hasOwnProperty.call(message, "id") && message.id !== undefined && message.id !== null;
  if (typeof message.method === "string" && message.method.startsWith("notifications/")) return true;
  return !hasId && typeof message.method === "string";
}

function jsonRpcError(id, code, message, data) {
  const error = { code, message };
  if (data !== undefined) error.data = data;
  return { jsonrpc: "2.0", id: id === undefined ? null : id, error };
}

function parseSsePayloads(rawText) {
  const payloads = [];
  const blocks = rawText.split(/\r?\n\r?\n/);
  for (const block of blocks) {
    const dataLines = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (!dataLines.length) continue;
    const joined = dataLines.join("\n").trim();
    if (!joined || joined === "[DONE]") continue;
    payloads.push(JSON.parse(joined));
  }
  return payloads;
}

export async function forwardJsonRpc(message, options = {}) {
  const endpoint = String(options.endpoint || DEFAULT_ENDPOINT).trim() || DEFAULT_ENDPOINT;
  const proKey = String(options.proKey || "").trim();
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
  const maxTransientRetries = Number.isInteger(options.maxTransientRetries) ? options.maxTransientRetries : 3;
  const isBatch = Array.isArray(message);
  const singleNotification = !isBatch && isNotificationMessage(message);
  const expectsResponse = isBatch ? message.some((item) => !isNotificationMessage(item)) : !singleNotification;

  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "user-agent": `sharp-radar-mcp/${VERSION}`,
  };
  if (proKey) {
    headers.authorization = `Bearer ${proKey}`;
  }
  if (options.protocolVersion) {
    headers["mcp-protocol-version"] = String(options.protocolVersion);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(message),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (maxTransientRetries > 0 && err?.name !== "AbortError") {
      const attempt = Number.isInteger(options._retryAttempt) ? options._retryAttempt : 0;
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      return forwardJsonRpc(message, {
        ...options,
        maxTransientRetries: maxTransientRetries - 1,
        _retryAttempt: attempt + 1,
      });
    }
    if (!expectsResponse) return [];
    const reason = err && err.name === "AbortError" ? `Upstream MCP timeout after ${timeoutMs}ms` : String(err?.message || err);
    return [jsonRpcError(isBatch ? null : message?.id, -32000, `Upstream request failed: ${reason}`)];
  }

  let text;
  try {
    text = await response.text();
  } catch (err) {
    clearTimeout(timer);
    if (!expectsResponse) return [];
    return [jsonRpcError(isBatch ? null : message?.id, -32000, `Failed reading upstream response: ${String(err?.message || err)}`)];
  }
  clearTimeout(timer);

  if (response.status === 202 || response.status === 204 || !text.trim()) {
    return [];
  }

  const contentType = (response.headers && response.headers.get("content-type")) || "";
  if (contentType.includes("text/event-stream")) {
    try {
      const events = parseSsePayloads(text);
      return expectsResponse ? events : [];
    } catch (err) {
      if (!expectsResponse) return [];
      return [jsonRpcError(isBatch ? null : message?.id, -32000, `Invalid SSE payload from upstream: ${String(err?.message || err)}`)];
    }
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    if (!expectsResponse) return [];
    const snippet = text.trim().slice(0, 200);
    return [jsonRpcError(isBatch ? null : message?.id, -32000, `Upstream HTTP ${response.status} non-JSON response`, { status: response.status, body: snippet })];
  }

  if (!expectsResponse) return [];

  if (
    maxTransientRetries > 0 &&
    parsed &&
    !Array.isArray(parsed) &&
    parsed.error?.code === -32603 &&
    /temporarily unavailable/i.test(String(parsed.error?.message || ""))
  ) {
    const attempt = Number.isInteger(options._retryAttempt) ? options._retryAttempt : 0;
    await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    return forwardJsonRpc(message, {
      ...options,
      maxTransientRetries: maxTransientRetries - 1,
      _retryAttempt: attempt + 1,
    });
  }

  if (!response.ok && (!parsed || typeof parsed !== "object" || (!parsed.error && !Array.isArray(parsed)))) {
    return [jsonRpcError(isBatch ? null : message?.id, -32000, `Upstream HTTP ${response.status}`, { status: response.status, body: parsed })];
  }

  return [parsed];
}

export function startStdioBridge(options = {}) {
  const input = options.input || process.stdin;
  const output = options.output || process.stdout;
  const endpoint = String(options.endpoint || DEFAULT_ENDPOINT).trim() || DEFAULT_ENDPOINT;
  const proKey = String(options.proKey || "").trim();
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : DEFAULT_TIMEOUT_MS;

  let buffer = "";
  let protocolVersion = null;
  let ended = false;
  let inFlight = 0;
  let queue = Promise.resolve();
  let resolveDone;
  const done = new Promise((resolve) => {
    resolveDone = resolve;
  });

  function maybeFinish() {
    if (ended && inFlight === 0) {
      resolveDone();
    }
  }

  function emit(payload) {
    if (payload === null || payload === undefined) return;
    output.write(`${JSON.stringify(payload)}\n`);
  }

  function handleLine(rawLine) {
    const line = rawLine.replace(/\r$/, "").trim();
    if (!line) return;

    let message;
    try {
      message = JSON.parse(line);
    } catch {
      emit(jsonRpcError(null, -32700, "Parse error"));
      return;
    }

    if (message && !Array.isArray(message) && message.method === "initialize" && message.params?.protocolVersion) {
      protocolVersion = String(message.params.protocolVersion);
    }

    inFlight += 1;
    queue = queue
      .then(() => forwardJsonRpc(message, { endpoint, proKey, fetchImpl, timeoutMs, protocolVersion }))
      .then((responses) => {
        for (const item of responses) {
          if (item && !Array.isArray(item) && item.result?.protocolVersion) {
            protocolVersion = String(item.result.protocolVersion);
          }
          emit(item);
        }
      })
      .catch((err) => {
        if (message && !Array.isArray(message) && !isNotificationMessage(message)) {
          emit(jsonRpcError(message.id, -32603, `Internal bridge error: ${String(err?.message || err)}`));
        }
      })
      .finally(() => {
        inFlight -= 1;
        maybeFinish();
      });
  }

  input.setEncoding("utf8");
  input.on("data", (chunk) => {
    buffer += chunk;
    let nlIndex;
    while ((nlIndex = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nlIndex);
      buffer = buffer.slice(nlIndex + 1);
      handleLine(line);
    }
  });

  input.on("end", () => {
    if (buffer.trim()) {
      handleLine(buffer);
      buffer = "";
    }
    ended = true;
    maybeFinish();
  });

  input.on("error", () => {
    ended = true;
    maybeFinish();
  });

  input.resume();
  return { done };
}

export function parseCliArgs(argv = [], env = process.env) {
  const opts = {
    help: false,
    version: false,
    stdio: false,
    signals: false,
    disputes: false,
    json: false,
    proKey: String(env?.SHARP_PRO_KEY || "").trim(),
    proKeyExplicit: false,
    endpoint: String(env?.SHARP_MCP_URL || DEFAULT_ENDPOINT).trim() || DEFAULT_ENDPOINT,
    limit: undefined,
    minUsd: undefined,
    minScore: undefined,
    query: undefined,
    kind: undefined,
    flag: undefined,
    status: undefined,
    minVolume: undefined,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--version" || arg === "-v") {
      opts.version = true;
    } else if (arg === "--stdio") {
      opts.stdio = true;
    } else if (arg === "--signals") {
      opts.signals = true;
    } else if (arg === "--disputes") {
      opts.disputes = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--pro-key" || arg.startsWith("--pro-key=")) {
      const val = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[++i];
      if (!val) throw new Error("--pro-key requires a Sharp Pro key value");
      opts.proKey = val.trim();
      opts.proKeyExplicit = true;
    } else if (arg === "--endpoint" || arg.startsWith("--endpoint=")) {
      const val = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[++i];
      if (!val) throw new Error("--endpoint requires a URL");
      opts.endpoint = val.trim();
    } else if (arg === "--limit" || arg.startsWith("--limit=")) {
      const val = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[++i];
      const num = Number.parseInt(val, 10);
      if (!Number.isFinite(num) || num < 1) throw new Error("--limit must be a positive integer");
      opts.limit = num;
    } else if (arg === "--min-usd" || arg.startsWith("--min-usd=")) {
      const val = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[++i];
      const num = Number(val);
      if (!Number.isFinite(num) || num < 0) throw new Error("--min-usd must be a non-negative number");
      opts.minUsd = num;
    } else if (arg === "--min-score" || arg.startsWith("--min-score=")) {
      const val = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[++i];
      const num = Number(val);
      if (!Number.isFinite(num) || num < 0 || num > 100) throw new Error("--min-score must be between 0 and 100");
      opts.minScore = num;
    } else if (arg === "--query" || arg.startsWith("--query=")) {
      const val = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[++i];
      if (!val) throw new Error("--query requires a search string");
      opts.query = val;
    } else if (arg === "--kind" || arg.startsWith("--kind=")) {
      const val = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[++i];
      if (val !== "trade" && val !== "cluster") throw new Error("--kind must be 'trade' or 'cluster'");
      opts.kind = val;
    } else if (arg === "--flag" || arg.startsWith("--flag=")) {
      const val = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[++i];
      if (!val) throw new Error("--flag requires a flag name");
      opts.flag = val;
    } else if (arg === "--status" || arg.startsWith("--status=")) {
      const val = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[++i];
      if (val !== "all" && val !== "disputed" && val !== "proposed") {
        throw new Error("--status must be 'all', 'disputed', or 'proposed'");
      }
      opts.status = val;
    } else if (arg === "--min-volume" || arg.startsWith("--min-volume=")) {
      const val = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[++i];
      const num = Number(val);
      if (!Number.isFinite(num) || num < 0) throw new Error("--min-volume must be a non-negative number");
      opts.minVolume = num;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return opts;
}

export function formatHelp() {
  return [
    `sharp-radar-mcp v${VERSION} — MCP stdio bridge & CLI for Sharp (Polymarket Whale & Cluster Radar)`,
    "",
    "Usage:",
    "  sharp-radar-mcp                         Start MCP stdio server (for Claude Desktop, Cursor, Windsurf, Cline, Codex)",
    "  sharp-radar-mcp --signals [options]     Fetch live Polymarket sharp-move & whale-cluster signals",
    "  sharp-radar-mcp --disputes [options]    Fetch live OracleWatch UMA disputes & 2-hour challenge windows",
    "  sharp-radar-mcp --pro-key <key>         Use a Sharp Pro key (Authorization: Bearer <key>)",
    "",
    "Options:",
    "  --signals               Fetch live signals from Sharp MCP and print them",
    "  --disputes              Fetch live UMA disputes from Sharp MCP and print them",
    "  --pro-key <key>         Sharp Pro key (or set SHARP_PRO_KEY env var)",
    "  --limit <n>             Max signals (free: 1-8, pro: 1-50)",
    "  --min-usd <n>           Pro filter: minimum USD notional",
    "  --min-score <n>         Pro filter: minimum sharp score (0-100)",
    "  --query <text>          Pro filter: market question/slug substring",
    "  --kind <trade|cluster>  Pro filter: signal kind",
    "  --flag <name>           Pro filter: CONVICTION_WHALE, WALLET_CLUSTER, LIQUIDITY_SHOCK, etc.",
    "  --status <all|disputed|proposed>  OracleWatch filter: UMA resolution status",
    "  --min-volume <n>        OracleWatch filter: minimum market volume in USD",
    "  --json                  Output raw JSON payload in CLI mode",
    "  --stdio                 Force MCP stdio bridge mode",
    `  --endpoint <url>        Override MCP endpoint (default: ${DEFAULT_ENDPOINT})`,
    "  -v, --version           Print version",
    "  -h, --help              Show this help message",
    "",
    "Docs & Pro keys: https://sharp.monis.dpdns.org",
  ].join("\n");
}

function formatUsd(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return "$0";
  if (num >= 1_000_000) return `$${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `$${(num / 1_000).toFixed(1)}k`;
  return `$${num.toFixed(0)}`;
}

export function formatSignalsText(payload) {
  const lines = [];
  const tier = payload?.tier || "free";
  const stats = payload?.stats || {};
  const signals = Array.isArray(payload?.signals) ? payload.signals : [];
  lines.push(
    `Sharp Radar (${String(tier).toUpperCase()}) — ${signals.length} signal(s) | ${stats.marketsIndexed ?? 0} markets indexed | ${stats.whaleTrades ?? 0} whales | ${stats.clusters ?? 0} clusters`
  );
  if (!signals.length) {
    lines.push("No matching signals in the current window.");
    return lines.join("\n");
  }
  for (const [idx, s] of signals.entries()) {
    const score = s.score ?? s.sharpScore ?? "-";
    const usd = formatUsd(s.notionalUsd ?? s.totalNotionalUsd ?? s.usdValue ?? 0);
    const flags = Array.isArray(s.flags) && s.flags.length ? ` [${s.flags.join(", ")}]` : "";
    const side = [s.side, s.outcome].filter(Boolean).join(" ");
    const price = s.price !== undefined ? ` @ ${Number(s.price).toFixed(3)}` : "";
    const wallet = s.wallet || (Array.isArray(s.wallets) ? `${s.wallets.length} wallets` : "");
    lines.push(`${idx + 1}. [score ${score}] ${usd} ${side}${price}${flags}`);
    lines.push(`   ${s.question || s.market?.question || s.slug || s.conditionId}`);
    if (wallet) lines.push(`   wallet: ${wallet}`);
  }
  return lines.join("\n");
}

export function formatDisputesText(payload) {
  const summary = payload?.summary || {};
  const opportunities = Array.isArray(payload?.opportunities) ? payload.opportunities : [];
  const lines = [
    `Sharp OracleWatch — ${opportunities.length} UMA opportunity(ies) | ${summary.disputedCount ?? 0} disputed | ${summary.proposedCount ?? 0} proposed | ${formatUsd(summary.totalVolumeUsd ?? 0)} volume | ${summary.highTensionCount ?? 0} high tension`
  ];
  if (!opportunities.length) {
    lines.push("No matching UMA disputes or proposals in the current window.");
    return lines.join("\n");
  }
  for (const [idx, market] of opportunities.entries()) {
    const flags = Array.isArray(market.flags) && market.flags.length ? ` [${market.flags.join(", ")}]` : "";
    lines.push(
      `${idx + 1}. [${String(market.status || "").toUpperCase()}] [score ${market.disputeScore ?? "-"}/100] ${formatUsd(
        market.volumeUsd ?? 0
      )} volume · ${Number(market.challengeSpreadPct ?? 0).toFixed(2)}% spread · ${market.disputeRounds ?? 0} round(s)${flags}`
    );
    lines.push(`   ${market.question || market.slug || market.id}`);
    lines.push(
      `   YES ${Number(market.yesPrice ?? 0).toFixed(3)} / NO ${Number(market.noPrice ?? 0).toFixed(3)} · liquidity ${formatUsd(
        market.liquidityUsd ?? 0
      )} · UMA bond ${market.umaBond === null || market.umaBond === undefined ? "n/a" : formatUsd(market.umaBond)}`
    );
    if (market.url) lines.push(`   ${market.url}`);
  }
  return lines.join("\n");
}

export async function fetchSignalsCli(opts, { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const usePro = Boolean(opts.proKey);
  const toolName = usePro ? "get_pro_signals" : "get_sharp_signals";
  const args = {};
  if (opts.limit !== undefined) args.limit = opts.limit;
  if (usePro) {
    if (opts.minUsd !== undefined) args.minUsd = opts.minUsd;
    if (opts.minScore !== undefined) args.minScore = opts.minScore;
    if (opts.query !== undefined) args.query = opts.query;
    if (opts.kind !== undefined) args.kind = opts.kind;
    if (opts.flag !== undefined) args.flag = opts.flag;
  }

  const [rpcResponse] = await forwardJsonRpc(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: toolName, arguments: args },
    },
    { endpoint: opts.endpoint, proKey: opts.proKey, fetchImpl, timeoutMs }
  );

  if (!rpcResponse) {
    throw new Error("Empty response from Sharp MCP server");
  }
  if (rpcResponse.error) {
    throw new Error(rpcResponse.error.message || `MCP error ${rpcResponse.error.code}`);
  }
  const result = rpcResponse.result || {};
  let payload = result.structuredContent;
  if (!payload && Array.isArray(result.content) && result.content[0]?.text) {
    try {
      payload = JSON.parse(result.content[0].text);
    } catch {
      payload = { text: result.content[0].text };
    }
  }
  if (result.isError) {
    const msg = payload?.error || payload?.message || result.content?.[0]?.text || "Sharp tool call returned an error";
    throw new Error(String(msg));
  }
  return payload;
}

export async function fetchDisputesCli(opts, { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const args = {};
  if (opts.status !== undefined) args.status = opts.status;
  if (opts.limit !== undefined) args.limit = opts.limit;
  if (opts.minVolume !== undefined) args.min_volume = opts.minVolume;

  const [rpcResponse] = await forwardJsonRpc(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "get_uma_disputes", arguments: args },
    },
    { endpoint: opts.endpoint, fetchImpl, timeoutMs }
  );

  if (!rpcResponse) {
    throw new Error("Empty response from Sharp MCP server");
  }
  if (rpcResponse.error) {
    throw new Error(rpcResponse.error.message || `MCP error ${rpcResponse.error.code}`);
  }
  const result = rpcResponse.result || {};
  let payload = result.structuredContent;
  if (!payload && Array.isArray(result.content) && result.content[0]?.text) {
    try {
      payload = JSON.parse(result.content[0].text);
    } catch {
      payload = { text: result.content[0].text };
    }
  }
  if (result.isError) {
    const msg = payload?.error || payload?.message || result.content?.[0]?.text || "Sharp tool call returned an error";
    throw new Error(String(msg));
  }
  return payload;
}

export async function runCli(argv = process.argv.slice(2), io = {}) {
  const input = io.input || process.stdin;
  const output = io.output || process.stdout;
  const errorOutput = io.errorOutput || process.stderr;
  const env = io.env || process.env;
  const fetchImpl = io.fetchImpl || globalThis.fetch;

  let opts;
  try {
    opts = parseCliArgs(argv, env);
  } catch (err) {
    errorOutput.write(`Error: ${err.message}\nRun "sharp-radar-mcp --help" for usage.\n`);
    return 2;
  }

  if (opts.help) {
    output.write(`${formatHelp()}\n`);
    return 0;
  }
  if (opts.version) {
    output.write(`${VERSION}\n`);
    return 0;
  }

  if (opts.disputes) {
    try {
      const payload = await fetchDisputesCli(opts, { fetchImpl });
      if (opts.json) {
        output.write(`${JSON.stringify(payload, null, 2)}\n`);
      } else {
        output.write(`${formatDisputesText(payload)}\n`);
      }
      return 0;
    } catch (err) {
      errorOutput.write(`Error: ${err.message}\n`);
      return 1;
    }
  }

  const runSignalsMode = opts.signals || (!opts.stdio && opts.proKeyExplicit && Boolean(input.isTTY));
  if (runSignalsMode) {
    try {
      const payload = await fetchSignalsCli(opts, { fetchImpl });
      if (opts.json) {
        output.write(`${JSON.stringify(payload, null, 2)}\n`);
      } else {
        output.write(`${formatSignalsText(payload)}\n`);
      }
      return 0;
    } catch (err) {
      errorOutput.write(`Error: ${err.message}\n`);
      return 1;
    }
  }

  const bridge = startStdioBridge({
    input,
    output,
    endpoint: opts.endpoint,
    proKey: opts.proKey,
    fetchImpl,
  });
  await bridge.done;
  return 0;
}

const __isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
  }
})();
if (__isMain) {
  const code = await runCli(process.argv.slice(2));
  if (code !== 0) {
    process.exitCode = code;
  }
}
