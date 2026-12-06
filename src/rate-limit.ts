/** Tiny in-memory limit so a public demo cannot drain the CoinGecko key in one burst. */
const hits = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(
  key: string,
  options: { limit: number; windowMs: number } = { limit: 30, windowMs: 60_000 },
): { ok: true } | { ok: false; retryAfterSec: number } {
  const now = Date.now();
  const hit = hits.get(key);
  if (!hit || now >= hit.resetAt) {
    hits.set(key, { count: 1, resetAt: now + options.windowMs });
    if (hits.size > 5_000) hits.clear();
    return { ok: true };
  }
  if (hit.count >= options.limit) {
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((hit.resetAt - now) / 1_000)) };
  }
  hit.count += 1;
  return { ok: true };
}

export function clientKey(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "anonymous"
  );
}
