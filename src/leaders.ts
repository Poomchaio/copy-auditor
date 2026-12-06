import { cgGet } from "./coingecko";
import { BASE_MINTS, isSolanaAddress } from "./solana";

export interface Leader {
  wallet: string;
  /** Symbol of the trending token this wallet is a top trader of. */
  symbol: string;
}

const TOKENS = 5;
const TRADERS_PER_TOKEN = 2;
const CACHE_MS = 600_000;

let cached: { at: number; leaders: Leader[] } | null = null;

/** Wallets worth pasting in: the top traders by realized PnL of Solana's trending tokens. */
export async function trendingLeaders(apiKey: string): Promise<Leader[]> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.leaders;
  const pools = await cgGet("/onchain/networks/solana/trending_pools?page=1", apiKey);
  const leaders: Leader[] = [];
  for (const token of trendingTokens(pools).slice(0, TOKENS)) {
    const top = await cgGet(
      `/onchain/networks/solana/tokens/${token.mint}/top_traders?traders=${TRADERS_PER_TOKEN}&sort=realized_pnl_usd_desc`,
      apiKey,
    );
    for (const wallet of traderAddresses(top)) {
      if (!leaders.some((leader) => leader.wallet === wallet)) {
        leaders.push({ wallet, symbol: token.symbol });
      }
    }
  }
  if (leaders.length > 0) cached = { at: Date.now(), leaders };
  return leaders;
}

function trendingTokens(payload: unknown): { mint: string; symbol: string }[] {
  const data = (payload as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return [];
  const tokens: { mint: string; symbol: string }[] = [];
  for (const pool of data) {
    const id = pool?.relationships?.base_token?.data?.id;
    const name = pool?.attributes?.name;
    if (typeof id !== "string" || typeof name !== "string") continue;
    const mint = id.replace(/^solana_/, "");
    if (BASE_MINTS.has(mint) || tokens.some((token) => token.mint === mint)) continue;
    tokens.push({ mint, symbol: name.split(" / ")[0] ?? name });
  }
  return tokens;
}

function traderAddresses(payload: unknown): string[] {
  const traders = (payload as { data?: { attributes?: { traders?: unknown } } } | null)?.data
    ?.attributes?.traders;
  if (!Array.isArray(traders)) return [];
  return traders
    .map((trader) => trader?.address)
    .filter((address): address is string => typeof address === "string" && isSolanaAddress(address));
}
