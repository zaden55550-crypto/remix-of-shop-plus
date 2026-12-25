import {countLabel} from "@/lib/catalog";
// Inventory › Products & Stock › Stock In (2.2) and Stock Out (2.3). Screens only: every change goes through src/lib/stock-docs.ts,
// which moves stock once, on confirm or approve. Forms and details float over the page through GlassPage; printing goes through
// PrintPreview. No KPI cards on either page (owner's specification).
import { useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Ban, CheckCircle2, Download, Eye, FileText, Image as ImageIcon, Paperclip, Pencil, Plus, Printer, ScanLine, Search, Trash2, X, XCircle } from "lucide-react";
import { toast } from "sonner";
import * as erp from "@/lib/erp";
import type { DocEvent, DocFile, ErpState, Product, ReceiptCondition, StockOutRecord, StockReceipt } from "@/lib/erp";
import { buyingUnits, conversionFactor } from "@/lib/catalog";
import { addSupplier } from "@/lib/finance";
import { parseSerials } from "@/lib/serials";
import { DOC_MAX_BYTES, deleteDocument, formatSize, openDocument, putDocument } from "@/lib/doc-store";
import { translateCurrent } from "@/lib/interface-translations";
import { useSettings } from "@/lib/settings-config";
import {
  RECEIPT_CONDITIONS, approveStockOut, availableAt, canApproveStock, cancelReceipt, cancelStockOut, confirmReceipt, findReceipts, findStockOuts, rejectStockOut,
  saveReceipt, saveStockOut, stockOutReasons, updateReceiptDetails, type ReceiptFilter, type StockOutFilter,
} from "@/lib/stock-docs";
import { GlassPage } from "./glass-page";
import { DocHead, DocLine, DocRule, PrintPreview, sharePdfTable } from "./print";
import { Scanner } from "./product-search";

type Tr = (t: string) => string;
export type StockDocProps = { reviewRef?: string | undefined; s: ErpState; tr: Tr; money: (n: number) => string; shop: string };

export const run = (fn: () => unknown, ok: string, tr: Tr) => {
  try { fn(); toast.success(tr(ok)); return true; }
  catch (e) { toast.error(translateCurrent(e instanceof Error ? e.message : "Failed")); return false; }
};
const today = () => new Date().toISOString().slice(0, 10);
export const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
export const when = (at?: number) => (at ? new Date(at).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const qtyText = (n: number) => String(erp.roundQty(n));
const num = (v: string) => (v.trim() === "" ? Number.NaN : Number(v));
const key = () => Math.random().toString(36).slice(2, 10);
export const locationName = (s: ErpState, id: string | undefined, shop: string) => (id ? s.locations.find((l) => l.id === id)?.name ?? shop : shop);
const docPlace = (s: ErpState, r: { locationId?: string | undefined }, into: string | undefined, shop: string) =>
  into ? locationName(s, into, shop) : locationName(s, r.locationId ?? erp.MAIN_LOCATION, shop);
export const storageList = (s: ErpState) => s.locations.filter((l) => erp.isStorageLocation(l) && l.active !== false);

// ---------- Shared pieces ----------
export function StatusChips<T extends string>({ items, value, onChange, tr, label }: { items: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void; tr: Tr; label: string }) {
  return (
    <div className="sd-chips" role="group" aria-label={tr(label)}>
      {items.map(([v, text]) => (
        <button key={v} type="button" className={`sd-chip${value === v ? " is-on" : ""}`} aria-pressed={value === v} onClick={() => onChange(v)}>{tr(text)}</button>
      ))}
    </div>
  );
}
export const STATUS_TEXT: Record<string, string> = { pending: "Pending", received: "Received", cancelled: "Cancelled", draft: "Draft", approved: "Approved", rejected: "Rejected" };
export const StatusBadge = ({ status, tr }: { status: string; tr: Tr }) => <span className={`sd-badge is-${status}`}>{tr(STATUS_TEXT[status] ?? status)}</span>;

export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return <section className="sd-section"><div className="sd-section-head"><h3>{title}</h3>{aside}</div>{children}</section>;
}
export function Field({ label, required, children, wide }: { label: string; required?: boolean; children: ReactNode; wide?: boolean }) {
  return <label className={`sd-field${wide ? " is-wide" : ""}`}><span>{label}{required && <b className="text-destructive"> *</b>}</span>{children}</label>;
}
export const Info = ({ k, v }: { k: string; v: ReactNode }) => <div className="sd-info"><span>{k}</span><strong>{v || "—"}</strong></div>;

export function History({ events, tr }: { events: DocEvent[]; tr: Tr }) {
  return (
    <ol className="sd-history">
      {[...events].reverse().map((e, i) => (
        <li key={i}><strong>{tr(e.action)}</strong><span>{e.user} · {when(e.at)}</span>{e.note && <em>{e.note}</em>}</li>
      ))}
    </ol>
  );
}

/** Files stay in this device's document store; the record keeps names only. Files added and then removed in the same form are deleted. */
export function Attachments({ files, onChange, tr, kind, label, accept, capture }: { files: DocFile[]; onChange: (f: DocFile[]) => void; tr: Tr; kind: DocFile["kind"]; label: string; accept?: string; capture?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const added = useRef(new Set<string>());
  const mine = files.filter((f) => (f.kind ?? "support") === kind);
  const pick = async (list: FileList | null) => {
    if (!list?.length) return;
    const next: DocFile[] = [];
    for (const file of Array.from(list)) {
      if (file.size > DOC_MAX_BYTES) { toast.error(`${file.name}: ${tr("Files can be up to 10 MB")}`); continue; }
      const id = `sd-${key()}${Date.now().toString(36)}`;
      try { await putDocument(id, file); added.current.add(id); next.push({ id, name: file.name, size: file.size, mime: file.type, kind }); }
      catch { toast.error(tr("This device can't store documents")); }
    }
    if (next.length) onChange([...files, ...next]);
    if (input.current) input.current.value = "";
  };
  return (
    <div className="sd-files">
      <div className="sd-files-head">
        <span>{tr(label)}</span>
        <button type="button" className="sd-btn is-ghost" onClick={() => input.current?.click()}>{kind === "photo" ? <ImageIcon size={16} /> : <Paperclip size={16} />}{tr("Attach")}</button>
        <input ref={input} type="file" hidden multiple accept={accept} {...(capture ? { capture: "environment" as const } : {})} onChange={(e) => void pick(e.target.files)} aria-label={tr(label)} />
      </div>
      {mine.length > 0 && (
        <ul>
          {mine.map((f) => (
            <li key={f.id}>
              <button type="button" className="sd-file-name" onClick={() => void openDocument(f).catch(() => toast.error(tr("This file is not on this device")))}><FileText size={15} />{f.name}</button>
              <span>{formatSize(f.size)}</span>
              <button type="button" className="sd-icon is-danger" aria-label={tr("Remove")} title={tr("Remove")} onClick={() => {
                if (added.current.has(f.id)) void deleteDocument(f.id).catch(() => undefined);
                onChange(files.filter((x) => x.id !== f.id));
              }}><X size={15} /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
export function FileList({ files, tr }: { files: DocFile[]; tr: Tr }) {
  if (!files.length) return <p className="sd-muted">{tr("No documents attached")}</p>;
  return (
    <ul className="sd-files-view">
      {files.map((f) => (
        <li key={f.id}><button type="button" className="sd-file-name" onClick={() => void openDocument(f).catch(() => toast.error(tr("This file is not on this device")))}>
          {f.kind === "photo" ? <ImageIcon size={15} /> : <FileText size={15} />}{f.name}</button><span>{formatSize(f.size)}</span></li>
      ))}
    </ul>
  );
}

/** A question over a form or details page. role=alertdialog so its buttons answer only it (GlassPage leaves them alone). */
export function Ask({ title, body, ok, danger, reason, onOk, onClose, tr }: { title: string; body?: string; ok: string; danger?: boolean; reason?: boolean; onOk: (reason: string) => void; onClose: () => void; tr: Tr }) {
  const [text, setText] = useState("");
  return (
    <div className="glass-scrim" onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
      <div className="glass-card sd-ask" role="alertdialog" aria-modal="true" aria-label={tr(title)}>
        <h3>{tr(title)}</h3>
        {body && <p>{tr(body)}</p>}
        {reason && <textarea className="inventory-input" rows={3} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={tr("Reason")} aria-label={tr("Reason")} />}
        <div className="sd-ask-actions">
          <button type="button" className="sd-btn is-ghost" onClick={onClose}>{tr("Go back")}</button>
          <button type="button" className={`sd-btn ${danger ? "is-danger" : "is-primary"}`} disabled={reason && !text.trim()} onClick={() => onOk(text.trim())}>{tr(ok)}</button>
        </div>
      </div>
    </div>
  );
}

/** Search or scan to add a product line. Archived products never show. */
export function ProductAdder({ s, tr, onPick, placeholder }: { s: ErpState; tr: Tr; onPick: (p: Product) => void; placeholder: string }) {
  const [q, setQ] = useState("");
  const [scan, setScan] = useState(false);
  const rows = q.trim() ? erp.searchProducts(s, q).slice(0, 8) : [];
  const pick = (p: Product) => { onPick(p); setQ(""); };
  return (
    <div className="sd-adder">
      <div className="inventory-search">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr(placeholder)} aria-label={tr(placeholder)}
          onKeyDown={(e) => { if (e.key === "Enter" && rows[0]) { e.preventDefault(); pick(rows[0]); } }} />
        <button type="button" className="sd-icon" aria-label={tr("Scan barcode")} title={tr("Scan barcode")} onClick={() => setScan(true)}><ScanLine size={18} /></button>
      </div>
      {rows.length > 0 && (
        <ul className="sd-adder-list" role="listbox" aria-label={tr("Products")}>
          {rows.map((p) => (
            <li key={p.id} role="option" aria-selected={false}><button type="button" onClick={() => pick(p)}>
              <span translate="no">{p.name}</span><small>{p.sku || p.barcode || ""}</small><em>{qtyText(p.qty)} {p.unit || "pcs"}</em>
            </button></li>
          ))}
        </ul>
      )}
      {q.trim() && !rows.length && <p className="sd-muted">{tr("No matching products")}</p>}
      {scan && <Scanner tr={tr} onClose={() => setScan(false)} onCode={(code) => { setScan(false); const p = erp.findByCode(s, code); if (p) pick(p); else { setQ(code); toast.error(tr("No product with this code")); } }} />}
    </div>
  );
}

// ---------- Stock In ----------
type ReceiptDraftLine = { key: string; productId: string; ordered: string; qty: string; unit: string; cost: string; condition: ReceiptCondition; batch: string; expiry: string; serials: string };
type ReceiptDraft = { supplierId: string; orderId: string; purchaseRef: string; receivedOn: string; into: string; lines: ReceiptDraftLine[]; invoiceNo: string; notes: string; files: DocFile[]; updateCost: boolean };

function receiptDraft(r?: StockReceipt): ReceiptDraft {
  return {
    supplierId: r?.supplierId ?? "", orderId: r?.orderId ?? "", purchaseRef: r?.orderId ? "" : r?.purchaseRef ?? "", receivedOn: r?.receivedOn ?? today(), into: r?.into ?? "",
    lines: (r?.lines ?? []).map((l) => ({ key: key(), productId: l.productId, ordered: l.ordered === undefined ? "" : String(l.ordered), qty: String(l.qty), unit: l.unit ?? "", cost: String(l.cost),
      condition: l.condition, batch: l.batch ?? "", expiry: l.expiry ?? "", serials: (l.serials ?? []).join(", ") })),
    invoiceNo: r?.invoiceNo ?? "", notes: r?.notes ?? "", files: r?.files ?? [], updateCost: r?.updateCost !== false,
  };
}
const receiptInput = (d: ReceiptDraft) => ({
  supplierId: d.supplierId || undefined, orderId: d.orderId || undefined, purchaseRef: d.purchaseRef || undefined, receivedOn: d.receivedOn, into: d.into || undefined,
  invoiceNo: d.invoiceNo, notes: d.notes, files: d.files, updateCost: d.updateCost,
  lines: d.lines.map((l) => ({ productId: l.productId, ordered: l.ordered.trim() === "" ? undefined : num(l.ordered), qty: num(l.qty), unit: l.unit || undefined, cost: num(l.cost),
    condition: l.condition, batch: l.batch, expiry: l.expiry, serials: parseSerials(l.serials) })),
});

export function StockInPage({ s, tr, money, shop }: StockDocProps) {
  const [settings] = useSettings();
  const [status, setStatus] = useState<ReceiptFilter>("all");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [into, setInto] = useState("");
  const [form, setForm] = useState<{ id?: string } | null>(null);
  const [detailsOnly, setDetailsOnly] = useState<string | null>(null);
  const [view, setView] = useState<string | null>(null);
  const [printing, setPrinting] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ kind: "confirm" | "cancel"; id: string } | null>(null);
  const storage = storageList(s);
  const rows = findReceipts(s, { status, text: q, from, to, supplierId, into });
  const approver = canApproveStock();
  const byId = (id: string) => s.stockReceipts.find((r) => r.id === id);
  const ask = asking ? byId(asking.id) : undefined;
  const supplierName = (id?: string) => (id ? s.suppliers.find((x) => x.id === id)?.name ?? "—" : "—");

  return (
    <div className="sd-page">
      <header className="sd-head">
        <div><h2>{tr("Stock In")}</h2><p>{tr("Receive and record incoming stock.")}</p></div>
      </header>
      <div className="sd-toolbar is-one-row">
        <div className="inventory-search sd-search"><Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search receipt, supplier, product or reference...")} aria-label={tr("Search receipt, supplier, product or reference...")} />
          {q && <button type="button" className="inventory-search-clear" aria-label={tr("Clear")} onClick={() => setQ("")}><X className="h-3.5 w-3.5" /></button>}
        </div>
        <label className="sd-filter"><span>{tr("From")}</span><input type="date" className="inventory-input" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="sd-filter"><span>{tr("To")}</span><input type="date" className="inventory-input" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="sd-filter"><span>{tr("Supplier")}</span>
          <select className="inventory-input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">{tr("All suppliers")}</option>
            {s.suppliers.filter((x) => x.active !== false).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        {storage.length > 0 && <label className="sd-filter"><span>{tr("Location")}</span>
          <select className="inventory-input" value={into} onChange={(e) => setInto(e.target.value)}>
            <option value="">{tr("All locations")}</option>
            <option value={erp.MAIN_LOCATION}>{tr("Shop stock")}</option>
            {storage.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>}
        <StatusChips label="Receipt status" tr={tr} value={status} onChange={setStatus} items={[["all", "All Receipts"], ["received", "Received"], ["pending", "Pending"], ["cancelled", "Cancelled"]] as const} />
        <button type="button" className="sd-btn is-primary sd-row-action" onClick={() => setForm({})}><Plus size={18} />{tr("Receive Stock")}</button>
      </div>

      <div className="inventory-box dash-panel sd-table-card">
        {rows.length ? (
          <div className="sd-table-scroll">
            <table className="sd-table">
              <thead><tr>
                <th>{tr("Receipt No.")}</th><th>{tr("Supplier")}</th><th>{tr("Purchase Ref.")}</th><th>{tr("Date Received")}</th>
                <th className="is-num">{tr("Products")}</th><th className="is-num">{tr("Total Qty")}</th><th className="is-num">{tr("Total Cost")}</th>
                <th>{tr("Location")}</th><th>{tr("Status")}</th><th className="is-actions">{tr("Actions")}</th>
              </tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td><button type="button" className="sd-ref" onClick={() => setView(r.id)}>{r.ref}</button></td>
                    <td>{supplierName(r.supplierId)}</td><td>{r.purchaseRef || "—"}</td><td>{dayLabel(r.receivedOn)}</td>
                    <td className="is-num">{r.lines.length}</td><td className="is-num">{qtyText(r.totalQty)}</td><td className="is-num">{money(r.total)}</td>
                    <td>{docPlace(s, r, r.into, shop)}</td><td><StatusBadge status={r.status} tr={tr} /></td>
                    <td className="is-actions"><div className="sd-row-actions">
                      <button type="button" className="sd-icon" title={tr("View Details")} aria-label={tr("View Details")} onClick={() => setView(r.id)}><Eye size={17} /></button>
                      {r.status === "pending" && <button type="button" className="sd-icon" title={tr("Edit")} aria-label={tr("Edit")} onClick={() => setForm({ id: r.id })}><Pencil size={17} /></button>}
                      {r.status === "pending" && approver && <button type="button" className="sd-icon is-ok" title={tr("Confirm Receipt")} aria-label={tr("Confirm Receipt")} onClick={() => setAsking({ kind: "confirm", id: r.id })}><CheckCircle2 size={17} /></button>}
                      {(r.status === "pending" || (r.status === "received" && approver && !r.purchaseId)) && <button type="button" className="sd-icon is-danger" title={tr("Cancel Receipt")} aria-label={tr("Cancel Receipt")} onClick={() => setAsking({ kind: "cancel", id: r.id })}><Ban size={17} /></button>}
                      <button type="button" className="sd-icon" title={tr("Print / Download")} aria-label={tr("Print / Download")} onClick={() => setPrinting(r.id)}><Printer size={17} /></button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="sd-empty"><p>{s.stockReceipts.length ? tr("No receipts match these filters") : tr("No stock received yet")}</p>
            {!s.stockReceipts.length && <button type="button" className="sd-btn is-primary" onClick={() => setForm({})}><Plus size={18} />{tr("Receive Stock")}</button>}</div>
        )}
      </div>

      {form && <ReceiptForm s={s} tr={tr} money={money} shop={shop} id={form.id} batches={settings.stockDocs?.batches !== false} units={settings.stockDocs?.units !== false} ordered={settings.stockDocs?.ordered !== false}
        onClose={() => setForm(null)} onSaved={(id) => { setForm(null); setView(id); }} />}
      {detailsOnly && <ReceiptDetailsForm s={s} tr={tr} id={detailsOnly} onClose={() => setDetailsOnly(null)} />}
      {view && byId(view) && !form && !detailsOnly && <ReceiptView s={s} tr={tr} money={money} shop={shop} r={byId(view)!} onClose={() => setView(null)}
        onEdit={() => { const r = byId(view)!; if (r.status === "pending") setForm({ id: r.id }); else setDetailsOnly(r.id); }}
        onPrint={() => setPrinting(view)} onAsk={(kind) => setAsking({ kind, id: view })} />}
      {printing && byId(printing) && <ReceiptPrint s={s} tr={tr} money={money} shop={shop} r={byId(printing)!} onClose={() => setPrinting(null)} />}
      {asking && ask && (asking.kind === "confirm"
        ? <Ask tr={tr} title={`${tr("Confirm Receipt")} ${ask.ref}`} body="Stock will be added for every product in good condition. This can't be done twice." ok="Confirm Receipt"
            onClose={() => setAsking(null)} onOk={() => { if (run(() => confirmReceipt(ask.id), "Receipt confirmed. Stock updated", tr)) setAsking(null); }} />
        : <Ask tr={tr} title={`${tr("Cancel Receipt")} ${ask.ref}`} danger reason ok="Cancel Receipt"
            body={ask.status === "received" ? "The stock this receipt added will be taken back out." : "Nothing in stock changes."}
            onClose={() => setAsking(null)} onOk={(reason) => { if (run(() => cancelReceipt(ask.id, reason), "Receipt cancelled", tr)) setAsking(null); }} />)}
    </div>
  );
}

function ReceiptForm({ s, tr, money, shop, id, batches, units, ordered, onClose, onSaved }: StockDocProps & { id?: string | undefined; batches: boolean; units: boolean; ordered: boolean; onClose: () => void; onSaved: (id: string) => void }) {
  const old = id ? s.stockReceipts.find((r) => r.id === id) : undefined;
  const [initial] = useState(() => receiptDraft(old));
  const [d, setD] = useState<ReceiptDraft>(initial);
  const [newSupplier, setNewSupplier] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const set = (patch: Partial<ReceiptDraft>) => setD((x) => ({ ...x, ...patch }));
  const setLine = (k: string, patch: Partial<ReceiptDraftLine>) => setD((x) => ({ ...x, lines: x.lines.map((l) => (l.key === k ? { ...l, ...patch } : l)) }));
  const dirty = JSON.stringify(d) !== JSON.stringify(initial);
  const close = () => (dirty ? setLeaving(true) : onClose());
  const storage = storageList(s);
  const approver = canApproveStock();
  const order = d.orderId ? s.purchaseOrders.find((o) => o.id === d.orderId) : undefined;
  const orders = s.purchaseOrders.filter((o) => ["Draft", "Sent", "Partially Received"].includes(o.status) && (!d.supplierId || o.supplierId === d.supplierId));
  const product = (pid: string) => s.products.find((p) => p.id === pid);
  const lineTotal = (l: ReceiptDraftLine) => { const q = num(l.qty), c = num(l.cost); return Number.isFinite(q) && Number.isFinite(c) ? q * c : 0; };
  const totalQty = d.lines.reduce((a, l) => a + (Number.isFinite(num(l.qty)) ? num(l.qty) : 0), 0);
  const total = d.lines.reduce((a, l) => a + lineTotal(l), 0);
  const showBatch = batches || d.lines.some((l) => l.batch || l.expiry);

  const chooseOrder = (orderId: string) => {
    const o = s.purchaseOrders.find((x) => x.id === orderId);
    if (!o) { set({ orderId: "" }); return; }
    set({ orderId, supplierId: o.supplierId, purchaseRef: "", lines: o.lines.filter((l) => l.qty - l.received > 0).map((l) => ({
      key: key(), productId: l.productId, ordered: String(erp.roundQty(l.qty - l.received)), qty: String(erp.roundQty(l.qty - l.received)), unit: "", cost: String(l.cost),
      condition: "Good" as const, batch: "", expiry: "", serials: "" })) });
  };
  const addLine = (p: Product) => {
    const onOrder = order?.lines.find((l) => l.productId === p.id);
    if (order && !onOrder) { toast.error(`${p.name}: ${tr("not on this purchase order")}`); return; }
    setD((x) => ({ ...x, lines: [...x.lines, { key: key(), productId: p.id, ordered: onOrder ? String(erp.roundQty(onOrder.qty - onOrder.received)) : "", qty: "", unit: "", cost: String(onOrder?.cost ?? p.buy), condition: "Good", batch: "", expiry: "", serials: "" }] }));
  };
  const save = (confirm: boolean) => {
    if (!d.lines.length) { toast.error(tr("Add at least one product")); return; }
    let saved: StockReceipt | undefined;
    const ok = run(() => erp.runErpTransaction(() => { saved = saveReceipt(receiptInput(d), id); if (confirm) saved = confirmReceipt(saved.id); }),
      confirm ? "Receipt confirmed. Stock updated" : "Saved as pending. Stock has not changed", tr);
    if (ok && saved) onSaved(saved.id);
  };
  const createSupplier = () => {
    const name = newSupplier?.trim();
    if (!name) return;
    let made: { id: string } | undefined;
    if (run(() => { made = addSupplier(name); }, "Supplier added", tr) && made) { set({ supplierId: made.id }); setNewSupplier(null); }
  };

  return (
    <GlassPage label={tr(old ? "Edit Receipt" : "Receive Stock")} onClose={close}>
      <div className="sd-form">
        <div className="sd-form-head">
          <div><h2>{old ? `${tr("Edit Receipt")} ${old.ref}` : tr("Receive Stock")}</h2><p>{tr("Pending receipts don't change stock until they are confirmed.")}</p></div>
          <button type="button" className="sd-icon" aria-label={tr("Close")} data-glass-close onClick={close}><X size={20} /></button>
        </div>

        <Section title={tr("Receipt Information")}>
          <div className="sd-grid">
            <Field label={tr("Receipt Number")}><input className="inventory-input" readOnly value={old?.ref ?? tr("Assigned automatically when saved")} /></Field>
            <Field label={tr("Supplier")}>
              {newSupplier === null ? (
                <select className="inventory-input" value={d.supplierId} disabled={!!order} onChange={(e) => { if (e.target.value === "__new") setNewSupplier(""); else set({ supplierId: e.target.value, orderId: "" }); }}>
                  <option value="">{tr("No supplier")}</option>
                  {s.suppliers.filter((x) => x.active !== false || x.id === d.supplierId).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  <option value="__new">+ {tr("Add new supplier")}</option>
                </select>
              ) : (
                <div className="sd-inline">
                  <input className="inventory-input" autoFocus value={newSupplier} onChange={(e) => setNewSupplier(e.target.value)} placeholder={tr("Supplier name")}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); createSupplier(); } }} />
                  <button type="button" className="sd-btn is-primary" onClick={createSupplier}>{tr("Add")}</button>
                  <button type="button" className="sd-icon" aria-label={tr("Close")} onClick={() => setNewSupplier(null)}><X size={16} /></button>
                </div>
              )}
            </Field>
            <Field label={tr("Purchase Order (optional)")}>
              <select className="inventory-input" value={d.orderId} onChange={(e) => chooseOrder(e.target.value)}>
                <option value="">{tr("Not from an order")}</option>
                {orders.map((o) => <option key={o.id} value={o.id}>{o.ref} · {s.suppliers.find((x) => x.id === o.supplierId)?.name ?? ""}</option>)}
              </select>
            </Field>
            <Field label={tr("Purchase Reference (optional)")}>
              <input className="inventory-input" value={order ? order.ref : d.purchaseRef} readOnly={!!order} onChange={(e) => set({ purchaseRef: e.target.value })} placeholder={tr("e.g. LPO number")} />
            </Field>
            <Field label={tr("Receiving Date")} required><input type="date" className="inventory-input" value={d.receivedOn} max={today()} onChange={(e) => set({ receivedOn: e.target.value })} /></Field>
            {storage.length > 0 && <Field label={tr("Warehouse / Storage Location")}>
              <select className="inventory-input" value={d.into} onChange={(e) => set({ into: e.target.value })}>
                <option value="">{tr("Shop stock")} · {shop}</option>
                {storage.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </Field>}
            <Field label={tr("Received By")}><input className="inventory-input" readOnly value={old?.user ?? erp.recordingUser()} /></Field>
          </div>
          {order && <p className="sd-note">{tr("Confirming receives these goods against the order: it becomes a purchase owed to the supplier, and the order shows what is still to come.")}</p>}
        </Section>

        <Section title={tr("Products Received")} aside={<span className="sd-muted">{d.lines.length} {tr("products")}</span>}>
          <ProductAdder s={s} tr={tr} onPick={addLine} placeholder="Search or scan a product to add..." />
          {d.lines.length > 0 && (
            <div className="sd-table-scroll">
              <table className="sd-table sd-lines">
                <thead><tr>
                  <th>{tr("Product")}</th>{ordered && <th className="is-num">{tr("Ordered")}</th>}<th className="is-num">{tr("Received")}</th>
                  {units && <th>{tr("Unit")}</th>}<th className="is-num">{tr("Cost / Unit")}</th><th className="is-num">{tr("Total")}</th>
                  {showBatch && <th>{tr("Batch No.")}</th>}{showBatch && <th>{tr("Expiry")}</th>}<th>{tr("Condition")}</th><th />
                </tr></thead>
                <tbody>
                  {d.lines.map((l) => {
                    const p = product(l.productId);
                    const choices = p && units ? buyingUnits(s, p) : [];
                    return (
                      <tr key={l.key}>
                        <td className="sd-line-name"><strong translate="no">{p?.name ?? "—"}</strong><small>{p?.sku || p?.barcode || ""}</small>
                          {p?.serialTracked && <textarea className="inventory-input sd-serials" rows={1} value={l.serials} onChange={(e) => setLine(l.key, { serials: e.target.value })}
                            placeholder={tr("Serial / IMEI numbers, one per line")} aria-label={tr("Serial / IMEI numbers")} />}</td>
                        {ordered && <td className="is-num"><input className="inventory-input" inputMode="decimal" value={l.ordered} readOnly={!!order} onChange={(e) => setLine(l.key, { ordered: e.target.value })} aria-label={tr("Ordered")} placeholder="—" /></td>}
                        <td className="is-num"><input className="inventory-input" inputMode="decimal" value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} aria-label={tr("Received")} placeholder="0" /></td>
                        {units && <td>{choices.length > 1 && !order
                          ? <select className="inventory-input" value={l.unit || choices[0]} onChange={(e) => setLine(l.key, { unit: e.target.value === choices[0] ? "" : e.target.value })} aria-label={tr("Unit")}>{choices.map((u) => <option key={u} value={u}>{u}</option>)}</select>
                          : <span className="sd-muted">{p?.unit || "pcs"}</span>}</td>}
                        <td className="is-num"><input className="inventory-input" inputMode="decimal" value={l.cost} readOnly={!!order} onChange={(e) => setLine(l.key, { cost: e.target.value })} aria-label={tr("Cost / Unit")} /></td>
                        <td className="is-num">{money(lineTotal(l))}</td>
                        {showBatch && <td><input className="inventory-input" value={l.batch} onChange={(e) => setLine(l.key, { batch: e.target.value })} aria-label={tr("Batch No.")} placeholder={tr("Optional")} /></td>}
                        {showBatch && <td><input type="date" className="inventory-input" value={l.expiry} onChange={(e) => setLine(l.key, { expiry: e.target.value })} aria-label={tr("Expiry")} /></td>}
                        <td><select className="inventory-input" value={l.condition} onChange={(e) => setLine(l.key, { condition: e.target.value as ReceiptCondition })} aria-label={tr("Condition")}>
                          {RECEIPT_CONDITIONS.map((c) => <option key={c} value={c}>{tr(c)}</option>)}</select></td>
                        <td><button type="button" className="sd-icon is-danger" aria-label={tr("Remove")} title={tr("Remove")} onClick={() => setD((x) => ({ ...x, lines: x.lines.filter((y) => y.key !== l.key) }))}><Trash2 size={16} /></button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="sd-totals">
            <span>{tr("Total Quantity")} <strong>{qtyText(totalQty)}</strong></span>
            <span>{tr("Total Receipt Cost")} <strong>{money(total)}</strong></span>
          </div>
          {d.lines.some((l) => l.condition !== "Good") && <p className="sd-note">{tr("Only products in good condition are added to stock. The others stay on the receipt as a record.")}</p>}
          {!order && <label className="sd-check"><input type="checkbox" checked={d.updateCost} onChange={(e) => set({ updateCost: e.target.checked })} />{tr("Update each product's buying price to this cost")}</label>}
        </Section>

        <Section title={tr("Additional Information")}>
          <div className="sd-grid">
            <Field label={tr("Supplier Invoice Number")}><input className="inventory-input" value={d.invoiceNo} onChange={(e) => set({ invoiceNo: e.target.value })} placeholder={tr("Optional")} /></Field>
            <Field label={tr("Notes")} wide><textarea className="inventory-input" rows={2} value={d.notes} onChange={(e) => set({ notes: e.target.value })} placeholder={tr("Optional")} /></Field>
          </div>
          <div className="sd-files-row">
            <Attachments files={d.files} onChange={(files) => set({ files })} tr={tr} kind="invoice" label="Invoice / Delivery Note" accept="image/*,application/pdf" />
            <Attachments files={d.files} onChange={(files) => set({ files })} tr={tr} kind="support" label="Supporting Documents" />
          </div>
        </Section>

        <div className="sd-form-foot">
          <button type="button" className="sd-btn is-ghost" data-glass-close onClick={close}>{tr("Close")}</button>
          <div>
            <button type="button" className="sd-btn is-secondary" onClick={() => save(false)}>{tr("Save as Pending")}</button>
            {approver && <button type="button" className="sd-btn is-primary" onClick={() => save(true)}><CheckCircle2 size={18} />{tr("Confirm Receipt")}</button>}
          </div>
        </div>
      </div>
      {leaving && <Ask tr={tr} title="Discard this receipt?" body="What you typed here will be lost." ok="Discard" danger onClose={() => setLeaving(false)} onOk={onClose} />}
    </GlassPage>
  );
}

/** A received receipt's invoice number, notes and documents can still be corrected (an admin only). Its products and quantities can't. */
function ReceiptDetailsForm({ s, tr, id, onClose }: { s: ErpState; tr: Tr; id: string; onClose: () => void }) {
  const r = s.stockReceipts.find((x) => x.id === id)!;
  const [invoiceNo, setInvoiceNo] = useState(r.invoiceNo ?? "");
  const [notes, setNotes] = useState(r.notes ?? "");
  const [files, setFiles] = useState(r.files);
  return (
    <GlassPage label={tr("Edit Receipt")} narrow onClose={onClose}>
      <div className="sd-form">
        <div className="sd-form-head"><div><h2>{tr("Edit Receipt")} {r.ref}</h2><p>{tr("Products and quantities of a confirmed receipt can't change. Cancel it and receive again instead.")}</p></div></div>
        <div className="sd-grid">
          <Field label={tr("Supplier Invoice Number")}><input className="inventory-input" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} /></Field>
          <Field label={tr("Notes")} wide><textarea className="inventory-input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </div>
        <div className="sd-files-row">
          <Attachments files={files} onChange={setFiles} tr={tr} kind="invoice" label="Invoice / Delivery Note" accept="image/*,application/pdf" />
          <Attachments files={files} onChange={setFiles} tr={tr} kind="support" label="Supporting Documents" />
        </div>
        <div className="sd-form-foot">
          <button type="button" className="sd-btn is-ghost" data-glass-close>{tr("Close")}</button>
          <button type="button" className="sd-btn is-primary" onClick={() => { if (run(() => updateReceiptDetails(id, { invoiceNo, notes, files }), "Receipt updated", tr)) onClose(); }}>{tr("Save")}</button>
        </div>
      </div>
    </GlassPage>
  );
}

function ReceiptView({ s, tr, money, shop, r, onClose, onEdit, onPrint, onAsk }: StockDocProps & { r: StockReceipt; onClose: () => void; onEdit: () => void; onPrint: () => void; onAsk: (k: "confirm" | "cancel") => void }) {
  const approver = canApproveStock();
  const sup = r.supplierId ? s.suppliers.find((x) => x.id === r.supplierId) : undefined;
  const added = r.lines.filter((l) => l.condition === "Good");
  return (
    <GlassPage label={`${tr("Stock Receipt")} ${r.ref}`} onClose={onClose}>
      <div className="sd-form">
        <div className="sd-form-head">
          <div><h2>{r.ref} <StatusBadge status={r.status} tr={tr} /></h2><p>{tr("Stock Receipt")} · {dayLabel(r.receivedOn)}</p></div>
          <button type="button" className="sd-icon" aria-label={tr("Close")} data-glass-close><X size={20} /></button>
        </div>
        <div className="sd-info-grid">
          <Info k={tr("Supplier")} v={sup ? `${sup.name}${sup.phone ? ` · ${sup.phone}` : ""}` : ""} />
          <Info k={tr("Purchase Reference")} v={r.purchaseRef} />
          <Info k={tr("Receiving Date")} v={dayLabel(r.receivedOn)} />
          <Info k={tr("Warehouse / Storage Location")} v={docPlace(s, r, r.into, shop)} />
          <Info k={tr("Supplier Invoice Number")} v={r.invoiceNo} />
          <Info k={tr("Created By")} v={`${r.user} · ${when(r.at)}`} />
          <Info k={tr("Confirmed By")} v={r.confirmedBy ? `${r.confirmedBy} · ${when(r.confirmedAt)}` : ""} />
          {r.purchaseId && <Info k={tr("Purchase")} v={s.purchases.find((p) => p.id === r.purchaseId)?.ref} />}
          {r.cancelled && <Info k={tr("Cancelled")} v={`${r.cancelled.user} · ${when(r.cancelled.at)} · ${r.cancelled.reason}`} />}
        </div>
        <Section title={tr("Products Received")}>
          <div className="sd-table-scroll">
            <table className="sd-table">
              <thead><tr><th>{tr("Product")}</th><th className="is-num">{tr("Ordered")}</th><th className="is-num">{tr("Received")}</th><th className="is-num">{tr("Cost / Unit")}</th><th className="is-num">{tr("Total")}</th><th>{tr("Batch / Expiry")}</th><th>{tr("Condition")}</th></tr></thead>
              <tbody>{r.lines.map((l, i) => (
                <tr key={i}>
                  <td className="sd-line-name"><strong translate="no">{l.name}</strong><small>{l.sku ?? ""}</small>{l.serials?.length ? <small>{tr("Serials")}: {l.serials.join(", ")}</small> : null}</td>
                  <td className="is-num">{l.ordered === undefined ? "—" : qtyText(l.ordered)}</td>
                  <td className="is-num">{qtyText(l.qty)} {l.unit ?? s.products.find((p) => p.id === l.productId)?.unit ?? ""}</td>
                  <td className="is-num">{money(l.cost)}</td><td className="is-num">{money(l.qty * l.cost)}</td>
                  <td>{[l.batch, l.expiry && dayLabel(l.expiry)].filter(Boolean).join(" · ") || "—"}</td>
                  <td><span className={`sd-cond is-${l.condition.toLowerCase()}`}>{tr(l.condition)}</span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="sd-totals">
            <span>{tr("Total Quantity")} <strong>{qtyText(r.totalQty)}</strong></span>
            <span>{tr("Total Receipt Value")} <strong>{money(r.total)}</strong></span>
            {added.length !== r.lines.length && <span>{tr("Added to stock")} <strong>{added.length} / {r.lines.length}</strong></span>}
          </div>
        </Section>
        {r.notes && <Section title={tr("Notes")}><p className="sd-pre">{r.notes}</p></Section>}
        <Section title={tr("Attached Documents")}><FileList files={r.files} tr={tr} /></Section>
        <Section title={tr("Activity History")}><History events={r.history} tr={tr} /></Section>
        <div className="sd-form-foot">
          <div>
            {(r.status === "pending" || (r.status === "received" && approver)) && <button type="button" className="sd-btn is-ghost" onClick={onEdit}><Pencil size={16} />{tr("Edit")}</button>}
            {(r.status === "pending" || (r.status === "received" && approver && !r.purchaseId)) && <button type="button" className="sd-btn is-danger" onClick={() => onAsk("cancel")}><Ban size={16} />{tr("Cancel Receipt")}</button>}
          </div>
          <div>
            <button type="button" className="sd-btn is-secondary" onClick={onPrint}><Printer size={16} />{tr("Print / Download")}</button>
            {r.status === "pending" && approver && <button type="button" className="sd-btn is-primary" onClick={() => onAsk("confirm")}><CheckCircle2 size={18} />{tr("Confirm Receipt")}</button>}
          </div>
        </div>
      </div>
    </GlassPage>
  );
}

function ReceiptPrint({ s, tr, money, shop, r, onClose }: StockDocProps & { r: StockReceipt; onClose: () => void }) {
  const sup = r.supplierId ? s.suppliers.find((x) => x.id === r.supplierId)?.name : undefined;
  const title = `${tr("Stock Receipt")} ${r.ref}`;
  const pdf = () => void sharePdfTable(title, [sup, dayLabel(r.receivedOn), tr(STATUS_TEXT[r.status] ?? r.status)].filter(Boolean).join(" · "),
    [tr("Product"), tr("Qty"), tr("Cost / Unit"), tr("Total"), tr("Condition")],
    [...r.lines.map((l) => [l.name, `${qtyText(l.qty)} ${l.unit ?? ""}`.trim(), money(l.cost), money(l.qty * l.cost), tr(l.condition)]), [tr("Total"), qtyText(r.totalQty), "", money(r.total), ""]]);
  return (
    <PrintPreview title={title} onClose={onClose} actions={<button type="button" className="sd-btn is-secondary w-full" onClick={pdf}><Download size={16} />{tr("Download PDF")}</button>}>
      <DocHead shop={shop} title={title} />
      <DocLine k={tr("Status")} v={tr(STATUS_TEXT[r.status] ?? r.status)} />
      <DocLine k={tr("Supplier")} v={sup ?? "—"} />
      <DocLine k={tr("Purchase Reference")} v={r.purchaseRef ?? "—"} />
      <DocLine k={tr("Receiving Date")} v={dayLabel(r.receivedOn)} />
      <DocLine k={tr("Location")} v={docPlace(s, r, r.into, shop)} />
      {r.invoiceNo && <DocLine k={tr("Supplier Invoice Number")} v={r.invoiceNo} />}
      <DocRule />
      {r.lines.map((l, i) => (
        <div key={i} className="mb-1">
          <div className="font-semibold">{l.name}{l.condition !== "Good" ? ` (${tr(l.condition)})` : ""}</div>
          <DocLine k={`${qtyText(l.qty)} ${l.unit ?? ""} × ${money(l.cost)}${l.batch ? ` · ${l.batch}` : ""}${l.expiry ? ` · ${l.expiry}` : ""}`} v={money(l.qty * l.cost)} />
        </div>
      ))}
      <DocRule />
      <DocLine k={tr("Total Quantity")} v={qtyText(r.totalQty)} />
      <DocLine k={tr("Total Receipt Value")} v={money(r.total)} bold />
      <DocRule />
      <DocLine k={tr("Created By")} v={r.user} />
      {r.confirmedBy && <DocLine k={tr("Confirmed By")} v={`${r.confirmedBy} · ${when(r.confirmedAt)}`} />}
    </PrintPreview>
  );
}

// ---------- Stock Out ----------
type OutDraftLine = { key: string; productId: string; qty: string; unit: string; batch: string; serials: string };
type OutDraft = { date: string; reason: string; from: string; destination: string; recipient: string; details: string; reference: string; notes: string; lines: OutDraftLine[]; files: DocFile[] };
function outDraft(r?: StockOutRecord): OutDraft {
  return {
    date: r?.date ?? today(), reason: r?.reason ?? "", from: r?.from ?? "", destination: r?.destination ?? "", recipient: r?.recipient ?? "", details: r?.details ?? "",
    reference: r?.reference ?? "", notes: r?.notes ?? "", files: r?.files ?? [],
    lines: (r?.lines ?? []).map((l) => ({ key: key(), productId: l.productId, qty: String(l.qty), unit: l.unit ?? "", batch: l.batch ?? "", serials: (l.serials ?? []).join(", ") })),
  };
}
const outInput = (d: OutDraft) => ({
  date: d.date, reason: d.reason, from: d.from || undefined, destination: d.destination, recipient: d.recipient, details: d.details, reference: d.reference, notes: d.notes, files: d.files,
  lines: d.lines.map((l) => ({ productId: l.productId, qty: num(l.qty), unit: l.unit || undefined, batch: l.batch, serials: parseSerials(l.serials) })),
});

export function StockOutPage({ s, tr, money, shop, reviewRef }: StockDocProps) {
  const [settings] = useSettings();
  const [status, setStatus] = useState<StockOutFilter>("all");
  const [q, setQ] = useState("");
  const [form, setForm] = useState<{ id?: string } | null>(null);
  const [view, setView] = useState<string | null>(() => s.stockOuts.find(r => r.ref === reviewRef)?.id ?? null);
  const [printing, setPrinting] = useState<string | null>(null);
  const rows = findStockOuts(s, { status, text: q });
  const byId = (id: string) => s.stockOuts.find((r) => r.id === id);
  const unitOf = (r: StockOutRecord) => {
    const l = r.lines[0];
    if (r.lines.length !== 1 || !l) return tr("units");
    return l.unit ?? s.products.find((p) => p.id === l.productId)?.unit ?? tr("units");
  };
  return (
    <div className="sd-page">
      <header className="sd-head">
        <div><h2>{tr("Stock Out")}</h2><p>{tr("Record and manage outgoing stock.")}</p></div>
      </header>
      <div className="sd-toolbar is-one-row">
        <div className="inventory-search sd-search"><Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search product, reference or reason…")} aria-label={tr("Search product, reference or reason…")} />
          {q && <button type="button" className="inventory-search-clear" aria-label={tr("Clear")} onClick={() => setQ("")}><X className="h-3.5 w-3.5" /></button>}
        </div>
        <StatusChips label="Stock out status" tr={tr} value={status} onChange={setStatus} items={[["all", "All"], ["pending", "Pending"], ["approved", "Approved"], ["rejected", "Rejected"]] as const} />
        <button type="button" className="sd-btn is-primary sd-row-action" onClick={() => setForm({})}><Plus size={18} />{tr("Record Stock Out")}</button>
      </div>
      <div className="sd-records-head"><h3>{tr("Stock Out Records")}</h3><span>{tr("Recent records")}</span></div>
      {rows.length ? (
        <div className="inventory-box dash-panel sd-table-card pv-stock-out">
     <div className="sd-table-scroll"><table className="sd-table">
     <thead><tr>{["Reference","Item","Reason","Date","Status","Quantity","Actions"].map(h=><th key={h}>{tr(h)}</th>)}</tr></thead>
     <tbody>{rows.map(r=><tr className="sd-record" key={r.id}>
       <td className="sd-ref">{r.ref}</td>
       <td translate="no">{r.lines.map(l=>l.name).join(" / ")}</td>
       <td>{tr(r.reason)}</td><td>{dayLabel(r.date)}</td>
       <td><StatusBadge status={r.status} tr={tr}/></td>
       <td>{r.lines.map(l=>countLabel(s,l.qty,l.unit || s.products.find(p=>p.id===l.productId)?.unit)).join(" / ")}</td>
       <td className="is-actions"><button type="button" className="sd-btn is-ghost is-small" onClick={()=>setView(r.id)}>{tr("View Details")}<ArrowRight size={15}/></button></td>
     </tr>)}</tbody></table></div></div>
      ) : (
        <div className="inventory-box dash-panel sd-empty"><p>{s.stockOuts.length ? tr("No records match") : tr("No stock out recorded yet")}</p></div>
      )}
      {form && <StockOutForm s={s} tr={tr} money={money} shop={shop} id={form.id} reasons={stockOutReasons(settings.stockDocs?.reasons)} approval={settings.stockDocs?.approval !== false}
        batches={settings.stockDocs?.batches !== false} units={settings.stockDocs?.units !== false} onClose={() => setForm(null)} onSaved={(id) => { setForm(null); setView(id); }} />}
      {view && byId(view) && !form && <StockOutView s={s} tr={tr} money={money} shop={shop} r={byId(view)!} onClose={() => setView(null)} onEdit={() => setForm({ id: view })} onPrint={() => setPrinting(view)} />}
      {printing && byId(printing) && <StockOutPrint s={s} tr={tr} money={money} shop={shop} r={byId(printing)!} onClose={() => setPrinting(null)} />}
    </div>
  );
}

function StockOutForm({ s, tr, money, shop, id, reasons, approval, batches, units, onClose, onSaved }: StockDocProps & { id?: string | undefined; reasons: string[]; approval: boolean; batches: boolean; units: boolean; onClose: () => void; onSaved: (id: string) => void }) {
  const old = id ? s.stockOuts.find((r) => r.id === id) : undefined;
  const [initial] = useState(() => outDraft(old));
  const [d, setD] = useState<OutDraft>(initial);
  const [leaving, setLeaving] = useState(false);
  const set = (patch: Partial<OutDraft>) => setD((x) => ({ ...x, ...patch }));
  const setLine = (k: string, patch: Partial<OutDraftLine>) => setD((x) => ({ ...x, lines: x.lines.map((l) => (l.key === k ? { ...l, ...patch } : l)) }));
  const dirty = JSON.stringify(d) !== JSON.stringify(initial);
  const close = () => (dirty ? setLeaving(true) : onClose());
  const storage = storageList(s);
  const approver = canApproveStock();
  const here = useMemo(() => erp.activeShop(s), [s]);
  const product = (pid: string) => s.products.find((p) => p.id === pid);
  const factor = (p: Product | undefined, unit: string) => {
    if (!p || !unit || unit === (p.unit || "")) return 1;
    return buyingUnits(s, p).includes(unit) ? (conversionFactor(s, unit, p.unit) ?? 1) : 1;
  };
  const lineValue = (l: OutDraftLine) => { const p = product(l.productId), q = num(l.qty); return p && Number.isFinite(q) ? q * factor(p, l.unit) * p.buy : 0; };
  const totalQty = d.lines.reduce((a, l) => a + (Number.isFinite(num(l.qty)) ? num(l.qty) : 0), 0);
  const total = d.lines.reduce((a, l) => a + lineValue(l), 0);
  const reasonList = d.reason && !reasons.includes(d.reason) ? [...reasons, d.reason] : reasons;

  const save = (mode: "draft" | "submit" | "approve") => {
    if (!d.lines.length) { toast.error(tr("Add at least one product")); return; }
    if (d.lines.some((l) => !(num(l.qty) > 0))) { toast.error(tr("Enter the quantity to remove for every product")); return; }
    if (d.reason === "Other" && !d.details.trim()) { toast.error(tr("Explain the reason in the detailed explanation")); return; }
    let saved: StockOutRecord | undefined;
    const msg = mode === "approve" ? "Stock out approved. Stock updated" : mode === "submit" ? "Submitted for approval. Stock has not changed" : "Saved as draft";
    const ok = run(() => erp.runErpTransaction(() => {
      saved = saveStockOut(outInput(d), { id, submit: mode !== "draft" });
      if (mode === "approve") saved = approveStockOut(saved.id);
    }), msg, tr);
    if (ok && saved) onSaved(saved.id);
  };

  return (
    <GlassPage label={tr(old ? "Edit Stock Out" : "Record Stock Out")} onClose={close}>
      <div className="sd-form">
        <div className="sd-form-head">
          <div><h2>{old ? `${tr("Edit Stock Out")} ${old.ref}` : tr("Record Stock Out")}</h2><p>{tr("Stock leaves only when the record is approved. Sales and POS remove their own stock.")}</p></div>
          <button type="button" className="sd-icon" aria-label={tr("Close")} data-glass-close onClick={close}><X size={20} /></button>
        </div>

        <Section title={tr("Stock Out Information")}>
          <div className="sd-grid">
            <Field label={tr("Reference Number")}><input className="inventory-input" readOnly value={old?.ref ?? tr("Assigned automatically when saved")} /></Field>
            <Field label={tr("Stock-out Date")} required><input type="date" className="inventory-input" value={d.date} max={today()} onChange={(e) => set({ date: e.target.value })} /></Field>
            <Field label={tr("Reason")} required>
              <select className="inventory-input" value={d.reason} onChange={(e) => set({ reason: e.target.value })}>
                <option value="">{tr("Choose a reason")}</option>
                {reasonList.map((r) => <option key={r} value={r}>{tr(r)}</option>)}
              </select>
            </Field>
            {storage.length > 0 && <Field label={tr("Warehouse / Storage Location")}>
              <select className="inventory-input" value={d.from} onChange={(e) => set({ from: e.target.value })}>
                <option value="">{tr("Shop stock")} · {shop}</option>
                {storage.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </Field>}
            <Field label={tr("Department or Destination")}><input className="inventory-input" value={d.destination} onChange={(e) => set({ destination: e.target.value })} placeholder={tr("Optional")} /></Field>
            <Field label={tr("Recipient or Responsible Person")}><input className="inventory-input" value={d.recipient} onChange={(e) => set({ recipient: e.target.value })} placeholder={tr("Optional")} /></Field>
          </div>
          {d.reason === "Transfer to Another Branch" && <p className="sd-note">{tr("To move stock so it arrives at another shop, use Returns & Transfers › New Transfer. This records it as leaving only.")}</p>}
        </Section>

        <Section title={tr("Products to Remove")} aside={<span className="sd-muted">{d.lines.length} {tr("products")}</span>}>
          <ProductAdder s={s} tr={tr} placeholder="Search or scan a product to add..." onPick={(p) => setD((x) => ({ ...x, lines: [...x.lines, { key: key(), productId: p.id, qty: "", unit: "", batch: "", serials: "" }] }))} />
          {d.lines.length > 0 && (
            <div className="sd-table-scroll">
              <table className="sd-table sd-lines">
                <thead><tr><th>{tr("Product")}</th><th className="is-num">{tr("Available")}</th><th className="is-num">{tr("Quantity to Remove")}</th>{units && <th>{tr("Unit")}</th>}
                  {batches && <th>{tr("Batch No.")}</th>}<th className="is-num">{tr("Cost Value")}</th><th /></tr></thead>
                <tbody>
                  {d.lines.map((l) => {
                    const p = product(l.productId), have = p ? availableAt(s, p, here, d.from || undefined) : 0;
                    const q = num(l.qty), over = p && Number.isFinite(q) && q * factor(p, l.unit) > have + 1e-9;
                    const choices = p && units ? buyingUnits(s, p) : [];
                    return (
                      <tr key={l.key} className={over ? "is-over" : undefined}>
                        <td className="sd-line-name"><strong translate="no">{p?.name ?? "—"}</strong><small>{p?.sku || p?.barcode || ""}</small>
                          {p?.serialTracked && <textarea className="inventory-input sd-serials" rows={1} value={l.serials} onChange={(e) => setLine(l.key, { serials: e.target.value })} placeholder={tr("Serial / IMEI numbers, one per line")} aria-label={tr("Serial / IMEI numbers")} />}</td>
                        <td className="is-num">{qtyText(have)} {p?.unit || "pcs"}</td>
                        <td className="is-num"><input className="inventory-input" inputMode="decimal" value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} aria-label={tr("Quantity to Remove")} aria-invalid={over || undefined} placeholder="0" />
                          {over && <small className="sd-error">{tr("More than available")}</small>}</td>
                        {units && <td>{choices.length > 1
                          ? <select className="inventory-input" value={l.unit || choices[0]} onChange={(e) => setLine(l.key, { unit: e.target.value === choices[0] ? "" : e.target.value })} aria-label={tr("Unit")}>{choices.map((u) => <option key={u} value={u}>{u}</option>)}</select>
                          : <span className="sd-muted">{p?.unit || "pcs"}</span>}</td>}
                        {batches && <td><input className="inventory-input" value={l.batch} onChange={(e) => setLine(l.key, { batch: e.target.value })} aria-label={tr("Batch No.")} placeholder={tr("Optional")} /></td>}
                        <td className="is-num">{money(lineValue(l))}</td>
                        <td><button type="button" className="sd-icon is-danger" aria-label={tr("Remove")} title={tr("Remove")} onClick={() => setD((x) => ({ ...x, lines: x.lines.filter((y) => y.key !== l.key) }))}><Trash2 size={16} /></button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="sd-totals">
            <span>{tr("Total Quantity")} <strong>{qtyText(totalQty)}</strong></span>
            <span>{tr("Total Stock Cost Value")} <strong>{money(total)}</strong></span>
          </div>
        </Section>

        <Section title={tr("Reason and Supporting Details")}>
          <div className="sd-grid">
            <Field label={tr("Detailed Explanation")} required={d.reason === "Other"} wide><textarea className="inventory-input" rows={2} value={d.details} onChange={(e) => set({ details: e.target.value })} placeholder={tr("What happened?")} /></Field>
            <Field label={tr("Reference Number (optional)")}><input className="inventory-input" value={d.reference} onChange={(e) => set({ reference: e.target.value })} placeholder={tr("e.g. incident or memo number")} /></Field>
            <Field label={tr("Additional Notes")} wide><textarea className="inventory-input" rows={2} value={d.notes} onChange={(e) => set({ notes: e.target.value })} placeholder={tr("Optional")} /></Field>
          </div>
          <div className="sd-files-row">
            <Attachments files={d.files} onChange={(files) => set({ files })} tr={tr} kind="support" label="Supporting Documents" />
            <Attachments files={d.files} onChange={(files) => set({ files })} tr={tr} kind="photo" label="Damage Photos" accept="image/*" capture />
          </div>
        </Section>

        <Section title={tr("Approval Information")}>
          <div className="sd-info-grid">
            <Info k={tr("Created By")} v={old ? `${old.user} · ${when(old.at)}` : erp.recordingUser()} />
            <Info k={tr("Submitted")} v={old?.submittedAt ? when(old.submittedAt) : ""} />
            <Info k={tr("Approval Status")} v={<StatusBadge status={old?.status ?? "draft"} tr={tr} />} />
            <Info k={tr("Approved By")} v={old?.decidedBy && old.status === "approved" ? old.decidedBy : ""} />
            <Info k={tr("Approval Date")} v={old?.decidedAt && old.status === "approved" ? when(old.decidedAt) : ""} />
          </div>
          {!approval && <p className="sd-note">{tr("Approval is switched off in Stock Setup: recording removes the stock at once.")}</p>}
        </Section>

        <div className="sd-form-foot">
          <button type="button" className="sd-btn is-ghost" data-glass-close onClick={close}>{tr("Close")}</button>
          <div>
            {(!old || old.status === "draft") && <button type="button" className="sd-btn is-secondary" onClick={() => save("draft")}>{tr("Save Draft")}</button>}
            {approval && <button type="button" className={`sd-btn ${approver ? "is-secondary" : "is-primary"}`} onClick={() => save("submit")}>{tr(old?.status === "pending" ? "Save Changes" : "Submit for Approval")}</button>}
            {(approver || !approval) && <button type="button" className="sd-btn is-primary" onClick={() => save("approve")}><CheckCircle2 size={18} />{tr(approval ? "Approve Now" : "Record Stock Out")}</button>}
          </div>
        </div>
      </div>
      {leaving && <Ask tr={tr} title="Discard this stock out?" body="What you typed here will be lost." ok="Discard" danger onClose={() => setLeaving(false)} onOk={onClose} />}
    </GlassPage>
  );
}

function StockOutView({ s, tr, money, shop, r, onClose, onEdit, onPrint }: StockDocProps & { r: StockOutRecord; onClose: () => void; onEdit: () => void; onPrint: () => void }) {
  const approver = canApproveStock();
  const [asking, setAsking] = useState<"approve" | "reject" | "cancel" | "submit" | null>(null);
  const act = (fn: () => unknown, ok: string) => { if (run(fn, ok, tr)) setAsking(null); };
  return (
    <GlassPage label={`${tr("Stock Out")} ${r.ref}`} onClose={onClose}>
      <div className="sd-form">
        <div className="sd-form-head">
          <div><h2>{r.ref} <StatusBadge status={r.status} tr={tr} /></h2><p>{tr(r.reason)} · {dayLabel(r.date)}</p></div>
          <button type="button" className="sd-icon" aria-label={tr("Close")} data-glass-close><X size={20} /></button>
        </div>
        <div className="sd-info-grid">
          <Info k={tr("Date and Time")} v={`${dayLabel(r.date)} · ${when(r.at)}`} />
          <Info k={tr("Warehouse / Storage Location")} v={docPlace(s, r, r.from, shop)} />
          <Info k={tr("Reason")} v={tr(r.reason)} />
          <Info k={tr("Recipient / Destination")} v={[r.recipient, r.destination].filter(Boolean).join(" · ")} />
          <Info k={tr("Reference Number")} v={r.reference} />
          <Info k={tr("Created By")} v={`${r.user} · ${when(r.at)}`} />
          <Info k={tr("Submitted")} v={r.submittedAt ? when(r.submittedAt) : ""} />
          <Info k={tr(r.status === "rejected" ? "Rejected By" : "Approved By")} v={r.decidedBy && (r.status === "approved" || r.status === "rejected" || r.cancelled) ? `${r.decidedBy} · ${when(r.decidedAt)}` : ""} />
          {r.rejectReason && <Info k={tr("Rejection Reason")} v={r.rejectReason} />}
          {r.cancelled && <Info k={tr("Cancelled")} v={`${r.cancelled.user} · ${when(r.cancelled.at)} · ${r.cancelled.reason}`} />}
        </div>
        <Section title={tr("Products Removed")}>
          <div className="sd-table-scroll">
            <table className="sd-table">
              <thead><tr><th>{tr("Product")}</th><th className="is-num">{tr("Quantity")}</th><th className="is-num">{tr("Unit Cost")}</th><th className="is-num">{tr("Cost Value")}</th><th>{tr("Batch / Serial")}</th></tr></thead>
              <tbody>{r.lines.map((l, i) => (
                <tr key={i}>
                  <td className="sd-line-name"><strong translate="no">{l.name}</strong><small>{l.sku ?? ""}</small></td>
                  <td className="is-num">{qtyText(l.qty)} {l.unit ?? s.products.find((p) => p.id === l.productId)?.unit ?? ""}</td>
                  <td className="is-num">{money(l.cost)}</td><td className="is-num">{money(l.qty * l.cost)}</td>
                  <td>{[l.batch, ...(l.serials ?? [])].filter(Boolean).join(", ") || "—"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="sd-totals"><span>{tr("Total Quantity")} <strong>{qtyText(r.totalQty)}</strong></span><span>{tr("Total Stock Cost Value")} <strong>{money(r.total)}</strong></span></div>
        </Section>
        {(r.details || r.notes) && <Section title={tr("Notes")}>{r.details && <p className="sd-pre">{r.details}</p>}{r.notes && <p className="sd-pre sd-muted">{r.notes}</p>}</Section>}
        <Section title={tr("Supporting Documents")}><FileList files={r.files} tr={tr} /></Section>
        <Section title={tr("Activity History")}><History events={r.history} tr={tr} /></Section>
        <div className="sd-form-foot">
          <div>
            {(r.status === "draft" || r.status === "pending") && <button type="button" className="sd-btn is-ghost" onClick={onEdit}><Pencil size={16} />{tr("Edit")}</button>}
            {(r.status === "draft" || r.status === "pending" || (r.status === "approved" && approver)) && <button type="button" className="sd-btn is-danger" onClick={() => setAsking("cancel")}><Ban size={16} />{tr(r.status === "approved" ? "Reverse Stock Out" : "Cancel Request")}</button>}
          </div>
          <div>
            <button type="button" className="sd-btn is-secondary" onClick={onPrint}><Printer size={16} />{tr("Print / Download")}</button>
            {r.status === "draft" && <button type="button" className="sd-btn is-secondary" onClick={() => act(() => saveStockOut(outInput(outDraft(r)), { id: r.id, submit: true }), "Submitted for approval. Stock has not changed")}>{tr("Submit for Approval")}</button>}
            {r.status === "pending" && approver && <button type="button" className="sd-btn is-danger" onClick={() => setAsking("reject")}><XCircle size={16} />{tr("Reject")}</button>}
            {(r.status === "pending" || r.status === "draft") && approver && <button type="button" className="sd-btn is-primary" onClick={() => setAsking("approve")}><CheckCircle2 size={18} />{tr("Approve")}</button>}
          </div>
        </div>
      </div>
      {asking === "approve" && <Ask tr={tr} title={`${tr("Approve")} ${r.ref}`} body="The stock on this record will be removed now. This can't be done twice." ok="Approve" onClose={() => setAsking(null)} onOk={() => act(() => approveStockOut(r.id), "Stock out approved. Stock updated")} />}
      {asking === "reject" && <Ask tr={tr} title={`${tr("Reject")} ${r.ref}`} reason danger ok="Reject" body="Nothing in stock changes." onClose={() => setAsking(null)} onOk={(why) => act(() => rejectStockOut(r.id, why), "Stock out rejected")} />}
      {asking === "cancel" && <Ask tr={tr} title={`${tr(r.status === "approved" ? "Reverse Stock Out" : "Cancel Request")} ${r.ref}`} reason danger ok={r.status === "approved" ? "Reverse Stock Out" : "Cancel Request"}
        body={r.status === "approved" ? "The removed stock will be put back, with the reversal recorded in Stock History." : "Nothing in stock changes."}
        onClose={() => setAsking(null)} onOk={(why) => act(() => cancelStockOut(r.id, why), r.status === "approved" ? "Stock out reversed. Stock returned" : "Request cancelled")} />}
    </GlassPage>
  );
}

function StockOutPrint({ s, tr, money, shop, r, onClose }: StockDocProps & { r: StockOutRecord; onClose: () => void }) {
  const title = `${tr("Stock Out")} ${r.ref}`;
  const pdf = () => void sharePdfTable(title, [tr(r.reason), dayLabel(r.date), tr(STATUS_TEXT[r.status] ?? r.status)].join(" · "),
    [tr("Product"), tr("Qty"), tr("Unit Cost"), tr("Cost Value")],
    [...r.lines.map((l) => [l.name, `${qtyText(l.qty)} ${l.unit ?? ""}`.trim(), money(l.cost), money(l.qty * l.cost)]), [tr("Total"), qtyText(r.totalQty), "", money(r.total)]]);
  return (
    <PrintPreview title={title} onClose={onClose} actions={<button type="button" className="sd-btn is-secondary w-full" onClick={pdf}><Download size={16} />{tr("Download PDF")}</button>}>
      <DocHead shop={shop} title={title} />
      <DocLine k={tr("Status")} v={tr(STATUS_TEXT[r.status] ?? r.status)} />
      <DocLine k={tr("Date")} v={dayLabel(r.date)} />
      <DocLine k={tr("Reason")} v={tr(r.reason)} />
      <DocLine k={tr("Location")} v={docPlace(s, r, r.from, shop)} />
      {(r.recipient || r.destination) && <DocLine k={tr("Recipient / Destination")} v={[r.recipient, r.destination].filter(Boolean).join(" · ")} />}
      <DocRule />
      {r.lines.map((l, i) => <DocLine key={i} k={`${l.name} × ${qtyText(l.qty)} ${l.unit ?? ""}`} v={money(l.qty * l.cost)} />)}
      <DocRule />
      <DocLine k={tr("Total Stock Cost Value")} v={money(r.total)} bold />
      <DocRule />
      <DocLine k={tr("Created By")} v={r.user} />
      {r.decidedBy && <DocLine k={tr(r.status === "rejected" ? "Rejected By" : "Approved By")} v={`${r.decidedBy} · ${when(r.decidedAt)}`} />}
    </PrintPreview>
  );
}
