import { cgGet } from "./coingecko";
import {
  latestBuy,
  paceOf,
  parseExitReserveUsd,
  parsePnlPage,
  parsePriceUsd,
  parseSecurity,
  parseTokenMeta,
  parseTop10NonLpShare,
  parseTrades,
  positionOf,
  summarizeRecord,
  type PnlPage,
  type Trade,
} from "./parse";
import { decide, type Decision, type Facts } from "./verdict";

export type AuditResult = Decision & { facts: Facts };

const PAGE_SIZE = 300;
const MAX_PNL_PAGES = 5;
const MAX_POSITION_PAGES = 3;
const CACHE_MS = 60_000;
const DAY_MS = 86_400_000;

const cache = new Map<string, { at: number; facts: Promise<Facts> }>();

/** Facts are cached for a minute per wallet so the card, the watch poll and the Blink agree. */
export async function auditWallet(
  leader: string,
  copyUsd: number,
  apiKey: string,
  options: { fresh?: boolean } = {},
): Promise<AuditResult> {
  const hit = cache.get(leader);
  let facts: Promise<Facts>;
  if (hit && !options.fresh && Date.now() - hit.at < CACHE_MS) {
    facts = hit.facts;
  } else {
    facts = loadFacts(leader, apiKey);
    if (cache.size > 200) cache.clear();
    cache.set(leader, { at: Date.now(), facts });
  }
  const loaded = await facts;
  return { ...decide(loaded, copyUsd), facts: loaded };
}

/** One cheap call for the watcher: has the newest buy changed, or been sold since? */
export async function latestBuyKey(leader: string, apiKey: string): Promise<string | null> {
  const payload = await cgGet(walletTradesPath(leader), apiKey);
  if (!payload) return null;
  const found = latestBuy(parseTrades(payload).trades);
  return found ? `${found.trade.txHash}:${found.soldAfterBuy ? "sold" : "held"}` : "no-buy";
}

async function loadFacts(leader: string, apiKey: string): Promise<Facts> {
  const facts: Facts = {
    leader,
    fetchedAt: new Date().toISOString(),
    tradesOk: false,
    pnlOk: false,
    pace: null,
    buy: null,
    soldAfterBuy: false,
    position: null,
    record: null,
    security: null,
    top10NonLpShare: null,
    priceUsd: null,
    exitReserveUsd: null,
  };

  const [tradesPayload, record] = await Promise.all([
    cgGet(walletTradesPath(leader), apiKey),
    loadRecord(leader, apiKey),
  ]);
  if (record) {
    facts.pnlOk = true;
    facts.record = record;
  }
  if (!tradesPayload) return facts;

  const { trades } = parseTrades(tradesPayload);
  facts.tradesOk = true;
  facts.pace = paceOf(trades, PAGE_SIZE);
  const found = latestBuy(trades);
  if (!found) return facts;

  const mint = found.trade.toToken;
  const token = `/onchain/networks/solana/tokens/${mint}`;
  const [info, holders, pools, market, position] = await Promise.all([
    cgGet(`${token}/info`, apiKey),
    cgGet(`${token}/top_holders?holders=40`, apiKey),
    cgGet(`${token}/pools`, apiKey),
    cgGet(token, apiKey),
    loadPosition(leader, mint, apiKey),
  ]);

  const meta = parseTokenMeta(info ?? market);
  facts.buy = {
    mint,
    symbol: meta.symbol ?? mint.slice(0, 4),
    name: meta.name,
    imageUrl: meta.imageUrl,
    txHash: found.trade.txHash,
    timestamp: found.trade.timestamp,
    entryPriceUsd: found.trade.priceToUsd,
    usd: found.trade.volumeUsd,
  };
  facts.soldAfterBuy = found.soldAfterBuy;
  facts.position = position;
  facts.security = info ? parseSecurity(info) : null;
  facts.top10NonLpShare = holders ? parseTop10NonLpShare(holders) : null;
  facts.exitReserveUsd = pools ? parseExitReserveUsd(pools, mint) : null;
  facts.priceUsd = market ? parsePriceUsd(market) : null;
  return facts;
}

/** Realized PnL per token, best first, until the winners run out or the page cap is hit. */
async function loadRecord(leader: string, apiKey: string): Promise<Facts["record"]> {
  const pages: PnlPage[] = [];
  for (let page = 1; page <= MAX_PNL_PAGES; page += 1) {
    const payload = await cgGet(
      `/onchain/wallets/${leader}/pnl?networks=solana&sort=realized_pnl_usd_desc&per_page=${PAGE_SIZE}&page=${page}`,
      apiKey,
    );
    const parsed = payload ? parsePnlPage(payload) : null;
    if (!parsed) return page === 1 ? null : summarizeRecord(pages, PAGE_SIZE);
    pages.push(parsed);
    const done =
      parsed.rows.length < PAGE_SIZE || parsed.rows.some((row) => row.realizedPnlUsd <= 0);
    if (done) break;
  }
  return summarizeRecord(pages, PAGE_SIZE);
}

/** The wallet's trades of one token over the last 30 days, the longest window CoinGecko allows. */
async function loadPosition(
  leader: string,
  mint: string,
  apiKey: string,
): Promise<Facts["position"]> {
  const to = new Date();
  const from = new Date(to.getTime() - 30 * DAY_MS + 3_600_000);
  const window = `token=${mint}&from=${minute(from)}&to=${minute(to)}&per_page=${PAGE_SIZE}`;
  const trades: Trade[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_POSITION_PAGES; page += 1) {
    const suffix: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
    const payload = await cgGet(`${walletTradesPath(leader, false)}?${window}${suffix}`, apiKey);
    if (!payload) return page === 0 ? null : positionOf(trades, mint, false);
    const parsed = parseTrades(payload);
    trades.push(...parsed.trades);
    cursor = parsed.nextCursor;
    if (!cursor) break;
  }
  // A leftover cursor means we hit the page cap with more history unread.
  return positionOf(trades, mint, !cursor);
}

function walletTradesPath(leader: string, withPageSize = true): string {
  const path = `/onchain/networks/solana/wallets/${leader}/trades`;
  return withPageSize ? `${path}?per_page=${PAGE_SIZE}` : path;
}

function minute(date: Date): string {
  return date.toISOString().slice(0, 16);
}
