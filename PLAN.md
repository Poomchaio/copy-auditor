# Copy Auditor: plan and status

Entry for *Long Tail: a CoinGecko API Hackathon on Solana*, AI Agents track. What the product does and how to run it is in [README.md](README.md). This file tracks what is left.

## Deadlines

- Submit on Superteam Earn by **15 Dec 2026, 23:59 UTC**.
- Winners announced **22 Dec 2026**.

## Built

- Verdict engine: nine checks, first proven failure decides, unknown never becomes COPY.
- Live audit against CoinGecko: wallet trades, wallet PnL, token info, top holders, price, pools.
- Web app with the verdict card, cited checks, suggested wallets and a watch toggle (fresh polls).
- Command-line watcher with a Discord webhook alert.
- MCP tools `audit_copy_trade` (structured + Blink URL) and `list_trending_leaders` over stdio.
- Solana Action (Blink) and an in-page Phantom button that build a Jupiter swap only on COPY.
- Swap path gates Jupiter price impact over 3% and uses auto priority fees.
- Tests for the rules and the parsers, with no network.

## Left before submitting

1. Sign one real swap from the COPY button in Phantom. Everything up to the signature has been run; the signature itself has not.
2. Put a real Discord webhook in `ALERT_WEBHOOK_URL` and confirm an alert lands. It has only been run against a local listener.
3. Record the demo, under 3 minutes.
4. Submit the live link, repo and video on Earn. Post progress on X tagging @coingecko_api and @superteam.

## Done for submission hosts

- Live app: https://copy-auditor-beta.vercel.app (`COINGECKO_API_KEY` set; Vercel auth off).
- Public repo: https://github.com/Poomchaio/copy-auditor (`.env` not tracked; GitHub connected for auto-deploy).
- Smoke-checked on the host: home, `/actions.json`, `/api/leaders`, `/api/audit`, Blink `GET /api/actions/copy`.

## Demo, 3 minutes

Verdicts are live, so pick the wallets on the day: click through the suggested wallets under the form until each verdict has shown up.

1. **The problem, 20 seconds.** "I want to copy this wallet. Should I?"
2. **SKIP, 40 seconds.** A bot or a one-token wallet. Point at the failed check and the CoinGecko request under it.
3. **TOO LATE, 40 seconds.** A wallet that sold after its buy, or a token that already ran. Show the Solscan link to the buy.
4. **COPY, 60 seconds.** All nine checks pass. Show the size cap, press the buy button, sign in Phantom, open the swap on Solscan.
5. **It keeps watching, 20 seconds.** Tick *Keep watching*, then show the terminal watcher posting to Discord.

## Not in scope

Auto-copy, custody, a background signer, ranking every wallet on Solana, token due-diligence memos.
