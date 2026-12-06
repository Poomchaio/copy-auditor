export function usd(value: number): string {
  const abs = Math.abs(value);
  const text = abs.toLocaleString("en-US", {
    minimumFractionDigits: abs >= 1000 ? 0 : 2,
    maximumFractionDigits: abs >= 1000 ? 0 : 2,
  });
  return `${value < 0 ? "-" : ""}$${text}`;
}

/** Token prices run from dollars down to millionths of a cent, so keep four significant digits. */
export function price(value: number): string {
  if (value >= 1) return usd(value);
  return `$${value.toLocaleString("en-US", { maximumSignificantDigits: 4 })}`;
}

export function pct(share: number): string {
  return `${(share * 100).toFixed(1)}%`;
}

export function signedPct(share: number): string {
  return `${share >= 0 ? "+" : ""}${(share * 100).toFixed(1)}%`;
}

export function span(minutes: number): string {
  if (minutes < 1) return "under a minute";
  if (minutes < 90) return plural(Math.round(minutes), "minute");
  const hours = minutes / 60;
  if (hours < 36) return plural(Math.round(hours), "hour");
  return plural(Math.round(hours / 24), "day");
}

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

const VERDICT_WORDS: Record<string, string> = {
  COPY: "COPY",
  SKIP: "SKIP",
  TOO_LATE: "TOO LATE",
  NO_BUY: "NOTHING TO COPY",
  INSUFFICIENT_DATA: "NOT ENOUGH DATA",
};

export function verdictWord(verdict: string): string {
  return VERDICT_WORDS[verdict] ?? verdict;
}

/** Short CoinGecko citation for the UI; keep the full `GET …` path for agents and tests. */
export function sourceLabel(source: string): string {
  const path = source.replace(/^GET\s+/, "");
  if (path.includes("/trades?token=")) return "CoinGecko · token trades";
  if (path.includes("/wallets/") && path.includes("/trades")) return "CoinGecko · wallet trades";
  if (path.includes("/pnl")) return "CoinGecko · wallet PnL";
  if (path.includes("/top_holders")) return "CoinGecko · top holders";
  if (path.includes("/pools")) return "CoinGecko · pools";
  if (path.includes("/info")) return "CoinGecko · token info";
  if (path.includes("/tokens/")) return "CoinGecko · token price";
  return "CoinGecko";
}

const MARKS = { pass: "ok ", fail: "NO ", unknown: " ? " } as const;

/**
 * Plain-text verdict for the terminal, the webhook and the MCP tool.
 * `sources: false` drops the request lines to fit Discord's 2,000-character limit.
 */
export function formatAudit(
  result: {
    verdict: string;
    summary: string;
    checks: { status: "pass" | "fail" | "unknown"; label: string; detail: string; source: string }[];
    facts: { leader: string; fetchedAt: string; buy: { symbol: string; mint: string; txHash: string } | null };
  },
  options: { sources: boolean } = { sources: true },
): string {
  const { facts } = result;
  const lines = [`${verdictWord(result.verdict)}: ${result.summary}`, `Wallet ${facts.leader}`];
  if (facts.buy) {
    lines.push(`Latest buy ${facts.buy.symbol} (${facts.buy.mint})`);
    lines.push(`https://solscan.io/tx/${facts.buy.txHash}`);
  }
  for (const check of result.checks) {
    lines.push(`[${MARKS[check.status]}] ${check.label}: ${check.detail}`);
    if (options.sources) lines.push(`       ${check.source}`);
  }
  lines.push(`Data by CoinGecko API, fetched ${facts.fetchedAt}`);
  return lines.join("\n");
}
