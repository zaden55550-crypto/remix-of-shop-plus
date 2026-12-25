// Inventory › Products & Stock › Stock Adjustment (2.5). Screens only: every change goes through src/lib/stock-docs.ts, where stock moves
// once, on approval, as ADJUSTMENT movements that Stock History (2.4) lists. Forms and details float through GlassPage; printing goes
// through PrintPreview. Compact horizontal records, no KPI cards (owner's specification).
import { useMemo, useState } from "react";
import { ArrowRight, Ban, CheckCircle2, Download, Pencil, Plus, Printer, Search, Trash2, X, XCircle } from "lucide-react";
import { toast } from "sonner";
import * as erp from "@/lib/erp";
import type { AdjustMethod, DocFile, ErpState, StockAdjustment } from "@/lib/erp";
import {
  ADJUSTMENT_REASONS, adjustDelta, approveAdjustment, availableAt, canApproveStock, cancelAdjustment, findAdjustments, rejectAdjustment, saveAdjustment,
  type AdjustmentFilter,
} from "@/lib/stock-docs";
import { GlassPage } from "./glass-page";
import { DocHead, DocLine, DocRule, PrintPreview, sharePdfTable } from "./print";
import {
  Ask, Attachments, Field, FileList, History, Info, ProductAdder, Section, STATUS_TEXT, StatusBadge, dayLabel, locationName, run, storageList, when,
  type StockDocProps,
} from "./stock-docs-ui";

type Tr = (t: string) => string;
const today = () => new Date().toISOString().slice(0, 10);
const qtyText = (n: number) => String(erp.roundQty(n));
const signed = (n: number) => (n > 0 ? `+${qtyText(n)}` : qtyText(n));
const num = (v: string) => (v.trim() === "" ? Number.NaN : Number(v));
const key = () => Math.random().toString(36).slice(2, 10);
const METHOD_TEXT: Record<AdjustMethod, string> = { increase: "Increase Stock", decrease: "Decrease Stock", count: "Physical Stock Count" };
const place = (s: ErpState, r: StockAdjustment, shop: string) => (r.from ? locationName(s, r.from, shop) : locationName(s, r.locationId ?? erp.MAIN_LOCATION, shop));
/** Stock before and after: as applied once approved, otherwise as it would be from the stock seen when saved. */
const beforeAfter = (l: StockAdjustment["lines"][number]): [number, number] => (l.prev !== undefined && l.next !== undefined ? [l.prev, l.next] : [l.system, erp.roundQty(l.system + l.delta)]);

type Line = { key: string; productId: string; method: AdjustMethod; qty: string; counted: string; reason: string };
type Draft = { date: string; from: string; reason: string; explanation: string; reference: string; notes: string; lines: Line[]; files: DocFile[] };
function draftOf(r?: StockAdjustment): Draft {
  return {
    date: r?.date ?? today(), from: r?.from ?? "", reason: r?.reason ?? "", explanation: r?.explanation ?? "", reference: r?.reference ?? "", notes: r?.notes ?? "", files: r?.files ?? [],
    lines: (r?.lines ?? []).map((l) => ({ key: key(), productId: l.productId, method: l.method, qty: l.method === "count" ? "" : qtyText(Math.abs(l.delta)),
      counted: l.counted === undefined ? "" : qtyText(l.counted), reason: l.reason === r?.reason ? "" : l.reason })),
  };
}
const inputOf = (d: Draft) => ({
  date: d.date, from: d.from || undefined, reason: d.reason, explanation: d.explanation, reference: d.reference, notes: d.notes, files: d.files,
  lines: d.lines.map((l) => ({ productId: l.productId, method: l.method, qty: l.method === "count" ? undefined : num(l.qty), counted: l.method === "count" ? num(l.counted) : undefined, reason: l.reason || undefined })),
});

export function StockAdjustmentPage({ s, tr, money, shop, reviewRef }: StockDocProps) {
  const [status, setStatus] = useState<AdjustmentFilter>("all");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [at, setAt] = useState("");
  const [direction, setDirection] = useState<"" | "increase" | "decrease">("");
  const [categoryId, setCategoryId] = useState("");
  const [form, setForm] = useState<{ id?: string } | null>(null);
  const [view, setView] = useState<string | null>(() => s.stockAdjustments.find(r => r.ref === reviewRef)?.id ?? null);
  const [printing, setPrinting] = useState<string | null>(null);
  const list = s.stockAdjustments ?? [];
  const rows = findAdjustments(s, { status, text: q, from, to, at, direction, categoryId });
  const storage = storageList(s);
  const byId = (id: string) => list.find((r) => r.id === id);
  return (
    <div className="sd-page">
      <header className="sd-head">
        <div><h2>{tr("Stock Adjustment")}</h2><p>{tr("Correct and reconcile inventory quantities.")}</p></div>
      </header>
      <div className="sd-toolbar is-one-row">
        <div className="inventory-search sd-search"><Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search product, reference or reason…")} aria-label={tr("Search product, reference or reason…")} />
          {q && <button type="button" className="inventory-search-clear" aria-label={tr("Clear")} onClick={() => setQ("")}><X className="h-3.5 w-3.5" /></button>}
        </div>
        <label className="sd-filter"><span>{tr("From")}</span><input type="date" className="inventory-input" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="sd-filter"><span>{tr("To")}</span><input type="date" className="inventory-input" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="sd-filter"><span>{tr("Increase / Decrease")}</span>
          <select className="inventory-input" value={direction} onChange={(e) => setDirection(e.target.value as typeof direction)}>
            <option value="">{tr("Both")}</option>
            <option value="increase">{tr("Increase (+)")}</option>
            <option value="decrease">{tr("Decrease (-)")}</option>
          </select>
        </label>
        {s.categories.length > 0 && <label className="sd-filter"><span>{tr("Category")}</span>
          <select className="inventory-input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">{tr("All categories")}</option>
            {s.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>}
        {storage.length > 0 && <label className="sd-filter"><span>{tr("Warehouse / Branch")}</span>
          <select className="inventory-input" value={at} onChange={(e) => setAt(e.target.value)}>
            <option value="">{tr("All locations")}</option>
            <option value={erp.MAIN_LOCATION}>{tr("Shop stock")}</option>
            {storage.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>}
        <label className="sd-filter"><span>{tr("Status")}</span>
          <select className="inventory-input" aria-label={tr("Adjustment status")} value={status} onChange={(e) => setStatus(e.target.value as AdjustmentFilter)}>
            {([["all", "All"], ["pending", "Pending"], ["approved", "Approved"], ["rejected", "Rejected"]] as const).map(([v, l]) => <option key={v} value={v}>{tr(l)}</option>)}
          </select>
        </label>
        <button type="button" className="sd-btn is-primary" onClick={() => setForm({})}><Plus size={18} />{tr("New Adjustment")}</button>
      </div>
      <div className="sd-records-head"><h3>{tr("Adjustment Records")}</h3><span>{rows.length} {tr("records")}</span></div>
      {rows.length ? (
        <ul className="sd-records" aria-label={tr("Adjustment Records")}>
          {rows.map((r) => {
            const one = r.lines.length === 1 ? r.lines[0] : undefined;
            const up = r.lines.filter((l) => l.delta > 0).reduce((a, l) => a + l.delta, 0), down = r.lines.filter((l) => l.delta < 0).reduce((a, l) => a + l.delta, 0);
            const [b, a] = one ? beforeAfter(one) : [0, 0];
            return (
              <li key={r.id} className="sd-record">
                <div className="sd-record-top"><span className="sd-ref">{r.ref}</span><StatusBadge status={r.status} tr={tr} /></div>
                <div className="sd-record-mid"><strong translate="no">{r.lines[0]?.name ?? "—"}{r.lines.length > 1 ? ` +${r.lines.length - 1} ${tr("more")}` : ""}</strong>
                  {one ? <span className={`sh-qty is-${one.delta > 0 ? "in" : "out"}`}>{signed(one.delta)} {one.unit || tr("units")}</span>
                    : <span>{up > 0 && <b className="sh-qty is-in">{signed(up)}</b>}{up > 0 && down < 0 && " · "}{down < 0 && <b className="sh-qty is-out">{signed(down)}</b>}</span>}</div>
                <div className="sd-record-foot"><span>{tr(r.reason)} · {dayLabel(r.date)}{one ? ` · ${tr("Stock")}: ${qtyText(b)} → ${qtyText(a)}` : ""}</span>
                  <button type="button" className="sd-btn is-ghost is-small" onClick={() => setView(r.id)}>{tr("View Details")}<ArrowRight size={15} /></button></div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="inventory-box dash-panel sd-empty"><p>{list.length ? tr("No records match") : tr("No stock adjustments yet")}</p>
          {!list.length && <button type="button" className="sd-btn is-primary" onClick={() => setForm({})}><Plus size={18} />{tr("New Adjustment")}</button>}</div>
      )}
      {form && <AdjustmentForm s={s} tr={tr} money={money} shop={shop} id={form.id} onClose={() => setForm(null)} onSaved={(id) => { setForm(null); setView(id); }} />}
      {view && byId(view) && !form && <AdjustmentView s={s} tr={tr} money={money} shop={shop} r={byId(view)!} onClose={() => setView(null)} onEdit={() => setForm({ id: view })} onPrint={() => setPrinting(view)} />}
      {printing && byId(printing) && <AdjustmentPrint s={s} tr={tr} money={money} shop={shop} r={byId(printing)!} onClose={() => setPrinting(null)} />}
    </div>
  );
}

function AdjustmentForm({ s, tr, money, shop, id, onClose, onSaved }: StockDocProps & { id?: string | undefined; onClose: () => void; onSaved: (id: string) => void }) {
  const old = id ? (s.stockAdjustments ?? []).find((r) => r.id === id) : undefined;
  const [initial] = useState(() => draftOf(old));
  const [d, setD] = useState<Draft>(initial);
  const [leaving, setLeaving] = useState(false);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const setLine = (k: string, patch: Partial<Line>) => setD((x) => ({ ...x, lines: x.lines.map((l) => (l.key === k ? { ...l, ...patch } : l)) }));
  const dirty = JSON.stringify(d) !== JSON.stringify(initial);
  const close = () => (dirty ? setLeaving(true) : onClose());
  const storage = storageList(s);
  const approver = canApproveStock();
  const here = useMemo(() => erp.activeShop(s), [s]);
  const product = (pid: string) => s.products.find((p) => p.id === pid);
  const categoryName = (cid?: string) => (cid ? s.categories.find((c) => c.id === cid)?.name : undefined);
  const calc = (l: Line) => {
    const p = product(l.productId), system = p ? availableAt(s, p, here, d.from || undefined) : 0;
    const delta = adjustDelta(l.method, system, num(l.qty), num(l.counted));
    return { p, system, delta, next: Number.isFinite(delta) ? erp.roundQty(system + delta) : Number.NaN };
  };
  const calcs = d.lines.map(calc);
  const up = calcs.reduce((a, c) => a + (c.delta > 0 ? c.delta : 0), 0), down = calcs.reduce((a, c) => a + (c.delta < 0 ? c.delta : 0), 0);
  const value = calcs.reduce((a, c) => a + (Number.isFinite(c.delta) && c.p ? c.delta * c.p.buy : 0), 0);
  const reasons = d.reason && !ADJUSTMENT_REASONS.includes(d.reason) ? [...ADJUSTMENT_REASONS, d.reason] : ADJUSTMENT_REASONS;

  const save = (mode: "draft" | "submit" | "approve") => {
    let saved: StockAdjustment | undefined;
    const msg = mode === "approve" ? "Adjustment approved. Stock updated" : mode === "submit" ? "Submitted for approval. Stock has not changed" : "Saved as draft. Stock has not changed";
    const ok = run(() => erp.runErpTransaction(() => {
      saved = saveAdjustment(inputOf(d), { id, submit: mode !== "draft" });
      if (mode === "approve") saved = approveAdjustment(saved.id);
    }), msg, tr);
    if (ok && saved) onSaved(saved.id);
  };

  return (
    <GlassPage label={tr(old ? "Edit Adjustment" : "New Adjustment")} onClose={close}>
      <div className="sd-form">
        <div className="sd-form-head">
          <div><h2>{old ? `${tr("Edit Adjustment")} ${old.ref}` : tr("New Adjustment")}</h2><p>{tr("Stock changes only when the adjustment is approved. Drafts and pending adjustments change nothing.")}</p></div>
          <button type="button" className="sd-icon" aria-label={tr("Close")} data-glass-close onClick={close}><X size={20} /></button>
        </div>

        <Section title={tr("Adjustment Information")}>
          <div className="sd-grid">
            <Field label={tr("Reference Number")}><input className="inventory-input" readOnly value={old?.ref ?? tr("Assigned automatically when saved")} /></Field>
            <Field label={tr("Adjustment Date")} required><input type="date" className="inventory-input" value={d.date} max={today()} onChange={(e) => set({ date: e.target.value })} /></Field>
            <Field label={tr("Warehouse / Branch")}>
              {storage.length > 0 ? (
                <select className="inventory-input" value={d.from} onChange={(e) => set({ from: e.target.value })}>
                  <option value="">{tr("Shop stock")} · {locationName(s, here, shop)}</option>
                  {storage.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              ) : <input className="inventory-input" readOnly value={locationName(s, here, shop)} />}
            </Field>
            <Field label={tr("Created By")}><input className="inventory-input" readOnly value={old?.user ?? erp.recordingUser()} /></Field>
          </div>
        </Section>

        <Section title={tr("Products to Adjust")} aside={<span className="sd-muted">{d.lines.length} {tr("products")}</span>}>
          <ProductAdder s={s} tr={tr} placeholder="Search or scan a product to add..." onPick={(p) => {
            if (d.lines.some((l) => l.productId === p.id)) { toast.error(`${p.name}: ${tr("already on this adjustment")}`); return; }
            setD((x) => ({ ...x, lines: [...x.lines, { key: key(), productId: p.id, method: x.lines.at(-1)?.method ?? "count", qty: "", counted: "", reason: "" }] }));
          }} />
          {d.lines.length > 0 && (
            <div className="sd-table-scroll">
              <table className="sd-table sd-lines">
                <thead><tr><th>{tr("Product")}</th><th className="is-num">{tr("Current Stock")}</th><th>{tr("Adjustment Method")}</th><th className="is-num">{tr("Quantity / Count")}</th>
                  <th className="is-num">{tr("Adjustment")}</th><th className="is-num">{tr("New Stock")}</th><th>{tr("Reason")}</th><th /></tr></thead>
                <tbody>
                  {d.lines.map((l, i) => {
                    const c = calcs[i]!, bad = Number.isFinite(c.next) && c.next < 0;
                    return (
                      <tr key={l.key} className={bad ? "is-over" : undefined}>
                        <td className="sd-line-name"><strong translate="no">{c.p?.name ?? "—"}</strong>
                          <small>{[c.p?.sku || c.p?.barcode, categoryName(c.p?.categoryId), c.p?.unit || "pcs"].filter(Boolean).join(" · ")}</small></td>
                        <td className="is-num">{qtyText(c.system)}</td>
                        <td><select className="inventory-input" value={l.method} aria-label={tr("Adjustment Method")} onChange={(e) => setLine(l.key, { method: e.target.value as AdjustMethod })}>
                          {(Object.keys(METHOD_TEXT) as AdjustMethod[]).map((m) => <option key={m} value={m}>{tr(METHOD_TEXT[m])}</option>)}</select></td>
                        <td className="is-num">{l.method === "count"
                          ? <input className="inventory-input" inputMode="decimal" value={l.counted} onChange={(e) => setLine(l.key, { counted: e.target.value })} aria-label={tr("Physical Count")} placeholder={tr("Counted")} />
                          : <input className="inventory-input" inputMode="decimal" value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} aria-label={tr("Adjustment Quantity")} placeholder="0" />}</td>
                        <td className="is-num">{Number.isFinite(c.delta) ? <span className={`sh-qty is-${c.delta > 0 ? "in" : c.delta < 0 ? "out" : "zero"}`}>{signed(c.delta)}</span> : "—"}</td>
                        <td className="is-num">{Number.isFinite(c.next) ? qtyText(c.next) : "—"}{bad && <small className="sd-error">{tr("More than available")}</small>}</td>
                        <td><select className="inventory-input" value={l.reason} aria-label={tr("Reason")} onChange={(e) => setLine(l.key, { reason: e.target.value })}>
                          <option value="">{d.reason ? `${tr("Same as document")} (${tr(d.reason)})` : tr("Same as document")}</option>
                          {ADJUSTMENT_REASONS.map((r) => <option key={r} value={r}>{tr(r)}</option>)}</select></td>
                        <td><button type="button" className="sd-icon is-danger" aria-label={tr("Remove")} title={tr("Remove")} onClick={() => setD((x) => ({ ...x, lines: x.lines.filter((y) => y.key !== l.key) }))}><Trash2 size={16} /></button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="sd-totals">
            <span>{tr("Total Increase")} <strong className="sh-qty is-in">{signed(up)}</strong></span>
            <span>{tr("Total Decrease")} <strong className="sh-qty is-out">{signed(down)}</strong></span>
            <span>{tr("Value Change")} <strong>{money(value)}</strong></span>
          </div>
        </Section>

        <Section title={tr("Reason and Supporting Details")}>
          <div className="sd-grid">
            <Field label={tr("Reason")} required>
              <select className="inventory-input" value={d.reason} onChange={(e) => set({ reason: e.target.value })}>
                <option value="">{tr("Choose a reason")}</option>
                {reasons.map((r) => <option key={r} value={r}>{tr(r)}</option>)}
              </select>
            </Field>
            <Field label={tr("Reference Number (optional)")}><input className="inventory-input" value={d.reference} onChange={(e) => set({ reference: e.target.value })} placeholder={tr("e.g. stock count sheet number")} /></Field>
            <Field label={tr("Explanation")} required wide><textarea className="inventory-input" rows={2} value={d.explanation} onChange={(e) => set({ explanation: e.target.value })} placeholder={tr("What happened?")} /></Field>
            <Field label={tr("Additional Notes")} wide><textarea className="inventory-input" rows={2} value={d.notes} onChange={(e) => set({ notes: e.target.value })} placeholder={tr("Optional")} /></Field>
          </div>
          <div className="sd-files-row">
            <Attachments files={d.files} onChange={(files) => set({ files })} tr={tr} kind="support" label="Supporting Documents" />
            <Attachments files={d.files} onChange={(files) => set({ files })} tr={tr} kind="photo" label="Photos" accept="image/*" capture />
          </div>
        </Section>

        <div className="sd-form-foot">
          <button type="button" className="sd-btn is-ghost" data-glass-close onClick={close}>{tr("Close")}</button>
          <div>
            {(!old || old.status === "draft") && <button type="button" className="sd-btn is-secondary" onClick={() => save("draft")}>{tr("Save Draft")}</button>}
            <button type="button" className={`sd-btn ${approver ? "is-secondary" : "is-primary"}`} onClick={() => save("submit")}>{tr(old?.status === "pending" ? "Save Changes" : "Submit for Approval")}</button>
            {approver && <button type="button" className="sd-btn is-primary" onClick={() => save("approve")}><CheckCircle2 size={18} />{tr("Approve Now")}</button>}
          </div>
        </div>
      </div>
      {leaving && <Ask tr={tr} title="Discard this adjustment?" body="What you typed here will be lost." ok="Discard" danger onClose={() => setLeaving(false)} onOk={onClose} />}
    </GlassPage>
  );
}

function AdjustmentView({ s, tr, money, shop, r, onClose, onEdit, onPrint }: StockDocProps & { r: StockAdjustment; onClose: () => void; onEdit: () => void; onPrint: () => void }) {
  const approver = canApproveStock();
  const [asking, setAsking] = useState<"approve" | "reject" | "cancel" | null>(null);
  const act = (fn: () => unknown, ok: string) => { if (run(fn, ok, tr)) setAsking(null); };
  const open = r.status === "draft" || r.status === "pending";
  // Stock that moved since the lines were saved: approval still applies the difference that was found.
  const drifted = open && r.lines.some((l) => { const p = s.products.find((x) => x.id === l.productId); return p && availableAt(s, p, erp.activeShop(s), r.from) !== l.system; });
  const value = r.lines.reduce((a, l) => a + l.delta * l.cost, 0);
  return (
    <GlassPage label={`${tr("Stock Adjustment")} ${r.ref}`} onClose={onClose}>
      <div className="sd-form">
        <div className="sd-form-head">
          <div><h2>{r.ref} <StatusBadge status={r.status} tr={tr} /></h2><p>{tr(r.reason)} · {dayLabel(r.date)}</p></div>
          <button type="button" className="sd-icon" aria-label={tr("Close")} data-glass-close><X size={20} /></button>
        </div>
        <div className="sd-info-grid">
          <Info k={tr("Status")} v={<StatusBadge status={r.status} tr={tr} />} />
          <Info k={tr("Date")} v={dayLabel(r.date)} />
          <Info k={tr("Warehouse / Branch")} v={place(s, r, shop)} />
          <Info k={tr("Reason")} v={tr(r.reason)} />
          <Info k={tr("Reference Number")} v={r.reference} />
          <Info k={tr("Created By")} v={`${r.user} · ${when(r.at)}`} />
          <Info k={tr("Submitted")} v={r.submittedAt ? when(r.submittedAt) : ""} />
          <Info k={tr(r.status === "rejected" ? "Rejected By" : "Approved By")} v={r.decidedBy && (r.status === "approved" || r.status === "rejected" || r.cancelled) ? `${r.decidedBy} · ${when(r.decidedAt)}` : ""} />
          {r.rejectReason && <Info k={tr("Rejection Reason")} v={r.rejectReason} />}
          {r.cancelled && <Info k={tr("Cancelled")} v={`${r.cancelled.user} · ${when(r.cancelled.at)} · ${r.cancelled.reason}`} />}
        </div>
        <Section title={tr("Products Affected")}>
          <div className="sd-table-scroll">
            <table className="sd-table">
              <thead><tr><th>{tr("Product")}</th><th>{tr("Adjustment Type")}</th><th className="is-num">{tr("Previous Stock")}</th><th className="is-num">{tr("Physical Count")}</th>
                <th className="is-num">{tr("Adjustment")}</th><th className="is-num">{tr("New Stock")}</th><th>{tr("Reason")}</th><th className="is-num">{tr("Value")}</th></tr></thead>
              <tbody>{r.lines.map((l, i) => {
                const [b, a] = beforeAfter(l);
                return (
                  <tr key={i}>
                    <td className="sd-line-name"><strong translate="no">{l.name}</strong><small>{l.sku ?? ""}</small></td>
                    <td>{tr(METHOD_TEXT[l.method])}</td>
                    <td className="is-num">{qtyText(b)}</td>
                    <td className="is-num">{l.counted === undefined ? "—" : qtyText(l.counted)}</td>
                    <td className="is-num"><span className={`sh-qty is-${l.delta > 0 ? "in" : "out"}`}>{signed(l.delta)} {l.unit ?? ""}</span></td>
                    <td className="is-num">{qtyText(a)}</td>
                    <td>{tr(l.reason)}</td>
                    <td className="is-num">{money(l.delta * l.cost)}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
          <div className="sd-totals"><span>{tr("Value Change")} <strong>{money(value)}</strong></span></div>
          {open && <p className="sd-note">{tr("Previous and new stock are as they were when saved; the stock at approval is recorded once it is approved.")}</p>}
        </Section>
        <Section title={tr("Explanation")}><p className="sd-pre">{r.explanation}</p>{r.notes && <p className="sd-pre sd-muted">{r.notes}</p>}</Section>
        <Section title={tr("Attachments")}><FileList files={r.files} tr={tr} /></Section>
        <Section title={tr("Activity History")}><History events={r.history} tr={tr} /></Section>
        <div className="sd-form-foot">
          <div>
            {open && <button type="button" className="sd-btn is-ghost" onClick={onEdit}><Pencil size={16} />{tr("Edit")}</button>}
            {(open || (r.status === "approved" && approver)) && <button type="button" className="sd-btn is-danger" onClick={() => setAsking("cancel")}><Ban size={16} />{tr(r.status === "approved" ? "Reverse Adjustment" : "Cancel Adjustment")}</button>}
          </div>
          <div>
            <button type="button" className="sd-btn is-secondary" onClick={onPrint}><Printer size={16} />{tr("Print / Download")}</button>
            {r.status === "draft" && <button type="button" className="sd-btn is-secondary" onClick={() => act(() => saveAdjustment(inputOf(draftOf(r)), { id: r.id, submit: true }), "Submitted for approval. Stock has not changed")}>{tr("Submit for Approval")}</button>}
            {r.status === "pending" && approver && <button type="button" className="sd-btn is-danger" onClick={() => setAsking("reject")}><XCircle size={16} />{tr("Reject")}</button>}
            {open && approver && <button type="button" className="sd-btn is-primary" onClick={() => setAsking("approve")}><CheckCircle2 size={18} />{tr("Approve")}</button>}
          </div>
        </div>
      </div>
      {asking === "approve" && <Ask tr={tr} title={`${tr("Approve")} ${r.ref}`} ok="Approve" onClose={() => setAsking(null)} onOk={() => act(() => approveAdjustment(r.id), "Adjustment approved. Stock updated")}
        body={drifted ? "Stock has changed since this was saved. The difference found is applied, so sales made since then still count. This can't be done twice." : "Stock will be adjusted now and recorded in Stock History. This can't be done twice."} />}
      {asking === "reject" && <Ask tr={tr} title={`${tr("Reject")} ${r.ref}`} reason danger ok="Reject" body="Nothing in stock changes." onClose={() => setAsking(null)} onOk={(why) => act(() => rejectAdjustment(r.id, why), "Adjustment rejected")} />}
      {asking === "cancel" && <Ask tr={tr} title={`${tr(r.status === "approved" ? "Reverse Adjustment" : "Cancel Adjustment")} ${r.ref}`} reason danger ok={r.status === "approved" ? "Reverse Adjustment" : "Cancel Adjustment"}
        body={r.status === "approved" ? "Opposite movements will be recorded in Stock History; the original movements stay as they are." : "Nothing in stock changes."}
        onClose={() => setAsking(null)} onOk={(why) => act(() => cancelAdjustment(r.id, why), r.status === "approved" ? "Adjustment reversed" : "Adjustment cancelled")} />}
    </GlassPage>
  );
}

function AdjustmentPrint({ s, tr, money, shop, r, onClose }: StockDocProps & { r: StockAdjustment; onClose: () => void }) {
  const title = `${tr("Stock Adjustment")} ${r.ref}`;
  const pdf = () => void sharePdfTable(title, [tr(r.reason), dayLabel(r.date), tr(STATUS_TEXT[r.status] ?? r.status)].join(" · "),
    [tr("Product"), tr("Previous Stock"), tr("Adjustment"), tr("New Stock"), tr("Value")],
    r.lines.map((l) => { const [b, a] = beforeAfter(l); return [l.name, qtyText(b), signed(l.delta), qtyText(a), money(l.delta * l.cost)]; }));
  return (
    <PrintPreview title={title} onClose={onClose} actions={<button type="button" className="sd-btn is-secondary w-full" onClick={pdf}><Download size={16} />{tr("Download PDF")}</button>}>
      <DocHead shop={shop} title={title} />
      <DocLine k={tr("Status")} v={tr(STATUS_TEXT[r.status] ?? r.status)} />
      <DocLine k={tr("Date")} v={dayLabel(r.date)} />
      <DocLine k={tr("Reason")} v={tr(r.reason)} />
      <DocLine k={tr("Location")} v={place(s, r, shop)} />
      <DocRule />
      {r.lines.map((l, i) => { const [b, a] = beforeAfter(l); return <DocLine key={i} k={`${l.name} · ${qtyText(b)} → ${qtyText(a)}`} v={signed(l.delta)} />; })}
      <DocRule />
      <p>{r.explanation}</p>
      <DocRule />
      <DocLine k={tr("Created By")} v={r.user} />
      {r.decidedBy && <DocLine k={tr(r.status === "rejected" ? "Rejected By" : "Approved By")} v={`${r.decidedBy} · ${when(r.decidedAt)}`} />}
    </PrintPreview>
  );
}
