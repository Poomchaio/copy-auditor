# Copy Auditor

An agent for Solana copy traders. Give it the wallet you are about to copy and it judges that wallet's latest buy: **COPY**, **SKIP** or **TOO LATE**. Every number on screen names the CoinGecko request it came from, and a swap is offered only when the verdict is COPY.

Built from 6 December 2026 for *Long Tail: a CoinGecko API Hackathon on Solana*, AI Agents track. Data by [CoinGecko API](https://www.coingecko.com/en/api).

**Live:** [copy-auditor-beta.vercel.app](https://copy-auditor-beta.vercel.app) · **Repo:** [github.com/Poomchaio/copy-auditor](https://github.com/Poomchaio/copy-auditor)

![A COPY verdict with all nine checks](docs/copy.png)

## The problem

Copy trading on Solana means buying what a "smart" wallet just bought. In practice the wallet has often already sold, made its whole record on one lucky token, bought something the issuer can still mint, or is a bot doing 300 trades a minute. You find out after you are in.

Copy Auditor checks all of that before you copy, and keeps checking while you watch.

## What it does

For one wallet it runs nine checks in order. The first proven failure decides the verdict. If nothing fails but something could not be read, the verdict is NOT ENOUGH DATA. Only nine passes make a COPY.

| Check | Fails when | Verdict |
|---|---|---|
| Slow enough to follow | 40+ trades in 30 minutes, or 300 trades in under a day | SKIP |
| Still holding | It sold the token after this buy, or sold 70% of what it bought in 30 days | TOO LATE |
| Profitable overall | All-time realized PnL on Solana is zero or negative | SKIP |
| Repeat winner | Fewer than 3 tokens closed in profit | SKIP |
| Not one lucky trade | One token is 60% of all its winnings | SKIP |
| Mint and freeze revoked | Either authority is still active | SKIP |
| Holders spread out | Top 10 holders outside the pool hold 50% | SKIP |
| Price near their entry | Price is 25% above or 50% below the wallet's entry | TOO LATE |
| Your size fits the pool | Your copy is over 2% of SOL, USDC and USDT pool liquidity | TOO LATE |

The thresholds live in one place, [`src/verdict.ts`](src/verdict.ts). They are this tool's choices, not market facts. Tokenized stocks keep their mint and freeze authority by design, so they fail that check.

It runs four ways:

- **Web app.** Paste a wallet, read the verdict, tick *Keep watching* to re-check every minute.
- **Watcher.** `npm run watch -- <wallet>` polls the wallet and reports when a new buy appears or the reported buy gets sold. With `ALERT_WEBHOOK_URL` set, each report is posted to Discord.
- **MCP tools.** `audit_copy_trade` returns a structured verdict plus Blink/share URLs; `list_trending_leaders` feeds another agent wallets from CoinGecko trending pools.
- **Blink.** A Solana Action that shows the verdict and builds the swap only on COPY.

![A SKIP verdict: one token is most of this wallet's winnings](docs/skip.png)

![A TOO LATE verdict: the wallet already sold what it bought](docs/too-late.png)

## Run it

Needs Node (tested on 22) and a CoinGecko API key on the Analyst plan or above.

```bash
npm install
cp .env.example .env      # then put your key in COINGECKO_API_KEY
npm run dev               # http://localhost:3000
```

Click one of the wallets under the form (top traders of today's trending tokens) or paste your own.

```bash
npm run audit -- <solana-wallet>   # one verdict in the terminal
npm run watch -- <solana-wallet>   # keep watching, alert on change
npm run mcp                        # stdio MCP server
npm test                           # rule and parser tests, no network
```

To add the MCP tool to Claude Code, from this folder:

```bash
claude mcp add copy-auditor -- npx tsx bin/mcp.ts
```

## How CoinGecko API is used

CoinGecko is the only data source for the verdict. All calls go to `https://pro-api.coingecko.com/api/v3` from the server with the `x-cg-pro-api-key` header; the key never reaches the browser. A failed call is retried once, then treated as unknown. An unknown can block a verdict but can never become COPY.

| Endpoint | What it decides |
|---|---|
| `GET /onchain/networks/solana/wallets/{address}/trades` | The latest buy, the wallet's entry price, whether it sold afterwards, and how fast it trades |
| `GET /onchain/networks/solana/wallets/{address}/trades?token={mint}` | Tokens bought and sold of that mint over 30 days |
| `GET /onchain/wallets/{address}/pnl?networks=solana` | All-time realized PnL, number of winning tokens, share of the best one |
| `GET /onchain/networks/solana/tokens/{mint}/info` | Mint authority, freeze authority, symbol and image |
| `GET /onchain/networks/solana/tokens/{mint}/top_holders` | Top 10 holders after dropping pool, burn and lock accounts |
| `GET /onchain/networks/solana/tokens/{mint}` | Current price, compared with the wallet's entry |
| `GET /onchain/networks/solana/tokens/{mint}/pools` | Liquidity in SOL, USDC and USDT pools, which caps the copy size |
| `GET /onchain/networks/solana/trending_pools` and `/tokens/{mint}/top_traders` | The suggested wallets under the form |

Wallet trades, wallet PnL, top holders and top traders need the Analyst plan. One audit is 7 to 13 calls. Results are cached for 60 seconds per wallet.

Two details that matter for correctness:

- CoinGecko's `kind` field (buy or sell) follows the pool's orientation, not the wallet's. Direction is taken from `from_token_address` and `to_token_address`.
- PnL comes 300 tokens per page. The agent reads pages, best first, until the winners end or five pages are in. If the list is still cut off and one token looks dominant, the one-lucky-trade check reports unknown instead of guessing.

## How Solana is used

- The input is a Solana wallet, and every trade, token, holder and pool is read on network `solana`.
- On COPY, the app asks [Jupiter](https://jup.ag) for a swap from USDC into the token for the connected wallet, sized under the pool cap. The user signs it in Phantom. The server holds no key and signs nothing.
- The same swap is a Solana Action: `GET /api/actions/copy?leader=<wallet>&amount=<usd>` returns the verdict as a Blink, and `POST` runs a fresh audit and returns the unsigned transaction only if the verdict is still COPY. Any other verdict returns an error and no transaction. `/actions.json` maps the route for Blink clients.

## Layout

```
app/                  web app, /api/audit, /api/leaders, the Blink routes
bin/                  audit, watch and mcp command-line entry points
src/verdict.ts        the nine checks and the thresholds, a pure function
src/parse.ts          CoinGecko payloads into the facts the checks read
src/audit.ts          the calls for one wallet, and the 60-second cache
src/jupiter.ts        quote and unsigned swap transaction
```

## Limits

- The latest buy is looked for in the newest 300 trades of the last 7 days.
- "Sold" compares token amounts over 30 days, the longest trade window CoinGecko allows.
- The swap spends USDC. A wallet with no USDC gets an error from Jupiter's simulation, not a transaction.
- A verdict describes what CoinGecko reported at the time shown. It is not financial advice.
