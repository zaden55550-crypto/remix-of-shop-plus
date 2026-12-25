import { MAIN_LOCATION, type ErpState } from "./erp";

export const dayMs = 86400000;

// Net demand for a cohort of sales, excluding units subsequently returned.
export function productActivity(s: Pick<ErpState, "sales" | "products">, from: number, to: number, now = Date.now()) {
  const activity = new Map<string, { units: number; revenue: number; last: number }>();
  for (const sale of s.sales) {
    if (sale.at > now) continue;
    for (const item of sale.items) {
      const qty = item.qty - item.returned;
      if (qty <= 0) continue;
      const row = activity.get(item.productId) ?? { units: 0, revenue: 0, last: 0 };
      row.last = Math.max(row.last, sale.at);
      if (sale.at >= from && sale.at <= to) {
        row.units += qty;
        row.revenue += qty * item.price * (sale.subtotal ? sale.total / sale.subtotal : 1);
      }
      activity.set(item.productId, row);
    }
  }
  return s.products.filter(p => !p.archived).map(p => {
    const { units, revenue, last } = activity.get(p.id) ?? { units: 0, revenue: 0, last: 0 };
    const idle = Math.max(0, Math.floor((now - (last || p.createdAt)) / dayMs));
    const profit = p.sell - p.buy;
    return { p, units, revenue, last, idle, profit, margin: p.sell > 0 ? 100 * profit / p.sell : null };
  });
}

// Estimate age of available units, consuming oldest receipts first within each location.
// Missing movement history stays unknown, even for products registered a long time ago.
export function stockAge(s: Pick<ErpState, "products" | "movements">, now = Date.now()) {
  const byProduct = new Map<string, typeof s.movements>();
  for (const m of s.movements) {
    const rows = byProduct.get(m.productId) ?? [];
    rows.push(m);
    byProduct.set(m.productId, rows);
  }
  return s.products.filter(p => !p.archived && p.qty > 0).map(p => {
    const buckets = [0, 0, 0, 0];
    const balances = new Map<string, number>();
    const moves = byProduct.get(p.id) ?? [];
    for (const m of moves) {
      const key = m.locationId ?? MAIN_LOCATION;
      balances.set(key, (balances.get(key) ?? 0) + m.qty);
    }
    let remaining = p.qty;
    for (const m of moves.sort((a,b) => b.at - a.at)) {
      const key = m.locationId ?? MAIN_LOCATION;
      const balance = balances.get(key) ?? 0;
      const qty = Math.min(m.qty, balance, remaining);
      if (qty <= 0) continue;
      const days = (now - m.at) / dayMs;
      const i = days >= 90 ? 3 : days >= 60 ? 2 : days >= 30 ? 1 : 0;
      buckets[i] = (buckets[i] ?? 0) + qty;
      balances.set(key, balance - qty);
      remaining -= qty;
    }
    return { p, buckets, unknown: remaining };
  });
}
