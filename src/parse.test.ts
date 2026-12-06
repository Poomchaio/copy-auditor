import assert from "node:assert/strict";
import test from "node:test";
import {
  authorityActive,
  latestBuy,
  paceOf,
  parseExitReserveUsd,
  parsePnlPage,
  parseTop10NonLpShare,
  parseTrades,
  positionOf,
  summarizeRecord,
} from "./parse";
import { SOL, USDC } from "./solana";

function row(tx: string, at: string, from: string, to: string, kind = "buy") {
  return {
    id: tx,
    type: "trade",
    attributes: {
      kind,
      tx_hash: tx,
      block_timestamp: at,
      from_token_address: from,
      to_token_address: to,
      from_token_amount: "2",
      to_token_amount: "1000",
      price_to_in_usd: "0.004",
      volume_in_usd: "4",
    },
  };
}

test("the latest buy is the newest trade that received a non-base token", () => {
  const { trades } = parseTrades({
    data: [
      row("tx-old", "2026-12-01T00:00:00Z", SOL, "MintA"),
      row("tx-new", "2026-12-06T00:00:00Z", SOL, "MintB"),
      // Swapping USDC into SOL is labelled a buy by the pool, but it is not a token to copy.
      row("tx-sol", "2026-12-06T02:00:00Z", USDC, SOL),
    ],
    meta: { next_cursor: null },
  });
  const found = latestBuy(trades);
  assert.equal(found?.trade.txHash, "tx-new");
  assert.equal(found?.trade.priceToUsd, 0.004);
  assert.equal(found?.soldAfterBuy, false);
});

test("sending the token away after the buy counts as sold, whatever `kind` says", () => {
  const { trades } = parseTrades({
    data: [
      row("tx-buy", "2026-12-06T00:00:00Z", SOL, "MintB"),
      row("tx-exit", "2026-12-06T01:00:00Z", "MintB", SOL, "buy"),
    ],
  });
  assert.equal(latestBuy(trades)?.soldAfterBuy, true);
});

test("a wallet that only sold has no buy", () => {
  const { trades } = parseTrades({ data: [row("tx", "2026-12-06T00:00:00Z", "MintA", SOL)] });
  assert.equal(latestBuy(trades), null);
});

test("position adds up token amounts in both directions", () => {
  const { trades } = parseTrades({
    data: [
      row("b1", "2026-12-01T00:00:00Z", SOL, "MintB"),
      row("b2", "2026-12-02T00:00:00Z", SOL, "MintB"),
      row("s1", "2026-12-03T00:00:00Z", "MintB", SOL),
    ],
  });
  assert.deepEqual(positionOf(trades, "MintB"), {
    boughtTokens: 2_000,
    soldTokens: 2,
    trades: 3,
    complete: true,
  });
});

test("pace measures the span of a full page", () => {
  const { trades } = parseTrades({
    data: [
      row("a", "2026-12-06T00:02:00Z", SOL, "MintA"),
      row("b", "2026-12-06T00:00:00Z", SOL, "MintA"),
    ],
  });
  assert.deepEqual(paceOf(trades, 2), { trades: 2, minutes: 2, pageFull: true });
  assert.equal(paceOf(trades, 300)?.pageFull, false);
});

function pnlPage(rows: [string, string][]) {
  return parsePnlPage({
    data: {
      attributes: {
        total_realized_pnl_usd: "1000",
        token_stats: rows.map(([address, pnl]) => ({
          address,
          symbol: address,
          realized_pnl_usd: pnl,
        })),
      },
    },
  })!;
}

test("the record ignores SOL and stablecoins and is complete once a loser shows up", () => {
  const record = summarizeRecord([pnlPage([[SOL, "900"], ["A", "600"], ["B", "300"], ["C", "-5"]])], 300);
  assert.deepEqual(record, {
    totalRealizedPnlUsd: 1000,
    winners: 2,
    winnersSumUsd: 900,
    best: { symbol: "A", realizedPnlUsd: 600 },
    complete: true,
  });
});

test("a full page of winners with nothing after it is not complete", () => {
  const record = summarizeRecord([pnlPage([["A", "600"], ["B", "300"]])], 2);
  assert.equal(record?.complete, false);
});

test("a revoked authority reads 'no'; an address means it is live", () => {
  assert.equal(authorityActive("no"), false);
  assert.equal(authorityActive("yes"), true);
  assert.equal(authorityActive("9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM"), true);
  assert.equal(authorityActive(null), null);
});

test("top 10 share skips the pool and takes the next ten holders", () => {
  const holders = [
    { label: "LP", percentage: "17.5" },
    ...Array.from({ length: 12 }, () => ({ label: null, percentage: "2" })),
  ];
  const share = parseTop10NonLpShare({ data: { attributes: { holders } } });
  assert.equal(share?.toFixed(2), "0.20");
});

test("exit liquidity counts SOL and USDC pools on either side, and nothing else", () => {
  const pool = (base: string, quote: string, reserve: string) => ({
    attributes: { reserve_in_usd: reserve },
    relationships: {
      base_token: { data: { id: `solana_${base}` } },
      quote_token: { data: { id: `solana_${quote}` } },
    },
  });
  const reserve = parseExitReserveUsd(
    { data: [pool("Mint", SOL, "1000"), pool(USDC, "Mint", "500"), pool("Other", "Mint", "9000")] },
    "Mint",
  );
  assert.equal(reserve, 1500);
  // A pool that does not include the mint must not inflate the cap.
  assert.equal(
    parseExitReserveUsd({ data: [pool(SOL, "Unrelated", "9000")] }, "Mint"),
    null,
  );
});
