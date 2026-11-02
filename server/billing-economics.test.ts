import { describe, expect, it } from "vitest";
import {
  CREDITS_PER_GENERATED_SECOND,
  FREE_TRIAL,
  GEMINI_MAX_ATTEMPTS_PER_SEGMENT,
  PLANS,
  maxAffordableRenderDurationSeconds,
  maximumRenderReservation,
} from "../shared/billing";

describe("plan credit reservations", () => {
  it("keeps maximum tier-duration reservations within the published monthly grants", () => {
    expect(CREDITS_PER_GENERATED_SECOND).toBe(1);
    expect(maximumRenderReservation(PLANS.creator.maxDurationSeconds, GEMINI_MAX_ATTEMPTS_PER_SEGMENT)).toBe(120);
    expect(maximumRenderReservation(PLANS.pro.maxDurationSeconds, GEMINI_MAX_ATTEMPTS_PER_SEGMENT)).toBe(180);
    expect(maximumRenderReservation(PLANS.studio.maxDurationSeconds, GEMINI_MAX_ATTEMPTS_PER_SEGMENT)).toBe(240);
    for (const plan of Object.values(PLANS)) {
      expect(maximumRenderReservation(plan.maxDurationSeconds, GEMINI_MAX_ATTEMPTS_PER_SEGMENT)).toBeLessThanOrEqual(plan.credits);
    }
  });

  it("uses the same conservative segment reserve for displayed affordable duration", () => {
    expect(maxAffordableRenderDurationSeconds(PLANS.creator.credits, PLANS.creator.maxDurationSeconds, 2)).toBe(60);
    expect(maxAffordableRenderDurationSeconds(PLANS.pro.credits, PLANS.pro.maxDurationSeconds, 2)).toBe(90);
    expect(maxAffordableRenderDurationSeconds(PLANS.studio.credits, PLANS.studio.maxDurationSeconds, 2)).toBe(120);
    expect(maxAffordableRenderDurationSeconds(FREE_TRIAL.credits, FREE_TRIAL.maxDurationSeconds, 1)).toBe(10);
    expect(maxAffordableRenderDurationSeconds(-1, FREE_TRIAL.maxDurationSeconds, 1)).toBe(0);
  });
});
