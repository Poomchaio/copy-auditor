import { auditWallet } from "../src/audit";
import { loadEnv, readCopyUsd, requireApiKey } from "../src/env";
import { formatAudit } from "../src/format";
import { isSolanaAddress } from "../src/solana";

loadEnv();
const leader = process.argv[2] ?? "";
if (!isSolanaAddress(leader)) {
  console.error("Usage: npm run audit -- <solana-wallet>");
  process.exit(1);
}
const result = await auditWallet(leader, readCopyUsd(), requireApiKey());
console.log(formatAudit(result));
