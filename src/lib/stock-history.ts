import { MAIN_LOCATION, type ErpState, type Movement, type Purchase, type PurchaseReturn, type Sale, type SaleReturn, type StockAdjustment, type StockOutRecord, type StockReceipt } from "./erp";

export type StockDocument =
  | { kind: "Sale"; record: Sale }
  | { kind: "Purchase"; record: Purchase }
  | { kind: "Sale Return"; record: SaleReturn }
  | { kind: "Supplier Returns"; record: PurchaseReturn };

// Match only documents in the visible snapshot. A stock-in reason alone isn't a receipt.
export function stockDocuments(s: ErpState) {
  const index = new Map<string, StockDocument | null>();
  const key = (location: string | undefined, ref: string, product: string) =>
    JSON.stringify([location ?? MAIN_LOCATION, ref, product]);
  function add(doc: StockDocument) {
    const { locationId, ref, items } = doc.record;
    for (const item of items) {
      const id = key(locationId, ref, item.productId);
      // Imported or conflicting references must never open a different record.
      if (!index.has(id)) index.set(id, doc);
      else if (index.get(id) !== doc) index.set(id, null);
    }
  }
  s.sales.forEach(record => add({ kind: "Sale", record }));
  s.purchases.forEach(record => add({ kind: "Purchase", record }));
  s.returns.forEach(record => add({ kind: "Sale Return", record }));
  s.purchaseReturns.forEach(record => add({ kind: "Supplier Returns", record }));
  return (move: Movement) => {
    if (!move.source) return;
    const doc = index.get(key(move.locationId, move.source, move.productId));
    if ((move.type === "SALE" && doc?.kind === "Sale") ||
        (move.type === "PURCHASE" && doc?.kind === "Purchase") ||
        (move.type === "RETURN" && doc?.kind === "Sale Return") ||
        (move.type === "STOCK OUT" && doc?.kind === "Supplier Returns")) return doc;
    return undefined;
  };
}

// Inventory 2.4: the movement-type chips. Stock In / Stock Out are the stock documents and manual moves; sales, purchases, returns,
// adjustments and transfers each have their own chip. A supplier return leaves as STOCK OUT but is listed under Returns.
export const stockFilters = ["All Movements", "Stock In", "Stock Out", "Sales", "Purchases", "Returns", "Adjustments", "Transfers"] as const;
export type StockFilter = typeof stockFilters[number];

export function matchesMovement(filter: StockFilter, m: Movement, doc?: StockDocument) {
  switch (filter) {
    case "All Movements": return true;
    case "Stock In": return m.type === "STOCK IN" || m.type === "OPENING";
    case "Stock Out": return m.type === "STOCK OUT" && doc?.kind !== "Supplier Returns";
    case "Purchases": return m.type === "PURCHASE";
    case "Sales": return m.type === "SALE";
    case "Returns": return m.type === "RETURN" || doc?.kind === "Supplier Returns";
    case "Adjustments": return m.type === "ADJUSTMENT";
    case "Transfers": return m.type.startsWith("TRANSFER");
  }
}

/** A movement's reference, read from its permanent id, so it is the same on every device and never changes. */
export const movementRef = (m: Pick<Movement, "id">) => "MOV-" + m.id.replace(/[^a-z0-9]/gi, "").slice(0, 6).toUpperCase();

/** The stock document (Stock In receipt, Stock Out record or Stock Adjustment) whose reference a movement carries, in the visible snapshot. */
export type StockPaper =
  | { kind: "Stock In"; record: StockReceipt }
  | { kind: "Stock Out"; record: StockOutRecord }
  | { kind: "Stock Adjustment"; record: StockAdjustment };
export function stockPapers(s: ErpState) {
  const index = new Map<string, StockPaper>();
  (s.stockReceipts ?? []).forEach((record) => index.set(record.ref, { kind: "Stock In", record }));
  (s.stockOuts ?? []).forEach((record) => index.set(record.ref, { kind: "Stock Out", record }));
  (s.stockAdjustments ?? []).forEach((record) => index.set(record.ref, { kind: "Stock Adjustment", record }));
  return (m: Movement) => {
    const paper = m.source ? index.get(m.source) : undefined;
    return paper && paper.record.lines.some((l) => l.productId === m.productId) ? paper : undefined;
  };
}
