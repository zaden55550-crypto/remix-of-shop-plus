// Stock In receipts and Stock Out records (Inventory › Products & Stock, 2.2 and 2.3).
// Both are documents in the ERP state, changed only through commit, so every step is atomic, audited and synced like any record.
// They move stock in exactly one place each: confirmReceipt (in) and approveStockOut (out). Pending, draft and rejected documents
// change nothing, and each confirm or approve checks the status inside the same save, so a document can never move stock twice.
// Cancelling a received receipt or an approved stock-out puts the stock back through an audited movement tagged with the
// document's reference; accounting.ts reads those so the journal reverses too.
import { conversionFactor } from "@/lib/catalog";
import {
  cleanLot, commit, ErpError, heldAt, isAdmin, isStorageLocation, isWholeUnit, MAIN_LOCATION, roundQty, runErpTransaction, serialKey, shopStock, uid,
  type AdjustMethod, type AdjustmentLine, type DocEvent, type DocFile, type ErpState, type Product, type ReceiptCondition, type ReceiptLine, type StockAdjustment, type StockOutLine, type StockOutRecord, type StockReceipt,
} from "@/lib/erp";
import { receiveOrder } from "@/lib/purchasing";
import { tillLimited } from "@/lib/till-cashier";

const r2 = (n: number) => Math.round(n * 100) / 100;
const today = () => new Date().toISOString().slice(0, 10);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const RECEIPT_CONDITIONS: readonly ReceiptCondition[] = ["Good", "Damaged", "Expired", "Rejected"];
/** The built-in reasons. Businesses add their own in Inventory › Configuration › Stock Setup (settings `stockOutReasons`). */
export const STOCK_OUT_REASONS: readonly string[] = ["Damaged Goods", "Expired Goods", "Lost / Missing", "Theft", "Breakage", "Leakage", "Spoilage", "Internal Use", "Donation / Giveaway", "Staff Issue", "Transfer to Another Branch", "Other"];
export function stockOutReasons(extra: readonly string[] | undefined): string[] {
  const seen = new Set<string>(), out: string[] = [];
  for (const r of [...STOCK_OUT_REASONS.filter((x) => x !== "Other"), ...(extra ?? []), "Other"]) {
    const name = r.trim(), key = name.toLowerCase();
    if (name && !seen.has(key)) { seen.add(key); out.push(name); }
  }
  return out;
}

/** Who may confirm, approve, reject and cancel: the owner or an admin on this device, never a cashier switched in at a shared till.
 *  An employee's own device can't record stock documents at all (commit refuses there). */
export const canApproveStock = () => isAdmin() && !tillLimited();
function requireApprover(what: string) { if (!canApproveStock()) throw new ErpError(`Only the owner or an admin can ${what}`); }

const event = (user: string, action: string, note?: string): DocEvent => ({ at: Date.now(), user, action, ...(note?.trim() ? { note: note.trim().slice(0, 300) } : {}) });
const text = (v: string | undefined, max = 200) => v?.trim().slice(0, max) || undefined;
function checkFiles(files: DocFile[] | undefined): DocFile[] {
  const list = (files ?? []).filter((f) => f && typeof f.id === "string" && typeof f.name === "string");
  if (list.length > 20) throw new ErpError("Attach up to 20 files");
  return list.map((f) => ({ id: f.id, name: f.name.slice(0, 120), size: Math.max(0, Number(f.size) || 0), mime: String(f.mime || "").slice(0, 80), ...(f.kind ? { kind: f.kind } : {}) }));
}
const productOf = (s: ErpState, id: string) => { const p = s.products.find((x) => x.id === id); if (!p) throw new ErpError("Product not found"); return p; };
/** How many stock units one of `unit` is; the product's own unit (or none given) is 1. */
function factorFor(s: ErpState, p: Product, unit: string | undefined) {
  if (!unit || unit === (p.unit || "")) return 1;
  const f = conversionFactor(s, unit, p.unit);
  if (f === null) throw new ErpError(`${unit} can't be converted to ${p.unit || "pcs"} for ${p.name}`);
  return f;
}
function storage(s: ErpState, id: string | undefined) {
  if (!id) return undefined;
  const l = s.locations.find((x) => x.id === id);
  if (!l || !isStorageLocation(l) || l.active === false) throw new ErpError("Choose a store or warehouse");
  return l.id;
}
/** Stock available where a stock-out takes it from: a store's or warehouse's own count, or the shop's. */
export function availableAt(s: ErpState, p: Pick<Product, "id" | "qty">, shop: string, from?: string) {
  return from ? heldAt(s, p.id, from) : shopStock(s, p, shop);
}

// ---------- Stock In ----------
export type ReceiptLineInput = { productId: string; ordered?: number | undefined; qty: number; unit?: string | undefined; cost: number; condition?: ReceiptCondition | undefined; batch?: string | undefined; expiry?: string | undefined; serials?: string[] | undefined };
export type ReceiptInput = { supplierId?: string | undefined; purchaseRef?: string | undefined; orderId?: string | undefined; receivedOn?: string | undefined; into?: string | undefined;
  lines: ReceiptLineInput[]; invoiceNo?: string | undefined; notes?: string | undefined; files?: DocFile[] | undefined; updateCost?: boolean | undefined };

function receiptLines(s: ErpState, input: ReceiptInput): ReceiptLine[] {
  if (!input.lines.length) throw new ErpError("Add at least one product");
  const order = input.orderId ? s.purchaseOrders.find((o) => o.id === input.orderId) : undefined;
  return input.lines.map((l) => {
    const p = productOf(s, l.productId);
    if (p.archived) throw new ErpError(`${p.name} is archived. Restore it before receiving stock`);
    if (!(Number.isFinite(l.qty) && l.qty > 0)) throw new ErpError(`Enter the quantity received for ${p.name}`);
    if (!(Number.isFinite(l.cost) && l.cost >= 0)) throw new ErpError(`Enter a valid cost for ${p.name}`);
    if (l.ordered !== undefined && !(Number.isFinite(l.ordered) && l.ordered >= 0)) throw new ErpError(`Enter a valid ordered quantity for ${p.name}`);
    const condition = l.condition ?? "Good";
    if (!RECEIPT_CONDITIONS.includes(condition)) throw new ErpError("Choose the product's condition");
    const unit = l.unit && l.unit !== (p.unit || "") ? l.unit : undefined;
    const factor = factorFor(s, p, unit);
    if (order && unit) throw new ErpError(`Receive ${p.name} in ${p.unit || "pcs"}, the unit it was ordered in`);
    if (isWholeUnit(p.unit, s.units) && !Number.isInteger(roundQty(l.qty * factor))) throw new ErpError(`${p.name} is counted in whole ${p.unit || "pcs"} only`);
    const ordLine = order?.lines.find((x) => x.productId === p.id);
    if (order && !ordLine) throw new ErpError(`${p.name} is not on order ${order.ref}`);
    const serials = [...new Set((l.serials ?? []).map(serialKey).filter(Boolean))];
    if (serials.some((x) => x.length > 64)) throw new ErpError("A serial / IMEI is too long (64 characters at most)");
    if (serials.length > roundQty(l.qty * factor)) throw new ErpError(`More serial numbers than units for ${p.name}`);
    return {
      productId: p.id, name: p.name, ...(p.sku ? { sku: p.sku } : p.barcode ? { sku: p.barcode } : {}),
      ...(ordLine ? { ordered: roundQty(ordLine.qty - ordLine.received) } : l.ordered !== undefined ? { ordered: roundQty(l.ordered) } : {}),
      qty: roundQty(l.qty), ...(unit ? { unit } : {}), cost: ordLine ? ordLine.cost : r2(l.cost), condition,
      ...cleanLot({ batch: l.batch, expiry: l.expiry }), ...(serials.length ? { serials } : {}),
    };
  });
}
const totals = (lines: { qty: number; cost: number }[]) => ({ totalQty: roundQty(lines.reduce((a, l) => a + l.qty, 0)), total: r2(lines.reduce((a, l) => a + l.qty * l.cost, 0)) });

/** Saves a receipt as Pending: nothing in stock changes. With `id`, edits a pending receipt. */
export const saveReceipt = (input: ReceiptInput, id?: string) => commit((s, c) => {
  const old = id ? s.stockReceipts.find((r) => r.id === id) : undefined;
  if (id && !old) throw new ErpError("Receipt not found");
  if (old) { c.here(old); c.hereBiz(old); if (old.status !== "pending") throw new ErpError("Only a pending receipt can be edited"); }
  const supplier = input.supplierId ? s.suppliers.find((x) => x.id === input.supplierId) : undefined;
  if (input.supplierId && !supplier) throw new ErpError("Supplier not found");
  const order = input.orderId ? s.purchaseOrders.find((o) => o.id === input.orderId) : undefined;
  if (input.orderId) {
    if (!order) throw new ErpError("Purchase order not found");
    c.here(order);
    if (!["Draft", "Sent", "Partially Received"].includes(order.status)) throw new ErpError(`Order ${order.ref} can't receive goods`);
    if (supplier && supplier.id !== order.supplierId) throw new ErpError(`Order ${order.ref} is from another supplier`);
  }
  const receivedOn = input.receivedOn?.trim() || today();
  if (!DATE.test(receivedOn)) throw new ErpError("Enter a valid receiving date");
  const lines = receiptLines(s, input);
  const fields = {
    receivedOn, supplierId: order?.supplierId ?? supplier?.id, purchaseRef: text(input.purchaseRef, 60) ?? order?.ref, orderId: order?.id,
    into: storage(s, input.into), lines, ...totals(lines), invoiceNo: text(input.invoiceNo, 60), notes: text(input.notes, 1000),
    files: checkFiles(input.files), updateCost: input.updateCost !== false,
  };
  if (old) {
    Object.assign(old, fields);
    old.history.push(event(c.user, "Edited"));
    c.audit("STOCK RECEIPT EDITED", `${old.ref} • ${old.lines.length} products`);
    return old;
  }
  const r: StockReceipt = { id: uid(), ref: c.nextRef("GRN"), at: Date.now(), status: "pending", user: c.user, history: [event(c.user, "Created as pending")], ...fields };
  s.stockReceipts.unshift(r);
  c.audit("STOCK RECEIPT CREATED", `${r.ref}${supplier ? ` • ${supplier.name}` : ""} • ${r.lines.length} products`);
  return r;
});

/** The one moment a receipt changes stock. Good lines go in; Damaged, Expired and Rejected lines stay on the receipt only. */
export const confirmReceipt = (id: string) => runErpTransaction(() => {
  requireApprover("confirm a receipt");
  const r = commit((s, c) => {
    const r = s.stockReceipts.find((x) => x.id === id); if (!r) throw new ErpError("Receipt not found");
    c.here(r); c.hereBiz(r);
    if (r.status === "received") throw new ErpError(`${r.ref} was already received`); // stock is added once only
    if (r.status !== "pending") throw new ErpError("A cancelled receipt can't be confirmed");
    if (r.purchaseRef && !r.orderId && s.purchases.some((p) => !p.cancelled && p.ref.toLowerCase() === r.purchaseRef!.toLowerCase()))
      throw new ErpError(`Purchase ${r.purchaseRef} already added this stock in Purchases`);
    if (r.invoiceNo && r.supplierId && s.stockReceipts.some((x) => x.id !== r.id && x.status === "received" && x.supplierId === r.supplierId && x.invoiceNo?.toLowerCase() === r.invoiceNo!.toLowerCase()))
      throw new ErpError(`Supplier invoice ${r.invoiceNo} was already received on another receipt`);
    return structuredClone(r);
  });
  const good = r.lines.filter((l) => l.condition === "Good");
  let purchaseId: string | undefined;
  if (r.orderId && good.length) {
    // An order's goods become a purchase through the order's own receiving: stock, the order's progress and what is owed to the supplier
    // change together, once. Nothing is paid here; the supplier is paid later in Purchases.
    const qty = new Map<string, number>();
    good.forEach((l) => qty.set(l.productId, roundQty((qty.get(l.productId) ?? 0) + l.qty)));
    const order = commit((s) => structuredClone(s.purchaseOrders.find((o) => o.id === r.orderId)));
    if (!order) throw new ErpError("Purchase order not found");
    for (const [pid, q] of qty) {
      const line = order.lines.find((x) => x.productId === pid)!;
      if (q > roundQty(line.qty - line.received) + 1e-9) throw new ErpError(`Only ${roundQty(line.qty - line.received)} of ${line.name} is still to come on ${order.ref}`);
    }
    const total = r2(good.reduce((a, l) => a + l.qty * l.cost, 0));
    const purchase = receiveOrder(r.orderId, good.map((l) => ({ productId: l.productId, qty: l.qty, batch: l.batch, expiry: l.expiry })), { cash: 0, mpesa: 0, bank: 0, credit: total });
    purchaseId = purchase.id;
  }
  return commit((s, c) => {
    const doc = s.stockReceipts.find((x) => x.id === id)!;
    const sup = doc.supplierId ? s.suppliers.find((x) => x.id === doc.supplierId) : undefined;
    for (const l of doc.lines) {
      if (l.condition !== "Good") continue;
      const p = productOf(s, l.productId), factor = factorFor(s, p, l.unit), units = roundQty(l.qty * factor);
      if (!doc.orderId) {
        c.move(p.id, "STOCK IN", units, `Received ${doc.ref}${sup ? ` • ${sup.name}` : ""}`, doc.ref, doc.into, { batch: l.batch, expiry: l.expiry });
        const unitCost = Math.round((l.cost / factor) * 1e6) / 1e6;
        if (doc.updateCost !== false && unitCost !== p.buy) { c.audit("COST UPDATED", `${p.name} • ${p.buy} → ${unitCost}`); p.buy = unitCost; }
      }
      if (p.serialTracked) {
        const codes = l.serials ?? [];
        if (codes.length !== units) throw new ErpError(`Enter ${units} serial / IMEI numbers for ${p.name} (${codes.length} entered)`);
        const taken = new Set(s.products.flatMap((x) => (x.serials ?? []).map((u) => serialKey(u.code))));
        const dup = codes.find((x) => taken.has(x));
        if (dup) throw new ErpError(`Serial ${dup} is already recorded`);
        p.serials = [...(p.serials ?? []), ...codes.map((code) => ({ code, addedAt: Date.now() }))];
      }
    }
    doc.status = "received"; doc.confirmedBy = c.user; doc.confirmedAt = Date.now();
    if (purchaseId) doc.purchaseId = purchaseId;
    const left = doc.lines.filter((l) => l.condition !== "Good").length;
    doc.history.push(event(c.user, "Confirmed — stock added", left ? `${left} line(s) not added: not in good condition` : undefined));
    c.audit("STOCK RECEIVED", `${doc.ref}${sup ? ` • ${sup.name}` : ""} • ${doc.lines.filter((l) => l.condition === "Good").length} products • ${doc.total}`);
    return doc;
  });
});

/** Pending: just cancelled. Received: the stock it added comes back out (refused if it has since been sold). An order's receipt became a
 *  purchase, so it is undone in Purchases instead, where the money is. */
export const cancelReceipt = (id: string, reason: string) => commit((s, c) => {
  const r = s.stockReceipts.find((x) => x.id === id); if (!r) throw new ErpError("Receipt not found");
  c.here(r); c.hereBiz(r);
  if (!reason.trim()) throw new ErpError("A reason is required");
  if (r.status === "cancelled") throw new ErpError(`${r.ref} is already cancelled`);
  if (r.status === "received") {
    requireApprover("cancel a confirmed receipt");
    if (r.purchaseId) throw new ErpError("This receipt became a purchase. Cancel or return it in Purchases");
    for (const l of r.lines) {
      if (l.condition !== "Good") continue;
      const p = productOf(s, l.productId), units = roundQty(l.qty * factorFor(s, p, l.unit));
      if (p.serialTracked && l.serials?.length) {
        const keys = new Set(l.serials);
        const sold = (p.serials ?? []).find((u) => keys.has(serialKey(u.code)) && u.sold);
        if (sold) throw new ErpError(`${sold.code} has already left stock (${sold.sold!.ref})`);
        p.serials = (p.serials ?? []).filter((u) => !keys.has(serialKey(u.code)));
      }
      c.move(p.id, "STOCK OUT", -units, `Receipt cancelled ${r.ref}`, r.ref, r.into, { batch: l.batch, expiry: l.expiry });
    }
  }
  r.status = "cancelled"; r.cancelled = { at: Date.now(), user: c.user, reason: reason.trim().slice(0, 300) };
  r.history.push(event(c.user, "Cancelled", reason));
  c.audit("STOCK RECEIPT CANCELLED", `${r.ref} • ${reason.trim()}`);
  return r;
});
/** Invoice number, notes and attachments may be corrected later: on a pending receipt by anyone recording it, on a received one by an admin. */
export const updateReceiptDetails = (id: string, patch: { invoiceNo?: string | undefined; notes?: string | undefined; files?: DocFile[] | undefined }) => commit((s, c) => {
  const r = s.stockReceipts.find((x) => x.id === id); if (!r) throw new ErpError("Receipt not found");
  c.here(r); c.hereBiz(r);
  if (r.status === "cancelled") throw new ErpError("A cancelled receipt can't be changed");
  if (r.status === "received") requireApprover("change a confirmed receipt");
  if ("invoiceNo" in patch) r.invoiceNo = text(patch.invoiceNo, 60);
  if ("notes" in patch) r.notes = text(patch.notes, 1000);
  if ("files" in patch) r.files = checkFiles(patch.files);
  r.history.push(event(c.user, "Details updated"));
  c.audit("STOCK RECEIPT EDITED", `${r.ref} • details`);
  return r;
});

// ---------- Stock Out ----------
export type StockOutLineInput = { productId: string; qty: number; unit?: string | undefined; batch?: string | undefined; expiry?: string | undefined; serials?: string[] | undefined };
export type StockOutInput = { date?: string | undefined; reason: string; from?: string | undefined; destination?: string | undefined; recipient?: string | undefined;
  details?: string | undefined; reference?: string | undefined; notes?: string | undefined; lines: StockOutLineInput[]; files?: DocFile[] | undefined };

function stockOutLines(s: ErpState, shop: string, input: StockOutInput, from: string | undefined): StockOutLine[] {
  if (!input.lines.length) throw new ErpError("Add at least one product");
  const asked = new Map<string, number>();
  return input.lines.map((l) => {
    const p = productOf(s, l.productId);
    if (!(Number.isFinite(l.qty) && l.qty > 0)) throw new ErpError(`Enter the quantity to remove for ${p.name}`);
    const unit = l.unit && l.unit !== (p.unit || "") ? l.unit : undefined;
    const factor = factorFor(s, p, unit), units = roundQty(l.qty * factor);
    if (isWholeUnit(p.unit, s.units) && !Number.isInteger(units)) throw new ErpError(`${p.name} is counted in whole ${p.unit || "pcs"} only`);
    asked.set(p.id, roundQty((asked.get(p.id) ?? 0) + units));
    const have = availableAt(s, p, shop, from);
    if (asked.get(p.id)! > have + 1e-9) throw new ErpError(`Not enough stock for ${p.name} (available ${have})`);
    const serials = [...new Set((l.serials ?? []).map(serialKey).filter(Boolean))];
    if (p.serialTracked) {
      const inStock = new Set((p.serials ?? []).filter((u) => !u.sold).map((u) => serialKey(u.code)));
      const missing = serials.find((x) => !inStock.has(x));
      if (missing) throw new ErpError(`${missing} is not in stock for ${p.name}`);
      if (serials.length > units) throw new ErpError(`More serial numbers than units for ${p.name}`);
    }
    return { productId: p.id, name: p.name, ...(p.sku ? { sku: p.sku } : p.barcode ? { sku: p.barcode } : {}), qty: roundQty(l.qty), ...(unit ? { unit } : {}),
      cost: r2(p.buy * factor), ...cleanLot({ batch: l.batch, expiry: l.expiry }), ...(serials.length ? { serials } : {}) };
  });
}

/** Saves a stock-out as a draft, or submits it for approval (`submit`). Neither changes stock. With `id`, edits a draft or pending one. */
export const saveStockOut = (input: StockOutInput, opts: { id?: string | undefined; submit?: boolean | undefined } = {}) => commit((s, c) => {
  const old = opts.id ? s.stockOuts.find((r) => r.id === opts.id) : undefined;
  if (opts.id && !old) throw new ErpError("Stock-out not found");
  if (old) { c.here(old); c.hereBiz(old); if (old.status !== "draft" && old.status !== "pending") throw new ErpError("Only a draft or pending stock-out can be edited"); }
  const reason = input.reason.trim();
  if (!reason) throw new ErpError("Choose a reason");
  const date = input.date?.trim() || today();
  if (!DATE.test(date)) throw new ErpError("Enter a valid date");
  const from = storage(s, input.from);
  const lines = stockOutLines(s, c.shop, input, from);
  const fields = { date, reason: reason.slice(0, 80), from, destination: text(input.destination, 120), recipient: text(input.recipient, 120), details: text(input.details, 1000),
    reference: text(input.reference, 60), notes: text(input.notes, 1000), lines, ...totals(lines), files: checkFiles(input.files) };
  const submitted = opts.submit ? { status: "pending" as const, submittedAt: Date.now() } : {};
  if (old) {
    const was = old.status;
    Object.assign(old, fields, submitted);
    old.history.push(event(c.user, opts.submit && was === "draft" ? "Submitted for approval" : "Edited"));
    c.audit("STOCK OUT EDITED", `${old.ref} • ${old.reason}`);
    return old;
  }
  const r: StockOutRecord = { id: uid(), ref: c.nextRef("OUT"), at: Date.now(), status: "draft", user: c.user, history: [event(c.user, opts.submit ? "Created and submitted for approval" : "Created as draft")], ...fields, ...submitted };
  s.stockOuts.unshift(r);
  c.audit("STOCK OUT REQUESTED", `${r.ref} • ${r.reason} • ${r.lines.length} products${opts.submit ? "" : " (draft)"}`);
  return r;
});

/** The one moment a stock-out changes stock. Checked again here, so stock sold since the request can't go below zero. */
export const approveStockOut = (id: string, note?: string) => commit((s, c) => {
  requireApprover("approve a stock-out");
  const r = s.stockOuts.find((x) => x.id === id); if (!r) throw new ErpError("Stock-out not found");
  c.here(r); c.hereBiz(r);
  if (r.status === "approved") throw new ErpError(`${r.ref} was already approved`); // stock leaves once only
  if (r.status !== "pending" && r.status !== "draft") throw new ErpError(`A ${r.status} stock-out can't be approved`);
  for (const l of r.lines) {
    const p = productOf(s, l.productId), units = roundQty(l.qty * factorFor(s, p, l.unit));
    c.move(p.id, "STOCK OUT", -units, `${r.reason} • ${r.ref}`, r.ref, r.from, { batch: l.batch, expiry: l.expiry });
    if (p.serialTracked && l.serials?.length) {
      const keys = new Set(l.serials);
      for (const u of p.serials ?? []) {
        if (!keys.has(serialKey(u.code))) continue;
        if (u.sold) throw new ErpError(`${u.code} has already left stock (${u.sold.ref})`);
        u.sold = { saleId: r.id, ref: r.ref, at: Date.now() };
      }
    }
  }
  if (!r.submittedAt) r.submittedAt = Date.now();
  r.status = "approved"; r.decidedBy = c.user; r.decidedAt = Date.now();
  r.history.push(event(c.user, "Approved — stock removed", note));
  c.audit("STOCK OUT", `${r.ref} • ${r.reason} • ${r.lines.map((l) => `${l.name} -${l.qty}`).join(", ")}`);
  return r;
});

export const rejectStockOut = (id: string, reason: string) => commit((s, c) => {
  requireApprover("reject a stock-out");
  const r = s.stockOuts.find((x) => x.id === id); if (!r) throw new ErpError("Stock-out not found");
  c.here(r); c.hereBiz(r);
  if (!reason.trim()) throw new ErpError("A reason is required");
  if (r.status !== "pending") throw new ErpError("Only a pending stock-out can be rejected");
  r.status = "rejected"; r.decidedBy = c.user; r.decidedAt = Date.now(); r.rejectReason = reason.trim().slice(0, 300);
  r.history.push(event(c.user, "Rejected", reason));
  c.audit("STOCK OUT REJECTED", `${r.ref} • ${reason.trim()}`);
  return r;
});

/** A draft or pending stock-out is just withdrawn. An approved one is reversed: its stock goes back with a movement tagged with its reference. */
export const cancelStockOut = (id: string, reason: string) => commit((s, c) => {
  const r = s.stockOuts.find((x) => x.id === id); if (!r) throw new ErpError("Stock-out not found");
  c.here(r); c.hereBiz(r);
  if (!reason.trim()) throw new ErpError("A reason is required");
  if (r.status === "cancelled" || r.status === "rejected") throw new ErpError(`A ${r.status} stock-out can't be cancelled`);
  if (r.status === "approved") {
    requireApprover("reverse an approved stock-out");
    for (const l of r.lines) {
      const p = productOf(s, l.productId), units = roundQty(l.qty * factorFor(s, p, l.unit));
      c.move(p.id, "STOCK IN", units, `Stock out reversed ${r.ref}`, r.ref, r.from, { batch: l.batch, expiry: l.expiry });
      for (const u of p.serials ?? []) if (u.sold?.saleId === r.id) u.sold = undefined;
    }
  }
  const reversed = r.status === "approved";
  r.status = "cancelled"; r.cancelled = { at: Date.now(), user: c.user, reason: reason.trim().slice(0, 300) };
  r.history.push(event(c.user, reversed ? "Cancelled — stock returned" : "Cancelled", reason));
  c.audit("STOCK OUT CANCELLED", `${r.ref} • ${reason.trim()}${reversed ? " • stock returned" : ""}`);
  return r;
});

// ---------- Stock Adjustment (2.5) ----------
// Corrections to what the system holds. The document is the request; only approveAdjustment moves stock, once, as ADJUSTMENT movements
// tagged with its reference, so Stock History shows it like every other movement. A count records the difference found when counted
// (counted − system then): approval applies that difference, so sales made between the count and the approval still count.
export const ADJUSTMENT_REASONS: readonly string[] = ["Physical Stock Count", "Stock Discrepancy", "Damaged Goods", "Expired Goods", "Lost / Missing", "Counting Correction", "Opening Balance Correction", "Other"];
export const ADJUST_METHODS: readonly AdjustMethod[] = ["increase", "decrease", "count"];
export type AdjustLineInput = { productId: string; method: AdjustMethod; qty?: number | undefined; counted?: number | undefined; reason?: string | undefined };
export type AdjustInput = { date?: string | undefined; from?: string | undefined; reason: string; explanation: string; reference?: string | undefined; notes?: string | undefined;
  lines: AdjustLineInput[]; files?: DocFile[] | undefined };

/** The change a line asks for, from what was typed and the stock it was checked against. NaN when what was typed isn't a number. */
export function adjustDelta(method: AdjustMethod, system: number, qty: number | undefined, counted: number | undefined) {
  if (method === "count") return roundQty((counted ?? Number.NaN) - system);
  return roundQty(method === "decrease" ? -(qty ?? Number.NaN) : (qty ?? Number.NaN));
}

function adjustmentLines(s: ErpState, shop: string, input: AdjustInput, from: string | undefined): AdjustmentLine[] {
  if (!input.lines.length) throw new ErpError("Add at least one product");
  const seen = new Set<string>();
  return input.lines.map((l) => {
    const p = productOf(s, l.productId);
    if (p.archived) throw new ErpError(`${p.name} is archived. Restore it before adjusting its stock`);
    if (seen.has(p.id)) throw new ErpError(`${p.name} is on this adjustment twice. Use one line per product`);
    seen.add(p.id);
    if (!ADJUST_METHODS.includes(l.method)) throw new ErpError(`Choose how to adjust ${p.name}`);
    const system = availableAt(s, p, shop, from);
    if (l.method === "count") {
      if (!(Number.isFinite(l.counted) && l.counted! >= 0)) throw new ErpError(`Enter the quantity counted for ${p.name}`);
    } else if (!(Number.isFinite(l.qty) && l.qty! > 0)) throw new ErpError(`Enter the quantity to ${l.method === "increase" ? "add" : "remove"} for ${p.name}`);
    const delta = adjustDelta(l.method, system, l.qty, l.counted);
    if (delta === 0) throw new ErpError(`The count for ${p.name} matches the system. Remove the line`);
    if (isWholeUnit(p.unit, s.units) && !Number.isInteger(roundQty(Math.abs(delta)))) throw new ErpError(`${p.name} is counted in whole ${p.unit || "pcs"} only`);
    if (system + delta < -1e-9) throw new ErpError(`Not enough stock for ${p.name} (available ${system})`);
    const reason = (l.reason?.trim() || input.reason.trim()).slice(0, 80);
    return { productId: p.id, name: p.name, ...(p.sku ? { sku: p.sku } : p.barcode ? { sku: p.barcode } : {}), ...(p.unit ? { unit: p.unit } : {}), method: l.method,
      ...(l.method === "count" ? { counted: roundQty(l.counted!) } : {}), system, delta, reason, cost: r2(p.buy) };
  });
}

/** Saves an adjustment as a draft, or submits it for approval (`submit`). Neither changes stock. With `id`, edits a draft or pending one. */
export const saveAdjustment = (input: AdjustInput, opts: { id?: string | undefined; submit?: boolean | undefined } = {}) => commit((s, c) => {
  const list = (s.stockAdjustments ??= []);
  const old = opts.id ? list.find((r) => r.id === opts.id) : undefined;
  if (opts.id && !old) throw new ErpError("Adjustment not found");
  if (old) { c.here(old); c.hereBiz(old); if (old.status !== "draft" && old.status !== "pending") throw new ErpError("Only a draft or pending adjustment can be edited"); }
  const reason = input.reason.trim();
  if (!reason) throw new ErpError("Choose a reason");
  const explanation = input.explanation.trim();
  if (!explanation) throw new ErpError("Explain why the stock is being adjusted");
  const date = input.date?.trim() || today();
  if (!DATE.test(date)) throw new ErpError("Enter a valid date");
  const from = storage(s, input.from);
  const lines = adjustmentLines(s, c.shop, input, from);
  const fields = { date, reason: reason.slice(0, 80), from, explanation: explanation.slice(0, 1000), reference: text(input.reference, 60), notes: text(input.notes, 1000),
    lines, files: checkFiles(input.files) };
  const submitted = opts.submit ? { status: "pending" as const, submittedAt: Date.now() } : {};
  if (old) {
    const was = old.status;
    Object.assign(old, fields, submitted);
    old.history.push(event(c.user, opts.submit && was === "draft" ? "Submitted for approval" : "Edited"));
    c.audit("STOCK ADJUSTMENT EDITED", `${old.ref} • ${old.reason}`);
    return old;
  }
  const r: StockAdjustment = { id: uid(), ref: c.nextRef("ADJ"), at: Date.now(), status: "draft", user: c.user,
    history: [event(c.user, opts.submit ? "Created and submitted for approval" : "Created as draft")], ...fields, ...submitted };
  list.unshift(r);
  c.audit("STOCK ADJUSTMENT REQUESTED", `${r.ref} • ${r.reason} • ${r.lines.length} products${opts.submit ? "" : " (draft)"}`);
  return r;
});

/** The one moment an adjustment changes stock. The status is checked inside the same save, so it can never apply twice. */
export const approveAdjustment = (id: string, note?: string) => commit((s, c) => {
  requireApprover("approve a stock adjustment");
  const r = (s.stockAdjustments ?? []).find((x) => x.id === id); if (!r) throw new ErpError("Adjustment not found");
  c.here(r); c.hereBiz(r);
  if (r.status === "approved") throw new ErpError(`${r.ref} was already approved`);
  if (r.status !== "pending" && r.status !== "draft") throw new ErpError(`A ${r.status} adjustment can't be approved`);
  for (const l of r.lines) {
    const p = productOf(s, l.productId), before = availableAt(s, p, c.shop, r.from);
    if (before + l.delta < -1e-9) throw new ErpError(`Not enough stock for ${p.name} (available ${before}). Edit the adjustment first`);
    c.move(p.id, "ADJUSTMENT", l.delta, `${l.reason} • ${r.ref}`, r.ref, r.from);
    l.prev = before; l.next = roundQty(before + l.delta);
  }
  if (!r.submittedAt) r.submittedAt = Date.now();
  r.status = "approved"; r.decidedBy = c.user; r.decidedAt = Date.now();
  r.history.push(event(c.user, "Approved — stock adjusted", note));
  c.audit("STOCK ADJUSTMENT", `${r.ref} • ${r.reason} • ${r.lines.map((l) => `${l.name} ${l.delta > 0 ? "+" : ""}${l.delta} (${l.prev} → ${l.next})`).join(", ")}`);
  return r;
});

export const rejectAdjustment = (id: string, reason: string) => commit((s, c) => {
  requireApprover("reject a stock adjustment");
  const r = (s.stockAdjustments ?? []).find((x) => x.id === id); if (!r) throw new ErpError("Adjustment not found");
  c.here(r); c.hereBiz(r);
  if (!reason.trim()) throw new ErpError("A reason is required");
  if (r.status !== "pending") throw new ErpError("Only a pending adjustment can be rejected");
  r.status = "rejected"; r.decidedBy = c.user; r.decidedAt = Date.now(); r.rejectReason = reason.trim().slice(0, 300);
  r.history.push(event(c.user, "Rejected", reason));
  c.audit("STOCK ADJUSTMENT REJECTED", `${r.ref} • ${reason.trim()}`);
  return r;
});

/** A draft or pending adjustment is just withdrawn. An approved one is reversed by an approver: each line's opposite is recorded as a new
 *  ADJUSTMENT movement with the same reference, so the original movements stay in Stock History untouched. */
export const cancelAdjustment = (id: string, reason: string) => commit((s, c) => {
  const r = (s.stockAdjustments ?? []).find((x) => x.id === id); if (!r) throw new ErpError("Adjustment not found");
  c.here(r); c.hereBiz(r);
  if (!reason.trim()) throw new ErpError("A reason is required");
  if (r.status === "cancelled" || r.status === "rejected") throw new ErpError(`A ${r.status} adjustment can't be cancelled`);
  const reversed = r.status === "approved";
  if (reversed) {
    requireApprover("reverse an approved stock adjustment");
    for (const l of r.lines) {
      const p = productOf(s, l.productId), have = availableAt(s, p, c.shop, r.from);
      if (have - l.delta < -1e-9) throw new ErpError(`Not enough stock left to reverse ${p.name} (available ${have})`);
      c.move(p.id, "ADJUSTMENT", -l.delta, `Adjustment reversed ${r.ref}`, r.ref, r.from);
    }
  }
  r.status = "cancelled"; r.cancelled = { at: Date.now(), user: c.user, reason: reason.trim().slice(0, 300) };
  r.history.push(event(c.user, reversed ? "Cancelled — adjustment reversed" : "Cancelled", reason));
  c.audit("STOCK ADJUSTMENT CANCELLED", `${r.ref} • ${reason.trim()}${reversed ? " • stock reversed" : ""}`);
  return r;
});

// ---------- Reading ----------
export type ReceiptFilter = "all" | "received" | "pending" | "cancelled";
export function findReceipts(s: ErpState, q: { status?: ReceiptFilter; text?: string; from?: string; to?: string; supplierId?: string; into?: string }) {
  const t = q.text?.trim().toLowerCase();
  const supplierName = (id?: string) => (id ? s.suppliers.find((x) => x.id === id)?.name ?? "" : "");
  return (s.stockReceipts ?? []).filter((r) =>
    (!q.status || q.status === "all" || r.status === q.status) &&
    (!q.from || r.receivedOn >= q.from) && (!q.to || r.receivedOn <= q.to) &&
    (!q.supplierId || r.supplierId === q.supplierId) &&
    (!q.into || (q.into === MAIN_LOCATION ? !r.into : r.into === q.into)) &&
    (!t || [r.ref, r.purchaseRef, r.invoiceNo, supplierName(r.supplierId), ...r.lines.flatMap((l) => [l.name, l.sku])].some((v) => v?.toLowerCase().includes(t))));
}
export type StockOutFilter = "all" | "pending" | "approved" | "rejected";
export function findStockOuts(s: ErpState, q: { status?: StockOutFilter; text?: string }) {
  const t = q.text?.trim().toLowerCase();
  const codes = (pid: string) => { const p = s.products.find((x) => x.id === pid); return [p?.sku, p?.barcode]; };
  return (s.stockOuts ?? []).filter((r) =>
    (!q.status || q.status === "all" || r.status === q.status) &&
    (!t || [r.ref, r.reason, r.details, r.recipient, r.destination, r.reference, ...r.lines.flatMap((l) => [l.name, l.sku, ...codes(l.productId)])].some((v) => v?.toLowerCase().includes(t))));
}
export type AdjustmentFilter = "all" | "pending" | "approved" | "rejected";
export function findAdjustments(s: ErpState, q: { status?: AdjustmentFilter; text?: string; from?: string; to?: string; at?: string; direction?: "" | "increase" | "decrease"; categoryId?: string }) {
  const t = q.text?.trim().toLowerCase();
  const product = (pid: string) => s.products.find((x) => x.id === pid);
  return (s.stockAdjustments ?? []).filter((r) =>
    (!q.status || q.status === "all" || r.status === q.status) &&
    (!q.from || r.date >= q.from) && (!q.to || r.date <= q.to) &&
    (!q.at || (q.at === MAIN_LOCATION ? !r.from : r.from === q.at)) &&
    (!q.direction || r.lines.some((l) => (q.direction === "increase" ? l.delta > 0 : l.delta < 0))) &&
    (!q.categoryId || r.lines.some((l) => product(l.productId)?.categoryId === q.categoryId)) &&
    (!t || [r.ref, r.reason, r.explanation, r.reference, r.user, r.decidedBy, ...r.lines.flatMap((l) => [l.name, l.sku, l.reason, product(l.productId)?.barcode])].some((v) => v?.toLowerCase().includes(t))));
}
