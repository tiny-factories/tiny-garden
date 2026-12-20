# Pricing and costs: feasibility audit

What tiny.garden costs to run, and how many paying users it needs to break even or make a small profit. Written 2026-12-18.

**Caveat:** vendor prices below come from public pricing pages and docs, which sometimes disagree with each other (noted where it matters). They are **not** taken from the actual Vercel, Neon or Stripe invoices. Replace the estimates with real numbers from the billing dashboards when you can. The "Your bill" column is there for that.

## Summary

- **Running costs today: about $25–50 a month.** Vercel Pro ($20) is the only cost you can't avoid. Neon is the main thing that changes the total.
- **Break-even: about 7–10 paying supporters** at the current pay-what-you-can tiers. That assumes an average of about $5–6 a month after Stripe fees.
- **A small profit (about $100 a month) takes about 25–30 paying supporters.**
- **The real risk is conversion, not cost.** Today 1 of 107 users pays (about 1%), and 49 accounts are "friends" who get paid features for free. At a 1% paid rate you would need about 700–1,000 users to break even. At 3–5% (typical for a small tool people like) you would need about 200–300.
- Infrastructure grows slowly with usage. Going from 77 to about 500 sites probably adds $30–60 a month, not hundreds.

## Current usage (from the production database, 2026-12-18)

| Metric | Value |
|---|---|
| Users | 107 |
| Sites | 82 (77 published) |
| Paying subscriptions | 1 (`pro`); 106 `free` |
| Friend accounts (paid features for free) | 49 |
| Sites with a custom domain | 1 |
| `BuildRequest` rows in the last 30 days | 1 |

That last number looks too low for a site with a 15-minute rebuild cron. Either cron builds aren't logged in `BuildRequest`, or almost nothing changed. Check this before using it to estimate build costs.

## What the app uses, and what it costs

| Service | What it does here | Plan needed | Estimated monthly cost | Your bill |
|---|---|---|---|---|
| **Vercel** | Hosting, all functions, serving every site page, cron, custom domains | **Pro** | **$20**, which includes $20 of usage credit | |
| **Vercel Blob** | Generated HTML plus mirrored channel images (private) | Part of Vercel Pro | About $0–2 | |
| **Neon** | Postgres (Prisma) | Free, or Launch (pay as you go) | **$0–20**, see below | |
| **Domain** (`tiny.garden`) | Main and wildcard domain | Registrar | About $3–6 ($33–72 a year, depending on registrar) | |
| **Stripe** | Checkout and subscriptions | Pay as you go | Per payment, see below | |
| **Umami Cloud** | Analytics | Hobby (free) | $0 up to about 100K events a month; Pro is $20 | |
| **Buttondown** | Newsletter and waitlist | Free | $0 up to 100 subscribers; Basic is $9 | |
| **Anthropic API** | AI themes for the Custom template (admin only) | Pay as you go | About $0. Roughly $0.05 per generation with Sonnet | |
| **Are.na API** | Channel data and OAuth | n/a | $0 | |
| **Discord webhook** | Team notifications | n/a | $0 | |

### Why Vercel Pro is required

- The Hobby plan is for **non-commercial use only**, and tiny.garden takes payments.
- On Hobby, cron jobs can run **at most once a day**. `vercel.json` runs `/api/cron/rebuild` every 15 minutes, which fails to deploy on Hobby.

Pro is $20 a month per deploying seat and includes $20 of usage credit. At today's traffic, function calls, data transfer and Blob storage probably all fit in that credit. Things that would push it over:

- **Every page view of every site is a function call.** Middleware rewrites to `/api/serve/[subdomain]`, which queries Postgres and then fetches the HTML from private Blob storage. 1M function calls are included; after that it's about $0.60 per million. Transfer and CPU are the bigger overage risk.
- **Builds** download every image in a channel and copy it into Blob (`src/lib/build.ts`). Image-heavy channels cost storage (about $0.023 per GB-month) and CPU time. Each build function can run for up to 300 seconds.

### Neon: the cost you can control

The rebuild cron is cheap per run. For most sites it only checks the channel's `updated_at` on Are.na and skips the build if nothing changed. The real cost is that it **keeps the database awake**:

- Neon pauses compute after 5 minutes of inactivity. A cron every 15 minutes keeps it awake about a third of the time, around 240 hours a month. At the minimum size (0.25 CU) that's about **60 CU-hours** from the cron alone.
- Every visitor page view also hits the database in the serve route, so even light traffic keeps it awake longer.
- Free plan: 100 CU-hours per project. Launch: about $0.106 per CU-hour, about $0.35 per GB-month of storage, and no monthly minimum.
- A database that never sleeps at 0.25 CU uses about 183 CU-hours, which is **about $19 a month** on Launch. Storage for this app is small (well under 1 GB), so it adds cents.

**Ways to cut this toward $0:**

1. Cache the subdomain → `{ published, blobUrl }` lookup in the serve routes, using Vercel Runtime Cache, Global Config, or a manifest file in Blob. Page views then don't wake the database.
2. Run the cron less often (hourly, or every 15 minutes only for paid users), or store each channel's `updated_at` so most cron runs never touch Postgres.
3. Then the Neon free plan (100 CU-hours) may be enough for a while.

### Stripe fees on the current tiers

Fees are 2.9% + $0.30 per card charge, plus 0.7% for Stripe Billing on subscriptions. Check whether Billing applies to Checkout subscriptions created with `price_data`. Sales tax (Stripe Tax, about 0.5%) isn't included here.

| Tier | Price a month | Stripe fees | You keep | Share lost to fees |
|---|---|---|---|---|
| Individual Low | $3 | $0.41 | **$2.59** | 14% |
| Individual Medium | $8 | $0.59 | **$7.41** | 7% |
| Individual High | $15 | $0.84 | **$14.16** | 6% |
| Studio Low | $15 | $0.84 | **$14.16** | 6% |
| Studio Medium | $28 | $1.31 | **$26.69** | 5% |
| Studio High | $50 | $2.10 | **$47.90** | 4% |

The fixed $0.30 makes the $3 tier the least efficient. **Annual billing** means one $0.30 fee a year instead of twelve. For example, $30 a year keeps about $28.62 (95%), while $3 a month keeps $31.08 of $36 (86%). Alternatively, raise the minimum paid amount to $4–5.

## Monthly cost scenarios

| | Lean (today, after optimizing) | Expected (today, as built) | Growth (about 500 sites, about 1,000 users) |
|---|---|---|---|
| Vercel Pro | $20 | $20 | $20 + $10–30 overage |
| Neon | $0 (free plan) | $10–20 | $20–30 |
| Domain | $4 | $4 | $4 |
| Umami | $0 | $0 | $0–20 |
| Buttondown | $0 | $0 | $9 |
| Buffer (Blob, AI, surprises) | $1 | $5 | $10 |
| **Total** | **about $25** | **about $40–50** | **about $75–125** |

## Break-even and small profit

"Paying supporters" means subscribers paying monthly. Profit is before income tax and doesn't count your time.

**Average net revenue per supporter** depends on the tier mix:
- Everyone on $3: $2.59
- A realistic mix (mostly $3–8, a few $15 and studio): about **$5–6**
- Everyone on $8: $7.41

| Goal | Monthly target | Supporters at $2.59 each | at $5.50 each | at $7.41 each |
|---|---|---|---|---|
| Break even (lean, $25) | $25 | 10 | **5** | 4 |
| Break even (expected, $45) | $45 | 18 | **8–9** | 7 |
| About $100 a month profit (expected) | $145 | 56 | **27** | 20 |
| About $250 a month profit (expected) | $295 | 114 | **54** | 40 |
| Break even (growth, $100) | $100 | 39 | **19** | 14 |
| About $100 a month profit (growth) | $200 | 78 | **37** | 27 |

**What this means for signups:**

| Paid rate | Users needed to break even (about $45) | Users needed for about $100 profit |
|---|---|---|
| 1% (today) | about 850 | about 2,700 |
| 3% | about 280 | about 900 |
| 5% | about 170 | about 540 |

The bigger the user base, the more costs move toward the growth scenario, so these figures are rough.

## Recommendations

1. **Confirm the real bills.** Fill in the "Your bill" column from Vercel (Usage tab), Neon (Billing) and your registrar. This document is an estimate until then.
2. **Cut Neon's awake time** (see above). It's the main cost you can reduce, and it might bring the database to $0.
3. **Look at friend accounts.** 49 of 107 users get paid features for free, including automatic rebuilds. That's fine as a choice, but it's the largest group using what you'd otherwise charge for. Consider limiting what friends get, or asking friends to pay the lowest tier.
4. **Improve the $3 tier**: offer annual billing, or set the minimum to $4–5.
5. **Make the paid features more valuable.** The [planned features](planned-features.md) (password protection, no-index, drawn plants, custom domains) are good candidates for paid plans, and give people a concrete reason to move from free to paid.
6. **Set a budget alert** in Vercel's spend management and Neon's billing, so a viral site or a large image channel can't create a surprise bill.

## Sources

- Vercel: [pricing](https://vercel.com/pricing), [Pro plan](https://vercel.com/docs/plans/pro-plan), [Hobby plan](https://vercel.com/docs/plans/hobby), [cron usage and pricing](https://vercel.com/docs/cron-jobs/usage-and-pricing)
- Neon: [pricing](https://neon.com/pricing), [free plan limits](https://neon.com/faqs/free-plan-limits-and-quotas), [usage-based pricing](https://neon.com/blog/new-usage-based-pricing)
- Stripe: [payments pricing](https://stripe.com/us/payments/pricing), [Billing pricing](https://stripe.com/en-us/billing/pricing)
- Umami: [Cloud FAQ](https://umami.is/docs/cloud/faq)
- Buttondown: [pricing](https://buttondown.com/pricing)
- `.garden` domains: [OVHcloud](https://www.ovhcloud.com/en/domains/tld/garden/), [Gandi](https://www.gandi.net/en-US/domain/tld/garden)
