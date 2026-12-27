import { describe, expect, it } from "vitest";
import { computeRetentionStatus } from "../retention";

describe("computeRetentionStatus", () => {
  it("classifies frequent recent users as DAILY", () => {
    expect(
      computeRetentionStatus({
        activeDaysCount: 4,
        currentStreakDays: 3,
        totalProjectSaves: 5,
        totalCompiles: 2,
        daysSinceLastSeen: 0,
      })
    ).toBe("DAILY");
  });

  it("classifies active recent users with projects/compiles as ENGAGED", () => {
    expect(
      computeRetentionStatus({
        activeDaysCount: 2,
        currentStreakDays: 1,
        totalProjectSaves: 1,
        totalCompiles: 0,
        daysSinceLastSeen: 4,
      })
    ).toBe("ENGAGED");
  });

  it("classifies login-only users who never return as ONE_TIME", () => {
    expect(
      computeRetentionStatus({
        activeDaysCount: 1,
        currentStreakDays: 1,
        totalProjectSaves: 0,
        totalCompiles: 0,
        daysSinceLastSeen: 5,
      })
    ).toBe("ONE_TIME");
  });

  it("classifies previously active users absent 8-29 days as AT_RISK", () => {
    expect(
      computeRetentionStatus({
        activeDaysCount: 3,
        currentStreakDays: 0,
        totalProjectSaves: 2,
        totalCompiles: 0,
        daysSinceLastSeen: 14,
      })
    ).toBe("AT_RISK");
  });

  it("classifies users inactive 30+ days as CHURNED", () => {
    expect(
      computeRetentionStatus({
        activeDaysCount: 5,
        currentStreakDays: 0,
        totalProjectSaves: 4,
        totalCompiles: 1,
        daysSinceLastSeen: 45,
      })
    ).toBe("CHURNED");
  });

  it("classifies brand new same-day users as NEW", () => {
    expect(
      computeRetentionStatus({
        activeDaysCount: 1,
        currentStreakDays: 1,
        totalProjectSaves: 0,
        totalCompiles: 0,
        daysSinceLastSeen: 0,
      })
    ).toBe("NEW");
  });
});
