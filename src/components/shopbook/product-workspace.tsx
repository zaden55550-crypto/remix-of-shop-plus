import { adjustedPrice, changeSellingPrices, salesPace } from "@/lib/retail-actions";
import { assignBarcodes } from "@/lib/day-tools";
import {ProductTrade} from "./trade-inventory";
// Inventory › Products & Stock › All Products: the product table, read-only Product Details, one-page Edit Product,
// and the Import and Export workflows. Every change goes through the ERP engine (src/lib/erp.ts).
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { GlassPage } from "@/components/shopbook/glass-page";
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpDown, Hash, ImagePlus, Pencil, Mic, Plus, ScanLine, Share2, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ImportCenter } from "@/components/shopbook/import-center";
import { inventoryProducts, InventorySearch } from "@/components/shopbook/inventory-controls";
import { Scanner } from "@/components/shopbook/product-search";
import { run } from "@/components/shopbook/selling";
import { activeAttributes, activeCatalog, attributeText, countLabel, findUnit, unitNames } from "@/lib/catalog";
import { translateCurrent } from "@/lib/interface-translations";
import { EXPORT_COLUMNS, exportTable, readProductImage, saveExport, statusLabel, type ExportFormat } from "@/lib/product-export";
import { sharePdfTable } from "@/components/shopbook/print";
import { MoneyAmount } from "@/components/shopbook/money-amount";
import { cn } from "@/lib/utils";
import * as erp from "@/lib/erp";
import { store } from "@/lib/shopbook";
import { stockByLocation } from "@/lib/stock-by-location";
import { openBusinessTypes, useFeature } from "@/lib/use-features";
import { ExtraChips, productKind, RxSelect, useExtras, type ExtraChip, type RxChoice } from "@/components/shopbook/product-extras";
import { WholesaleFields, readWholesale, wholesaleDraft } from "@/components/shopbook/wholesale-fields";
import { SerialManager } from "@/components/shopbook/serial-manager";

type Tr = (t: string) => string;
type Base = { s: erp.ErpState; tr: Tr; money: (n: number) => string };
type SortKey = "name" | "category" | "brand" | "sku" | "qty" | "buy" | "sell";

export const STATUS_FILTERS = ["all", "OK", "LOW", "OUT", "ATTENTION", "ARCHIVED"];
const NEW_NAMED = "__new__";

/** Runs an engine action, says how it went and reports whether it worked. */
function attempt(action: () => unknown, done: string) {
  try { action(); toast.success(done); return true; }
  catch (e) { toast.error(translateCurrent(e instanceof Error ? e.message : "Failed")); return false; }
}

const named = (list: erp.Named[], id?: string) => list.find((x) => x.id === id)?.name ?? "";
const tone = (p: erp.Product) => (p.archived ? "off" : erp.stockStatus(p) === "OUT" ? "bad" : erp.stockStatus(p) === "LOW" ? "warn" : "ok");

export function StatusPill({ p, tr }: { p: erp.Product; tr: Tr }) {
  return <span className={cn("pw-status", `is-${tone(p)}`)}><i />{tr(statusLabel(p))}</span>;
}

/** A category or brand dropdown that can also add a new one on the spot. */
export function NamedSelect({ kind, value, onChange, s, tr }: { kind: "categories" | "brands"; value: string; onChange: (id: string) => void; s: erp.ErpState; tr: Tr }) {
  const word = kind === "categories" ? "Category" : "Brand";
  return (
    <select
      className="inventory-input"
      value={value}
      aria-label={tr(word)}
      onChange={(e) => {
        if (e.target.value !== NEW_NAMED) { onChange(e.target.value); return; }
        const name = window.prompt(tr(`New ${word.toLowerCase()} name`))?.trim();
        if (!name) return;
        const made = run(() => erp.addNamed(kind, name));
        if (made) onChange(made.id);
      }}
    >
      <option value="">{tr(`— No ${word} —`)}</option>
      {activeCatalog(s, kind, value).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      <option value={NEW_NAMED}>{tr(`+ New ${word.toLowerCase()}`)}</option>
    </select>
  );
}

/** Search existing categories or brands. A name that isn't there is offered for registering on the setup page. */
export function NamedSearch({ kind, value, onChange, onRegister, s, tr }: { kind: "categories" | "brands"; value: string; onChange: (id: string) => void; onRegister: (name: string) => void; s: erp.ErpState; tr: Tr }) {
  const word = kind === "categories" ? "category" : "brand";
  const [q, setQ] = useState("");
  const chosen = s[kind].find((x) => x.id === value);
  const term = q.trim().toLowerCase();
  const matches = activeCatalog(s, kind).filter((x) => !term || x.name.toLowerCase().includes(term));
  const exact = s[kind].some((x) => x.name.toLowerCase() === term);
  if (chosen) {
    return (
      <div className="pw-chosen">
        <b>{chosen.name}</b>
        <button type="button" aria-label={tr("Change")} title={tr("Change")} onClick={() => onChange("")}><X /></button>
      </div>
    );
  }
  return (
    <div className="pw-named">
      <input className="inventory-input" aria-label={tr(`Search ${word}`)} placeholder={tr(`Search ${word}...`)} value={q} onChange={(e) => setQ(e.target.value)} />
      {matches.length > 0 && (
        <ul>
          {matches.slice(0, 8).map((x) => <li key={x.id}><button type="button" onClick={() => onChange(x.id)}>{x.name}</button></li>)}
        </ul>
      )}
      {term && !exact && !matches.length && <p>"{q.trim()}" {tr(`is not registered yet. Register this ${word} to use it.`)}</p>}
      {(!term || !exact) && (
        <button type="button" className="pw-btn" onClick={() => onRegister(q.trim())}>
          <Plus /><span>{q.trim() ? `${tr(`Register ${word}`)} "${q.trim()}"` : tr(`Register a new ${word}`)}</span>
        </button>
      )}
    </div>
  );
}

/** Attribute values a product comes in (Size: S, M). They describe it; stock stays on the product total. */
export function AttributePicker({ s, value, onChange, tr }: { s: erp.ErpState; value: Record<string, string[]>; onChange: (v: Record<string, string[]>) => void; tr: Tr }) {
  const toggle = (id: string, valueId: string) => {
    const now = value[id] ?? [], next = now.includes(valueId) ? now.filter((x) => x !== valueId) : [...now, valueId], rest = { ...value };
    if (next.length) rest[id] = next; else delete rest[id];
    onChange(rest);
  };
  const shown = s.attributes.filter((a) => a.active !== false || value[a.id]?.length);
  return (
    <div className="ps-pick" role="group" aria-label={tr("Attributes")}>
      {shown.map((a) => (
        <div key={a.id} role="group" aria-label={a.name}>
          <span>{a.name}</span>
          <span className="ps-units">
            {a.values.filter((v) => v.active !== false || value[a.id]?.includes(v.id)).map((v) => <button key={v.id} type="button" aria-pressed={!!value[a.id]?.includes(v.id)} className={cn("ps-chip ps-unit", value[a.id]?.includes(v.id) && "is-on")} onClick={() => toggle(a.id, v.id)}>{v.name}</button>)}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Barcode box with the scanner button inside it. */
/** Barcode box: type, scan, or (with `auto`) tap "Next barcode" for the shop's next own number (`erp.newBarcode`, whole business). */
export function BarcodeInput({ value, onChange, tr, auto }: { value: string; onChange: (v: string) => void; tr: Tr; auto?: boolean }) {
  const [scan, setScan] = useState(false);
  return (
    <span className={cn("pw-barcode", auto && "has-auto")}>
      <input className="inventory-input" aria-label={tr("Barcode")} value={value} onChange={(e) => onChange(e.target.value)} />
      {auto && <button type="button" className="pw-barcode-auto" aria-label={tr("Next barcode")} title={tr("Next barcode")}
        onClick={() => { const made = run(() => erp.newBarcode(erp.load())); if (made) onChange(made); }}><Hash /></button>}
      <button type="button" aria-label={tr("Scan barcode")} title={tr("Scan barcode")} onClick={() => setScan(true)}><ScanLine /></button>
      {scan && <Scanner tr={tr} onClose={() => setScan(false)} onCode={(code) => { setScan(false); onChange(code); }} />}
    </span>
  );
}

export function PwField({ label, required, children, wide }: { label: string; required?: boolean; children: ReactNode; wide?: boolean }) {
  return <label className={cn("pw-field", wide && "pw-wide")}><span>{label}{required && <b> *</b>}</span>{children}</label>;
}

/** Optional picture: nothing shows until a real one is chosen. */
export function ImageChooser({ value, onChange, tr }: { value: string; onChange: (v: string) => void; tr: Tr }) {
  const ref = useRef<HTMLInputElement>(null);
  const choose = async (file?: File) => {
    if (!file) return;
    try { onChange(await readProductImage(file)); } catch (e) { toast.error(tr(e instanceof Error ? e.message : "That image could not be read")); }
  };
  return (
    <span className="pw-image-choose">
      {value && <img src={value} alt="" />}
      <button type="button" className="pw-btn" onClick={() => ref.current?.click()}><ImagePlus /><span>{tr(value ? "Change image" : "Add image")}</span></button>
      {value && <button type="button" className="pw-btn" onClick={() => onChange("")}><X /><span>{tr("Remove")}</span></button>}
      <input ref={ref} hidden type="file" accept="image/*" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />
    </span>
  );
}

function PageHead({ title, onBack, p, tr }: { title: ReactNode; onBack: () => void; p?: erp.Product; tr: Tr }) {
  return (
    <div className="pw-page-head">
      <button type="button" className="pw-btn" onClick={onBack}><ArrowLeft /><span>{tr("Back")}</span></button>
      <h2>{title}</h2>
      {p ? <StatusPill p={p} tr={tr} /> : <span />}
    </div>
  );
}

// ---------- Product Details (read-only) ----------
function ProductDetails({ p, s, tr, money, onBack }: Base & { p: erp.Product; onBack: () => void }) {
  const Card = ({ label, value, money: isMoney, wrap, className }: { label: string; value: ReactNode; money?: boolean; wrap?: boolean; className?: string }) => <div className={cn("pw-card", wrap && "pw-card-wrap", className)}><span>{label}</span><b title={typeof value === "string" ? value : undefined} {...(isMoney ? { "data-fit-text": "money" } : {})}>{value || "—"}</b></div>;
  return (
    <div className="inventory-box dash-panel pw-page pw-details">
      <PageHead title={<>{tr("Product Details")} <small>({tr("View Only")})</small></>} onBack={onBack} p={p} tr={tr} />
      {p.image && <img className="pw-photo" src={p.image} alt={p.name} />}
      {/* Only what the product has (owner, 2026-12-25): a field with no value (no brand, no barcode, no description…) is left out. */}
      <div className="pw-detail-grid">
        <Card label={tr("Product Name")} value={p.name} className="pw-product-name" />
        {named(s.categories, p.categoryId) && <Card label={tr("Category")} value={named(s.categories, p.categoryId)} />}
        {named(s.brands, p.brandId) && <Card label={tr("Brand")} value={named(s.brands, p.brandId)} />}
        {p.sku && <Card label={tr("SKU")} value={p.sku} />}
        {p.barcode && <Card label={tr("Barcode")} value={p.barcode} />}
        <Card label={tr("Unit")} value={p.unit || "pcs"} />
        <Card label={tr("Current Stock")} value={String(p.qty)} money />
        {p.buy > 0 && <Card label={tr("Buying Price")} value={money(p.buy)} money />}
        <Card label={tr("Selling Price")} value={money(p.sell)} money />
        {p.wholesale && <Card label={tr("Wholesale price")} value={`${money(p.wholesale.price)} · ${p.wholesale.from}+`} money />}
        {p.description?.trim() && <Card label={tr("Description")} value={p.description} wrap className="pw-detail-wide" />}
      </div>
      <ProductTrade p={p} s={s} money={money}/>
      {!!p.variants?.length && (
        <div className="pw-card pw-desc">
          <span>{tr("Variants / Sizes")} ({p.variants.length}) · {tr("opening breakdown")}</span>
          <p>{p.variants.map((v) => `${v.name}: ${v.qty}`).join(" · ")}</p>
        </div>
      )}
      {p.variantGroupId && <div className="pw-card pw-desc">
        <span>{tr("Variants / Sizes")}</span>
        <div className="overflow-auto max-h-60">
          <table className="inv-history-table">
            <thead><tr>{["Product", "Barcode", "Selling Price", "Current Stock"].map(k => <th key={k}>{tr(k)}</th>)}</tr></thead>
            <tbody>{s.products.filter(other => other.variantGroupId === p.variantGroupId && !other.archived).map(other =>
              <tr key={other.id} className={other.id === p.id ? "bg-emerald-500/15" : undefined}>
                <td>{other.name}</td><td>{other.barcode || "—"}</td>
                <td>{money(other.sell)}</td><td>{countLabel(s, other.qty, other.unit)}</td>
              </tr>)}</tbody>
          </table>
        </div>
      </div>}
      {attributeText(s, p) && <div className="pw-card pw-desc"><span>{tr("Attributes")}</span><p>{attributeText(s, p)}</p></div>}
      {/* Closed by the window's red Close at the top (owner, 2026-12-25). */}
    </div>
  );
}


function SplitVariantStock({ p, tr, cancel, done }: { p: erp.Product; tr: Tr; cancel: () => void; done: () => void }) {
  const [counts, setCounts] = useState<Record<string, string>>({});
  const variants = p.variants ?? [];
  const rows = variants.map(v => ({ id: v.id, qty: counts[v.id]?.trim() ? Number(counts[v.id]) : NaN }));
  const total = erp.roundQty(rows.reduce((sum, row) => sum + (row.qty || 0), 0));
  const valid = rows.every(row => Number.isFinite(row.qty) && row.qty >= 0) && total === p.qty;
  return <GlassPage narrow label={tr("Split stock")} onClose={cancel}>
    <div className="inventory-box grid gap-3">
      <h2>{tr("Split stock")} · {p.name}</h2>
      <p>{tr("Count each variant. Confirming archives the original product and moves its stock to new barcodes. History is kept.")}</p>
      {variants.map(v => <PwField key={v.id} label={v.name}>
        <input className="inventory-input" type="number" min="0" step="any" value={counts[v.id] ?? ""}
          onChange={e => setCounts({ ...counts, [v.id]: e.target.value })} />
      </PwField>)}
      <strong>{tr("Current Stock")} · {total} / {p.qty} {p.unit}</strong>
      <div className="flex justify-end gap-2">
        <button type="button" className="pw-btn" onClick={cancel}>{tr("Cancel")}</button>
        <button type="button" className="pw-btn is-primary" disabled={!valid} onClick={() => {
          if (attempt(() => erp.splitVariantStock(p.id, rows), tr("Saved"))) done();
        }}>{tr("Confirm")}</button>
      </div>
    </div>
  </GlassPage>;
}

// ---------- Edit Product (one page, three rows) ----------
function ProductEdit({ p, s, tr, money, onBack }: Base & { p: erp.Product; onBack: () => void }) {
  const start = useMemo(() => ({
    name: p.name, categoryId: p.categoryId ?? "", brandId: p.brandId ?? "", sku: p.sku ?? "", barcode: p.barcode ?? "",
    unit: p.unit || "Piece", pieces: String(p.pieces ?? 1), buy: String(p.buy), sell: String(p.sell), shopPrice: p.tradePrices?.minimum ? String(p.tradePrices.minimum) : "",
    minStock: p.minStock === undefined ? "" : String(p.minStock), reorderLevel: p.reorderLevel === undefined ? "" : String(p.reorderLevel),
    description: p.description ?? "", image: p.image ?? "", attributes: p.attributes ?? {}, rx: (p.rx ?? "") as RxChoice,
  }), [p.id]); // eslint-disable-line react-hooks/exhaustive-deps -- the form starts once per product
  const [f, setF] = useState(start);
  // Wholesale & retail prices: the product's wholesale price and the quantity it starts from (shown while the feature is on).
  const levels = useFeature("priceLevels");
  // Serial / IMEI numbers: the section shows while the feature is on, or for a product already tracked.
  const serialsOn = useFeature("serials");
  // Prescriptions & controlled drugs: a product can need a prescription or be a controlled drug.
  const rxOn = useFeature("prescriptions");
  const [ws, setWs] = useState(() => wholesaleDraft(p));
  // Only the essentials show; the rest opens from "More details" (product-extras.tsx).
  const [extras, toggleExtra] = useExtras();
  const kind = productKind(s, f.categoryId, openBusinessTypes(), { serials: serialsOn, prescriptions: rxOn });
  const wsStart = useMemo(() => wholesaleDraft(p), [p.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [ask, setAsk] = useState(false);
  const [split, setSplit] = useState(false);
  const admin = erp.isAdmin();
  // With all shops showing, the price above is the main shop's and each other shop may have its own. Inside one shop, the price above is that shop's.
  const real = erp.load(), otherShops = !erp.selectedShop(real) && !store.get()?.staff ? real.locations.filter((l) => l.id !== erp.MAIN_LOCATION && l.type === "shop" && l.active !== false) : [];
  const realPrices = real.products.find((x) => x.id === p.id)?.prices;
  const [shopPrices, setShopPrices] = useState<Record<string, string>>(() => Object.fromEntries(otherShops.map((l) => [l.id, realPrices?.[l.id] === undefined ? "" : String(realPrices[l.id])])));
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const dirty = JSON.stringify(f) !== JSON.stringify(start) || JSON.stringify(ws) !== JSON.stringify(wsStart) || otherShops.some((l) => (shopPrices[l.id] ?? "") !== (realPrices?.[l.id] === undefined ? "" : String(realPrices[l.id])));
  const optional = (v: string) => (v.trim() === "" ? undefined : Number(v));

  const save = () => {
    const pieces = Number(f.pieces);
    if (!f.name.trim()) { toast.error(tr("Enter a product name")); return; }
    if (!Number.isInteger(pieces) || pieces < 1) { toast.error(tr("Pieces must be a whole number of 1 or more")); return; }
    if (!(Number(f.buy) >= 0) || !(Number(f.sell) >= 0) || f.buy.trim() === "" || f.sell.trim() === "") { toast.error(tr("Prices can't be negative")); return; }
    if (otherShops.some((l) => { const v = shopPrices[l.id]?.trim() ?? ""; return v !== "" && !(Number(v) >= 0); })) { toast.error(tr("Prices can't be negative")); return; }
    if (f.shopPrice.trim() !== "" && !(Number(f.shopPrice) >= 0)) { toast.error(tr("Prices can't be negative")); return; }
    if (f.shopPrice.trim() !== "" && Number(f.shopPrice) > Number(f.sell)) { toast.error(tr("The shop price can't be above the selling price")); return; }
    const wholesale = readWholesale(ws, f.unit, s.units);
    if (!wholesale.ok) { toast.error(tr(wholesale.message)); return; }
    const { minimum: _oldFloor, ...otherTradePrices } = p.tradePrices ?? {};
    const floor = optional(f.shopPrice);
    const tradePrices = floor ? { ...otherTradePrices, minimum: floor } : otherTradePrices;
    const ok = attempt(() => erp.runErpTransaction(() => { otherShops.forEach((l) => { const v = shopPrices[l.id]?.trim() ?? ""; erp.setShopPrice(p.id, l.id, v === "" ? null : Number(v)); }); erp.updateProduct(p.id, {
      name: f.name, categoryId: f.categoryId || undefined, brandId: f.brandId || undefined, sku: f.sku, barcode: f.barcode,
      unit: f.unit, pieces, buy: Number(f.buy), sell: Number(f.sell), tradePrices, minStock: optional(f.minStock), reorderLevel: optional(f.reorderLevel),
      description: f.description.trim() || undefined, image: f.image || undefined,
      attributes: Object.keys(f.attributes).length ? f.attributes : undefined,
      ...(levels || p.wholesale ? { wholesale: wholesale.value } : {}),
      ...(kind.medicine || p.rx ? { rx: f.rx || undefined } : {}),
    }); }), tr("Product updated"));
    if (ok) onBack();
  };
  const cancel = () => { if (!dirty || window.confirm(tr("Discard your changes?"))) onBack(); };

  return (
    <div className="inventory-box dash-panel pw-page pw-form">
      <PageHead title={tr("Edit Product")} onBack={cancel} p={p} tr={tr} />
      <div className="pw-row5">
        <PwField label={tr("Product Name")} required><input className="inventory-input" value={f.name} onChange={set("name")} /></PwField>
        <PwField label={tr("Category")}><NamedSelect kind="categories" value={f.categoryId} onChange={(categoryId) => setF({ ...f, categoryId })} s={s} tr={tr} /></PwField>
        <PwField label={tr("Brand")}><NamedSelect kind="brands" value={f.brandId} onChange={(brandId) => setF({ ...f, brandId })} s={s} tr={tr} /></PwField>
        <PwField label={tr("SKU")}><input className="inventory-input" value={f.sku} onChange={set("sku")} /></PwField>
        <PwField label={tr("Barcode")}><BarcodeInput auto value={f.barcode} onChange={(barcode) => setF({ ...f, barcode })} tr={tr} /></PwField>
      </div>
      <div className="pw-row4">
        <PwField label={tr("Unit")} required>
          <select className="inventory-input" value={f.unit} onChange={set("unit")}>
            {unitNames(s, f.unit).map((u) => <option key={u} value={u}>{tr(u)}</option>)}
          </select>
        </PwField>
        <PwField label={tr("Pieces")} required><input type="number" min="1" step="1" className="inventory-input" value={f.pieces} onChange={set("pieces")} /></PwField>
        <PwField label={tr("Buying Price")} required><input type="number" min="0" step="any" className="inventory-input" value={f.buy} onChange={set("buy")} /></PwField>
        <PwField label={tr("Selling Price")} required><input type="number" min="0" step="any" className="inventory-input" value={f.sell} onChange={set("sell")} /></PwField>
      </div>
      {(kind.medicine || p.rx) && <div className="pw-row4"><RxSelect value={f.rx} onChange={(rx) => setF({ ...f, rx })} tr={tr} Field={PwField} /></div>}
      {(kind.electronic || p.serialTracked) && <SerialManager s={s} productId={p.id} />}
      <ExtraChips tr={tr} on={extras} toggle={toggleExtra} chips={([
        { key: "shopPrice", label: "Shop price", filled: !!f.shopPrice.trim() },
        ...(levels || p.wholesale ? [{ key: "wholesale", label: "Wholesale price", filled: !!ws.price.trim() }] : []),
        { key: "minStock", label: "Minimum Stock", filled: !!f.minStock.trim() },
        { key: "reorder", label: "Reorder Level", filled: !!f.reorderLevel.trim() },
        ...(otherShops.length ? [{ key: "shopPrices", label: "Price per shop", filled: otherShops.some((l) => !!shopPrices[l.id]?.trim()) }] : []),
        { key: "description", label: "Description", filled: !!f.description.trim() },
        { key: "photo", label: "Photo", filled: !!f.image },
        ...(activeAttributes(s).length > 0 || Object.keys(f.attributes).length > 0 ? [{ key: "attributes", label: "Attributes", filled: Object.keys(f.attributes).length > 0 }] : []),
      ] as ExtraChip[])} />
      {(extras.has("shopPrice") || (extras.has("wholesale") && (levels || p.wholesale)) || extras.has("minStock") || extras.has("reorder")) && <div className="pw-row6">
        {extras.has("shopPrice") && <PwField label={tr("Shop price (optional)")}><input type="number" min="0" step="any" className="inventory-input" title={tr("Lowest price without the owner's or an admin's approval")} placeholder={tr("No limit")} value={f.shopPrice} onChange={set("shopPrice")} /></PwField>}
        {extras.has("wholesale") && (levels || p.wholesale) && <WholesaleFields value={ws} onChange={setWs} sell={f.sell} Field={PwField} />}
        {extras.has("minStock") && <PwField label={tr("Minimum Stock")}><input type="number" min="0" step="any" className="inventory-input" placeholder={String(erp.DEFAULT_MIN_STOCK)} value={f.minStock} onChange={set("minStock")} /></PwField>}
        {extras.has("reorder") && <PwField label={tr("Reorder Level")}><input type="number" min="0" step="any" className="inventory-input" value={f.reorderLevel} onChange={set("reorderLevel")} /></PwField>}
      </div>}
      {extras.has("shopPrices") && otherShops.length > 0 && <div className="pw-row6">
        {otherShops.map((l) => <PwField key={l.id} label={`${tr("Selling Price")} · ${l.name}`}><input type="number" min="0" step="any" className="inventory-input" placeholder={f.sell} value={shopPrices[l.id] ?? ""} onChange={(e) => setShopPrices({ ...shopPrices, [l.id]: e.target.value })} /></PwField>)}
      </div>}
      {extras.has("description") && <PwField label={tr("Description (optional)")} wide><textarea className="inventory-input" rows={3} value={f.description} onChange={set("description")} /></PwField>}
      {extras.has("attributes") && (activeAttributes(s).length > 0 || Object.keys(f.attributes).length > 0) && <AttributePicker s={s} value={f.attributes} onChange={(attributes) => setF({ ...f, attributes })} tr={tr} />}
      {extras.has("photo") && <ImageChooser value={f.image} onChange={(image) => setF({ ...f, image })} tr={tr} />}
      <p className="pw-note">{tr("Quantity changes only through Stock In, Stock Out, Adjustments, sales and purchases.")}</p>
      {admin && !store.get()?.staff && !p.archived && !!p.variants?.length && (
        <button type="button" className="pw-btn" disabled={dirty}
          onClick={() => setSplit(true)}>{tr("Split stock")}</button>
      )}
      {split && <SplitVariantStock p={p} tr={tr} cancel={() => setSplit(false)} done={onBack} />}
      <div className="pw-foot">
        {p.archived
          ? <button type="button" className="pw-btn" onClick={() => { if (attempt(() => erp.restoreProduct(p.id), tr("Product restored"))) onBack(); }}>{tr("Restore Product")}</button>
          : admin ? <button type="button" className="pw-btn is-danger" onClick={() => setAsk(true)}><Trash2 /><span>{tr("Delete Product")}</span></button> : <span className="pw-note">{tr("Only an admin can delete products")}</span>}
        <span className="pw-foot-right">
          <button type="button" className="pw-btn" onClick={cancel}>{tr("Cancel")}</button>
          <button type="button" className="pw-btn is-primary" onClick={save}>{tr("Save Changes")}</button>
        </span>
      </div>
      {ask && <DeleteProductDialog p={p} s={s} tr={tr} money={money} onClose={() => setAsk(false)} onRemoved={onBack} />}
    </div>
  );
}

function DeleteProductDialog({ p, s, tr, money, onClose, onRemoved }: Base & { p: erp.Product; onClose: () => void; onRemoved: () => void }) {
  const stocked = p.qty > 0;
  const history = erp.productHistory(s, p.id);
  const remove = () => {
    if (attempt(() => erp.removeProduct(p.id), tr(stocked || history ? "Product removed. Its history is kept" : "Product deleted"))) onRemoved();
    else onClose();
  };
  return (
    <AlertDialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{tr("You are about to delete a product")}</AlertDialogTitle>
          <AlertDialogDescription>
            {stocked
              ? `${p.name}: ${tr("it still has")} ${p.qty} ${p.unit || "pcs"} ${tr("in stock, worth")} ${money(p.qty * p.buy)}. ${tr("Deleting writes this stock off as a Stock Out, and your stock value goes down by that amount. Its history is kept and it can be restored from the Archived filter, without its stock.")}`
              : history
                ? `${p.name}: ${tr("it appears in past transactions, so its history is kept. It leaves your product list and selling and buying screens, and can be restored from the Archived filter.")}`
                : `${p.name}: ${tr("it has no transaction history, so it will be permanently deleted.")}`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tr("Cancel")}</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={remove}>{tr("Delete")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ---------- Export ----------
function ExportDialog({ s, tr, shop, all, filtered, selected, onClose }: { s: erp.ErpState; tr: Tr; shop: string; all: erp.Product[]; filtered: erp.Product[]; selected: erp.Product[]; onClose: () => void }) {
  const [scope, setScope] = useState<"all" | "selected" | "filtered">(selected.length ? "selected" : filtered.length !== all.length ? "filtered" : "all");
  const [format, setFormat] = useState<ExportFormat>("pdf");
  const [keys, setKeys] = useState(EXPORT_COLUMNS.map((c) => c.key));
  const [xlsx, setXlsx] = useState<typeof import("xlsx")>();
  useEffect(() => { void import("xlsx").then(setXlsx); }, []);
  const products = scope === "all" ? all : scope === "selected" ? selected : filtered;
  const go = async () => {
    try {
      if (format === "pdf") {
        const { head, rows } = exportTable(s, products, keys);
        const result = await sharePdfTable(`${shop || "DATAQUILL SOLUTIONS"} - Products`, `${products.length} products - ${new Date().toISOString().slice(0, 10)}`, head, rows.map((row) => row.map(String)));
        if (result !== "cancelled") onClose();
        return;
      }
      saveExport(format, s, products, keys, shop, xlsx);
      toast.success(`${tr("Exported")} ${products.length}`);
      onClose();
    } catch (e) { toast.error(tr(e instanceof Error ? e.message : "Export failed")); }
  };
  const Choice = ({ on, set, label }: { on: boolean; set: () => void; label: string }) => <button type="button" role="radio" aria-checked={on} className={cn("pw-btn", on && "is-primary")} onClick={set}>{label}</button>;
  return (
    <div className="pw-modal" role="dialog" aria-modal="true" aria-label={tr("Share Products")} onClick={onClose}>
      <div className="pw-modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="pw-page-head"><h2>{tr("Share Products")}</h2><button type="button" className="pw-btn dq-close-x" aria-label={tr("Close")} data-glass-close onClick={onClose}><X /></button></div>
        <p className="pw-label">{tr("Products")}</p>
        <div className="pw-choices" role="radiogroup" aria-label={tr("Products")}>
          <Choice on={scope === "all"} set={() => setScope("all")} label={`${tr("All Products")} (${all.length})`} />
          <Choice on={scope === "selected"} set={() => setScope("selected")} label={`${tr("Selected Products")} (${selected.length})`} />
          <Choice on={scope === "filtered"} set={() => setScope("filtered")} label={`${tr("Filtered Products")} (${filtered.length})`} />
        </div>
        <p className="pw-label">{tr("Format")}</p>
        <div className="pw-choices" role="radiogroup" aria-label={tr("Format")}>
          <Choice on={format === "xlsx"} set={() => setFormat("xlsx")} label="Excel (.xlsx)" />
          <Choice on={format === "csv"} set={() => setFormat("csv")} label="CSV" />
          <Choice on={format === "pdf"} set={() => setFormat("pdf")} label="PDF" />
        </div>
        <p className="pw-label">{tr("Fields")}</p>
        <div className="pw-fields">
          {EXPORT_COLUMNS.map((c) => (
            <label key={c.key}><input type="checkbox" checked={keys.includes(c.key)} onChange={(e) => setKeys(e.target.checked ? EXPORT_COLUMNS.map((x) => x.key).filter((k) => k === c.key || keys.includes(k)) : keys.filter((k) => k !== c.key))} /><span>{tr(c.label)}</span></label>
          ))}
        </div>
        <div className="pw-foot">
          <span />
          <span className="pw-foot-right">
            <button type="button" className="pw-btn" onClick={onClose}>{tr("Cancel")}</button>
            <button type="button" className="pw-btn is-primary" disabled={!products.length || !keys.length || (format === "xlsx" && !xlsx)} onClick={go}><Share2 /><span>{tr("Share")}</span></button>
          </span>
        </div>
      </div>
    </div>
  );
}

// ---------- Stock by Location (read-only) ----------
/** One product's on-hand quantity at each location this login may see. The owner's device holds every location's movements, so
 *  each is worked out from them; an employee's device holds only their own location's copy, so only that one is shown. Nothing is
 *  guessed: when the records aren't on this device, it says so. */
function StockByLocation({ p, s, tr, onClose }: { p: erp.Product; s: erp.ErpState; tr: Tr; onClose: () => void }) {
  const account = store.get();
  const unit = findUnit(s, p.unit)?.abbr || p.unit;
  const label = (qty: number) => countLabel(s, qty, unit);
  const typeName = (t: erp.Location["type"]) => tr(t === "shop" ? "Shop" : "Warehouse");
  let rows: { id: string; name: string; type: erp.Location["type"]; qty: number }[] | null = null;
  let note = "";
  if (account?.staff) {
    // An employee's copy is already cut to their location on the server: its count is that location's.
    const here = s.locations.find((l) => l.id === erp.activeShop(s));
    if (here) { rows = [{ id: here.id, name: here.name, type: here.type, qty: p.qty }]; note = tr("Only the locations you are allowed to view are shown."); }
  } else {
    rows = stockByLocation(erp.load(), p.id);
  }
  const total = rows?.reduce((sum, r) => sum + r.qty, 0) ?? 0;
  return (
    <GlassPage label={tr("Stock by Location")} onClose={onClose} narrow>
      <div className="inventory-box dash-panel pw-page pw-stock-locations">
        <div className="pw-loc-head">
          <h2><span>{tr("Stock by Location")}</span><small translate="no">{p.name}</small></h2>
          <button type="button" className="pw-btn pw-tool" onClick={onClose} aria-label={tr("Close")} title={tr("Close")} data-glass-close><X /></button>
        </div>
        {rows && rows.length ? (
          <table className="pw-table pw-loc-table">
            <thead><tr><th>{tr("Location")}</th><th>{tr("Type")}</th><th className="is-end">{tr("On hand")}</th></tr></thead>
            <tbody>
              {rows.map((r) => <tr key={r.id}><td>{r.name}</td><td>{typeName(r.type)}</td><td className="is-end">{label(r.qty)}</td></tr>)}
            </tbody>
            {rows.length > 1 && <tfoot><tr><th colSpan={2}>{tr("Total")}</th><th className="is-end">{label(total)}</th></tr></tfoot>}
          </table>
        ) : (
          <p className="pw-note" role="status">{tr("Stock by location isn't available on this device. The total on hand is shown in the product list.")}</p>
        )}
        {note && <p className="pw-note">{note}</p>}
        <p className="pw-note">{tr("Read only. Stock changes through Stock In, Stock Out, transfers, sales and purchases.")}</p>
      </div>
    </GlassPage>
  );
}

// ---------- The workspace ----------
function SelectedProducts({rows, tr, money, close, saved}: {
  rows: erp.Product[]; tr:Tr; money:(n:number)=>string; close:()=>void; saved:()=>void;
}) {
  const [amount,setAmount]=useState("");
  const [site]=useState(()=>erp.selectedShop(erp.load()));
  const [prices]=useState(()=>rows.map(({id,name,buy,sell,barcode})=>({id,name,buy,sell,barcode})));
  const missing=prices.filter(p=>!p.barcode);
  const delta=Number(amount);
  const valid=prices.length>0 && Number.isFinite(delta) && delta!==0 && prices.every(p=>adjustedPrice(p.sell,delta)>=p.buy && adjustedPrice(p.sell,delta)!==p.sell);
  function apply(barcodes:boolean) {
    try {
      if(barcodes) {
        erp.runErpTransaction(()=>{
          const full=erp.load();
          if(!erp.isAdmin() || erp.selectedShop(full)!==site || missing.some(row=>!full.products.some(p=>p.id===row.id && !p.archived && !p.barcode && erp.atBusiness(p,erp.activeBusiness(full))))) throw Error("Products changed. Review prices again.");
          assignBarcodes(missing.map(p=>p.id));
        });
      } else changeSellingPrices(prices,delta,site);
      toast.success(tr("Saved")); saved();
    } catch(err) { toast.error(tr(err instanceof Error?err.message:"Something went wrong")); }
  }
  return <GlassPage label={tr("Selected Products")} onClose={close}>
    <div className="inventory-box dash-panel pw-page space-y-3">
      <PageHead title={tr("Selected Products")+" ("+prices.length+")"} onBack={close} tr={tr} />
      <label className="inventory-field">{tr(site?"Shop selling price change (+/-)":"Default selling price change (+/-)")}
        <input type="number" className="inventory-input" step="0.01" value={amount} onChange={ev=>setAmount(ev.target.value)} />
      </label>
      <div className="overflow-auto max-h-[45vh]"><table className="w-full whitespace-nowrap text-start">
        <thead><tr>{["Product","Selling Price","New price","Barcode"].map(h=><th key={h} className="text-start p-2">{tr(h)}</th>)}</tr></thead>
        <tbody>{prices.map(p=><tr key={p.id}><td className="p-2">{p.name}</td><td>{money(p.sell)}</td><td>{money(adjustedPrice(p.sell,delta))}</td><td>{p.barcode||"-"}</td></tr>)}</tbody>
      </table></div>
      {amount && !valid && <p role="alert">{tr("Review the proposed prices")}</p>}
      <div className="flex gap-2 overflow-x-auto">
        <button className="pw-btn is-primary" disabled={!valid} onClick={()=>apply(false)}>{tr("Confirm price changes")}</button>
        {missing.length>0 && <button className="pw-btn" onClick={()=>apply(true)}>{tr("Generate barcodes")} ({missing.length})</button>}
        <button className="pw-btn" onClick={close}>{tr("Cancel")}</button>
      </div>
    </div>
  </GlassPage>;
}

export function ProductWorkspace({ s, tr, money, currency, priceDigits, shop, initialStatus = "all", onAdd, onQuickAdd, onUnknown }: Base & {
  currency: string; priceDigits: (value: number) => string; shop: string; initialStatus?: string; onAdd: () => void; onQuickAdd?: () => void; onUnknown: (code: string) => void;
}) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState(STATUS_FILTERS.includes(initialStatus) ? initialStatus : "all");
  const [stockOf, setStockOf] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; up: boolean } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [view, setView] = useState<{ k: "details" | "edit" | "delete"; id: string } | { k: "import" } | null>(null);
  const [bulk,setBulk]=useState(false);
  const [exporting, setExporting] = useState(false);
  const [scanningBarcode, setScanningBarcode] = useState(false);

  const pace = useMemo(()=>salesPace(s),[s]);
  const active = useMemo(() => s.products.filter((p) => !p.archived), [s.products]);
  const filtered = useMemo(() => {
    const rows = inventoryProducts(s, q, status === "ARCHIVED").filter((p) => {
      if (status === "ARCHIVED") return p.archived;
      const st = erp.stockStatus(p);
      return status === "all" || st === status || (status === "ATTENTION" && st !== "OK");
    });
    if (!sort) return rows;
    const value = (p: erp.Product): string | number => ({ name: p.name, category: named(s.categories, p.categoryId), brand: named(s.brands, p.brandId), sku: p.sku ?? "", qty: p.qty, buy: p.buy, sell: p.sell })[sort.key];
    return [...rows].sort((a, b) => {
      const x = value(a), y = value(b);
      const order = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return sort.up ? order : -order;
    });
  }, [s, q, status, sort]);

  // Keep every matching product in this one scrollable list; no pagination hides the rest.
  const rows = filtered;
  // Keep the same columns while searching or sorting within the shop's catalog.
  const listed = status === "ARCHIVED" ? s.products.filter((p) => p.archived) : active;
  const hasCategory = listed.some((p) => !!named(s.categories, p.categoryId));
  const hasBrand = listed.some((p) => !!named(s.brands, p.brandId));
  const hasSku = listed.some((p) => !!p.sku?.trim());
  const hasBarcode = listed.some((p) => !!p.barcode?.trim());

  const target = view && "id" in view ? s.products.find((p) => p.id === view.id) : undefined;
  const close = () => setView(null);
  const admin = erp.isAdmin();
  const popup = view?.k === "delete" && target ? (
    <DeleteProductDialog p={target} s={s} tr={tr} money={money} onClose={close} onRemoved={close} />
  ) : view?.k === "import" ? (
    <GlassPage label={tr("Import Products")} onClose={close}>
      <div className="inventory-box dash-panel pw-page">
        <PageHead title={tr("Import Products")} onBack={close} tr={tr} />
        <ImportCenter tr={tr} only="Products" />
      </div>
    </GlassPage>
  ) : view && target ? (
    <GlassPage label={tr(view.k === "details" ? "Product Details" : "Edit Product")} medium={view.k === "details"} onClose={close}>
      {view.k === "details" ? <ProductDetails p={target} s={s} tr={tr} money={money} onBack={close} /> : <ProductEdit key={target.id} p={target} s={s} tr={tr} money={money} onBack={close} />}
    </GlassPage>
  ) : null;

  const SortControl = ({ k, children, className }: { k: SortKey; children: ReactNode; className?: string }) => {
    const on = sort?.key === k;
    const Icon = !on ? ArrowUpDown : sort?.up ? ArrowUp : ArrowDown;
    return <button type="button" className={cn("pw-sort-control", className)} aria-pressed={on} onClick={() => setSort(on && !sort?.up ? null : { key: k, up: !on })}>{children}<Icon /></button>;
  };
  const Head = ({ k, children, end, hidden, className }: { k?: SortKey; children: ReactNode; end?: boolean; hidden?: boolean; className?: string }) => {
    if (!k) return <th hidden={hidden} className={cn(end && "is-end", className)}>{children}</th>;
    const on = sort?.key === k;
    return (
      <th hidden={hidden} className={cn(end && "is-end", className)} aria-sort={!on ? "none" : sort?.up ? "ascending" : "descending"}>
        <SortControl k={k}>{children}</SortControl>
      </th>
    );
  };
  const open = (id: string) => setView({ k: "details", id });
  const allOnPage = rows.length > 0 && rows.every((p) => picked.has(p.id));

  return (
    <div className="pw-list">
      <div className="pw-toolbar">
        <div className="pw-search">
          <InventorySearch
            q={q}
            setQ={setQ}
            tr={tr}
            placeholder="Search product by name, SKU or barcode..."
          />
          <button type="button" className="pw-btn pw-tool pw-scan-add" onClick={() => setScanningBarcode(true)} aria-label={tr("Scan barcode")} title={tr("Scan barcode")}><ScanLine /><span>{tr("Scan barcode")}</span></button>
        </div>
        {/* One row (owner, 2026-12-22): search and scan · product count · All / Low / Out of Stock · Add Product, Import, Share. */}
        <div className="pw-list-controls pw-toolbar-filters">
          {picked.size>0 && admin && !store.get()?.staff && status!=="ARCHIVED"
            ? <button className="pw-btn is-primary" onClick={()=>setBulk(true)}>{tr("Edit selected")} ({picked.size})</button>
            : <span className="pw-count" aria-live="polite">{`${filtered.length} ${tr("products")}`}</span>}
          {/* Stock Status (owner, 2026-12-01): the same LOW/OUT rules and reorder levels as the rest of Inventory; works with search. */}
          {/* Side-by-side buttons instead of a drop-down (owner, 2026-12-21). */}
          <div className="pw-stock-filter" role="group" aria-label={tr("Stock Status")}>
            {([
              ["all", "All Stock"],
              ["LOW", "Low Stock"],
              ["OUT", "Out of Stock"],
              ...(!["all", "LOW", "OUT"].includes(status) ? [[status, status === "ARCHIVED" ? "Archived" : status === "ATTENTION" ? "Needs attention" : "In Stock"]] : []),
            ] as [string, string][]).map(([value, label]) => (
              <button key={value} type="button" className={`pw-stock-chip${status === value ? " is-on" : ""}`} aria-pressed={status === value} onClick={() => { setStatus(value); setPicked(new Set()); }}>{tr(label)}</button>
            ))}
          </div>
        </div>
        <button type="button" className="pw-btn is-primary pw-add" onClick={onAdd} aria-label={tr("Add Product")}><Plus /><span>{tr("Add Product")}</span></button>
        {/* Quick Add (voice or a price-list photo) sits beside Add Product instead of under Stock (owner, 2026-12-26). */}
        {onQuickAdd && <button type="button" className="pw-btn pw-tool pw-quick-add" onClick={onQuickAdd} aria-label={tr("Quick Add")} title={tr("Quick Add")}><Mic /><span>{tr("Quick Add")}</span></button>}
        <button type="button" className="pw-btn pw-tool pw-import" onClick={() => setView({ k: "import" })} aria-label={tr("Import")} title={tr("Import")}><Upload /><span>{tr("Import")}</span></button>
        <button type="button" className="pw-btn pw-tool pw-export" onClick={() => setExporting(true)} aria-label={tr("Share")} title={tr("Share")}><Share2 /><span>{tr("Share")}</span></button>
      </div>
      {scanningBarcode && <Scanner tr={tr} onClose={() => setScanningBarcode(false)} onCode={(code) => { setScanningBarcode(false); if (erp.findByCode(s, code)) setQ(code); else onUnknown(code); }} />}

      <div className="inventory-box dash-panel pw-table-card">
        {rows.length ? (
          <div className="pw-table-scroll">
          <table className="pw-table">
            <thead>
              <tr>
                <th className="pw-c-check"><input type="checkbox" aria-label={tr("Select all products shown")} checked={allOnPage} onChange={(e) => setPicked((prev) => { const next = new Set(prev); rows.forEach((p) => (e.target.checked ? next.add(p.id) : next.delete(p.id))); return next; })} /></th>
                <th className="pw-c-name" aria-sort={sort?.key === "name" ? sort.up ? "ascending" : "descending" : "none"}>
                  <SortControl k="name" className="pw-sort-name">{tr("Product Name")}</SortControl>
                </th>
                <Head k="category" hidden={!hasCategory}>{tr("Category")}</Head>
                <Head k="brand" hidden={!hasBrand}>{tr("Brand")}</Head>
                <Head k="sku" hidden={!hasSku}>{tr("SKU")}</Head>
                <Head hidden={!hasBarcode}>{tr("Barcode")}</Head>
                <Head k="qty" className="pw-c-stock">{tr("Stock")}</Head>
                <Head>{tr("Days left")}</Head>
                <Head k="buy" end>{tr("Buying Price")}</Head>
                <Head k="sell" end>{tr("Selling Price")}</Head>
                <Head end>{tr("Actions")}</Head>
              </tr>
            </thead>
            <tbody>
              {rows.map((p, index) => {
                const category = named(s.categories, p.categoryId), brand = named(s.brands, p.brandId);
                const stock = countLabel(s, p.qty, findUnit(s, p.unit)?.abbr || p.unit);
                return (
                  <tr key={p.id} onClick={(e) => { if (!(e.target as HTMLElement).closest(".pw-c-check, .pw-c-action, .pw-stock-open")) open(p.id); }}>
                    <td className="pw-c-check"><span className="pw-row-select"><span>{String(index + 1).padStart(2, "0")}</span><input type="checkbox" aria-label={`${tr("Select")} ${p.name}`} checked={picked.has(p.id)} onChange={(e) => setPicked((prev) => { const next = new Set(prev); if (e.target.checked) next.add(p.id); else next.delete(p.id); return next; })} /></span></td>
                    <td className="pw-c-name">
                      <button type="button" className="pw-name" aria-label={p.name} title={p.name}>
                        {p.image && <img src={p.image} alt="" />}
                        <span className="pw-name-content">
                          <span className="pw-name-text">{p.name}</span>
                          {p.barcode && <small className="pw-name-barcode">{tr("Barcode")}: {p.barcode}</small>}
                        </span>
                      </button>
                    </td>
                    <td hidden={!hasCategory} className="pw-c-category" title={category}><span className="pw-category-pill">{category}</span></td>
                    <td hidden={!hasBrand} className="pw-c-wide" title={brand}>{brand}</td>
                    <td hidden={!hasSku} className="pw-c-wide"><span className="pw-code" title={p.sku}>{p.sku}</span></td>
                    <td hidden={!hasBarcode} className="pw-c-wide pw-c-barcode" title={p.barcode}>{p.barcode}</td>
                    <td className="pw-c-stock"><button type="button" className={cn("pw-stock pw-stock-open", `is-${tone(p)}`)} onClick={() => setStockOf(p.id)} aria-label={`${tr("Stock by Location")}: ${p.name}, ${stock}`} title={tr("Stock by Location")}>
                      <span className="pw-stock-quantity">{stock}</span>
                    </button></td>
                    <td className="pw-c-stock" title={tr("Days of stock remaining")+" / "+tr("Last 30 days")}>{pace(p.id,p.qty) ?? "-"}</td>
                    <td className="pw-c-money is-end" data-label={tr("Buy")}><MoneyAmount currency={currency} digits={priceDigits(p.buy)} /></td>
                    <td className="pw-c-money is-end" data-label={tr("Sell")}><MoneyAmount currency={currency} digits={priceDigits(p.sell)} /></td>
                    <td className="pw-c-action"><span className="pw-row-actions">
                      <button type="button" className="pw-pen" aria-label={`${tr("Edit")} ${p.name}`} title={tr("Edit")} onClick={() => setView({ k: "edit", id: p.id })}><Pencil /></button>
                      {admin && !p.archived && <button type="button" className="pw-pen pw-row-delete" aria-label={`${tr("Delete")} ${p.name}`} title={tr("Delete")} onClick={() => setView({ k: "delete", id: p.id })}><Trash2 /></button>}
                    </span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        ) : (
          <div className="pw-empty">
            <p>{q.trim() ? `${tr("No product matches")} "${q.trim()}"` : tr(active.length ? "No products found" : "No products registered yet")}</p>
            <button type="button" className="pw-btn is-primary" onClick={() => (q.trim() ? onUnknown(q.trim()) : onAdd())}><Plus /><span>{tr("Add New Product")}</span></button>
          </div>
        )}

      </div>

      {bulk && <SelectedProducts rows={active.filter(p=>picked.has(p.id))} tr={tr} money={money} close={()=>setBulk(false)} saved={()=>{setBulk(false);setPicked(new Set());}} />}
      {popup}
      {stockOf && (() => { const p = s.products.find((x) => x.id === stockOf); return p ? <StockByLocation p={p} s={s} tr={tr} onClose={() => setStockOf(null)} /> : null; })()}
      {exporting && <ExportDialog s={s} tr={tr} shop={shop} all={active} filtered={filtered} selected={s.products.filter((p) => picked.has(p.id))} onClose={() => setExporting(false)} />}
    </div>
  );
}
