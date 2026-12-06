import { readFileSync } from "node:fs";
import { parseCopyUsd } from "./size";

/** Loads `.env` for the command-line tools. Variables already set in the process win. */
export function loadEnv(path = ".env"): void {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return;
  }
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const splitAt = trimmed.indexOf("=");
    if (splitAt < 1) continue;
    const key = trimmed.slice(0, splitAt);
    if (process.env[key]) continue;
    let value = trimmed.slice(splitAt + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

export function requireApiKey(): string {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) {
    console.error("COINGECKO_API_KEY is missing. Copy .env.example to .env and add your key.");
    process.exit(1);
  }
  return key;
}

export function readCopyUsd(): number {
  return parseCopyUsd(process.env.COPY_USD);
}
