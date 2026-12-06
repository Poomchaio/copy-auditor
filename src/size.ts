export const DEFAULT_COPY_USD = 100;
const MAX_COPY_USD = 100_000;

/** A copy size in USD between $1 and $100,000, or the default when the input is not one. */
export function parseCopyUsd(raw: string | null | undefined): number {
  const value = Number(raw);
  if (!raw || !Number.isFinite(value) || value < 1 || value > MAX_COPY_USD) {
    return DEFAULT_COPY_USD;
  }
  return value;
}
