"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { AuditResult } from "@/src/audit";
import { price, span, usd, verdictWord } from "@/src/format";
import type { Leader } from "@/src/leaders";
import { isSolanaAddress } from "@/src/solana";
import type { Check } from "@/src/verdict";

const WATCH_MS = 60_000;
const MARKS: Record<Check["status"], { mark: string; word: string }> = {
  pass: { mark: "✓", word: "Passed" },
  fail: { mark: "✕", word: "Failed" },
  unknown: { mark: "?", word: "Unknown" },
};

interface LogEntry {
  key: string;
  at: string;
  verdict: string;
  detail: string;
}

type Load = { state: "idle" } | { state: "loading" } | { state: "error"; message: string };

export function Auditor() {
  const [leader, setLeader] = useState("");
  const [size, setSize] = useState("100");
  const [result, setResult] = useState<AuditResult | null>(null);
  const [load, setLoad] = useState<Load>({ state: "idle" });
  const [leaders, setLeaders] = useState<Leader[]>([]);
  const [watching, setWatching] = useState(false);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const lastKey = useRef<string | null>(null);

  const audit = useCallback(async (wallet: string, copyUsd: string, quiet = false) => {
    if (!quiet) setLoad({ state: "loading" });
    try {
      const response = await fetch(
        `/api/audit?leader=${wallet}&copyUsd=${encodeURIComponent(copyUsd)}`,
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "The audit failed.");
      const next = body as AuditResult;
      setResult(next);
      setLoad({ state: "idle" });
      setCheckedAt(new Date().toLocaleTimeString());
      const key = `${next.facts.leader}:${next.facts.buy?.txHash ?? "none"}:${next.verdict}`;
      if (key !== lastKey.current) {
        lastKey.current = key;
        setLog((entries) => [
          {
            key,
            at: new Date().toLocaleTimeString(),
            verdict: verdictWord(next.verdict),
            detail: next.summary,
          },
          ...entries,
        ]);
      }
    } catch (error) {
      // A failed background poll keeps the last verdict on screen.
      if (!quiet) {
        setLoad({
          state: "error",
          message: error instanceof Error ? error.message : "The audit failed.",
        });
      }
    }
  }, []);

  const start = useCallback(
    (wallet: string, copyUsd: string) => {
      const trimmed = wallet.trim();
      setLeader(trimmed);
      if (!isSolanaAddress(trimmed)) {
        setLoad({ state: "error", message: "That is not a Solana wallet address." });
        return;
      }
      if (trimmed !== result?.facts.leader) {
        setLog([]);
        lastKey.current = null;
      }
      window.history.replaceState(null, "", `?leader=${trimmed}&size=${encodeURIComponent(copyUsd)}`);
      void audit(trimmed, copyUsd);
    },
    [audit, result?.facts.leader],
  );

  // A shared link opens straight on its verdict.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const wallet = params.get("leader");
    const copyUsd = params.get("size") ?? "100";
    if (wallet && isSolanaAddress(wallet)) {
      setLeader(wallet);
      setSize(copyUsd);
      void audit(wallet, copyUsd);
    }
    fetch("/api/leaders")
      .then((response) => response.json())
      .then((body: { leaders?: Leader[] }) => setLeaders(body.leaders ?? []))
      .catch(() => setLeaders([]));
  }, [audit]);

  const watched = result?.facts.leader;
  useEffect(() => {
    if (!watching || !watched) return;
    const timer = window.setInterval(() => void audit(watched, size, true), WATCH_MS);
    return () => window.clearInterval(timer);
  }, [watching, watched, size, audit]);

  function submit(event: FormEvent) {
    event.preventDefault();
    start(leader, size);
  }

  const invalid = load.state === "error";
  return (
    <>
      <section className="ask">
        <h1>Should you copy this wallet&rsquo;s last buy?</h1>
        <p>
          Paste a Solana wallet. The agent reads its trades, its record and the token it just
          bought, then answers COPY, SKIP or TOO LATE. Every number shows the CoinGecko request it
          came from.
        </p>

        <form className="form" onSubmit={submit} noValidate>
          <label className="field">
            <span className="label">Wallet to copy</span>
            <input
              className="input"
              value={leader}
              onChange={(event) => setLeader(event.target.value)}
              placeholder="Solana address"
              spellCheck={false}
              autoComplete="off"
              aria-invalid={invalid}
              aria-describedby="form-hint"
            />
          </label>
          <label className="field">
            <span className="label">Your size, USD</span>
            <input
              className="input"
              value={size}
              onChange={(event) => setSize(event.target.value)}
              inputMode="decimal"
              autoComplete="off"
            />
          </label>
          <button className="button" type="submit" disabled={load.state === "loading"}>
            {load.state === "loading" ? "Auditing…" : "Audit"}
          </button>
        </form>
        <p id="form-hint" className={invalid ? "hint hint--error" : "hint"} role="status">
          {invalid ? load.message : "Read-only. Nothing is signed or sent by auditing."}
        </p>

        {leaders.length > 0 && (
          <div className="leaders">
            <span>Top traders of trending tokens right now:</span>
            {leaders.map((item) => (
              <button
                key={item.wallet}
                type="button"
                className="leader"
                onClick={() => start(item.wallet, size)}
              >
                {item.symbol} · {short(item.wallet)}
              </button>
            ))}
          </div>
        )}
      </section>

      <div aria-live="polite">
        {result ? (
          <Result result={result} />
        ) : (
          load.state === "loading" && <p className="status">Reading the wallet from CoinGecko…</p>
        )}
      </div>

      {result && (
        <section aria-label="Watch">
          <div className="watch">
            <label>
              <input
                type="checkbox"
                checked={watching}
                onChange={(event) => setWatching(event.target.checked)}
              />
              Keep watching this wallet
            </label>
            <span className="watch__state">
              {watching ? `Re-checks every minute. Last check ${checkedAt}.` : `Checked ${checkedAt}.`}
            </span>
          </div>
          {log.length > 1 && (
            <ol className="log">
              {log.map((entry) => (
                <li key={entry.key}>
                  <span className="mono">{entry.at}</span>
                  <span className="log__verdict">{entry.verdict}</span>
                  <span className="log__detail wrap">{entry.detail}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </>
  );
}

function Result({ result }: { result: AuditResult }) {
  const { facts } = result;
  const buy = facts.buy;
  return (
    <section className="result" aria-label="Verdict">
      <div className="verdict">
        <h2 className="verdict__word" data-verdict={result.verdict}>
          {verdictWord(result.verdict)}
        </h2>
        <p className="verdict__summary">{result.summary}</p>

        <dl className="facts">
          <dt>Wallet</dt>
          <dd className="mono wrap">
            <a href={`https://solscan.io/account/${facts.leader}`} target="_blank" rel="noreferrer">
              {short(facts.leader)}
            </a>
          </dd>
          {buy && (
            <>
              <dt>Token</dt>
              <dd className="wrap">
                <a
                  href={`https://www.geckoterminal.com/solana/tokens/${buy.mint}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {buy.symbol}
                </a>{" "}
                <span className="mono">{short(buy.mint)}</span>
              </dd>
              <dt>Their buy</dt>
              <dd className="wrap">
                {buy.usd !== null && `${usd(buy.usd)} `}
                {buy.entryPriceUsd !== null && `at ${price(buy.entryPriceUsd)}, `}
                <a href={`https://solscan.io/tx/${buy.txHash}`} target="_blank" rel="noreferrer">
                  {ago(buy.timestamp, facts.fetchedAt)} ago
                </a>
              </dd>
            </>
          )}
          {result.maxCopyUsd !== null && (
            <>
              <dt>Largest copy</dt>
              <dd className="mono">{usd(result.maxCopyUsd)}</dd>
            </>
          )}
          <dt>Data</dt>
          <dd>
            CoinGecko API, fetched{" "}
            <span className="mono">{facts.fetchedAt.slice(11, 19)} UTC</span>
          </dd>
        </dl>

        <div className="action">
          {result.verdict === "COPY" && buy ? (
            <CopyAction
              key={`${facts.leader}:${buy.txHash}:${result.copyUsd}`}
              leader={facts.leader}
              symbol={buy.symbol}
              sizeUsd={Math.min(result.copyUsd, result.maxCopyUsd ?? result.copyUsd)}
            />
          ) : (
            <p>No transaction is offered unless the verdict is COPY.</p>
          )}
        </div>
      </div>

      <ol className="checks">
        {result.checks.map((check) => (
          <li key={check.id} className="check" data-status={check.status}>
            <span className="check__mark" aria-hidden="true">
              {MARKS[check.status].mark}
            </span>
            <span className="check__label">
              <span className="sr-only">{MARKS[check.status].word}: </span>
              {check.label}
              {check.id === result.ruleId && <span className="decided">decided</span>}
            </span>
            <span className="check__detail">{check.detail}</span>
            <span className="check__source">{check.source}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

type Swap =
  | { state: "idle" }
  | { state: "working"; step: string }
  | { state: "sent"; signature: string }
  | { state: "error"; message: string };

interface WalletProvider {
  connect(): Promise<{ publicKey: { toString(): string } }>;
  signAndSendTransaction(transaction: unknown): Promise<{ signature: string }>;
}

function CopyAction(props: { leader: string; symbol: string; sizeUsd: number }) {
  const [swap, setSwap] = useState<Swap>({ state: "idle" });
  const action = `/api/actions/copy?leader=${props.leader}&amount=${props.sizeUsd}`;

  async function copy() {
    const provider = findWallet();
    if (!provider) {
      setSwap({ state: "error", message: "No Solana wallet found. Install Phantom, then retry." });
      return;
    }
    try {
      setSwap({ state: "working", step: "Connecting wallet…" });
      const { publicKey } = await provider.connect();
      setSwap({ state: "working", step: "Re-checking the verdict…" });
      const response = await fetch(action, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ account: publicKey.toString() }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? "The swap could not be built.");
      const { VersionedTransaction } = await import("@solana/web3.js");
      const bytes = Uint8Array.from(atob(body.transaction), (char) => char.charCodeAt(0));
      setSwap({ state: "working", step: "Waiting for your signature…" });
      const { signature } = await provider.signAndSendTransaction(
        VersionedTransaction.deserialize(bytes),
      );
      setSwap({ state: "sent", signature });
    } catch (error) {
      setSwap({
        state: "error",
        message: error instanceof Error ? error.message : "The swap was not sent.",
      });
    }
  }

  return (
    <>
      <div className="action__row">
        <button
          type="button"
          className="button"
          onClick={() => void copy()}
          disabled={swap.state === "working"}
        >
          {swap.state === "working" ? swap.step : `Buy ${usd(props.sizeUsd)} of ${props.symbol}`}
        </button>
        <a
          href={`https://dial.to/?action=solana-action:${encodeURIComponent(absolute(action))}`}
          target="_blank"
          rel="noreferrer"
        >
          Open as a Blink
        </a>
      </div>
      <p role="status" className={swap.state === "error" ? "hint--error" : undefined}>
        {swap.state === "sent" ? (
          <>
            Sent.{" "}
            <a href={`https://solscan.io/tx/${swap.signature}`} target="_blank" rel="noreferrer">
              View the swap on Solscan
            </a>
          </>
        ) : swap.state === "error" ? (
          swap.message
        ) : (
          "Builds a Jupiter swap from your USDC. The audit runs again first, and only your wallet signs."
        )}
      </p>
    </>
  );
}

function findWallet(): WalletProvider | null {
  const scope = window as unknown as {
    phantom?: { solana?: WalletProvider };
    solana?: WalletProvider;
  };
  return scope.phantom?.solana ?? scope.solana ?? null;
}

function absolute(path: string): string {
  return typeof window === "undefined" ? path : `${window.location.origin}${path}`;
}

function short(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

function ago(timestamp: string, now: string): string {
  return span((Date.parse(now) - Date.parse(timestamp)) / 60_000);
}
