import { profitAndLoss } from "@/lib/accounting";
import type { ErpState } from "@/lib/erp";

export type HealthStatus = "Operating at a loss" | "Break-even" | "Profitable" | "Good" | "Strong" | "Unavailable";

/** Compare unrounded margin with the owner target. Never turn missing data into zero. */
export function businessHealthRating(profit: number | null, sales: number | null, reliable: boolean, target = 50): HealthStatus {
  if (!reliable || profit == null || sales == null || !Number.isFinite(profit) || !Number.isFinite(sales) || !Number.isFinite(target) || target < 0) return "Unavailable";
  if (profit < 0) return "Operating at a loss";
  if (sales <= 0) return "Unavailable";
  if (profit === 0) return "Break-even";
  const margin = profit / sales * 100;
  if (margin < target) return "Profitable";
  if (margin > target) return "Strong";
  return "Good";
}

/** The KPI omits some ledger costs and can differ for returns, VAT, or unpaid expenses.
 * Only rate it when the accounting journal independently agrees, and when payroll can
 * be attributed to the selected shop. A staff-only copy is not a complete ledger. */
export function reliableDashboardProfit(s: ErpState, fullBusiness: ErpState, from: number, to: number, kpi: { profit: number; sales: number }, options: { oneShop: boolean; staff: boolean }): boolean {
  if (options.staff || !Number.isFinite(kpi.profit) || !Number.isFinite(kpi.sales)) return false;
  const periodPayroll = fullBusiness.payrolls.some((r) => r.at >= from && r.at <= to && r.net !== 0);
  // Payroll entries carry an employee rather than a trustworthy shop allocation.
  if (options.oneShop && periodPayroll) return false;
  // A return with no originating sale/item cannot be assigned a reliable cost.
  for (const returned of s.returns.filter((r) => r.at >= from && r.at <= to)) {
    const sale = s.sales.find((row) => row.id === returned.saleId);
    if (!sale || returned.items.some((item) => !sale.items.some((original) => original.productId === item.productId && Number.isFinite(original.cost)))) return false;
  }
  try {
    const ledger = profitAndLoss(s, from, to);
    return Number.isFinite(ledger.net) && Number.isFinite(ledger.sales) && Number.isFinite(ledger.returns)
      && Math.abs(ledger.net - kpi.profit) < 0.01
      && Math.abs(ledger.sales - ledger.returns - kpi.sales) < 0.01;
  } catch { return false; }
}
