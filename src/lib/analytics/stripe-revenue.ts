import Stripe from "stripe";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/db";
import {
  LAUNCH_MONTH,
  monthKeys,
  monthOf,
  monthStart,
} from "@/lib/analytics/months";

export type RevenueMonth = {
  month: string;
  revenue: number;
  proSubscribers: number;
};

export type StripeRevenue =
  | { configured: false }
  | {
      configured: true;
      currency: string;
      months: RevenueMonth[];
      /** Monthly recurring revenue from subscriptions active right now. */
      mrr: number;
      activeSubscriptions: number;
    };

type CustomerRef = string | { id: string } | null;
type ChargeLike = {
  customer?: CustomerRef;
  created: number;
  amount: number;
  amount_refunded: number;
  status: string;
  currency: string;
};
type SubLike = {
  customer?: CustomerRef;
  created: number;
  ended_at: number | null;
  status: string;
  items: {
    data: {
      price?: {
        unit_amount: number | null;
        recurring?: { interval?: string } | null;
      } | null;
      quantity?: number;
    }[];
  };
};

/** Pure: revenue (net of refunds) and Pro subscriber counts per month, in major units. */
export function summarizeStripe(
  charges: ChargeLike[],
  subs: SubLike[],
  now = new Date(),
): Omit<Extract<StripeRevenue, { configured: true }>, "configured"> {
  const keys = monthKeys(LAUNCH_MONTH, now);
  // Report in the currency most charges use; others are left out rather than mixed in.
  const byCurrency = new Map<string, number>();
  for (const c of charges)
    byCurrency.set(c.currency, (byCurrency.get(c.currency) ?? 0) + 1);
  const currency =
    [...byCurrency.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "usd";

  const revenue = new Map(keys.map((k) => [k, 0]));
  for (const c of charges) {
    if (c.status !== "succeeded" || c.currency !== currency) continue;
    const k = monthOf(c.created * 1000);
    if (revenue.has(k))
      revenue.set(k, revenue.get(k)! + (c.amount - c.amount_refunded) / 100);
  }

  const months = keys.map((k, i) => {
    // Subscribers at the end of the month (or now, for the current month).
    const end =
      i === keys.length - 1 ? now.getTime() : monthStart(keys[i + 1]).getTime();
    const proSubscribers = subs.filter(
      (s) =>
        s.created * 1000 < end &&
        (s.ended_at == null || s.ended_at * 1000 >= end),
    ).length;
    return {
      month: k,
      revenue: Math.round(revenue.get(k)! * 100) / 100,
      proSubscribers,
    };
  });

  let mrr = 0;
  let activeSubscriptions = 0;
  for (const s of subs) {
    if (
      s.status !== "active" &&
      s.status !== "trialing" &&
      s.status !== "past_due"
    )
      continue;
    activeSubscriptions++;
    for (const item of s.items.data) {
      const amount = (item.price?.unit_amount ?? 0) * (item.quantity ?? 1);
      const interval = item.price?.recurring?.interval;
      if (interval === "month") mrr += amount;
      else if (interval === "year") mrr += amount / 12;
    }
  }
  return { currency, months, mrr: Math.round(mrr) / 100, activeSubscriptions };
}

const customerId = (c: CustomerRef | undefined) =>
  typeof c === "string" ? c : (c?.id ?? null);

/**
 * The Stripe account is shared with older Tiny Factories products, so keep only charges and
 * subscriptions whose customer is a tiny.garden user (User.stripeCustomerId).
 */
export function onlyCustomers<T extends { customer?: CustomerRef }>(
  items: T[],
  customers: Set<string>,
): T[] {
  return items.filter((i) => {
    const id = customerId(i.customer);
    return id != null && customers.has(id);
  });
}

const loadStripe = unstable_cache(
  async () => {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
    const users = await prisma.user.findMany({
      where: { stripeCustomerId: { not: null } },
      select: { stripeCustomerId: true },
    });
    const customers = new Set(users.map((u) => u.stripeCustomerId!));
    const since = Math.floor(monthStart(LAUNCH_MONTH).getTime() / 1000);
    const [charges, subs] = await Promise.all([
      stripe.charges
        .list({ created: { gte: since }, limit: 100 })
        .autoPagingToArray({ limit: 10_000 }),
      stripe.subscriptions
        .list({ status: "all", limit: 100 })
        .autoPagingToArray({ limit: 10_000 }),
    ]);
    return summarizeStripe(
      onlyCustomers(charges as ChargeLike[], customers),
      onlyCustomers(subs as unknown as SubLike[], customers),
    );
  },
  ["admin-stripe-revenue-v2"],
  { revalidate: 3600 },
);

/** Cached for an hour. Throws on Stripe errors so a failure isn't cached. */
export async function getStripeRevenue(): Promise<StripeRevenue> {
  if (!process.env.STRIPE_SECRET_KEY) return { configured: false };
  return { configured: true, ...(await loadStripe()) };
}
