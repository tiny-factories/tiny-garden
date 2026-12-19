import { describe, expect, it } from "vitest";
import {
  PWYC_MIN_PAID_CENTS,
  PRICING_PLANS,
  SUPPORT_LEVELS,
  clampPwycAmountCents,
  findSelectionForAmountCents,
  getCentsForIndividualStep,
  isAllowedSubscriptionAmount,
  normalizePaidAmountCents,
  individualStepFromIndex,
  supportLevelFromIndex,
} from "./pricing-tiers";

describe("pricing tiers", () => {
  it("every paid preset is an allowed subscription amount", () => {
    for (const level of SUPPORT_LEVELS) {
      expect(isAllowedSubscriptionAmount(PRICING_PLANS.individual.presets[level])).toBe(true);
      expect(isAllowedSubscriptionAmount(PRICING_PLANS.studio.presets[level])).toBe(true);
    }
  });

  it("free is zero and not a subscription amount", () => {
    expect(getCentsForIndividualStep("free")).toBe(0);
    expect(isAllowedSubscriptionAmount(0)).toBe(false);
  });

  it("normalises arbitrary amounts to an allowed one", () => {
    for (const cents of [PWYC_MIN_PAID_CENTS, 137, 999, 4321, 10_000]) {
      expect(isAllowedSubscriptionAmount(normalizePaidAmountCents(cents))).toBe(true);
    }
    expect(normalizePaidAmountCents(1)).toBe(getCentsForIndividualStep("medium"));
  });

  it("maps amounts back to a selection", () => {
    expect(findSelectionForAmountCents(0)).toMatchObject({ plan: "individual", individualStep: "free" });
    const high = PRICING_PLANS.studio.presets.high;
    expect(findSelectionForAmountCents(high).plan).toBe("studio");
    // Odd amounts still resolve without recursing forever.
    expect(["individual", "studio"]).toContain(findSelectionForAmountCents(777).plan);
  });

  it("clamps slider indexes", () => {
    expect(individualStepFromIndex(-5)).toBe("free");
    expect(individualStepFromIndex(99)).toBe("high");
    expect(supportLevelFromIndex(NaN)).toBe("medium");
    expect(individualStepFromIndex(NaN)).toBe("free");
    expect(supportLevelFromIndex(99)).toBe("high");
  });

  it("clamps PWYC amounts into range", () => {
    expect(clampPwycAmountCents(-10)).toBeGreaterThanOrEqual(0);
    expect(clampPwycAmountCents(10_000_000)).toBeLessThanOrEqual(5000);
  });
});
