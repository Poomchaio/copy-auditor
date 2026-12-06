import { BASE_MINTS } from "./solana";
import type { Facts } from "./verdict";

/** One swap by the wallet: it sent `fromToken` and received `toToken`. */
export interface Trade {
  txHash: string;
  timestamp: string;
  fromToken: string;
  toToken: string;
  fromAmount: number;
  toAmount: number;
  /** USD price of the token received. */
  priceToUsd: number | null;
  volumeUsd: number | null;
}

export interface PnlPage {
  totalRealizedPnlUsd: number;
  rows: { address: string; symbol: string; realizedPnlUsd: number }[];
}

// Holder rows that are liquidity or locked supply, not someone who can sell.
const NOT_A_HOLDER = /\b(lp|pool|amm|burn|burned|lock|locked|vesting|bonding)\b/i;

/** Trades newest first. CoinGecko's `kind` flips with pool orientation, so direction comes from the tokens. */
export function parseTrades(payload: unknown): { trades: Trade[]; nextCursor: string | null } {
  const data = field(payload, "data");
  const trades: Trade[] = [];
  if (Array.isArray(data)) {
    for (const item of data) {
      const row = field(item, "attributes");
      const txHash = text(row, "tx_hash");
      const timestamp = text(row, "block_timestamp");
      const fromToken = text(row, "from_token_address");
      const toToken = text(row, "to_token_address");
      if (!txHash || !timestamp || !fromToken || !toToken) continue;
      trades.push({
        txHash,
        timestamp,
        fromToken,
        toToken,
        fromAmount: number(row, "from_token_amount") ?? 0,
        toAmount: number(row, "to_token_amount") ?? 0,
        priceToUsd: number(row, "price_to_in_usd"),
        volumeUsd: number(row, "volume_in_usd"),
      });
    }
  }
  trades.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  const cursor = text(field(payload, "meta"), "next_cursor");
  return { trades, nextCursor: cursor };
}

/** The newest trade where the wallet received a token other than SOL, USDC or USDT. */
export function latestBuy(
  trades: Trade[],
): { trade: Trade; soldAfterBuy: boolean } | null {
  const index = trades.findIndex((trade) => !BASE_MINTS.has(trade.toToken));
  const trade = trades[index];
  if (!trade) return null;
  const soldAfterBuy = trades
    .slice(0, index)
    .some((later) => later.fromToken === trade.toToken);
  return { trade, soldAfterBuy };
}

export function paceOf(trades: Trade[], pageSize: number): Facts["pace"] {
  const newest = trades[0];
  const oldest = trades[trades.length - 1];
  if (!newest || !oldest) return { trades: 0, minutes: 0, pageFull: false };
  const minutes = (Date.parse(newest.timestamp) - Date.parse(oldest.timestamp)) / 60_000;
  return { trades: trades.length, minutes, pageFull: trades.length >= pageSize };
}

export function positionOf(
  trades: Trade[],
  mint: string,
  complete = true,
): NonNullable<Facts["position"]> {
  let boughtTokens = 0;
  let soldTokens = 0;
  for (const trade of trades) {
    if (trade.toToken === mint) boughtTokens += trade.toAmount;
    if (trade.fromToken === mint) soldTokens += trade.fromAmount;
  }
  return { boughtTokens, soldTokens, trades: trades.length, complete };
}

export function parsePnlPage(payload: unknown): PnlPage | null {
  const attributes = attributesOf(payload);
  const total = number(attributes, "total_realized_pnl_usd");
  const stats = field(attributes, "token_stats");
  if (total === null || !Array.isArray(stats)) return null;
  const rows: PnlPage["rows"] = [];
  for (const item of stats) {
    const address = text(item, "address");
    const realizedPnlUsd = number(item, "realized_pnl_usd");
    if (!address || realizedPnlUsd === null) continue;
    rows.push({ address, symbol: text(item, "symbol") ?? address.slice(0, 4), realizedPnlUsd });
  }
  return { totalRealizedPnlUsd: total, rows };
}

/**
 * Pages arrive sorted by realized PnL, highest first. The winner list is complete
 * once a page ends short or a row at or below zero shows up.
 */
export function summarizeRecord(
  pages: PnlPage[],
  pageSize: number,
): NonNullable<Facts["record"]> | null {
  const first = pages[0];
  if (!first) return null;
  const rows = pages.flatMap((page) => page.rows);
  const last = pages[pages.length - 1];
  const complete =
    rows.some((row) => row.realizedPnlUsd <= 0) ||
    (last !== undefined && last.rows.length < pageSize);
  const winners = rows.filter(
    (row) => row.realizedPnlUsd > 0 && !BASE_MINTS.has(row.address),
  );
  const best = winners.reduce<(typeof winners)[number] | null>(
    (top, row) => (top && top.realizedPnlUsd >= row.realizedPnlUsd ? top : row),
    null,
  );
  return {
    totalRealizedPnlUsd: first.totalRealizedPnlUsd,
    winners: winners.length,
    winnersSumUsd: winners.reduce((sum, row) => sum + row.realizedPnlUsd, 0),
    best: best ? { symbol: best.symbol, realizedPnlUsd: best.realizedPnlUsd } : null,
    complete,
  };
}

export function parseSecurity(payload: unknown): Facts["security"] {
  const attributes = attributesOf(payload);
  const mint = authorityActive(field(attributes, "mint_authority"));
  const freeze = authorityActive(field(attributes, "freeze_authority"));
  if (mint === null || freeze === null) return null;
  return { mintAuthorityActive: mint, freezeAuthorityActive: freeze };
}

/** CoinGecko reports a revoked authority as "no". Anything else that is set counts as live. */
export function authorityActive(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return null;
  const flag = value.trim().toLowerCase();
  if (flag === "") return null;
  return !(flag === "no" || flag === "false" || flag === "null" || flag === "none");
}

export function parseTokenMeta(payload: unknown): {
  symbol: string | null;
  name: string | null;
  imageUrl: string | null;
} {
  const attributes = attributesOf(payload);
  const image = text(attributes, "image_url");
  return {
    symbol: text(attributes, "symbol"),
    name: text(attributes, "name"),
    imageUrl: image && image.startsWith("https://") ? image : null,
  };
}

export function parsePriceUsd(payload: unknown): number | null {
  return number(attributesOf(payload), "price_usd");
}

/** Share of supply held by the 10 largest holders that are not pools, burns or locks. */
export function parseTop10NonLpShare(payload: unknown): number | null {
  const holders = field(attributesOf(payload), "holders");
  if (!Array.isArray(holders)) return null;
  let share = 0;
  let counted = 0;
  for (const holder of holders) {
    const label = text(holder, "label");
    if (label && NOT_A_HOLDER.test(label)) continue;
    const percentage = number(holder, "percentage");
    if (percentage === null) return null;
    share += percentage / 100;
    counted += 1;
    if (counted === 10) break;
  }
  return counted === 0 ? null : share;
}

/** USD liquidity across pools that pair the token with SOL, USDC or USDT. */
export function parseExitReserveUsd(payload: unknown, mint: string): number | null {
  const data = field(payload, "data");
  if (!Array.isArray(data)) return null;
  let reserve = 0;
  let matched = 0;
  for (const pool of data) {
    const relationships = field(pool, "relationships");
    const baseToken = tokenId(relationships, "base_token");
    const quoteToken = tokenId(relationships, "quote_token");
    if (!baseToken || !quoteToken) continue;
    const other =
      baseToken === mint ? quoteToken : quoteToken === mint ? baseToken : null;
    if (!other || !BASE_MINTS.has(other)) continue;
    reserve += number(field(pool, "attributes"), "reserve_in_usd") ?? 0;
    matched += 1;
  }
  // No matching pool is unknown liquidity, not a $0 cap.
  return matched === 0 ? null : reserve;
}

function tokenId(relationships: unknown, key: string): string | null {
  const id = text(field(field(relationships, key), "data"), "id");
  return id ? id.replace(/^solana_/, "") : null;
}

function attributesOf(payload: unknown): unknown {
  return field(field(payload, "data"), "attributes");
}

function field(value: unknown, key: string): unknown {
  if (!value || typeof value !== "object") return undefined;
  return (value as Record<string, unknown>)[key];
}

function text(value: unknown, key: string): string | null {
  const found = field(value, key);
  return typeof found === "string" && found.length > 0 ? found : null;
}

function number(value: unknown, key: string): number | null {
  const found = field(value, key);
  if (typeof found === "number") return Number.isFinite(found) ? found : null;
  if (typeof found !== "string" || found.trim() === "") return null;
  const parsed = Number(found);
  return Number.isFinite(parsed) ? parsed : null;
}
