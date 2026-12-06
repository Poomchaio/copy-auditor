import { auditWallet } from "@/src/audit";
import { clientKey, rateLimit } from "@/src/rate-limit";
import { parseCopyUsd } from "@/src/size";
import { isSolanaAddress } from "@/src/solana";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const limited = rateLimit(`audit:${clientKey(request)}`);
  if (!limited.ok) {
    return Response.json(
      { error: "Too many audits from this address. Try again in a minute." },
      { status: 429, headers: { "retry-after": String(limited.retryAfterSec) } },
    );
  }

  const params = new URL(request.url).searchParams;
  const leader = params.get("leader") ?? "";
  if (!isSolanaAddress(leader)) {
    return Response.json({ error: "That is not a Solana wallet address." }, { status: 400 });
  }
  const apiKey = process.env.COINGECKO_API_KEY;
  if (!apiKey) {
    return Response.json(
      { error: "The server has no CoinGecko API key. Set COINGECKO_API_KEY." },
      { status: 500 },
    );
  }
  const fresh = params.get("fresh") === "1" || params.get("fresh") === "true";
  const result = await auditWallet(leader, parseCopyUsd(params.get("copyUsd")), apiKey, { fresh });
  return Response.json(result);
}
