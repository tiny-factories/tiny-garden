/** First month tiny.garden had users (the first User row is 2026-03-26). */
export const LAUNCH_MONTH = "2026-03";

/** "YYYY-MM" in UTC. */
export function monthOf(d: Date | number | string): string {
  return new Date(d).toISOString().slice(0, 7);
}

/** Every month from `from` ("YYYY-MM") through the month of `now`, oldest first. */
export function monthKeys(from = LAUNCH_MONTH, now = new Date()): string[] {
  const [y, m] = from.split("-").map(Number);
  const end = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const keys: string[] = [];
  for (let i = y * 12 + (m - 1); i <= end; i++) {
    keys.push(`${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`);
  }
  return keys;
}

/** Start of a "YYYY-MM" month (UTC) as a Date. */
export function monthStart(key: string): Date {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1));
}

/** Days in a month, and how many of them have passed at `now` (the current month is partial). */
export function monthDays(
  key: string,
  now = new Date(),
): { days: number; elapsed: number } {
  const start = monthStart(key);
  const next = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1),
  );
  const days = Math.round((next.getTime() - start.getTime()) / 86_400_000);
  if (now >= next) return { days, elapsed: days };
  if (now < start) return { days, elapsed: 0 };
  return {
    days,
    elapsed: Math.max(
      1,
      Math.ceil((now.getTime() - start.getTime()) / 86_400_000),
    ),
  };
}

/** Count items per month into the given keys (items outside the range are ignored). */
export function countByMonth<T>(
  items: T[],
  date: (t: T) => Date,
  keys: string[],
  value: (t: T) => number = () => 1,
) {
  const out = new Map(keys.map((k) => [k, 0]));
  for (const it of items) {
    const k = monthOf(date(it));
    if (out.has(k)) out.set(k, out.get(k)! + value(it));
  }
  return out;
}

/** Running total of a per-month map, starting from `base` (things that existed before the first key). */
export function cumulative(
  perMonth: Map<string, number>,
  base = 0,
): Map<string, number> {
  const out = new Map<string, number>();
  let total = base;
  for (const [k, v] of perMonth) {
    total += v;
    out.set(k, total);
  }
  return out;
}
