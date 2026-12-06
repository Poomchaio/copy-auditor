/** Headers every Solana Action response needs so wallets and Blink clients can read it. */
export const ACTION_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": "2.4",
  "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
  "Content-Type": "application/json",
};

export function actionJson(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: ACTION_HEADERS });
}

/** The copy size actually offered: what the user asked for, held under the pool cap. */
export function cappedSize(copyUsd: number, maxCopyUsd: number | null): number {
  const capped = maxCopyUsd === null ? copyUsd : Math.min(copyUsd, maxCopyUsd);
  return Math.floor(capped * 100) / 100;
}
