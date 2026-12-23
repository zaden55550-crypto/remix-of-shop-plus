// Stock In receipts and Stock Out records (stock-docs.ts): stock moves only on confirm / approve, exactly once, and reversals
// put it back with the journal reversing too. Runs on jsdom's isolated localStorage.
import { beforeEach, describe, expect, it } from "vitest";
import * as erp from "@/lib/erp";
import { balances, journal } from "@/lib/accounting";
import { addSupplier } from "@/lib/finance";
import { saveOrder, sendOrder } from "@/lib/purchasing";
import { approveAdjustment, approveStockOut, cancelAdjustment, cancelReceipt, findAdjustments, rejectAdjustment, saveAdjustment, cancelStockOut, confirmReceipt, findReceipts, findStockOuts, rejectStockOut, saveReceipt, saveStockOut, stockOutReasons, updateReceiptDetails } from "@/lib/stock-docs";
import { diffRecords, heldOnDevice, noteServerCollections } from "@/lib/outbox";

beforeEach(() => localStorage.clear());
const add = (p: Partial<erp.NewProduct> = {}) => erp.addProduct({ name: "Soap", buy: 50, sell: 100, qty: 10, unit: "pcs", ...p });
const qty = (id: string) => erp.load().products.find((p) => p.id === id)!.qty;
const moves = (ref: string) => erp.load().movements.filter((m) => m.source === ref);

describe("Stock In receipts", () => {
  it("saving as pending changes no stock; confirming adds it once, records cost, user and time", () => {
    const soap = add(), sup = addSupplier("Bidco");
    const r = saveReceipt({ supplierId: sup.id, lines: [{ productId: soap.id, ordered: 6, qty: 5, cost: 55 }], invoiceNo: "INV-9" });
    expect(r).toMatchObject({ status: "pending", totalQty: 5, total: 275 });
    expect(r.ref).toMatch(/^GRN-/);
    expect(qty(soap.id)).toBe(10);
    expect(moves(r.ref)).toHaveLength(0);
    const done = confirmReceipt(r.id);
    expect(done).toMatchObject({ status: "received", confirmedBy: "Admin" });
    expect(done.confirmedAt).toBeGreaterThan(0);
    expect(qty(soap.id)).toBe(15);
    expect(moves(r.ref)).toEqual([expect.objectContaining({ type: "STOCK IN", qty: 5 })]);
    expect(erp.load().products.find((p) => p.id === soap.id)!.buy).toBe(55);
    expect(() => confirmReceipt(r.id)).toThrow(/already received/);
    expect(qty(soap.id)).toBe(15);
    expect(done.history.map((h) => h.action)).toEqual(["Created as pending", "Confirmed — stock added"]);
  });

  it("adds only good lines, keeps batch and expiry on the movement", () => {
    const soap = add();
    const r = saveReceipt({ lines: [
      { productId: soap.id, qty: 4, cost: 50, batch: "B1", expiry: "2027-06-30" },
      { productId: soap.id, qty: 2, cost: 50, condition: "Damaged" },
    ] });
    confirmReceipt(r.id);
    expect(qty(soap.id)).toBe(14);
    expect(moves(r.ref)).toEqual([expect.objectContaining({ qty: 4, batch: "B1", expiry: "2027-06-30" })]);
  });

  it("validates lines, edits only while pending, and refuses a purchase that already added the stock", () => {
    const soap = add({ unit: "pcs" });
    expect(() => saveReceipt({ lines: [] })).toThrow(/at least one product/);
    expect(() => saveReceipt({ lines: [{ productId: soap.id, qty: 0, cost: 1 }] })).toThrow(/quantity/);
    expect(() => saveReceipt({ lines: [{ productId: soap.id, qty: 1.5, cost: 1 }] })).toThrow(/whole/);
    const r = saveReceipt({ lines: [{ productId: soap.id, qty: 1, cost: 1 }] });
    const edited = saveReceipt({ lines: [{ productId: soap.id, qty: 3, cost: 1 }] }, r.id);
    expect(edited.totalQty).toBe(3);
    confirmReceipt(r.id);
    expect(() => saveReceipt({ lines: [{ productId: soap.id, qty: 9, cost: 1 }] }, r.id)).toThrow(/Only a pending/);
    // A received receipt's invoice number and notes can still be corrected by an admin.
    expect(updateReceiptDetails(r.id, { notes: "Checked" }).notes).toBe("Checked");
  });

  it("cancelling a received receipt takes the stock back out and the journal reverses", () => {
    const soap = add();
    const r = saveReceipt({ lines: [{ productId: soap.id, qty: 5, cost: 50 }] });
    confirmReceipt(r.id);
    const inv = () => balances(journal(erp.load())).inventory.net;
    const before = inv();
    expect(() => cancelReceipt(r.id, "")).toThrow(/reason/);
    cancelReceipt(r.id, "Wrong delivery");
    expect(qty(soap.id)).toBe(10);
    expect(inv()).toBe(before - 250);
    expect(balances(journal(erp.load())).stockAdj.net).toBe(0);
    expect(() => confirmReceipt(r.id)).toThrow(/cancelled/);
  });

  it("a receipt against a purchase order goes through the order: one purchase on supplier credit, order progress updated", () => {
    const soap = add(), sup = addSupplier("Bidco");
    const order = saveOrder({ supplierId: sup.id, at: Date.now(), lines: [{ productId: soap.id, qty: 10, cost: 40 }] });
    sendOrder(order.id);
    const r = saveReceipt({ orderId: order.id, lines: [{ productId: soap.id, qty: 6, cost: 999 }] });
    expect(r.lines[0]).toMatchObject({ cost: 40, ordered: 10 });
    expect(r.purchaseRef).toBe(order.ref);
    const done = confirmReceipt(r.id);
    const s = erp.load();
    expect(qty(soap.id)).toBe(16);
    expect(s.purchases).toHaveLength(1);
    expect(done.purchaseId).toBe(s.purchases[0]!.id);
    expect(s.purchaseOrders[0]).toMatchObject({ status: "Partially Received" });
    expect(s.suppliers[0]!.balance).toBe(240);
    expect(() => cancelReceipt(r.id, "x")).toThrow(/Purchases/);
    const over = saveReceipt({ orderId: order.id, lines: [{ productId: soap.id, qty: 5, cost: 40 }] });
    expect(() => confirmReceipt(over.id)).toThrow(/still to come/);
    expect(qty(soap.id)).toBe(16);
  });

  it("searches by receipt number, supplier, product and reference, and filters by status", () => {
    const soap = add(), sup = addSupplier("Bidco");
    const a = saveReceipt({ supplierId: sup.id, purchaseRef: "LPO-77", lines: [{ productId: soap.id, qty: 1, cost: 1 }] });
    saveReceipt({ lines: [{ productId: soap.id, qty: 1, cost: 1 }] });
    confirmReceipt(a.id);
    const s = erp.load();
    expect(findReceipts(s, { text: "bidco" })).toHaveLength(1);
    expect(findReceipts(s, { text: "lpo-77" })).toHaveLength(1);
    expect(findReceipts(s, { text: "soap" })).toHaveLength(2);
    expect(findReceipts(s, { status: "pending" })).toHaveLength(1);
    expect(findReceipts(s, { status: "received" })[0]!.id).toBe(a.id);
  });
});

describe("Stock Out records", () => {
  it("draft and pending change nothing; approval removes stock once with the cost value", () => {
    const soap = add();
    const draft = saveStockOut({ reason: "Damaged Goods", lines: [{ productId: soap.id, qty: 3 }] });
    expect(draft).toMatchObject({ status: "draft", totalQty: 3, total: 150 });
    expect(draft.ref).toMatch(/^OUT-/);
    const pending = saveStockOut({ reason: "Damaged Goods", lines: [{ productId: soap.id, qty: 3 }] }, { id: draft.id, submit: true });
    expect(pending.status).toBe("pending");
    expect(qty(soap.id)).toBe(10);
    const ok = approveStockOut(draft.id);
    expect(ok).toMatchObject({ status: "approved", decidedBy: "Admin" });
    expect(qty(soap.id)).toBe(7);
    expect(moves(draft.ref)).toEqual([expect.objectContaining({ type: "STOCK OUT", qty: -3 })]);
    expect(() => approveStockOut(draft.id)).toThrow(/already approved/);
    expect(qty(soap.id)).toBe(7);
  });

  it("validates against available stock when saving and again when approving", () => {
    const soap = add();
    expect(() => saveStockOut({ reason: "Lost / Missing", lines: [{ productId: soap.id, qty: 11 }] })).toThrow(/Not enough stock/);
    expect(() => saveStockOut({ reason: " ", lines: [{ productId: soap.id, qty: 1 }] })).toThrow(/reason/);
    const r = saveStockOut({ reason: "Lost / Missing", lines: [{ productId: soap.id, qty: 8 }] }, { submit: true });
    erp.stockOut(soap.id, 5, "Sold elsewhere");
    expect(() => approveStockOut(r.id)).toThrow(/Not enough stock/);
    expect(qty(soap.id)).toBe(5);
  });

  it("rejecting changes nothing; cancelling an approved one returns the stock and the journal reverses", () => {
    const soap = add();
    const a = saveStockOut({ reason: "Internal Use", lines: [{ productId: soap.id, qty: 2 }] }, { submit: true });
    expect(() => rejectStockOut(a.id, "")).toThrow(/reason/);
    rejectStockOut(a.id, "Not needed");
    expect(qty(soap.id)).toBe(10);
    expect(() => approveStockOut(a.id)).toThrow(/rejected/);
    const b = saveStockOut({ reason: "Internal Use", lines: [{ productId: soap.id, qty: 4 }] }, { submit: true });
    approveStockOut(b.id);
    expect(balances(journal(erp.load())).stockAdj.net).toBe(200);
    cancelStockOut(b.id, "Recorded by mistake");
    expect(qty(soap.id)).toBe(10);
    expect(balances(journal(erp.load())).stockAdj.net).toBe(0);
    expect(erp.load().stockOuts.find((x) => x.id === b.id)?.history.map((h) => h.action)).toContain("Cancelled — stock returned");
  });

  it("marks serial numbers out on approval and back in on reversal", () => {
    const phone = add({ name: "Phone", serialTracked: true, qty: 0 });
    const r = saveReceipt({ lines: [{ productId: phone.id, qty: 2, cost: 100, serials: ["IMEI1", "IMEI2"] }] });
    confirmReceipt(r.id);
    expect(erp.load().products.find((p) => p.id === phone.id)!.serials?.map((u) => u.code)).toEqual(["IMEI1", "IMEI2"]);
    const out = saveStockOut({ reason: "Damaged Goods", lines: [{ productId: phone.id, qty: 1, serials: ["imei1"] }] }, { submit: true });
    approveStockOut(out.id);
    expect(erp.load().products.find((p) => p.id === phone.id)!.serials?.find((u) => u.code === "IMEI1")?.sold?.ref).toBe(out.ref);
    cancelStockOut(out.id, "Found it");
    expect(erp.load().products.find((p) => p.id === phone.id)!.serials?.every((u) => !u.sold)).toBe(true);
  });

  it("searches by reference, product, code, reason and recipient; reasons include the business's own", () => {
    const soap = add({ sku: "SP-1" });
    saveStockOut({ reason: "Staff Issue", recipient: "Amina", lines: [{ productId: soap.id, qty: 1 }] }, { submit: true });
    const s = erp.load();
    for (const t of ["out-", "soap", "sp-1", "staff", "amina"]) expect(findStockOuts(s, { text: t })).toHaveLength(1);
    expect(findStockOuts(s, { status: "approved" })).toHaveLength(0);
    expect(stockOutReasons(["Shrinkage", "damaged goods"])).toEqual(["Damaged Goods", "Expired Goods", "Lost / Missing", "Theft", "Breakage", "Leakage", "Spoilage", "Internal Use", "Donation / Giveaway", "Staff Issue", "Transfer to Another Branch", "Shrinkage", "Other"]);
  });
});

describe("sync", () => {
  it("keeps receipts and stock-outs on the device until the server lists them; their movements sync as usual", () => {
    const soap = add();
    const before = erp.load();
    const r = saveReceipt({ lines: [{ productId: soap.id, qty: 1, cost: 1 }] });
    confirmReceipt(r.id);
    const changes = diffRecords(before, erp.load());
    expect(changes.some((c) => c.collection === "stockReceipts")).toBe(false);
    expect(changes.some((c) => c.collection === "movements")).toBe(true);
    noteServerCollections(["laybys", "quotations", "prescriptions"]);
    expect(heldOnDevice()).toEqual(["stockReceipts", "stockOuts", "stockAdjustments"]);
    noteServerCollections(["laybys", "quotations", "prescriptions", "stockReceipts", "stockOuts"]); // not all three: still held
    expect(heldOnDevice()).toEqual(["stockReceipts", "stockOuts", "stockAdjustments"]);
    noteServerCollections(["laybys", "quotations", "prescriptions", "stockReceipts", "stockOuts", "stockAdjustments"]);
    expect(heldOnDevice()).toEqual([]);
    expect(diffRecords(before, erp.load()).some((c) => c.collection === "stockReceipts")).toBe(true);
  });
});

describe("Stock Adjustment", () => {
  it("draft and pending change nothing; approval applies each line once with before and after recorded", () => {
    const soap = add(), oil = add({ name: "Oil", qty: 70 });
    const r = saveAdjustment({ reason: "Physical Stock Count", explanation: "Monthly count", lines: [
      { productId: oil.id, method: "count", counted: 65 },
      { productId: soap.id, method: "increase", qty: 3, reason: "Counting Correction" },
    ] });
    expect(r).toMatchObject({ status: "draft" });
    expect(r.ref).toMatch(/^ADJ-/);
    expect(r.lines.map((l) => [l.system, l.delta, l.reason])).toEqual([[70, -5, "Physical Stock Count"], [10, 3, "Counting Correction"]]);
    saveAdjustment({ reason: "Physical Stock Count", explanation: "Monthly count", lines: [{ productId: oil.id, method: "count", counted: 65 }, { productId: soap.id, method: "increase", qty: 3 }] }, { id: r.id, submit: true });
    expect(qty(oil.id)).toBe(70);
    expect(moves(r.ref)).toHaveLength(0);
    const done = approveAdjustment(r.id);
    expect(done).toMatchObject({ status: "approved", decidedBy: "Admin" });
    expect(done.lines.map((l) => [l.prev, l.next])).toEqual([[70, 65], [10, 13]]);
    expect(qty(oil.id)).toBe(65);
    expect(qty(soap.id)).toBe(13);
    expect(moves(r.ref).map((m) => [m.type, m.qty]).sort()).toEqual([["ADJUSTMENT", -5], ["ADJUSTMENT", 3]]);
    expect(() => approveAdjustment(r.id)).toThrow(/already approved/);
    expect(moves(r.ref)).toHaveLength(2);
  });

  it("refuses what would be wrong: no explanation, duplicates, below zero, a count that matches", () => {
    const soap = add();
    expect(() => saveAdjustment({ reason: "Damaged Goods", explanation: " ", lines: [{ productId: soap.id, method: "decrease", qty: 1 }] })).toThrow(/Explain/);
    expect(() => saveAdjustment({ reason: "Damaged Goods", explanation: "x", lines: [{ productId: soap.id, method: "decrease", qty: 1 }, { productId: soap.id, method: "decrease", qty: 1 }] })).toThrow(/twice/);
    expect(() => saveAdjustment({ reason: "Damaged Goods", explanation: "x", lines: [{ productId: soap.id, method: "decrease", qty: 11 }] })).toThrow(/Not enough stock/);
    expect(() => saveAdjustment({ reason: "Physical Stock Count", explanation: "x", lines: [{ productId: soap.id, method: "count", counted: 10 }] })).toThrow(/matches/);
    // Stock sold since the request can't push approval below zero.
    const r = saveAdjustment({ reason: "Lost / Missing", explanation: "x", lines: [{ productId: soap.id, method: "decrease", qty: 8 }] }, { submit: true });
    erp.stockOut(soap.id, 5, "Damaged");
    expect(() => approveAdjustment(r.id)).toThrow(/Not enough stock/);
    expect(qty(soap.id)).toBe(5);
  });

  it("reject changes nothing; reversing an approved one adds opposite movements and the journal nets to zero", () => {
    const soap = add();
    const a = saveAdjustment({ reason: "Damaged Goods", explanation: "x", lines: [{ productId: soap.id, method: "decrease", qty: 2 }] }, { submit: true });
    rejectAdjustment(a.id, "Not damaged");
    expect(qty(soap.id)).toBe(10);
    expect(() => approveAdjustment(a.id)).toThrow();
    const before = balances(journal(erp.load()));
    for (const delta of [{ method: "increase" as const, qty: 4 }, { method: "decrease" as const, qty: 3 }]) {
      const r = saveAdjustment({ reason: "Stock Discrepancy", explanation: "x", lines: [{ productId: soap.id, ...delta }] }, { submit: true });
      approveAdjustment(r.id);
      cancelAdjustment(r.id, "Mistake");
      const ms = moves(r.ref);
      expect(ms).toHaveLength(2);
      expect(ms[0]!.qty).toBe(-ms[1]!.qty);
      expect(erp.load().stockAdjustments.find((x) => x.id === r.id)?.status).toBe("cancelled");
    }
    expect(qty(soap.id)).toBe(10);
    const after = balances(journal(erp.load()));
    for (const k of ["inventory", "equity", "stockAdj"] as const) expect(after[k].net).toBeCloseTo(before[k].net, 6);
  });

  it("finds by status, text, direction and date", () => {
    const soap = add({ sku: "SP-1" }), oil = add({ name: "Oil" });
    const a = saveAdjustment({ reason: "Damaged Goods", explanation: "Wet carton", lines: [{ productId: soap.id, method: "decrease", qty: 1 }] }, { submit: true });
    const b = saveAdjustment({ reason: "Opening Balance Correction", explanation: "Start", lines: [{ productId: oil.id, method: "increase", qty: 2 }] }, { submit: true });
    approveAdjustment(b.id);
    const s = erp.load();
    expect(findAdjustments(s, { status: "pending" }).map((r) => r.id)).toEqual([a.id]);
    expect(findAdjustments(s, { text: "sp-1" }).map((r) => r.id)).toEqual([a.id]);
    expect(findAdjustments(s, { direction: "increase" }).map((r) => r.id)).toEqual([b.id]);
    expect(findAdjustments(s, { from: "2999-01-01" })).toHaveLength(0);
  });
});
