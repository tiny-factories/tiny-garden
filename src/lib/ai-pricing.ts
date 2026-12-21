/**
 * Anthropic list prices, US dollars per million tokens, for estimating AI theme spend in
 * Admin → Usage. Estimates only: the Anthropic Console is the source of truth for billing.
 * Cache writes use the 5-minute TTL rate (1.25 × input).
 */
export type ModelPrice = { input: number; output: number; cacheRead: number; cacheWrite: number };

const PRICES: Record<string, ModelPrice> = {
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-sonnet-4-6": { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-haiku-4-5": { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
};

export function priceForModel(model: string | null | undefined): ModelPrice | null {
  if (!model) return null;
  if (PRICES[model]) return PRICES[model];
  // Tolerate dated or suffixed ids ("claude-sonnet-5-5-…") by longest known prefix.
  const key = Object.keys(PRICES)
    .filter((k) => model.startsWith(k))
    .sort((a, b) => b.length - a.length)[0];
  return key ? PRICES[key] : null;
}

export type TokenUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
};

/** Estimated cost in millionths of a dollar (integer), or null for an unknown model. */
export function estimateCostMicros(model: string | null | undefined, u: TokenUsage): number | null {
  const p = priceForModel(model);
  if (!p) return null;
  // $/MTok × tokens = micro-dollars.
  return Math.round(
    u.inputTokens * p.input +
      u.outputTokens * p.output +
      u.cacheReadTokens * p.cacheRead +
      u.cacheWriteTokens * p.cacheWrite
  );
}
