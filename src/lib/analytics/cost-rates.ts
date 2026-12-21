/**
 * List prices used to estimate monthly costs in Admin → Analytics. Estimates only: Vercel's
 * usage page is the bill. Update `asOf` when you change a number.
 */
export const COST_RATES = {
  asOf: "2026-12-21",
  blob: {
    /** Vercel Blob storage, USD per GB-month (iad1 example on the pricing page). */
    storagePerGbMonth: 0.023,
    source: "https://vercel.com/docs/vercel-blob/usage-and-pricing",
  },
  postgres: {
    /** Neon Launch plan storage, USD per GB-month. Billed through Vercel's Neon integration. */
    storagePerGbMonth: 0.35,
    source: "https://neon.com/pricing",
  },
} as const;

const GB = 1e9;

/** Cost of keeping `avgBytes` stored for `days` days, at a per-GB-month rate. */
export function storageCost(
  avgBytes: number,
  ratePerGbMonth: number,
  days: number,
  daysInMonth: number,
) {
  return (avgBytes / GB) * ratePerGbMonth * (days / daysInMonth);
}
