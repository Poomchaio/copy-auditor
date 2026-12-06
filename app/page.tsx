import { RULES } from "@/src/verdict";
import { Auditor } from "./auditor";

function whole(share: number): string {
  return `${Math.round(share * 100)}%`;
}

export default function Page() {
  return (
    <div className="page">
      <header className="mast">
        <span className="mast__name">Copy Auditor</span>
        <span className="mast__credit">
          Data by{" "}
          <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
            CoinGecko API
          </a>
          {" · "}
          <a href="https://github.com/Poomchaio/copy-auditor" target="_blank" rel="noreferrer">
            MCP · Blink · watcher
          </a>
        </span>
      </header>

      <main>
        <Auditor />
      </main>

      <footer className="colophon">
        <p>
          SKIP means the wallet looks like a bot ({RULES.botBurstTrades}+ trades in{" "}
          {RULES.botBurstMinutes} minutes, or a full 300-trade page inside a day), has lost money
          overall, has fewer than {RULES.minWinners} winning tokens, or owes{" "}
          {whole(RULES.oneHitShare)} of its winnings to one token; or the token&rsquo;s mint or
          freeze authority is live, or its top 10 holders outside the pool hold{" "}
          {whole(RULES.top10Max)}. TOO LATE means the wallet has sold {whole(RULES.soldShare)} of
          what it bought, the price is {whole(RULES.priceRun)} above or {whole(RULES.priceDrop)}{" "}
          below its entry, or your size is over {whole(RULES.maxCopyOfReserve)} of pool liquidity.
        </p>
        <p>
          These thresholds are this tool&rsquo;s choices, not advice. Anything CoinGecko does not
          return counts as unknown, and an unknown never becomes COPY. This site holds no keys and
          signs nothing.
        </p>
      </footer>
    </div>
  );
}
