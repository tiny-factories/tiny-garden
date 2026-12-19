import Link from "next/link";
import { LandingCard } from "@/components/landing-card";

type PricingTier = {
  title: string;
  price: string;
  priceDetail?: string;
  tagline: string;
  features: string[];
  cta:
    | { label: string; href: string }
    | { comingSoon: true };
  highlight?: boolean;
};

const TIERS: PricingTier[] = [
  {
    title: "Free",
    price: "$0",
    tagline: "Everything you need to publish from Are.na.",
    features: ["3 sites", "All templates", "your-name.tiny.garden subdomain"],
    cta: { label: "Start free", href: "/login" },
  },
  {
    title: "Plus",
    price: "$5",
    priceDetail: "/month",
    tagline: "For gardeners running lots of sites.",
    features: ["20 sites", "All templates", "Supports tiny.garden"],
    cta: { label: "Get started", href: "/login" },
    highlight: true,
  },
  {
    title: "Self-hosted",
    price: "$0",
    tagline: "Run your own tiny.garden on your own domain.",
    features: ["Unlimited sites", "Your infrastructure", "Open distribution"],
    cta: { comingSoon: true },
  },
];

function TierCard({ tier }: { tier: PricingTier }) {
  const comingSoon = "comingSoon" in tier.cta;

  return (
    <LandingCard variant="default" className="flex flex-col gap-5">
      <div>
        <div className="flex items-start justify-between gap-3">
          <p className="text-base font-medium tracking-tight text-neutral-900 dark:text-neutral-100">
            {tier.title}
          </p>
          {comingSoon && (
            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.2em] text-neutral-500 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-700 px-2 py-0.5">
              Coming soon
            </span>
          )}
        </div>
        <p className="mt-2 text-2xl font-medium tabular-nums text-neutral-900 dark:text-neutral-100">
          {tier.price}
          {tier.priceDetail && (
            <span className="text-sm font-normal text-neutral-400 dark:text-neutral-500">
              {tier.priceDetail}
            </span>
          )}
        </p>
        <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
          {tier.tagline}
        </p>
      </div>

      <ul className="flex flex-col divide-y divide-neutral-100 dark:divide-neutral-800 border-y border-neutral-100 dark:border-neutral-800">
        {tier.features.map((feature) => (
          <li
            key={feature}
            className="py-2.5 text-sm text-neutral-700 dark:text-neutral-300"
          >
            {feature}
          </li>
        ))}
      </ul>

      <div className="mt-auto">
        {"comingSoon" in tier.cta ? (
          <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
            A version of tiny.garden you can deploy yourself and spin up as many
            personal sites as you like.
          </p>
        ) : (
          <Link
            href={tier.cta.href}
            className={
              tier.highlight
                ? "flex w-full items-center justify-center px-4 py-2 text-sm bg-neutral-900 text-white rounded-none hover:bg-neutral-800 dark:bg-neutral-100 dark:text-neutral-950 dark:hover:bg-white transition-colors"
                : "flex w-full items-center justify-center px-4 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-none hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors"
            }
          >
            {tier.cta.label}
          </Link>
        )}
      </div>
    </LandingCard>
  );
}

export function LandingPricing() {
  return (
    <section
      id="pricing"
      className="max-w-3xl mx-auto px-4 py-16 border-t border-neutral-100 dark:border-neutral-800"
    >
      <h2 className="text-xs font-medium text-neutral-400 dark:text-neutral-500 uppercase tracking-wider mb-2">
        Pricing
      </h2>
      <p className="text-xs text-neutral-400 dark:text-neutral-500 mb-6 max-w-xl leading-relaxed">
        Start free with three sites. Upgrade when you need more, or wait for the
        self-hosted version and run as many as you like on your own
        infrastructure.
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {TIERS.map((tier) => (
          <TierCard key={tier.title} tier={tier} />
        ))}
      </div>
    </section>
  );
}
