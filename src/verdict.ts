import { pct, price, signedPct, span, usd } from "./format";

/** Product thresholds, shown next to every verdict. They are choices, not market facts. */
export const RULES = {
  /** Sold this share of the tokens bought in 30 days: the leader is already out. */
  soldShare: 0.7,
  /** 300 trades inside this many minutes (one day) is a bot, not a wallet to follow by hand. */
  botPageMinutes: 1_440,
  /** Even without a full page, this many trades inside this many minutes is a bot. */
  botBurstTrades: 40,
  botBurstMinutes: 30,
  /** One token carrying this share of all winnings is a lucky trade, not a record. */
  oneHitShare: 0.6,
  /** Winning tokens needed before the record counts. */
  minWinners: 3,
  /** Top 10 holders outside the pool holding this share is a concentrated token. */
  top10Max: 0.5,
  /** Price this far above the leader's entry: the move has already happened. */
  priceRun: 0.25,
  /** Price this far below the leader's entry: the trade has already failed. */
  priceDrop: 0.5,
  /** Largest copy size as a share of SOL, USDC and USDT pool liquidity. */
  maxCopyOfReserve: 0.02,
} as const;

export type Verdict = "COPY" | "SKIP" | "TOO_LATE" | "NO_BUY" | "INSUFFICIENT_DATA";
export type CheckStatus = "pass" | "fail" | "unknown";
export type CheckId =
  | "pace"
  | "holding"
  | "net_pnl"
  | "track_record"
  | "one_hit"
  | "authority"
  | "holders"
  | "price"
  | "size";

export interface Check {
  id: CheckId;
  label: string;
  status: CheckStatus;
  detail: string;
  /** The CoinGecko request the number came from. */
  source: string;
}

export interface Buy {
  mint: string;
  symbol: string;
  name: string | null;
  imageUrl: string | null;
  txHash: string;
  timestamp: string;
  /** USD price of the token in the leader's buy. */
  entryPriceUsd: number | null;
  usd: number | null;
}

export interface Facts {
  leader: string;
  fetchedAt: string;
  tradesOk: boolean;
  pnlOk: boolean;
  /** The newest page of trades and the minutes it spans. */
  pace: { trades: number; minutes: number; pageFull: boolean } | null;
  /** Newest trade in the last 7 days where the wallet received a non-base token. */
  buy: Buy | null;
  /** The wallet sent buy.mint away in a trade newer than the buy. */
  soldAfterBuy: boolean;
  /** Token amounts of buy.mint bought and sold over the last 30 days. */
  position: {
    boughtTokens: number;
    soldTokens: number;
    trades: number;
    /** False when CoinGecko still had more pages than we fetched. */
    complete: boolean;
  } | null;
  record: {
    totalRealizedPnlUsd: number;
    /** Tokens with positive realized PnL, base currencies excluded. */
    winners: number;
    winnersSumUsd: number;
    best: { symbol: string; realizedPnlUsd: number } | null;
    /** False when the winner list was cut off before the first non-winner. */
    complete: boolean;
  } | null;
  security: { mintAuthorityActive: boolean; freezeAuthorityActive: boolean } | null;
  /** 0..1 share held by the top 10 holders that are not pools, burns or locks. */
  top10NonLpShare: number | null;
  priceUsd: number | null;
  /** USD liquidity in pools paired with SOL, USDC or USDT. */
  exitReserveUsd: number | null;
}

export interface Decision {
  verdict: Verdict;
  /** The check that decided, or missing_wallet, no_buy, copy. */
  ruleId: string;
  summary: string;
  checks: Check[];
  copyUsd: number;
  /** Largest copy size the pool rule allows. Null when liquidity is unknown. */
  maxCopyUsd: number | null;
}

const FAIL_VERDICT: Record<CheckId, Verdict> = {
  pace: "SKIP",
  holding: "TOO_LATE",
  net_pnl: "SKIP",
  track_record: "SKIP",
  one_hit: "SKIP",
  authority: "SKIP",
  holders: "SKIP",
  price: "TOO_LATE",
  size: "TOO_LATE",
};

/**
 * A proven failure decides, in check order. With no failure, any unknown blocks.
 * COPY needs every check to pass.
 */
export function decide(facts: Facts, copyUsd: number): Decision {
  const maxCopyUsd =
    facts.exitReserveUsd === null
      ? null
      : facts.exitReserveUsd * RULES.maxCopyOfReserve;
  const base = { copyUsd, maxCopyUsd };
  const walletPath = `/onchain/networks/solana/wallets/${facts.leader}/trades`;

  if (!facts.tradesOk || !facts.pnlOk) {
    const ruleId =
      !facts.tradesOk && !facts.pnlOk
        ? "missing_wallet"
        : !facts.tradesOk
          ? "missing_trades"
          : "missing_pnl";
    return {
      ...base,
      verdict: "INSUFFICIENT_DATA",
      ruleId,
      summary: "CoinGecko did not return this wallet's trades or PnL. No verdict.",
      checks: [],
    };
  }
  if (!facts.buy) {
    return {
      ...base,
      verdict: "NO_BUY",
      ruleId: "no_buy",
      summary: "No token buy in the last 7 days. Nothing to copy.",
      checks: [paceCheck(facts, walletPath)],
    };
  }

  const checks = buildChecks(facts, facts.buy, copyUsd, maxCopyUsd, walletPath);
  const failed = checks.find((check) => check.status === "fail");
  if (failed) {
    return {
      ...base,
      verdict: FAIL_VERDICT[failed.id],
      ruleId: failed.id,
      summary: failed.detail,
      checks,
    };
  }
  const unknown = checks.find((check) => check.status === "unknown");
  if (unknown) {
    return {
      ...base,
      verdict: "INSUFFICIENT_DATA",
      ruleId: unknown.id,
      summary: `${unknown.detail} Not treated as safe.`,
      checks,
    };
  }
  return {
    ...base,
    verdict: "COPY",
    ruleId: "copy",
    summary: `Every check passed. ${usd(copyUsd)} fits under the ${usd(maxCopyUsd ?? 0)} cap for ${facts.buy.symbol}.`,
    checks,
  };
}

function buildChecks(
  facts: Facts,
  buy: Buy,
  copyUsd: number,
  maxCopyUsd: number | null,
  walletPath: string,
): Check[] {
  const pnlPath = `/onchain/wallets/${facts.leader}/pnl?networks=solana`;
  const tokenPath = `/onchain/networks/solana/tokens/${buy.mint}`;
  return [
    paceCheck(facts, walletPath),
    holdingCheck(facts, buy, `${walletPath}?token=${buy.mint}`),
    netPnlCheck(facts, pnlPath),
    trackRecordCheck(facts, pnlPath),
    oneHitCheck(facts, pnlPath),
    authorityCheck(facts, `${tokenPath}/info`),
    holdersCheck(facts, `${tokenPath}/top_holders`),
    priceCheck(facts, buy, tokenPath),
    sizeCheck(facts, copyUsd, maxCopyUsd, `${tokenPath}/pools`),
  ];
}

function check(
  id: CheckId,
  label: string,
  status: CheckStatus,
  detail: string,
  path: string,
): Check {
  return { id, label, status, detail, source: `GET ${path}` };
}

function holdingCheck(facts: Facts, buy: Buy, path: string): Check {
  const label = "Still holding";
  if (facts.soldAfterBuy) {
    return check("holding", label, "fail", `Sold ${buy.symbol} after this buy.`, path);
  }
  const position = facts.position;
  if (!position || position.boughtTokens <= 0) {
    return check(
      "holding",
      label,
      "unknown",
      `30-day trades of ${buy.symbol} did not load.`,
      path,
    );
  }
  if (!position.complete) {
    return check(
      "holding",
      label,
      "unknown",
      `30-day trades of ${buy.symbol} were truncated. Not treated as safe.`,
      path,
    );
  }
  const share = position.soldTokens / position.boughtTokens;
  const detail =
    share >= 1
      ? `Sold as much ${buy.symbol} as it bought in the last 30 days.`
      : `Sold ${pct(share)} of the ${buy.symbol} it bought in the last 30 days.`;
  return check("holding", label, share >= RULES.soldShare ? "fail" : "pass", detail, path);
}

function paceCheck(facts: Facts, path: string): Check {
  const label = "Slow enough to follow";
  const pace = facts.pace;
  if (!pace) return check("pace", label, "unknown", "Trade history did not load.", path);
  if (pace.pageFull) {
    const fast = pace.minutes < RULES.botPageMinutes;
    return check(
      "pace",
      label,
      fast ? "fail" : "pass",
      fast
        ? `${pace.trades} trades in ${span(pace.minutes)}. This is a bot.`
        : `${pace.trades} trades over ${span(pace.minutes)}.`,
      path,
    );
  }
  // A short burst is still a bot even before CoinGecko fills the page.
  if (pace.trades >= RULES.botBurstTrades && pace.minutes < RULES.botBurstMinutes) {
    return check(
      "pace",
      label,
      "fail",
      `${pace.trades} trades in ${span(pace.minutes)}. This is a bot.`,
      path,
    );
  }
  return check("pace", label, "pass", `${pace.trades} trades in the last 7 days.`, path);
}

function netPnlCheck(facts: Facts, path: string): Check {
  const label = "Profitable overall";
  if (!facts.record) return check("net_pnl", label, "unknown", "PnL did not load.", path);
  const total = facts.record.totalRealizedPnlUsd;
  return check(
    "net_pnl",
    label,
    total > 0 ? "pass" : "fail",
    `All-time realized PnL on Solana is ${usd(total)}.`,
    path,
  );
}

function trackRecordCheck(facts: Facts, path: string): Check {
  const label = "Repeat winner";
  const record = facts.record;
  if (!record) return check("track_record", label, "unknown", "PnL did not load.", path);
  const count = `${record.winners}${record.complete ? "" : "+"}`;
  if (record.winners >= RULES.minWinners) {
    return check("track_record", label, "pass", `${count} tokens closed in profit.`, path);
  }
  return check(
    "track_record",
    label,
    record.complete ? "fail" : "unknown",
    `${count} tokens closed in profit. The rule needs ${RULES.minWinners}.`,
    path,
  );
}

function oneHitCheck(facts: Facts, path: string): Check {
  const label = "Not one lucky trade";
  const record = facts.record;
  if (!record) return check("one_hit", label, "unknown", "PnL did not load.", path);
  if (!record.best || record.winnersSumUsd <= 0) {
    return check("one_hit", label, "pass", "No winning token yet.", path);
  }
  const share = record.best.realizedPnlUsd / record.winnersSumUsd;
  const detail = `${record.best.symbol} is ${pct(share)} of its winnings (${usd(record.best.realizedPnlUsd)} of ${usd(record.winnersSumUsd)}).`;
  if (share < RULES.oneHitShare) return check("one_hit", label, "pass", detail, path);
  // A cut-off list understates total winnings, so the share is only an upper bound.
  return check("one_hit", label, record.complete ? "fail" : "unknown", detail, path);
}

function authorityCheck(facts: Facts, path: string): Check {
  const label = "Mint and freeze revoked";
  const security = facts.security;
  if (!security) {
    return check("authority", label, "unknown", "Token authorities did not load.", path);
  }
  const { mintAuthorityActive: mint, freezeAuthorityActive: freeze } = security;
  if (!mint && !freeze) {
    return check("authority", label, "pass", "Mint and freeze authority are revoked.", path);
  }
  const detail =
    mint && freeze
      ? "Mint and freeze authority are still active. The issuer can mint more or freeze yours."
      : mint
        ? "Mint authority is still active. The issuer can mint more."
        : "Freeze authority is still active. The issuer can freeze yours.";
  return check("authority", label, "fail", detail, path);
}

function holdersCheck(facts: Facts, path: string): Check {
  const label = "Holders spread out";
  const share = facts.top10NonLpShare;
  if (share === null) {
    return check("holders", label, "unknown", "Top holders did not load.", path);
  }
  return check(
    "holders",
    label,
    share >= RULES.top10Max ? "fail" : "pass",
    `Top 10 holders outside the pool hold ${pct(share)}.`,
    path,
  );
}

function priceCheck(facts: Facts, buy: Buy, path: string): Check {
  const label = "Price near their entry";
  const entry = buy.entryPriceUsd;
  const now = facts.priceUsd;
  if (entry === null || now === null || entry <= 0) {
    return check("price", label, "unknown", "Entry or current price did not load.", path);
  }
  const move = now / entry - 1;
  const detail = `${buy.symbol} is ${price(now)}, ${signedPct(move)} against their entry at ${price(entry)}.`;
  if (move >= RULES.priceRun) {
    return check("price", label, "fail", `${detail} The move already happened.`, path);
  }
  if (move <= -RULES.priceDrop) {
    return check("price", label, "fail", `${detail} The trade already failed.`, path);
  }
  return check("price", label, "pass", detail, path);
}

function sizeCheck(
  facts: Facts,
  copyUsd: number,
  maxCopyUsd: number | null,
  path: string,
): Check {
  const label = "Your size fits the pool";
  if (facts.exitReserveUsd === null || maxCopyUsd === null) {
    return check("size", label, "unknown", "Pool liquidity did not load.", path);
  }
  const cap = `${usd(maxCopyUsd)} cap (${pct(RULES.maxCopyOfReserve)} of ${usd(facts.exitReserveUsd)} in SOL, USDC and USDT pools)`;
  const fits = copyUsd <= maxCopyUsd;
  return check(
    "size",
    label,
    fits ? "pass" : "fail",
    fits ? `${usd(copyUsd)} is under the ${cap}.` : `${usd(copyUsd)} is over the ${cap}.`,
    path,
  );
}
