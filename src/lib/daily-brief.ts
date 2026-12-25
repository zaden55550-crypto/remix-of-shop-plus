import { periodFigures } from "./dashboard";
import { reliableDashboardProfit } from "./dashboard-health";
import { selectedShop, type ErpState } from "./erp";

// Use the same local clock time on both days. A quiet morning is not a full day.
export function dailyBrief(s: ErpState, business: ErpState, now = new Date()) {
  const end = now.getTime();
  const start = new Date(now).setHours(0,0,0,0);
  const previousEnd = new Date(now).setDate(now.getDate()-1);
  const previousStart = new Date(previousEnd).setHours(0,0,0,0);
  const today = periodFigures(s,start,end);
  const yesterday = periodFigures(s,previousStart,previousEnd);
  const reliable = reliableDashboardProfit(s,business,start,end,today,{oneShop:!!selectedShop(business),staff:false});
  const warnings: string[] = [];
  if (yesterday.sales > 0 && today.sales <= yesterday.sales * .8) warnings.push("Sales down at least 20%");
  if (yesterday.expenses > 0 && today.expenses >= yesterday.expenses * 1.25) warnings.push("Expenses up at least 25%");
  if (reliable && today.profit < 0) warnings.push("Operating at a loss");
  const status = !reliable ? "Unavailable" : today.profit < 0 ? "Operating at a loss" :
    warnings.length ? "Needs attention" : today.sales <= 0 ? "No sales today" :
    today.profit > 0 ? "Profitable" : "Break-even";
  return { today, yesterday, reliable, warnings, status, greeting: now.getHours()<12 ? "Good morning" : now.getHours()<18 ? "Good afternoon" : "Good evening" };
}

export const dashboardMetrics = ["Net Sales", "Purchases", "Expenses", "Profit", "Stock Value"] as const;
export const firstMetricKey = "shopbook.dashboard.firstMetric";
export function readFirstMetric() {
  try { const key = localStorage.getItem(firstMetricKey); return dashboardMetrics.find(m=>m===key) ?? dashboardMetrics[0]; }
  catch { return dashboardMetrics[0]; }
}
export function firstCard<T>(cards: T[], index: number) {
  if (index <= 0 || index >= cards.length) return cards;
  return [cards[index]!, ...cards.slice(0,index), ...cards.slice(index+1)];
}
