import { auditWallet, latestBuyKey } from "../src/audit";
import { loadEnv, readCopyUsd, requireApiKey } from "../src/env";
import { formatAudit } from "../src/format";
import { isSolanaAddress } from "../src/solana";
import { postAlert, runWatch } from "../src/watch";

const POLL_MS = 60_000;

loadEnv();
const leader = process.argv[2] ?? "";
if (!isSolanaAddress(leader)) {
  console.error("Usage: npm run watch -- <solana-wallet>");
  process.exit(1);
}
const apiKey = requireApiKey();
const copyUsd = readCopyUsd();
const webhook = process.env.ALERT_WEBHOOK_URL;

console.log(
  `Watching ${leader} every ${POLL_MS / 1000}s. ${webhook ? "Alerts go to the webhook." : "Set ALERT_WEBHOOK_URL to get alerts."}`,
);

async function* poll(): AsyncGenerator<string | null> {
  for (;;) {
    yield await latestBuyKey(leader, apiKey);
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

await runWatch({
  keys: poll(),
  onChange: async () => {
    const result = await auditWallet(leader, copyUsd, apiKey, { fresh: true });
    console.log(`\n${new Date().toISOString()}\n${formatAudit(result)}`);
    if (webhook && !(await postAlert(webhook, formatAudit(result, { sources: false })))) {
      console.error("The alert webhook did not accept the message.");
    }
  },
});
