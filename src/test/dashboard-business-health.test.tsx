import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DashboardBusinessHealth } from "@/components/shopbook/dashboard-business-health";
import { businessHealthRating, reliableDashboardProfit } from "@/lib/dashboard-health";
import { empty, type ErpState } from "@/lib/erp";

afterEach(cleanup);
describe("Business Health", () => {
  it.each([
    [-49700, 288200, true, "Operating at a loss"], [-10, 0, true, "Operating at a loss"],
    [0, 100, true, "Break-even"], [49, 100, true, "Profitable"],
    [50, 100, true, "Good"], [51, 100, true, "Strong"],
    [0, 0, true, "Unavailable"], [50, 0, true, "Unavailable"],
    [50, 100, false, "Unavailable"], [NaN, 100, true, "Unavailable"],
  ])("scores %s / %s only when complete", (profit, sales, reliable, expected) => {
    expect(businessHealthRating(profit as number, sales as number, reliable as boolean)).toBe(expected);
  });
  it("honours an explicit target", () => expect(businessHealthRating(30, 100, true, 30)).toBe("Good"));
  it("shows loss for a reliable sample rather than static Good", () => {
    render(<DashboardBusinessHealth sample tr={(text) => text} profit={-49700} sales={288200} reliable />);
    expect(screen.getByText("Operating at a loss")).toBeTruthy();
    expect(screen.getByText(/Demo/)).toBeTruthy();
    expect(screen.queryByText("Good")).toBeNull();
  });
  it("refuses to rate missing or unreliable figures", () => {
    render(<DashboardBusinessHealth sample={false} tr={(text) => text} profit={-49700} sales={288200} reliable={false} />);
    expect(screen.getByText("Unavailable")).toBeTruthy();
  });
  it("checks the Profit figure against accounting and refuses staff or shared payroll", () => {
    const s = empty(), opts = { oneShop: false, staff: false };
    expect(reliableDashboardProfit(s, s, 0, 10, { profit: 0, sales: 0 }, opts)).toBe(true);
    expect(reliableDashboardProfit(s, s, 0, 10, { profit: -1, sales: 0 }, opts)).toBe(false);
    expect(reliableDashboardProfit(s, s, 0, 10, { profit: 0, sales: 0 }, { ...opts, staff: true })).toBe(false);
    const full = { ...s, locations: [{ type: "shop" }, { type: "shop" }], payrolls: [{ at: 5, net: 10 }] } as ErpState;
    expect(reliableDashboardProfit(s, full, 0, 10, { profit: 0, sales: 0 }, { ...opts, oneShop: true })).toBe(false);
  });
});
