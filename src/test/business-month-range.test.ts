import { describe, expect, it } from "vitest";
import { businessMonthStart } from "@/lib/business-month-range";
describe("business calendar month", () => {
  it("uses the Nairobi month at the UTC date boundary", () => {
    expect(new Date(businessMonthStart(Date.parse("2026-03-31T22:30:00Z"), "Africa/Nairobi")).toISOString()).toBe("2026-03-31T21:00:00.000Z");
  });
  it("uses the offset at the month start across daylight saving", () => {
    expect(new Date(businessMonthStart(Date.parse("2026-03-20T12:00:00Z"), "America/New_York")).toISOString()).toBe("2026-03-01T05:00:00.000Z");
    expect(new Date(businessMonthStart(Date.parse("2026-11-20T12:00:00Z"), "America/New_York")).toISOString()).toBe("2026-11-01T04:00:00.000Z");
  });
});
