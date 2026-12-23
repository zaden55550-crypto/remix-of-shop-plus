import { canApproveStock } from "./stock-docs";
import * as e from "./erp";
import { returnPurchase } from "./finance";
import { listLocations } from "./locations";

type Count = Pick<e.ShipmentLine, "received" | "damaged" | "missing">;
export const remaining = (l: e.ShipmentLine) =>
  e.roundQty(l.qty - l.received - l.damaged - l.missing);
function ensure(ok: unknown, message: string): asserts ok {
  if (!ok) throw new e.ErpError(message);
}
function quantity(s: e.ErpState, id: string, n: number) {
  const p = s.products.find((p) => p.id === id);
  ensure(p && !p.archived && e.atBusiness(p, e.activeBusiness(s)), "Choose an active product");
  ensure(
    Number.isFinite(n) && n > 0 && n === e.roundQty(n),
    "Enter a positive quantity with up to three decimals",
  );
  e.checkWhole(s, p, n);
  return p;
}
function sites(s: e.ErpState, from: string, to: string) {
  const active = listLocations(s).filter(
    (l) => l.active !== false && e.atBusiness(l, e.activeBusiness(s)),
  );
  const a = active.find((l) => l.id === from),
    b = active.find((l) => l.id === to);
  ensure(a && b && a !== b, "Choose two different active locations");
  const shop = e.selectedShop(s);
  ensure(!shop || shop === from || shop === to, "Switch to a participating location");
  return { from: a.name, to: b.name };
}
export function requestTransfer(
  input: {
    fromId: string;
    toId: string;
    date: string;
    priority: string;
    reason: string;
    note: string;
    items: { productId: string; qty: number }[];
  },
  draft = false,
  edit?: { id: string; version: number },
) {
  return e.commit((s, c) => {
    const { fromId, toId, date, priority, reason, note, items } = input;
    const names = sites(s, fromId, toId);
    ensure(
      reason.trim() && date && Number.isFinite(Date.parse(date)),
      "Enter a transfer date and reason",
    );
    ensure(
      items.length && new Set(items.map((l) => l.productId)).size === items.length,
      "Add each product once",
    );
    const lines = items.map(({ productId, qty }) => {
      const p = quantity(s, productId, qty);
      ensure(e.shopStock(s, p, fromId) >= qty, "Insufficient source stock for " + p.name);
      return { productId, name: p.name, qty, received: 0, damaged: 0, missing: 0 };
    });
    if (edit) {
      const t = s.transfers.find((x) => x.id === edit.id);
      ensure(
        t?.status === "DRAFT" && t.events?.length === edit.version,
        "Draft changed. Reopen it to continue.",
      );
      c.hereBiz(t);
      Object.assign(t, {
        ...names,
        fromId,
        toId,
        date,
        reason,
        priority,
        note,
        lines,
        productId: lines[0]!.productId,
        qty: lines[0]!.qty,
        status: draft ? "DRAFT" : "PENDING",
      });
      t.events.push({
        action: draft ? "Draft updated" : "Submitted",
        at: Date.now(),
        user: c.user,
      });
      c.audit(draft ? "TRANSFER UPDATED" : "TRANSFER SUBMITTED", t.ref + " ? " + reason);
      return t;
    }
    const at = Date.now(),
      user = c.user,
      ref = c.nextRef("TR");
    const t: e.Transfer = {
      id: e.uid(),
      ref,
      at,
      user,
      fromId,
      toId,
      ...names,
      date,
      priority,
      reason,
      note,
      lines,
      productId: lines[0]!.productId,
      qty: lines[0]!.qty,
      status: draft ? "DRAFT" : "PENDING",
      events: [{ user, at, action: draft ? "Draft" : "Submitted" }],
    };
    s.transfers.unshift(t);
    c.audit(draft ? "TRANSFER DRAFT" : "TRANSFER SUBMITTED", ref + " • " + reason);
    return t;
  });
}
export const transitions = {
  DRAFT: ["Submit Transfer", "Reject"],
  PENDING: ["Approve", "Reject"],
  APPROVED: ["Dispatch", "Reject"],
  SENT: ["Receive"],
  RECEIVED: ["Complete"],
  COMPLETED: [],
  REJECTED: [],
  CANCELLED: [],
} satisfies Record<e.Transfer["status"], string[]>;
export function advanceTransfer(id: string, action: string, counts: Count[] = [], note = "") {
  return e.commit((s, c) => {
    const t = s.transfers.find((t) => t.id === id);
    ensure(
      t?.lines &&
        t.fromId &&
        t.toId &&
        t.events &&
        (transitions[t.status] as string[]).includes(action),
      "Transfer status has changed",
    );
    c.hereBiz(t);
    if (action === "Approve" || action === "Reject")
      ensure(canApproveStock(), "Only an owner or admin can review stock requests");
    if (action !== "Reject" && action !== "Complete") sites(s, t.fromId, t.toId);
    const shop = e.selectedShop(s);
    let detail = note.trim();
    if (action === "Dispatch") {
      ensure(!shop || shop === t.fromId, "Switch to the source location to dispatch");
      for (const l of t.lines)
        c.move(l.productId, "TRANSFER OUT", -l.qty, "To " + t.to, t.ref, t.fromId);
      t.status = "SENT";
    } else if (action === "Receive") {
      ensure(!shop || shop === t.toId, "Switch to the destination to receive");
      ensure(counts.length === t.lines.length, "Check receipt lines");
      const parts: string[] = [];
      t.lines.forEach((l, i) => {
        const row = counts[i]!;
        for (const key of ["received", "damaged", "missing"] as const) {
          const n = row[key];
          if (n === 0) continue;
          quantity(s, l.productId, n);
          l[key] = e.roundQty(l[key] + n);
          parts.push(l.name + " " + key + " " + n);
        }
        ensure(remaining(l) >= 0, "Receipt exceeds remaining quantity for " + l.name);
        if (row.received)
          c.move(l.productId, "TRANSFER IN", row.received, "From " + t.from, t.ref, t.toId);
      });
      ensure(parts.length, "Enter received, damaged or missing quantities");
      detail = [...parts, detail].filter(Boolean).join(" • ");
      if (t.lines.every((l) => remaining(l) === 0)) t.status = "RECEIVED";
    } else
      t.status =
        action === "Approve"
          ? "APPROVED"
          : action === "Reject"
            ? "REJECTED"
            : action === "Complete"
              ? "COMPLETED"
              : "PENDING";
    t.events.push({ action, user: c.user, at: Date.now(), detail });
    c.audit("TRANSFER " + action.toUpperCase(), t.ref + " " + detail);
  });
}

export type ReturnKind = "Customer Return" | "Supplier Return";
function original(s: e.ErpState, kind: ReturnKind, id: string) {
  const doc =
    kind === "Customer Return"
      ? s.sales.find((d) => d.id === id)
      : s.purchases.find((d) => d.id === id && !d.cancelled);
  ensure(doc, "Original document unavailable");
  return doc;
}
export function available(doc: e.Purchase | e.Sale, productId: string) {
  const line = doc.items.find((i) => i.productId === productId);
  const reserved = (doc.cases ?? [])
    .filter((r) => r.productId === productId && r.status === "Dispatched")
    .reduce((n, r) => n + r.qty, 0);
  return line ? e.roundQty(line.qty - line.returned - reserved) : 0;
}
export function requestReturn(
  kind: ReturnKind,
  id: string,
  input: Pick<e.ReturnCase, "productId" | "qty" | "settlement" | "condition" | "reason">,
) {
  return e.commit((s, c) => {
    const doc = original(s, kind, id);
    c.here(doc);
    c.hereBiz(doc);
    const { qty, productId, reason, settlement } = input;
    const p = quantity(s, productId, qty);
    ensure(
      reason.trim() && qty <= available(doc, productId),
      "Enter a reason and check the returnable quantity",
    );
    const supplier = kind === "Supplier Return";
    if (settlement === "Replacement" || settlement === "Exchange") {
      ensure(
        supplier === (settlement === "Replacement") && !p.serialTracked,
        "Choose a valid settlement for this item",
      );
    } else {
      e.checkMethod(s, settlement);
      if (settlement === "credit")
        ensure(
          ("supplierId" in doc && doc.supplierId) || ("customerId" in doc && doc.customerId),
          "Credit requires a named account",
        );
    }
    ensure(
      ["Damaged", "Resalable", "Quarantined"].includes(input.condition),
      "Choose a valid condition",
    );
    const r: e.ReturnCase = {
      ...input,
      id: e.uid(),
      ref: c.nextRef(supplier ? "SRQ" : "CRQ"),
      status: "Pending",
      events: [{ action: "Submitted", at: Date.now(), user: c.user }],
    };
    (doc.cases ??= []).unshift(r);
    c.audit("RETURN REQUESTED", r.ref + " • " + doc.ref + " • " + reason);
    return r;
  });
}
export function advanceReturn(kind: ReturnKind, docId: string, id: string, action: string) {
  return e.runErpTransaction(() => {
    const supplier = kind === "Supplier Return";
    const r = e.commit((s, c) => {
      const doc = original(s, kind, docId);
      c.here(doc);
      c.hereBiz(doc);
      const r = doc.cases?.find((r) => r.id === id);
      ensure(r, "Return not found");
      if (action === "Approve" || action === "Reject")
        ensure(canApproveStock(), "Only an owner or admin can review stock requests");
      const allowed =
        r.status === "Pending"
          ? ["Approve", "Reject"]
          : r.status === "Approved"
            ? [supplier ? "Dispatch" : "Complete", "Reject"]
            : r.status === "Dispatched"
              ? ["Confirm Supplier Receipt"]
              : [];
      ensure(allowed.includes(action), "Return status has changed");
      if (action !== "Reject" && r.status !== "Dispatched")
        ensure(r.qty <= available(doc, r.productId), "Return quantity no longer available");
      if (action === "Dispatch")
        c.move(r.productId, "STOCK OUT", -r.qty, "Supplier return " + doc.ref, r.ref);
      if (action === "Confirm Supplier Receipt" && r.settlement !== "Replacement") return r;
      if (action === "Complete" || action === "Confirm Supplier Receipt") {
        if (r.settlement === "Replacement")
          c.move(r.productId, "STOCK IN", r.qty, "Supplier replacement", r.ref);
        if (r.settlement === "Exchange") {
          if (r.condition === "Resalable")
            c.move(r.productId, "RETURN", r.qty, "Customer exchange", r.ref);
          c.move(r.productId, "STOCK OUT", -r.qty, "Replacement issued", r.ref);
        }
      }
      r.status =
        action === "Approve"
          ? "Approved"
          : action === "Reject"
            ? "Rejected"
            : action === "Dispatch"
              ? "Dispatched"
              : "Completed";
      r.events.push({ action, user: c.user, at: Date.now() });
      c.audit("RETURN " + r.status.toUpperCase(), r.ref + " • " + doc.ref);
      return r;
    });
    if (r.settlement === "Replacement" || r.settlement === "Exchange") return;
    if (action === "Confirm Supplier Receipt")
      return returnPurchase(docId, [r], r.settlement, r.reason, id);
    if (action === "Complete") {
      e.returnSale(docId, [r], r.settlement);
      e.commit((s, c) => {
        const stored = s.sales.find((d) => d.id === docId)!.cases!.find((x) => x.id === id)!;
        stored.postedId = s.returns[0]!.id;
        stored.events.at(-1)!.detail = s.returns[0]!.ref;
        if (r.condition !== "Resalable")
          c.move(r.productId, "STOCK OUT", -r.qty, r.condition, r.ref);
      });
    }
  });
}
