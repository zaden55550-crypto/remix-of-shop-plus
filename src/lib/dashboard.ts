import { reorderPlan } from "./reorder-plan";
import { stockStatus, methodName, moneyMethods, payAmount, saleStatus, type ErpState, type Method } from "@/lib/erp";
import { formatMoney, moneyAmountText } from "@/lib/money-format";
import { theftAlerts } from "@/lib/shop-tools";
import { expirySummary } from "@/lib/batches";
import { balanceOf, floatBalances, purchaseTotals, shownAccounts, totalMoney } from "@/lib/finance";
import { profitAndLoss } from "@/lib/accounting";
import { moneyActivity, type MoneyActivity } from "@/lib/money-activity";
import { performance, position } from "@/lib/summary";
import { cardFigure } from "@/lib/exact-amount";
import type { ViewSearch } from "@/lib/deep-link";

/** Read-only summary over the shared ERP records. */
/** Loyalty points taken as payment are not money (owner, 2026-12-05): a payment method named for loyalty points is non-cash.
 *  It still counts in gross sales, but never in money balances, Working Balance or the payment shares legend. */
export const nonCashMethod = (s: Pick<ErpState, "moneyAccounts">, m: string) => m !== "credit" && /\b(loyalty|points?)\b/i.test(methodName(m as Method, s as ErpState));

export function dashboardTotals(s: ErpState) {
  const sales = s.sales.reduce((sum, sale) => sum + sale.total, 0)
    - s.returns.reduce((sum, ret) => sum + ret.amount, 0);
  const stock = s.products.reduce((sum, product) => sum + product.qty * product.buy, 0);
  const t = purchaseTotals(s);
  return { sales, purchases: t.purchases, expenses: t.expenses, profit: profitAndLoss(s).net, stock };
}

const DAY = 864e5;
const r2 = (n: number) => Math.round(n * 100) / 100;
const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
/** % change against the previous period; null when there is nothing to compare with. */
const change = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 1000) / 10 : null);

export function periodFigures(s: ErpState, from: number, to: number) {
  const p = performance(s, from, to);
  const t = purchaseTotals(s, from, to);
  const inPeriod = (at: number) => at >= from && at <= to;
  const sales = new Map(s.sales.map((sale) => [sale.id, sale]));
  const soldCost = s.sales.filter((sale) => inPeriod(sale.at)).reduce((total, sale) =>
    total + sale.items.reduce((cost, item) => cost + item.qty * item.cost, 0), 0);
  const returnedCost = s.returns.filter((ret) => inPeriod(ret.at)).reduce((total, ret) => {
    const sale = sales.get(ret.saleId);
    return total + ret.items.reduce((cost, item) =>
      cost + item.qty * (sale?.items.find((sold) => sold.productId === item.productId)?.cost ?? 0), 0);
  }, 0);
  const profit = r2(p.sales - soldCost + returnedCost - t.expenses);
  return { sales: p.sales, purchases: t.purchases, expenses: t.expenses, profit, margin: p.sales > 0 ? Math.round((profit / p.sales) * 1000) / 10 : null };
}

/** Movements that are real money entering or leaving the business: no credit (moneyActivity already
 *  excludes it), no transfers between the shop's own accounts and no opening balances. */
const realMoney = (s: ErpState) => moneyActivity(s).filter((x) => x.kind !== "TRANSFER" && x.kind !== "OPENING");

/** Everything the Dashboard shows, read from the shared ERP snapshot without changing it.
 *  Period figures use [from, to]; balances, stock and debts are the current position. */
export function dashboardView(s: ErpState, from: number, to: number) {
  const len = Math.max(DAY, to - from);
  const cur = periodFigures(s, from, to);
  const prev = periodFigures(s, from - len, from - 1);
  const kpis = {
    ...cur,
    salesChange: change(cur.sales, prev.sales),
    purchasesChange: change(cur.purchases, prev.purchases),
    expensesChange: change(cur.expenses, prev.expenses),
    profitChange: change(cur.profit, prev.profit),
  };

  const money = realMoney(s);
  // Build trend series only for callers that display them.
  const buildCharts = () => {
    // Trend charts cover the period, and at least the last 7 days so "Today" still shows a trend.
    const chartFrom = Math.min(startOfDay(from), startOfDay(to) - 6 * DAY);
    const days = Math.ceil((to - chartFrom + 1) / DAY);
    const step = days > 93 ? 30 : days > 31 ? 7 : 1;
    const buckets: { a: number; b: number; label: string }[] = [];
    for (let a = chartFrom; a <= to; a += step * DAY) buckets.push({ a, b: Math.min(to, a + step * DAY - 1), label: new Date(a).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) });
    const sum = (rows: MoneyActivity[], a: number, b: number, sign: 1 | -1) => r2(rows.filter((x) => x.at >= a && x.at <= b && Math.sign(x.amount) === sign).reduce((t, x) => t + Math.abs(x.amount), 0));
    const salesVsPurchases = buckets.map(({ a, b, label }) => ({ label, sales: performance(s, a, b).sales, purchases: purchaseTotals(s, a, b).purchases }));
    const moneyInOut = buckets.map(({ a, b, label }) => ({ label, in: sum(money, a, b, 1), out: sum(money, a, b, -1) }));
    const periodMoney = money.filter((x) => x.at >= from && x.at <= to);
    const moneyIn = r2(periodMoney.filter((x) => x.amount > 0).reduce((t, x) => t + x.amount, 0));
    const moneyOut = r2(-periodMoney.filter((x) => x.amount < 0).reduce((t, x) => t + x.amount, 0));
    return {
      from: chartFrom, to,
      lastWeek: chartFrom < startOfDay(from),
      salesVsPurchases, hasSales: salesVsPurchases.some((x) => x.sales || x.purchases),
      moneyInOut, hasMoney: moneyInOut.some((x) => x.in || x.out),
      moneyIn, moneyOut, net: r2(moneyIn - moneyOut),
    };
  };
  let charts: ReturnType<typeof buildCharts> | undefined;

  // Sales by payment method: the sale's own split, so the four parts always add up to the sales total.
  const { byMethod, returned } = performance(s, from, to);
  // Every account in use, then Credit; a retired account still shows if this period's sales used it.
  const live = moneyMethods(s);
  const used: Method[] = [...moneyMethods(s, true).filter((m) => live.includes(m) || payAmount(byMethod, m) > 0), "credit"];
  const payTotal = r2(used.reduce((t, m) => t + payAmount(byMethod, m), 0));
  const payments = used.map((m) => ({ method: m, amount: payAmount(byMethod, m), pct: payTotal > 0 ? Math.round((payAmount(byMethod, m) / payTotal) * 1000) / 10 : 0, nonCash: nonCashMethod(s, m) }));

  const pos = position(s);
  const fb = floatBalances(s);
  return {
    kpis,
    stockValue: pos.stock,
    returned,
    get charts() { return charts ??= buildCharts(); },
    payments, payTotal,
    // Every money account, the owner's named ones included; the total is all of them. Loyalty points redeemed are not money
    // (owner, 2026-12-05), so they are left out of the balances and the total; they still count in gross sales above.
    working: (() => {
      const kept = shownAccounts(s, fb).filter((m) => !nonCashMethod(s, m));
      const points = shownAccounts(s, fb).filter((m) => nonCashMethod(s, m)).reduce((t, m) => t + balanceOf(fb, m), 0);
      return { cash: fb.cash, mpesa: fb.mpesa, bank: fb.bank, accounts: kept.map((m) => ({ method: m, name: methodName(m, s), amount: balanceOf(fb, m) })), total: r2(totalMoney(fb) - points) };
    })(),
    receivables: { amount: pos.receivables, count: s.customers.filter((c) => c.balance > 0.004).length },
    payables: { amount: pos.payables, count: s.suppliers.filter((x) => x.balance > 0.004).length },
    lowStock: pos.low + pos.out,
    cashUpPending: pos.cashUpPending,
    recentMoves: money.slice(0, 5),
    allMoves: money,
  };
}
export type DashboardView = ReturnType<typeof dashboardView>;

/** Where each alert leads. */
export const ALERT_GO = {
  reorder: { to: "/inventory", search: { menu: "reports", sub: "Reorder Report" } },
  lowStock: { to: "/inventory", search: { menu: "products & stock", sub: "All Products", filter: "ATTENTION" } },
  expiry: { to: "/inventory", search: { menu: "products & stock", sub: "Expiry" } },
  receivables: { to: "/contacts", search: { menu: "Customers", sub: "Balances" } },
  payables: { to: "/purchases", search: { menu: "Suppliers & Payments", sub: "Suppliers" } },
  cashUp: { to: "/pos", search: { menu: "Cash", sub: "Cash Up" } },
  settings: { to: "/settings", search: {} },
  theft: { to: "/sales", search: { menu: "Alerts" } },
} satisfies Record<string, { to: string; search: ViewSearch }>;

export function dashboardAccess(permissions: readonly string[]) {
  const has = (key: string) => permissions.includes(key);
  const view = (app: string) => has("module." + app + ".view");
  const sales = view("sales") || view("pos"), expenses = view("expenses"), inventory = view("inventory");
  const costs = has("products.view_cost") || has("products.view_buying_price");
  const purchases = view("purchases");
  return { sales, expenses, purchases, inventory, stockValue: inventory && costs,
    profit: sales && expenses && costs && has("profit.view_margin"),
    alert(a: BusinessAlert) {
      if (!view(a.go.to.slice(1))) return false;
      if (a.id === "reorder") return sales && purchases;
      if (a.id === "theft") return has("audit.view") && costs;
      if (a.id === "cashup" || a.id === "payables" || a.go.to === "/contacts") return has("finance.view_balances") && (a.go.to !== "/contacts" || sales);
      return true;
    },
  };
}

export type BusinessAlert = { id: string; title: string; action?: string; tone: "bad" | "warn"; go: (typeof ALERT_GO)[keyof typeof ALERT_GO] };

/** What needs attention now, from actual records only: Actionable Alerts and the header bell show this one list. */
export function businessAlerts(s: ErpState, o: { cur: string; tr: (t: string) => string; sync: { phase: string; pending?: number | undefined }; now?: number }): BusinessAlert[] {
  const { cur, tr, sync, now = Date.now() } = o;
  const p = position(s);
  const low = p.low + p.out;
  // Sync issues: real outbox state (failed sync, or changes still waiting to reach the server).
  const syncIssue = sync.phase === "failed" ? tr("Failed") : (sync.pending ?? 0) > 0 ? `${sync.pending} ${tr("pending")}` : null;
  const items: BusinessAlert[] = [];
  if (low > 0) items.push({ id: "lowstock", title: `${low} ${tr("products are low or out of stock")}`, tone: "warn", action: tr("View Low Stock"), go: ALERT_GO.lowStock });
  const risk = reorderPlan(s, 14, now).filter(([p]) => stockStatus(p) === "OK").length;
  if (risk) items.push({ id: "reorder", title: risk + " " + tr(risk === 1 ? "product may run out within 14 days" : "products may run out within 14 days"), tone: "warn", action: tr("Reorder Report"), go: ALERT_GO.reorder });
  // Batches with an expiry date (batches.ts): expired stock first, then what expires within 30 days.
  const ex = expirySummary(s);
  if (ex.expired > 0) items.push({ id: "expired", title: `${ex.expired} ${tr(ex.expired === 1 ? "batch has expired" : "batches have expired")}`, tone: "bad", action: tr("Expiry"), go: ALERT_GO.expiry });
  if (ex.soon > 0) items.push({ id: "expiring", title: `${ex.soon} ${tr(ex.soon === 1 ? "batch expires within 30 days" : "batches expire within 30 days")}`, tone: "warn", action: tr("Expiry"), go: ALERT_GO.expiry });
  if (p.receivables > 0) items.push({ id: "receivables", title: `${moneyAmountText(cur, cardFigure(p.receivables))} ${tr("uncollected customer debt")}`, tone: "warn", action: tr("Customers owe you"), go: ALERT_GO.receivables });
  const credits = new Map<string, number>();
  for (const r of s.returns) if (r.refund === "credit") credits.set(r.saleId, (credits.get(r.saleId) ?? 0) + r.amount);
  const oldestUnpaid = new Map<string, number>();
  for (const sale of s.sales) {
    const days = Math.floor((now - sale.at) / DAY);
    if (!sale.customerId || !sale.pay.credit || days < 30) continue;
    const status = saleStatus(s, sale, credits);
    if (status !== "Credit" && status !== "P.PAY") continue;
    oldestUnpaid.set(sale.customerId, Math.max(days, oldestUnpaid.get(sale.customerId) ?? 0));
  }
  const lateCustomers = s.customers.filter((customer) => customer.balance > 0 && oldestUnpaid.has(customer.id));
  lateCustomers.sort((a, b) => oldestUnpaid.get(b.id)! - oldestUnpaid.get(a.id)!);
  for (const customer of lateCustomers) {
    const title = tr("{customer} has an unpaid sale for {days} days")
      .replace("{days}", String(oldestUnpaid.get(customer.id)))
      .replace("{customer}", () => customer.name);
    items.push({ id: `unpaid-customer:${customer.id}`, title, tone: "warn", action: tr("Customers owe you"), go: ALERT_GO.receivables });
  }
  if (p.payables > 0) items.push({ id: "payables", title: `${moneyAmountText(cur, cardFigure(p.payables))} ${tr("unpaid supplier purchases")}`, tone: "bad", action: tr("You owe suppliers"), go: ALERT_GO.payables });
  if (p.cashUpPending) items.push({ id: "cashup", title: tr("POS cash-up is pending"), tone: "warn", action: tr("Cash Up"), go: ALERT_GO.cashUp });
  if (syncIssue) items.push({ id: "sync", title: `${tr("Sync")}: ${syncIssue}`, tone: "bad", action: tr("Settings"), go: ALERT_GO.settings });
  // Theft alerts (shop-tools.ts): big discounts, below-cost sales, returns and short cash-ups from the last 7 days.
  const theft = theftAlerts(s as ErpState, { money: (n) => formatMoney(n, cur), tr }).length;
  if (theft > 0) items.push({ id: "theft", title: `${theft} ${tr(theft === 1 ? "thing to check in Alerts" : "things to check in Alerts")}`, tone: "warn", action: tr("Alerts"), go: ALERT_GO.theft });
  return items.sort((a, b) => Number(b.tone === "bad") - Number(a.tone === "bad"));
}
