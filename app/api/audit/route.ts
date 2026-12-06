import { auditWallet } from "@/src/audit";
import { parseCopyUsd } from "@/src/size";
import { isSolanaAddress } from "@/src/solana";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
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
  const result = await auditWallet(leader, parseCopyUsd(params.get("copyUsd")), apiKey);
  return Response.json(result);
}
