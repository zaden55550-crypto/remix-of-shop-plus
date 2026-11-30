import { describe, expect, it } from "vitest";
import { loadDemoData } from "@/lib/demo";
import { load } from "@/lib/erp";
import { dashboardView } from "@/lib/dashboard";
import { profitAndLoss } from "@/lib/accounting";
import { reliableDashboardProfit, businessHealthRating } from "@/lib/dashboard-health";

// Vitest's jsdom storage is isolated and does not use the user's browser or records.
describe("isolated sample accounting", () => {
  it("does not treat the sample KPI as complete when recorded costs differ", () => {
    localStorage.clear();
    loadDemoData();
    const s = load(), from = 0, to = Date.now(), kpi = dashboardView(s, from, to).kpis;
    const ledger = profitAndLoss(s, from, to);
    const reliable = reliableDashboardProfit(s, s, from, to, kpi, { oneShop: false, staff: false });
    console.log("Isolated sample KPI vs journal:", { profit: kpi.profit, sales: kpi.sales, ledgerProfit: ledger.net, ledgerSales: ledger.sales - ledger.returns, reliable });
    expect(kpi.profit).not.toEqual(ledger.net);
    expect(reliable).toBe(false);
    expect(businessHealthRating(kpi.profit, kpi.sales, reliable)).toBe("Unavailable");
  });
});
