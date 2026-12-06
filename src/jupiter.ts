import { USDC } from "./solana";

const JUPITER = "https://lite-api.jup.ag/swap/v1";
const SLIPPAGE_BPS = 100;
/** Refuse a COPY swap when Jupiter reports impact above this share. */
export const MAX_PRICE_IMPACT = 0.03;

export interface SwapQuote {
  /** Raw Jupiter quote, passed back unchanged when building the transaction. */
  raw: unknown;
  outAmount: string;
  priceImpactPct: number | null;
}

/** Quote for spending `usd` of USDC on `mint`. Null when Jupiter has no route. */
export async function quoteUsdcSwap(mint: string, usd: number): Promise<SwapQuote | null> {
  const url = new URL(`${JUPITER}/quote`);
  url.searchParams.set("inputMint", USDC);
  url.searchParams.set("outputMint", mint);
  url.searchParams.set("amount", String(Math.floor(usd * 1_000_000)));
  url.searchParams.set("slippageBps", String(SLIPPAGE_BPS));
  const body = await json(await safeFetch(url));
  const outAmount = body?.outAmount;
  if (typeof outAmount !== "string") return null;
  const impact = body?.priceImpactPct;
  const priceImpactPct =
    typeof impact === "number"
      ? impact
      : typeof impact === "string" && impact !== ""
        ? Number(impact)
        : null;
  return {
    raw: body,
    outAmount,
    priceImpactPct: Number.isFinite(priceImpactPct) ? priceImpactPct : null,
  };
}

export function impactTooHigh(quote: SwapQuote): boolean {
  return quote.priceImpactPct !== null && quote.priceImpactPct > MAX_PRICE_IMPACT * 100;
}

/**
 * An unsigned swap transaction for `account` to sign in its own wallet.
 * Jupiter simulates it first; a failed simulation comes back as `error`.
 */
export async function buildSwapTransaction(
  quote: SwapQuote,
  account: string,
): Promise<{ transaction: string } | { error: string }> {
  if (impactTooHigh(quote)) {
    return {
      error: `Price impact is ${quote.priceImpactPct?.toFixed(2)}%, over the ${MAX_PRICE_IMPACT * 100}% cap.`,
    };
  }
  const response = await safeFetch(`${JUPITER}/swap`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      quoteResponse: quote.raw,
      userPublicKey: account,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: "auto",
    }),
  });
  const body = await json(response);
  const transaction = body?.swapTransaction;
  if (typeof transaction !== "string") return { error: "Jupiter did not return a transaction." };
  const simulation = body?.simulationError;
  if (simulation) {
    const reason =
      typeof simulation === "object" && "error" in simulation
        ? String((simulation as { error: unknown }).error)
        : "unknown reason";
    return { error: `Jupiter's simulation of this swap failed: ${reason}` };
  }
  return { transaction };
}

async function safeFetch(url: string | URL, init?: RequestInit): Promise<Response | null> {
  try {
    return await fetch(url, { ...init, cache: "no-store" });
  } catch {
    return null;
  }
}

async function json(response: Response | null): Promise<Record<string, unknown> | null> {
  if (!response || !response.ok) return null;
  try {
    const body: unknown = await response.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
