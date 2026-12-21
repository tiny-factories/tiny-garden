export const count = (n: number) => n.toLocaleString("en-US");

export const compact = (n: number) =>
  new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);

/** Dollars: cents under $100, whole dollars above; tiny non-zero amounts say so. */
export function usd(n: number, currency = "usd"): string {
  const sym =
    currency.toLowerCase() === "usd" ? "$" : `${currency.toUpperCase()} `;
  if (n === 0) return `${sym}0`;
  if (Math.abs(n) < 0.01) return `<${sym}0.01`;
  return `${n < 0 ? "-" : ""}${sym}${Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: Math.abs(n) < 100 ? 2 : 0,
    maximumFractionDigits: Math.abs(n) < 100 ? 2 : 0,
  })}`;
}

/** Axis ticks: whole dollars, or cents when the scale is under $1. */
export const usdAxis = (n: number) =>
  n === 0 ? "$0" : n < 1 ? `$${n.toFixed(2)}` : `$${compact(n)}`;

/** Decimal units (GB = 10^9 bytes), matching how Vercel and Neon bill. */
export function bytes(n: number | null): string {
  if (n == null) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${v.toFixed(v < 10 && i > 0 ? 1 : 0)} ${units[i]}`;
}

export const pct = (r: number | null, digits = 0) =>
  r == null ? "—" : `${(r * 100).toFixed(digits)}%`;

export const duration = (s: number | null) =>
  s == null
    ? "—"
    : s < 60
      ? `${Math.round(s)}s`
      : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;

export const shortDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      })
    : "?";

export function timeAgo(iso: string): string {
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  return `${h} hour${h === 1 ? "" : "s"} ago`;
}

/** Signed change vs a previous value, e.g. "+12% vs last month". Null when there's nothing to compare. */
export function change(current: number, previous: number): string | null {
  if (!previous) return null;
  const r = (current - previous) / previous;
  return `${r >= 0 ? "+" : ""}${Math.round(r * 100)}%`;
}
