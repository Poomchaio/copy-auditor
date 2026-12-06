import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { auditWallet, type AuditResult } from "../src/audit";
import { loadEnv, requireApiKey } from "../src/env";
import { DEFAULT_COPY_USD } from "../src/size";
import { formatAudit, verdictWord } from "../src/format";
import { trendingLeaders } from "../src/leaders";
import { isSolanaAddress } from "../src/solana";

// Stdio MCP server: lets another agent ask for a verdict before it copies a wallet.
loadEnv();
const apiKey = requireApiKey();
const appUrl = (process.env.COPY_AUDITOR_URL ?? "https://copy-auditor-beta.vercel.app").replace(
  /\/$/,
  "",
);
const server = new McpServer({ name: "copy-auditor", version: "0.2.0" });

server.registerTool(
  "audit_copy_trade",
  {
    title: "Audit a copy trade",
    description:
      "Judge whether to copy the latest token buy of a Solana wallet. Returns COPY, SKIP, TOO LATE, NOTHING TO COPY or NOT ENOUGH DATA, with every check and the CoinGecko request behind each number. Also returns a Blink URL for a human to execute only on COPY. Read-only: it never builds or signs a transaction.",
    inputSchema: {
      leader: z.string().describe("Solana wallet address to judge"),
      copyUsd: z
        .number()
        .min(1)
        .max(100_000)
        .optional()
        .describe(`USD size of the copy. Defaults to ${DEFAULT_COPY_USD}.`),
    },
  },
  async ({ leader, copyUsd }) => {
    if (!isSolanaAddress(leader)) {
      return {
        isError: true,
        content: [{ type: "text", text: "leader is not a Solana address." }],
      };
    }
    const size = copyUsd ?? DEFAULT_COPY_USD;
    const result = await auditWallet(leader, size, apiKey, { fresh: true });
    const payload = structuredAudit(result, size);
    return {
      content: [
        { type: "text", text: formatAudit(result) },
        { type: "text", text: `\nJSON\n${JSON.stringify(payload, null, 2)}` },
      ],
      structuredContent: payload,
    };
  },
);

server.registerTool(
  "list_trending_leaders",
  {
    title: "List trending copy candidates",
    description:
      "Return top traders of CoinGecko's trending Solana tokens. Useful to pick wallets for audit_copy_trade.",
    inputSchema: {},
  },
  async () => {
    const leaders = await trendingLeaders(apiKey);
    const payload = { leaders, appUrl };
    return {
      content: [
        {
          type: "text",
          text:
            leaders.length === 0
              ? "No trending leaders right now."
              : leaders
                  .map((leader) => `${leader.symbol} ${leader.wallet}`)
                  .join("\n"),
        },
      ],
      structuredContent: payload,
    };
  },
);

function structuredAudit(result: AuditResult, copyUsd: number) {
  const buy = result.facts.buy;
  const size = Math.min(copyUsd, result.maxCopyUsd ?? copyUsd);
  const blinkPath = `/api/actions/copy?leader=${result.facts.leader}&amount=${size}`;
  return {
    verdict: result.verdict,
    verdictLabel: verdictWord(result.verdict),
    ruleId: result.ruleId,
    summary: result.summary,
    copyUsd: result.copyUsd,
    maxCopyUsd: result.maxCopyUsd,
    leader: result.facts.leader,
    buy: buy
      ? {
          mint: buy.mint,
          symbol: buy.symbol,
          txHash: buy.txHash,
          timestamp: buy.timestamp,
          entryPriceUsd: buy.entryPriceUsd,
          usd: buy.usd,
        }
      : null,
    checks: result.checks.map((check) => ({
      id: check.id,
      label: check.label,
      status: check.status,
      detail: check.detail,
      source: check.source,
      decided: check.id === result.ruleId,
    })),
    fetchedAt: result.facts.fetchedAt,
    appUrl: `${appUrl}/?leader=${result.facts.leader}&size=${copyUsd}`,
    blinkUrl: `${appUrl}${blinkPath}`,
    dialUrl: `https://dial.to/?action=solana-action:${encodeURIComponent(`${appUrl}${blinkPath}`)}`,
  };
}

await server.connect(new StdioServerTransport());
