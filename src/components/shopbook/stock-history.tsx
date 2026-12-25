// Inventory › Products & Stock › Stock History (2.4): the read-only audit trail of every stock movement. Nothing here changes stock;
// corrections go through Stock Adjustment (2.5) or each document's own reversal. Compact horizontal records, no KPI cards.
import { useMemo, useState } from "react";
import { ArrowRight, Download, FileText, Printer, Search, X } from "lucide-react";
import { GlassPage } from "./glass-page";
import { DocHead, DocLine, PrintPreview } from "./print";
import { Receipt } from "./selling";
import { FileList, History, Info, Section, StatusBadge, locationName, storageList } from "./stock-docs-ui";
import { countLabel } from "@/lib/catalog";
import { download, downloadBlob } from "@/lib/download";
import { MAIN_LOCATION, methodLabel, payLines, type ErpState, type Movement } from "@/lib/erp";
import { purchaseBalance } from "@/lib/finance";
import { moneyFormatter } from "@/lib/money-format";
import { csvText } from "@/lib/product-export";
import { textPdf } from "@/lib/simple-pdf";
import {
  matchesMovement, movementRef, stockDocuments, stockFilters, stockPapers, type StockDocument, type StockFilter, type StockPaper,
} from "@/lib/stock-history";

type Context = {
  s: ErpState;
  tr: (key: string) => string;
  cur: string;
  shop: string;
};

const PAGE = 50;
const dateTime = (at: number) => new Date(at).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
/** Short date and time for the movement rows (owner, 2026-12-22): 22/12/26 14:05. The details view keeps the long form. */
const shortDateTime = (at: number) => {
  const d = new Date(at), two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${two(d.getFullYear() % 100)} ${two(d.getHours())}:${two(d.getMinutes())}`;
};
const dayKey = (at: number) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const signed = (qty: number) => (qty > 0 ? "+" + qty : String(qty));

/** The words for a movement type; a STOCK OUT made by a supplier return reads as one. */
function typeLabel(m: Movement, doc?: StockDocument) {
  if (doc?.kind === "Supplier Returns") return "Supplier Return";
  switch (m.type) {
    case "OPENING": return "Opening Stock";
    case "PURCHASE": return "Purchase";
    case "STOCK IN": return "Stock In";
    case "SALE": return "Sale";
    case "STOCK OUT": return "Stock Out";
    case "ADJUSTMENT": return "Adjustment";
    case "RETURN": return "Customer Return";
    case "TRANSFER OUT": return "Transfer Out";
    case "TRANSFER IN": return "Transfer In";
    case "TRANSFER CANCEL": return "Transfer Cancelled";
  }
}
const typeTone = (m: Movement) => (m.type.startsWith("TRANSFER") ? "transfer" : m.type === "ADJUSTMENT" ? "adjust" : m.qty > 0 ? "in" : "out");
const placeOf = (s: ErpState, m: Movement, shop: string) => locationName(s, m.locationId ?? MAIN_LOCATION, shop);

/** Sale, purchase and return records open as they were recorded. */
function StockSource({ doc, s, shop, cur, tr, close }: Context & { doc: StockDocument; close: () => void }) {
  const money = moneyFormatter(cur).exact;
  const title = tr(doc.kind) + " · " + doc.record.ref;
  return (
    <GlassPage label={title} onClose={close} narrow>
      <div className="grid gap-3">
        <div className="flex items-center justify-between">
          <h3>{title}</h3>
          <button type="button" onClick={close} aria-label={tr("Close")} data-glass-close><X /></button>
        </div>
        {doc.kind === "Sale" ? (
          <Receipt sale={doc.record} s={s} money={money} tr={tr} shop={shop} />
        ) : (
          <>
            <DocLine k={tr("Date & Time")} v={dateTime(doc.record.at)} />
            <DocLine k={tr("Recorded By")} v={doc.record.user || "—"} />
            {doc.kind === "Purchase" ? (
              <DocLine k={tr("Supplier")} v={s.suppliers.find(x => x.id === doc.record.supplierId)?.name ?? "—"} />
            ) : (
              <DocLine k={tr("Reference")} v={doc.kind === "Sale Return" ? doc.record.saleRef : doc.record.purchaseRef} />
            )}
            <div className="divide-y divide-border">
              {doc.record.items.map((item, index) => (
                <div key={index} className="flex justify-between gap-3 py-2">
                  <span>{item.name} × {item.qty}</span>
                  <span>{money("cost" in item ? item.cost * item.qty : item.amount)}</span>
                </div>
              ))}
            </div>
            {doc.kind === "Purchase" ? (
              <>
                <DocLine k={tr("Total")} v={money(doc.record.total)} bold />
                {payLines(s, doc.record.pay).map(([m, amount]) =>
                  <DocLine key={m} k={methodLabel(m, s, tr)} v={money(amount)} />)}
                {doc.record.cancelled
                  ? <DocLine k={tr("Cancelled")} v={doc.record.cancelled.reason} />
                  : <DocLine k={tr("Balance")} v={money(purchaseBalance(s, doc.record))} />}
                {doc.record.note && <p>{doc.record.note}</p>}
              </>
            ) : (
              <>
                <DocLine k={tr("Refund") + " · " + methodLabel(doc.record.refund, s, tr)} v={money(doc.record.amount)} bold />
                {doc.kind === "Supplier Returns" && doc.record.reason && <p>{doc.record.reason}</p>}
              </>
            )}
          </>
        )}
      </div>
    </GlassPage>
  );
}

/** Cost per stock unit as recorded on the movement's own document, or the product's buying price now when no document says. */
function unitCost(s: ErpState, m: Movement, doc?: StockDocument, paper?: StockPaper): { cost: number; recorded: boolean } | undefined {
  const line = paper?.record.lines.find((l) => l.productId === m.productId);
  if (line && "cost" in line) {
    const unit = "unit" in line && line.unit && paper?.kind !== "Stock Adjustment" ? line.unit : undefined;
    if (!unit) return { cost: line.cost, recorded: true };
  }
  if (doc?.kind === "Purchase") { const i = doc.record.items.find((x) => x.productId === m.productId); if (i) return { cost: i.cost, recorded: true }; }
  const p = s.products.find((x) => x.id === m.productId);
  return p ? { cost: p.buy, recorded: false } : undefined;
}

function MovementDetails({ ctx, m, doc, paper, onSource, close }: { ctx: Context; m: Movement; doc?: StockDocument | undefined; paper?: StockPaper | undefined; onSource: () => void; close: () => void }) {
  const { s, tr, shop, cur } = ctx;
  const money = moneyFormatter(cur).exact;
  const p = s.products.find((x) => x.id === m.productId);
  const unit = p?.unit;
  const cost = unitCost(s, m, doc, paper);
  const line = paper?.record.lines.find((l) => l.productId === m.productId);
  const ref = movementRef(m);
  return (
    <GlassPage label={`${tr("Stock Movement")} ${ref}`} onClose={close}>
      <div className="sd-form">
        <div className="sd-form-head">
          <div><h2>{ref} <span className={`sh-type is-${typeTone(m)}`}>{tr(typeLabel(m, doc))}</span></h2><p>{tr("Read-only record. Stock History never changes stock.")}</p></div>
          <button type="button" className="sd-icon" aria-label={tr("Close")} data-glass-close><X size={20} /></button>
        </div>
        <div className="sd-info-grid">
          <Info k={tr("Movement Reference")} v={ref} />
          <Info k={tr("Product")} v={<span translate="no">{[p?.name ?? tr("Deleted product"), p?.sku || p?.barcode].filter(Boolean).join(" · ")}</span>} />
          <Info k={tr("Movement Type")} v={tr(typeLabel(m, doc))} />
          <Info k={tr("Quantity")} v={<span className={`sh-qty is-${m.qty > 0 ? "in" : "out"}`}>{signed(m.qty)} {unit || "pcs"}</span>} />
          <Info k={tr("Previous Stock")} v={countLabel(s, m.prev, unit)} />
          <Info k={tr("New Stock")} v={countLabel(s, m.next, unit)} />
          <Info k={tr("Date & Time")} v={dateTime(m.at)} />
          <Info k={tr("Warehouse / Branch")} v={placeOf(s, m, shop)} />
          <Info k={tr("Source Transaction")} v={m.source ? (doc
            ? <button type="button" className="sd-ref" onClick={onSource}>{m.source}</button>
            : paper ? <>{m.source} · {tr(paper.kind)} <StatusBadge status={paper.record.status} tr={tr} /></> : m.source) : ""} />
          <Info k={tr("Reason")} v={m.reason} />
          <Info k={tr("User Responsible")} v={m.user} />
          {cost && <Info k={tr(cost.recorded ? "Unit Cost" : "Unit Cost (current buying price)")} v={`${money(cost.cost)} · ${tr("Value")} ${money(Math.abs(m.qty) * cost.cost)}`} />}
          {(m.batch || m.expiry) && <Info k={tr("Batch / Expiry")} v={[m.batch, m.expiry].filter(Boolean).join(" · ")} />}
          {line && "method" in line && <Info k={tr("Adjustment Method")} v={line.method === "count" ? `${tr("Physical Stock Count")} · ${tr("Counted")} ${line.counted}` : tr(line.method === "increase" ? "Increase Stock" : "Decrease Stock")} />}
        </div>
        <Section title={tr("Related Documents")}>
          {doc && <p><button type="button" className="sd-ref" onClick={onSource}>{tr(doc.kind)} · {doc.record.ref}</button></p>}
          {paper ? <FileList files={paper.record.files} tr={tr} /> : !doc && <p className="sd-muted">{tr("No documents attached")}</p>}
        </Section>
        <Section title={tr("Audit Information")}>
          <div className="sd-info-grid">
            <Info k={tr("Recorded By")} v={m.user} />
            <Info k={tr("Recorded At")} v={dateTime(m.at)} />
            <Info k={tr("Record ID")} v={m.id} />
          </div>
          {paper && <History events={paper.record.history} tr={tr} />}
        </Section>
        <div className="sd-form-foot"><span /><button type="button" className="sd-btn is-ghost" data-glass-close>{tr("Close")}</button></div>
      </div>
    </GlassPage>
  );
}

export function StockHistoryScreen(ctx: Context) {
  const { s, tr, shop } = ctx;
  const [filter, setFilter] = useState<StockFilter>("All Movements");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [place, setPlace] = useState("");
  const [user, setUser] = useState("");
  const [productId, setProductId] = useState<string>();
  const [viewId, setViewId] = useState<string>();
  const [sourceId, setSourceId] = useState<string>();
  const [print, setPrint] = useState<"print" | "pdf">();
  const [limit, setLimit] = useState(PAGE);
  const products = useMemo(() => new Map(s.products.map(p => [p.id, p])), [s.products]);
  const resolve = useMemo(() => stockDocuments(s), [s]);
  const paperOf = useMemo(() => stockPapers(s), [s]);
  const places = useMemo(() => [...new Set(s.movements.map(m => m.locationId ?? MAIN_LOCATION))], [s.movements]);
  const users = useMemo(() => [...new Set(s.movements.map(m => m.user).filter(Boolean))].sort(), [s.movements]);
  const moves = useMemo(() => {
    const term = q.trim().toLowerCase();
    return s.movements.filter(m => {
      if (productId && m.productId !== productId) return false;
      if ((from && dayKey(m.at) < from) || (to && dayKey(m.at) > to)) return false;
      if (place && (m.locationId ?? MAIN_LOCATION) !== place) return false;
      if (user && m.user !== user) return false;
      const p = products.get(m.productId);
      if (categoryId && p?.categoryId !== categoryId) return false;
      if (!matchesMovement(filter, m, filter === "Returns" || filter === "Stock Out" ? resolve(m) : undefined)) return false;
      if (!term) return true;
      return [p?.name, p?.sku, p?.barcode, m.source, m.reason, m.user, movementRef(m)].some(v => v?.toLowerCase().includes(term));
    });
  }, [s.movements, products, productId, filter, q, from, to, place, user, categoryId, resolve]);
  const shown = moves.slice(0, limit);
  const viewing = viewId ? s.movements.find(m => m.id === viewId) : undefined;
  const source = sourceId ? s.movements.find(m => m.id === sourceId) : undefined;
  const doc = source && resolve(source);
  const productName = (id: string) => products.get(id)?.name || tr("Deleted product");
  const title = tr("Stock History");
  const period = from || to ? `${from || "…"} - ${to || "…"}` : tr("All time");
  const summary = [period, productId && productName(productId), tr(filter), q.trim(), moves.length + " " + tr("entries")].filter(Boolean).join(" · ");
  const filename = "stock-history-" + new Date().toISOString().slice(0, 10);
  const reportLines = (m: Movement) => [
    [movementRef(m), dateTime(m.at), tr(typeLabel(m, resolve(m))), m.source].filter(Boolean).join(" · "),
    [productName(m.productId), products.get(m.productId)?.sku].filter(Boolean).join(" · "),
    [tr("Before") + ": " + m.prev, tr("Quantity") + ": " + signed(m.qty), tr("After") + ": " + countLabel(s, m.next, products.get(m.productId)?.unit)].join(" · "),
    [tr("Recorded By") + ": " + (m.user || "-"), m.reason].filter(Boolean).join(" · "),
  ];
  function savePdf() {
    const body = [shop, summary, ...moves.map(m => reportLines(m).join("\n"))].join("\n\n");
    // The built-in PDF font only supports Latin-1. Preserve other scripts via browser print.
    if (/[^\u0000-\u00ff]/.test(title + body)) { setPrint("pdf"); return; }
    const bytes = textPdf(title, body);
    downloadBlob(new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" }), filename + ".pdf");
  }
  function saveCsv() {
    const head = ["Reference", "Date", "Type", "Product", "SKU", "Qty", "Before", "After", "Location", "Source", "Reason", "User"];
    const rows = moves.map(m => [movementRef(m), new Date(m.at).toISOString(), m.type, productName(m.productId), products.get(m.productId)?.sku ?? "",
      m.qty, m.prev, m.next, placeOf(s, m, shop), m.source ?? "", m.reason ?? "", m.user ?? ""]);
    download(filename + ".csv", csvText(head, rows));
  }
  const reset = () => setLimit(PAGE);
  return (
    <div className="sd-page inv-stock-history">
      <header className="sd-head">
        <div><h2>{title}</h2><p>{tr("Track every inventory movement.")}</p></div>
      </header>
      <div className="sd-toolbar is-one-row">
        <div className="inventory-search sd-search"><Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input value={q} onChange={(e) => { setQ(e.target.value); reset(); }} placeholder={tr("Search product, reference, SKU or user…")} aria-label={tr("Search product, reference, SKU or user…")} />
          {q && <button type="button" className="inventory-search-clear" aria-label={tr("Clear")} onClick={() => setQ("")}><X className="h-3.5 w-3.5" /></button>}
        </div>
        <label className="sd-filter"><span>{tr("From")}</span><input type="date" className="inventory-input" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); reset(); }} /></label>
        <label className="sd-filter"><span>{tr("To")}</span><input type="date" className="inventory-input" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); reset(); }} /></label>
        {s.categories.length > 0 && <label className="sd-filter"><span>{tr("Category")}</span>
          <select className="inventory-input" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); reset(); }}>
            <option value="">{tr("All categories")}</option>
            {s.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>}
        <label className="sd-filter"><span>{tr("Movement Type")}</span>
          <select className="inventory-input" aria-label={tr("Movement type")} value={filter} onChange={(e) => { setFilter(e.target.value as StockFilter); reset(); }}>
            {stockFilters.map(f => <option key={f} value={f}>{tr(f)}</option>)}
          </select>
        </label>
        {(places.length > 1 || storageList(s).length > 0) && <label className="sd-filter"><span>{tr("Warehouse / Branch")}</span>
          <select className="inventory-input" value={place} onChange={(e) => { setPlace(e.target.value); reset(); }}>
            <option value="">{tr("All locations")}</option>
            {places.map(id => <option key={id} value={id}>{locationName(s, id, shop)}</option>)}
          </select>
        </label>}
        {users.length > 1 && <label className="sd-filter"><span>{tr("User")}</span>
          <select className="inventory-input" value={user} onChange={(e) => { setUser(e.target.value); reset(); }}>
            <option value="">{tr("All users")}</option>
            {users.map(u => <option key={u} value={u}>{u}</option>)}
          </select>
        </label>}
      </div>
      {productId && <div className="flex items-center gap-3">
        <strong translate="no">{productName(productId)}</strong>
        <button type="button" className="flex items-center gap-1 underline" onClick={() => setProductId(undefined)}>
          <X size={14} />{tr("All Products")}
        </button>
      </div>}
      <div className="sd-records-head">
        <h3>{tr("Stock Movements")}</h3>
        <div className="sh-actions">
          <span>{moves.length} {tr("entries")}</span>
          <button type="button" className="sd-icon" disabled={!moves.length} title={tr("Print")} aria-label={tr("Print")} onClick={() => setPrint("print")}><Printer size={16} /></button>
          <button type="button" className="sd-icon" disabled={!moves.length} title="PDF" aria-label="PDF" onClick={savePdf}><FileText size={16} /></button>
          <button type="button" className="sd-icon" disabled={!moves.length} title={tr("Export CSV")} aria-label={tr("Export CSV")} onClick={saveCsv}><Download size={16} /></button>
        </div>
      </div>
      {moves.length ? (
        /* All movements in one glass panel with column headings; each movement is one row (owner, 2026-12-22). */
        <div className="sh-table">
        <div className="sh-row sh-row-head" aria-hidden="true">
          <span>{tr("Date & Time")}</span><span>{tr("Reference")}</span><span>{tr("Product")}</span><span>{tr("Stock")}</span><span>{tr("Type")}</span><span className="sh-qty">{tr("Quantity")}</span><span />
        </div>
        <ul className="sd-records" aria-label={tr("Stock Movements")}>
          {shown.map(m => {
            const linked = resolve(m);
            const unit = products.get(m.productId)?.unit;
            return (
              /* One row per movement (owner, 2026-12-22): date & time · MOV ref · product · stock before → after · type and source · signed qty · View Details. */
              <li key={m.id} className="sd-record sh-record sh-row">
                <span className="sh-when" title={dateTime(m.at)}>{shortDateTime(m.at)}</span>
                <span className="sd-ref">{movementRef(m)}</span>
                <button type="button" className="sh-product" translate="no" title={`${productName(m.productId)} · ${tr("Show only this product")}`} onClick={() => { setProductId(m.productId); setQ(""); setFilter("All Movements"); reset(); }}>{productName(m.productId)}</button>
                <span className="sh-stock">{countLabel(s, m.prev, unit)} → {countLabel(s, m.next, unit)}</span>
                <span className="sh-kind"><span className={`sh-type is-${typeTone(m)}`}>{tr(typeLabel(m, linked))}</span>{m.source ? <span className="sh-source" title={m.source}>{m.source}</span> : null}</span>
                <span className={`sh-qty is-${m.qty > 0 ? "in" : "out"}`}>{signed(m.qty)} {unit || "pcs"}</span>
                <button type="button" className="sd-btn is-ghost is-small sh-view" onClick={() => setViewId(m.id)}>{tr("View Details")}<ArrowRight size={15} /></button>
              </li>
            );
          })}
        </ul>
        </div>
      ) : (
        <div className="inventory-box dash-panel sd-empty"><p>{tr("No stock movements found")}</p></div>
      )}
      {moves.length > shown.length && <div className="sh-more">
        <button type="button" className="sd-btn is-secondary" onClick={() => setLimit(n => n + PAGE)}>{tr("Show more")} ({moves.length - shown.length})</button>
      </div>}
      {viewing && !doc && <MovementDetails ctx={ctx} m={viewing} doc={resolve(viewing)} paper={paperOf(viewing)} onSource={() => setSourceId(viewing.id)} close={() => setViewId(undefined)} />}
      {doc && <StockSource {...ctx} doc={doc} close={() => setSourceId(undefined)} />}
      {print && <PrintPreview title={print === "pdf" ? "Save as PDF" : "Stock History"} onClose={() => setPrint(undefined)}
        actions={print === "pdf" ? <p>{tr("Tap Print, then choose “Save as PDF” as the printer.")}</p> : undefined}>
        <DocHead shop={shop} title={title} />
        <p>{summary}</p>
        {moves.map(m => <div key={m.id} className="break-inside-avoid border-b border-dashed py-2 wrap-anywhere">
          {reportLines(m).map((line, index) => <p key={index}>{line}</p>)}
        </div>)}
      </PrintPreview>}
    </div>
  );
}
