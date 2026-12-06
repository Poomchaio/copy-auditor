import { trendingLeaders } from "@/src/leaders";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const apiKey = process.env.COINGECKO_API_KEY;
  if (!apiKey) return Response.json({ leaders: [] });
  return Response.json({ leaders: await trendingLeaders(apiKey) });
}
