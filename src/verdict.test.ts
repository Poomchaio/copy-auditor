import assert from "node:assert/strict";
import test from "node:test";
import { decide, type Facts } from "./verdict";

/** A wallet and token that pass every check at a $100 copy. */
function facts(over: Partial<Facts> = {}): Facts {
  return {
    leader: "Leader1111111111111111111111111111111111111",
    fetchedAt: "2026-12-06T00:00:00Z",
    tradesOk: true,
    pnlOk: true,
    pace: { trades: 40, minutes: 6_000, pageFull: false },
    buy: {
      mint: "Mint11111111111111111111111111111111111111",
      symbol: "GOOD",
      name: "Good",
      imageUrl: null,
      txHash: "tx-buy",
      timestamp: "2026-12-05T23:00:00Z",
      entryPriceUsd: 1,
      usd: 500,
    },
    soldAfterBuy: false,
    position: { boughtTokens: 1_000, soldTokens: 100, trades: 4, complete: true },
    record: {
      totalRealizedPnlUsd: 5_000,
      winners: 8,
      winnersSumUsd: 9_000,
      best: { symbol: "TOP", realizedPnlUsd: 3_000 },
      complete: true,
    },
    security: { mintAuthorityActive: false, freezeAuthorityActive: false },
    top10NonLpShare: 0.2,
    priceUsd: 1.05,
    exitReserveUsd: 100_000,
    ...over,
  };
}

function verdictOf(over: Partial<Facts>, copyUsd = 100) {
  const decision = decide(facts(over), copyUsd);
  return [decision.verdict, decision.ruleId];
}

test("every check passing is the only way to COPY", () => {
  const decision = decide(facts(), 100);
  assert.equal(decision.verdict, "COPY");
  assert.equal(decision.maxCopyUsd, 2_000);
  assert.equal(decision.checks.length, 9);
  assert.ok(decision.checks.every((check) => check.status === "pass"));
  assert.ok(decision.checks.every((check) => check.source.startsWith("GET /onchain/")));
});

test("a failed wallet call gives no verdict", () => {
  assert.deepEqual(verdictOf({ tradesOk: false, pnlOk: false }), [
    "INSUFFICIENT_DATA",
    "missing_wallet",
  ]);
  assert.deepEqual(verdictOf({ tradesOk: false }), ["INSUFFICIENT_DATA", "missing_trades"]);
  assert.deepEqual(verdictOf({ pnlOk: false }), ["INSUFFICIENT_DATA", "missing_pnl"]);
});

test("no buy in the window is nothing to copy", () => {
  assert.deepEqual(verdictOf({ buy: null }), ["NO_BUY", "no_buy"]);
});

test("a sell after the buy is too late", () => {
  assert.deepEqual(verdictOf({ soldAfterBuy: true }), ["TOO_LATE", "holding"]);
});

test("selling 70% of the tokens bought is too late, 69% is not", () => {
  const sold = (soldTokens: number) => ({
    position: { boughtTokens: 1_000, soldTokens, trades: 5, complete: true },
  });
  assert.deepEqual(verdictOf(sold(700)), ["TOO_LATE", "holding"]);
  assert.deepEqual(verdictOf(sold(690)), ["COPY", "copy"]);
});

test("a truncated position history cannot prove the wallet still holds", () => {
  assert.deepEqual(
    verdictOf({
      position: { boughtTokens: 1_000, soldTokens: 100, trades: 900, complete: false },
    }),
    ["INSUFFICIENT_DATA", "holding"],
  );
});

test("300 trades inside a day is a bot, and that outranks an exit", () => {
  const pace = (minutes: number) => ({ pace: { trades: 300, minutes, pageFull: true } });
  assert.deepEqual(verdictOf(pace(2)), ["SKIP", "pace"]);
  assert.deepEqual(verdictOf({ ...pace(2), soldAfterBuy: true }), ["SKIP", "pace"]);
  assert.deepEqual(verdictOf(pace(1_440)), ["COPY", "copy"]);
});

test("a short burst of trades is a bot even without a full page", () => {
  assert.deepEqual(verdictOf({ pace: { trades: 40, minutes: 10, pageFull: false } }), [
    "SKIP",
    "pace",
  ]);
  assert.deepEqual(verdictOf({ pace: { trades: 39, minutes: 10, pageFull: false } }), [
    "COPY",
    "copy",
  ]);
});

test("a wallet that lost money overall is skipped", () => {
  const record = { ...facts().record!, totalRealizedPnlUsd: -40 };
  assert.deepEqual(verdictOf({ record }), ["SKIP", "net_pnl"]);
});

test("fewer than three winning tokens is skipped", () => {
  const record = { ...facts().record!, winners: 2 };
  assert.deepEqual(verdictOf({ record }), ["SKIP", "track_record"]);
});

test("one token carrying 60% of the winnings is skipped", () => {
  const record = { ...facts().record!, best: { symbol: "LUCK", realizedPnlUsd: 5_400 } };
  assert.deepEqual(verdictOf({ record }), ["SKIP", "one_hit"]);
});

test("a cut-off winner list cannot prove a one-hit wallet, so it blocks instead", () => {
  const record = {
    ...facts().record!,
    best: { symbol: "LUCK", realizedPnlUsd: 5_400 },
    complete: false,
  };
  assert.deepEqual(verdictOf({ record }), ["INSUFFICIENT_DATA", "one_hit"]);
});

test("a cut-off winner list still clears a wallet whose best token is small", () => {
  const record = { ...facts().record!, complete: false };
  assert.deepEqual(verdictOf({ record }), ["COPY", "copy"]);
});

test("live mint authority is skipped", () => {
  const security = { mintAuthorityActive: true, freezeAuthorityActive: false };
  assert.deepEqual(verdictOf({ security }), ["SKIP", "authority"]);
});

test("concentrated holders are skipped", () => {
  assert.deepEqual(verdictOf({ top10NonLpShare: 0.5 }), ["SKIP", "holders"]);
});

test("price 25% above the leader's entry is too late", () => {
  assert.deepEqual(verdictOf({ priceUsd: 1.25 }), ["TOO_LATE", "price"]);
  assert.deepEqual(verdictOf({ priceUsd: 1.24 }), ["COPY", "copy"]);
});

test("price half the leader's entry is too late as well: the trade already failed", () => {
  assert.deepEqual(verdictOf({ priceUsd: 0.5 }), ["TOO_LATE", "price"]);
  assert.deepEqual(verdictOf({ priceUsd: 0.6 }), ["COPY", "copy"]);
});

test("a copy larger than 2% of exit liquidity is too late", () => {
  assert.deepEqual(verdictOf({}, 2_001), ["TOO_LATE", "size"]);
  assert.deepEqual(verdictOf({}, 2_000), ["COPY", "copy"]);
});

test("missing data never becomes COPY", () => {
  const gaps: Partial<Facts>[] = [
    { position: null },
    { pace: null },
    { record: null },
    { security: null },
    { top10NonLpShare: null },
    { priceUsd: null },
    { exitReserveUsd: null },
  ];
  for (const gap of gaps) {
    assert.equal(decide(facts(gap), 100).verdict, "INSUFFICIENT_DATA", JSON.stringify(gap));
  }
});

test("a proven failure outranks missing data elsewhere", () => {
  const security = { mintAuthorityActive: true, freezeAuthorityActive: false };
  assert.deepEqual(verdictOf({ security, top10NonLpShare: null, priceUsd: null }), [
    "SKIP",
    "authority",
  ]);
});
