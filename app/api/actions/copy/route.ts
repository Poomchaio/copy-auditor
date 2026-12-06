import { auditWallet, type AuditResult } from "@/src/audit";
import { ACTION_HEADERS, actionJson, cappedSize } from "@/src/blink";
import { parseCopyUsd } from "@/src/size";
import { pct, usd, verdictWord } from "@/src/format";
import { buildSwapTransaction, impactTooHigh, quoteUsdcSwap } from "@/src/jupiter";
import { clientKey, rateLimit } from "@/src/rate-limit";
import { isSolanaAddress } from "@/src/solana";

export const dynamic = "force-dynamic";

/**
 * Solana Action (Blink) for one wallet's latest buy.
 * GET shows the current verdict. POST re-runs the audit and returns an unsigned
 * USDC swap only when the verdict is COPY. This server holds no key and signs nothing.
 */
export function OPTIONS(): Response {
  return new Response(null, { headers: ACTION_HEADERS });
}

export async function GET(request: Request): Promise<Response> {
  const limited = rateLimit(`blink:${clientKey(request)}`, { limit: 40, windowMs: 60_000 });
  if (!limited.ok) {
    return actionJson({ message: "Too many Blink requests. Try again in a minute." }, 429);
  }
  const url = new URL(request.url);
  const audit = await runAudit(url);
  if ("error" in audit) return actionJson({ message: audit.error }, audit.status);
  const { result, copyUsd, leader } = audit;
  const buy = result.facts.buy;
  const word = verdictWord(result.verdict);
  const size = cappedSize(copyUsd, result.maxCopyUsd);
  const canCopy = result.verdict === "COPY" && buy !== null;
  return actionJson({
    type: "action",
    icon: buy?.imageUrl ?? `${url.origin}/icon.svg`,
    title: buy ? `${word}: ${buy.symbol}` : word,
    description: `${result.summary} Wallet ${leader}. Data by CoinGecko API.`,
    label: canCopy ? `Buy ${usd(size)} of ${buy.symbol}` : word,
    disabled: !canCopy,
    links: canCopy
      ? {
          actions: [
            {
              type: "transaction",
              label: `Buy ${usd(size)} of ${buy.symbol}`,
              href: `/api/actions/copy?leader=${leader}&amount=${size}`,
            },
          ],
        }
      : undefined,
  });
}

export async function POST(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const account = await readAccount(request);
  if (!account) return actionJson({ message: "The request has no valid Solana account." }, 400);

  // Money is about to move, so the cached verdict is not good enough here.
  const audit = await runAudit(url, true);
  if ("error" in audit) return actionJson({ message: audit.error }, audit.status);
  const { result, copyUsd } = audit;
  const buy = result.facts.buy;
  if (result.verdict !== "COPY" || !buy) {
    return actionJson(
      { message: `${verdictWord(result.verdict)}: ${result.summary} No transaction was built.` },
      422,
    );
  }

  const size = cappedSize(copyUsd, result.maxCopyUsd);
  const quote = await quoteUsdcSwap(buy.mint, size);
  if (!quote) {
    return actionJson({ message: `Jupiter has no route from USDC to ${buy.symbol} right now.` }, 502);
  }
  if (impactTooHigh(quote)) {
    return actionJson(
      {
        message: `Price impact is ${pct((quote.priceImpactPct ?? 0) / 100)}, over the 3% cap. No transaction was built.`,
      },
      422,
    );
  }
  const swap = await buildSwapTransaction(quote, account);
  if ("error" in swap) {
    return actionJson(
      { message: `${swap.error} Check that the wallet holds ${usd(size)} of USDC and SOL for fees.` },
      422,
    );
  }
  return actionJson({
    type: "transaction",
    transaction: swap.transaction,
    message: `Swap ${usd(size)} USDC for ${buy.symbol}. Verdict was COPY at ${result.facts.fetchedAt}.`,
  });
}

async function runAudit(
  url: URL,
  fresh = false,
): Promise<
  | { result: AuditResult; copyUsd: number; leader: string }
  | { error: string; status: number }
> {
  const leader = url.searchParams.get("leader") ?? "";
  if (!isSolanaAddress(leader)) {
    return { error: "The leader parameter is not a Solana wallet address.", status: 400 };
  }
  const apiKey = process.env.COINGECKO_API_KEY;
  if (!apiKey) return { error: "The server has no CoinGecko API key.", status: 500 };
  const copyUsd = parseCopyUsd(url.searchParams.get("amount"));
  return { result: await auditWallet(leader, copyUsd, apiKey, { fresh }), copyUsd, leader };
}

async function readAccount(request: Request): Promise<string | null> {
  try {
    const body: unknown = await request.json();
    const account = (body as { account?: unknown } | null)?.account;
    return typeof account === "string" && isSolanaAddress(account) ? account : null;
  } catch {
    return null;
  }
}
