const BASE_URL = "https://pro-api.coingecko.com/api/v3";

/**
 * One GET against the CoinGecko Pro API. Returns null when the call fails,
 * so a missing answer stays missing and no figure is made up downstream.
 * A rate limit or server error is retried once.
 */
export async function cgGet(path: string, apiKey: string): Promise<unknown | null> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(`${BASE_URL}${path}`, {
        headers: { "x-cg-pro-api-key": apiKey, accept: "application/json" },
        cache: "no-store",
      });
    } catch {
      return null;
    }
    if (response.ok) {
      try {
        return await response.json();
      } catch {
        return null;
      }
    }
    const retryable = response.status === 429 || response.status >= 500;
    if (!retryable || attempt === 1) return null;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  return null;
}
