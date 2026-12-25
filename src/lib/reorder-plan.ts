import { DEFAULT_MIN_STOCK, type ErpState } from "./erp";

// Index once for both the Dashboard warning and the Inventory report.
export function reorderPlan(s: ErpState, days = 14, now = Date.now()) {
  const sold = new Map<string, number>(), incoming = new Map<string, number>();
  for (const sale of s.sales) {
    if (sale.at < now - 30 * 86400000 || sale.at > now) continue;
    for (const l of sale.items) sold.set(l.productId, (sold.get(l.productId) ?? 0) + l.qty - l.returned);
  }
  for (const order of s.purchaseOrders) {
    if (!["Sent", "Partially Received"].includes(order.status)) continue;
    for (const l of order.lines) incoming.set(l.productId, (incoming.get(l.productId) ?? 0) + l.qty - l.received);
  }
  return s.products.filter(p => !p.archived).map(p => {
    const due = incoming.get(p.id) ?? 0;
    const target = Math.max(p.minStock ?? DEFAULT_MIN_STOCK, (sold.get(p.id) ?? 0) * days / 30);
    return [p, due, Math.ceil(target - p.qty - due), (sold.get(p.id) ?? 0) / 30] as const;
  }).filter(row => row[2] > 0);
}
