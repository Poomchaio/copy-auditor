import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { auditWallet } from "../src/audit";
import { loadEnv, requireApiKey } from "../src/env";
import { DEFAULT_COPY_USD } from "../src/size";
import { formatAudit } from "../src/format";
import { isSolanaAddress } from "../src/solana";

// Stdio MCP server: lets another agent ask for a verdict before it copies a wallet.
loadEnv();
const apiKey = requireApiKey();
const server = new McpServer({ name: "copy-auditor", version: "0.1.0" });

server.registerTool(
  "audit_copy_trade",
  {
    title: "Audit a copy trade",
    description:
      "Judge whether to copy the latest token buy of a Solana wallet. Returns COPY, SKIP, TOO LATE or NOT ENOUGH DATA, with every check and the CoinGecko request behind each number. Read-only: it never builds or signs a transaction.",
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
    const result = await auditWallet(leader, copyUsd ?? DEFAULT_COPY_USD, apiKey);
    return { content: [{ type: "text", text: formatAudit(result) }] };
  },
);

await server.connect(new StdioServerTransport());
