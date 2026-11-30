import { activeCounter, activeShop, atShop, counterOf, type ErpState } from "@/lib/erp";

/** A till is closed for today only when this shop and counter already have a cash-up dated today. */
export function tillClosedToday(s: Pick<ErpState, "cash" | "locations">, now = Date.now(), shop = activeShop(s)): boolean {
  const from = new Date(now);
  from.setHours(0, 0, 0, 0);
  const counter = activeCounter(s, shop);
  return s.cash.some((e) => e.type === "CASH UP" && e.at >= from.getTime() && atShop(e, shop) && counterOf(e) === counter);
}
