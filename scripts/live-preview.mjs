#!/usr/bin/env node
/**
 * Read-only live probe: fetches Polymarket public data, computes Sharp signals,
 * and prints the top signals. No writes, no secrets, no spend.
 */
import { loadSnapshot } from "../src/worker.mjs";

const snapshot = await loadSnapshot({
  TRADE_PAGES: process.env.TRADE_PAGES || "3",
  MARKET_PAGES: process.env.MARKET_PAGES || "1"
});

const preview = {
  stats: snapshot.stats,
  sources: snapshot.sources,
  topSignals: snapshot.signals.slice(0, 8).map((signal) => ({
    rank: signal.rank,
    kind: signal.kind,
    sharpScore: signal.sharpScore,
    flags: signal.flags,
    question: signal.question,
    outcome: signal.outcome,
    side: signal.side,
    price: signal.price,
    notionalUsd: signal.notionalUsd,
    liquidityRatio: signal.liquidityRatio,
    walletCount: signal.walletCount,
    wallet: signal.walletMasked,
    ageSeconds: signal.ageSeconds
  }))
};

console.log(JSON.stringify(preview, null, 2));
