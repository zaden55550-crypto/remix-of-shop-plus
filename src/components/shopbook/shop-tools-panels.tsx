// Shop tools screens (owner, 2026-11-23): Credit book, Loyalty, Alerts (Sales app) and Stock Count, Reorder, Shop Prices and Quick
// add by voice (Inventory). Messages open the phone's own WhatsApp or SMS app; a connected provider can send them later instead.
import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Mic, ScanLine } from "lucide-react";
import { toast } from "sonner";
import { ShopButton } from "@/components/ui/shop-button";
import { Scanner, useBusinessErp } from "@/components/shopbook/product-search";
import { GlassPage } from "@/components/shopbook/glass-page";
import { countLabel } from "@/lib/catalog";
import { parseQty } from "@/lib/qty-parse";
import { scopeToShop } from "@/lib/shop-scope";
import { useLanguage } from "@/hooks/use-language";
import * as erp from "@/lib/erp";
import { listLocations, MAIN_LOCATION } from "@/lib/locations";
import { paymentLines } from "@/lib/ready-setup";
import { readSettings, saveSettings } from "@/lib/settings-config";
import { store } from "@/lib/shopbook";
import { creditReminder, debtors, loyalty, orderMessage, parseSpokenProduct, pointsOf, redeemPoints, reorderSuggestions, saveLoyalty, theftAlerts, type Reorder } from "@/lib/shop-tools";
import { smsLink, waLink } from "@/lib/whatsapp";
import { readPricePhoto, type PhotoLine } from "@/lib/ai/price-photo.functions";

type Money = (n: number) => string;
const country = () => store.get()?.country;
const business = () => store.get()?.shopName ?? "";
const fail = (tr: (x: string) => string, e: unknown) => toast.error(tr(e instanceof Error ? e.message : "Something went wrong"));

/* ---------- Credit book ---------- */
export function CreditBook({ s, money }: { s: erp.ErpState; money: Money }) {
  const { tr } = useLanguage();
  const list = debtors(s), total = list.reduce((a, c) => a + c.balance, 0);
  return <div className="tools-panel">
    <h3>{tr("Credit book")} <small>{list.length} · {money(total)}</small></h3>
    <p className="settings-note">{tr("Customers who owe you. Send a polite reminder with your ways to pay by WhatsApp or SMS.")}</p>
    {!list.length ? <p className="settings-note">{tr("Nobody owes you right now.")}</p> : <ul className="tools-list">
      {list.map((c) => { const text = creditReminder(c, { business: business(), money, tr, payLines: paymentLines(tr) }); return <li key={c.id}>
        <span><b>{c.name}</b><small>{c.phone ?? tr("No phone")}</small></span><b className="tools-amount">{money(c.balance)}</b>
        <a className="tools-btn is-wa" href={waLink(text, c.phone, country())} target="_blank" rel="noopener">WhatsApp</a>
        <a className="tools-btn is-sms" href={smsLink(text, c.phone)}>SMS</a>
      </li>; })}
    </ul>}
  </div>;
}

/* ---------- Loyalty ---------- */
export function LoyaltyPanel({ s, money }: { s: erp.ErpState; money: Money }) {
  const { tr } = useLanguage();
  const [l, setL] = useState(loyalty());
  const [use, setUse] = useState<Record<string, string>>({});
  const rows = s.customers.map((c) => ({ c, pts: pointsOf(s, c, l) })).filter((x) => x.pts > 0).sort((a, b) => b.pts - a.pts);
  return <div className="tools-panel">
    <h3>{tr("Loyalty points")}</h3>
    <div className="tools-row">
      <label className="feature-check"><input type="checkbox" checked={l.on} onChange={(e) => setL({ ...l, on: e.target.checked })} /> {tr("Customers earn points")}</label>
      <label className="inventory-field"><span>{tr("1 point for every")}</span><input className="inventory-input" inputMode="decimal" value={l.earnPer} onChange={(e) => setL({ ...l, earnPer: Number(e.target.value) || 0 })} /></label>
      <label className="inventory-field"><span>{tr("1 point is worth")}</span><input className="inventory-input" inputMode="decimal" value={l.pointValue} onChange={(e) => setL({ ...l, pointValue: Number(e.target.value) || 0 })} /></label>
      <ShopButton onClick={() => { try { saveLoyalty(l); toast.success(tr("Saved")); } catch (e) { fail(tr, e); } }}>{tr("Save")}</ShopButton>
    </div>
    <p className="settings-note">{tr("Points come from each customer's sales; returns take them back. To use points, redeem them here and give that amount as a discount at the till.")}</p>
    {l.on && (rows.length ? <ul className="tools-list">{rows.map(({ c, pts }) => <li key={c.id}>
      <span><b>{c.name}</b><small>{pts} {tr("points")} · {money(pts * l.pointValue)}</small></span>
      <input className="inventory-input tools-small" inputMode="numeric" placeholder={String(pts)} value={use[c.id] ?? ""} onChange={(e) => setUse({ ...use, [c.id]: e.target.value.replace(/\D/g, "") })} />
      <ShopButton variant="outline" onClick={() => { try { const v = redeemPoints(c.id, Number(use[c.id] || pts)); toast.success(`${tr("Give a discount of")} ${money(v)}`); setUse({ ...use, [c.id]: "" }); } catch (e) { fail(tr, e); } }}>{tr("Redeem")}</ShopButton>
    </li>)}</ul> : <p className="settings-note">{tr("No customer has points yet. Points start with the next sale to a named customer.")}</p>)}
  </div>;
}

/* ---------- Theft alerts ---------- */
export function AlertsPanel({ s, money }: { s: erp.ErpState; money: Money }) {
  const { tr } = useLanguage();
  const [pct, setPct] = useState(String(readSettings().alertDiscountPct ?? 20));
  const list = theftAlerts(s, { money, tr, discountPct: Number(pct) || 20 });
  const text = [`${business()} · ${tr("Alerts")}`, ...list.slice(0, 15).map((a) => `- ${new Date(a.at).toLocaleString("en-GB")} · ${a.user}: ${a.text}`)].join("\n");
  return <div className="tools-panel">
    <h3>{tr("Alerts")} <small>{list.length} · {tr("last 7 days")}</small></h3>
    <div className="tools-row">
      <label className="inventory-field"><span>{tr("Alert on discounts of at least (%)")}</span><input className="inventory-input" inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value.replace(/\D/g, ""))} onBlur={() => saveSettings({ alertDiscountPct: Number(pct) || 20 })} /></label>
      {list.length > 0 && <a className="tools-btn is-wa" href={waLink(text, store.get()?.phone, country())} target="_blank" rel="noopener">{tr("Send to my WhatsApp")}</a>}
    </div>
    <p className="settings-note">{tr("Big discounts, sales below buying price, returns and short cash-ups, with who did them.")}</p>
    {list.length ? <ul className="tools-list">{list.map((a) => <li key={a.id} className={`is-${a.kind}`}><span><b>{a.text}</b><small>{new Date(a.at).toLocaleString("en-GB")} · {a.user}</small></span></li>)}</ul> : <p className="settings-note">{tr("Nothing to look at. Well done.")}</p>}
  </div>;
}

/* ---------- Stock count by phone ---------- */
export function StockCount() {
  const { tr } = useLanguage();
  const businessState = useBusinessErp();
  const shopId = erp.activeShop(businessState);
  const businessId = erp.activeBusiness(businessState);
  const shops = listLocations(businessState).filter((location) => location.type === "shop" && location.active !== false);
  const shop = shops.find((location) => location.id === shopId);
  const s = useMemo(() => scopeToShop(businessState, shopId), [businessState, shopId]);

  return <div className="tools-panel">
    <h3>{tr("Stock count")}</h3>
    <label className="inventory-field">
      <span>{tr("Shop")}</span>
      <select className="inventory-input" value={shop?.id ?? ""} disabled={!!store.get()?.staff} onChange={(event) => erp.selectShop(event.target.value)}>
        {!shop && <option value="" disabled>{tr("Choose a shop")}</option>}
        {shops.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
      </select>
    </label>
    {shop && <StockCountDraft key={JSON.stringify([businessId, shopId])} s={s} shop={shop} businessId={businessId} />}
  </div>;
}

function StockCountDraft({ s, shop, businessId }: {
  s: erp.ErpState;
  shop: erp.Location;
  businessId: string;
}) {
  const { tr } = useLanguage();
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [q, setQ] = useState("");
  const [scan, setScan] = useState(false);
  const [review, setReview] = useState<{ p: erp.Product; expected: number; actual: number; difference: number }[] | null>(null);
  const found = q.trim() ? erp.searchProducts(s, q).slice(0, 6) : [];
  const lines = Object.entries(counted).map(([id, raw]) => {
    const p = s.products.find((product) => product.id === id && !product.archived);
    const parsed = raw.includes("-") ? null : parseQty(raw);
    const rounded = parsed === null ? null : erp.roundQty(parsed);
    const actual = rounded !== null && Number.isFinite(rounded) &&
      !(erp.isWholeUnit(p?.unit, s.units) && !Number.isInteger(rounded)) ? rounded : null;
    return { id, p, raw, actual, difference: p && actual !== null ? erp.roundQty(actual - p.qty) : null };
  });
  const editCount = (id: string, value: string) => setCounted((current) => ({ ...current, [id]: value }));
  const addCode = (code: string) => {
    setScan(false);
    const p = erp.findByCode(s, code);
    if (!p) { toast.error(tr("Barcode not found")); return; }
    const line = lines.find((item) => item.id === p.id);
    if (line?.raw.trim() && line.actual === null) {
      toast.error(tr("Enter a valid count before adding another scan"));
      return;
    }
    editCount(p.id, String(erp.roundQty((line?.actual ?? 0) + 1)));
    toast.success(p.name);
  };
  const startReview = () => {
    const rows = lines.flatMap(({ p, actual, difference }) =>
      p && actual !== null && difference !== null ? [{ p, expected: p.qty, actual, difference }] : [],
    );
    if (rows.length !== lines.length) { toast.error(tr("Enter a valid count for each product")); return; }
    setReview(rows);
  };
  const apply = () => {
    if (!review?.some((line) => line.difference !== 0)) return;
    try {
      erp.runErpTransaction(() => {
        const current = erp.load();
        if (erp.activeBusiness(current) !== businessId || erp.activeShop(current) !== shop.id ||
          (shop.id !== MAIN_LOCATION && !current.locations.some((location) => location.id === shop.id && location.active !== false && location.type === "shop"))) {
          throw new erp.ErpError("The active shop changed. Review the count again.");
        }
        const carried = erp.carriedAt(current, shop.id);
        if (review.some(({ p, expected }) => {
          const currentProduct = current.products.find((product) => product.id === p.id);
          return !currentProduct || !carried.has(p.id) || !erp.atBusiness(currentProduct, businessId) ||
            currentProduct.archived || currentProduct.unit !== p.unit ||
            erp.shopStock(current, currentProduct, shop.id) !== expected;
        })) {
          throw new erp.ErpError("Stock changed after review. Check the latest expected quantities and review again.");
        }
        for (const { p, actual, difference } of review) {
          if (difference !== 0) erp.adjustStock(p.id, actual, "Stock count");
        }
      });
      setCounted({});
      toast.success(tr("Stock updated from the count"));
    } catch (error) { fail(tr, error); }
    setReview(null);
  };
  const headers = <thead><tr>
    <th scope="col">{tr("Product")}</th><th scope="col">{tr("Expected")}</th>
    <th scope="col">{tr("Counted")}</th><th scope="col">{tr("Difference")}</th>
  </tr></thead>;
  const differenceLabel = (difference: number, unit: string | undefined) =>
    `${difference > 0 ? "+" : difference < 0 ? "-" : ""}${countLabel(s, Math.abs(difference), unit)}`;

  return <>
    <p className="settings-note">{tr("Scan each item or enter its counted quantity. Review the differences before posting adjustments.")}</p>
    <div className="tools-row">
      <ShopButton onClick={() => setScan(true)}><ScanLine aria-hidden /> {tr("Scan")}</ShopButton>
      <input className="inventory-input" placeholder={tr("Search products")} value={q} onChange={(e) => setQ(e.target.value)} />
    </div>
    {found.length > 0 && <ul className="tools-list">{found.map((p) => <li key={p.id}>
      <span><b>{p.name}</b><small>{tr("Expected")}: {countLabel(s, p.qty, p.unit)}</small></span>
      <ShopButton variant="outline" onClick={() => { editCount(p.id, counted[p.id] ?? ""); setQ(""); }}>{tr("Count")}</ShopButton>
    </li>)}</ul>}
    {lines.length > 0 && <>
      <div className="pm-table-wrap">
        <table className="pm-table" aria-label={tr("Stock count")}>{headers}<tbody>{lines.map(({ id, p, raw, actual, difference }) => <tr key={id}>
          <td>{p?.name ?? tr("Product unavailable")}</td>
          <td>{p ? countLabel(s, p.qty, p.unit) : "—"}</td>
          <td><input className="inventory-input tools-small" inputMode="decimal" aria-label={`${tr("Counted")} · ${p?.name ?? id}`} aria-invalid={!!raw.trim() && actual === null} value={raw} onChange={(e) => editCount(id, e.target.value)} /></td>
          <td>{difference === null ? "—" : differenceLabel(difference, p?.unit)}</td>
        </tr>)}</tbody></table>
      </div>
      <div className="tools-row">
        <ShopButton onClick={startReview}>{tr("Review count")}</ShopButton>
        <ShopButton variant="outline" onClick={() => setCounted({})}>{tr("Clear count")}</ShopButton>
      </div>
    </>}
    {review && <GlassPage label={tr("Review stock count")} onClose={() => setReview(null)}>
      <div className="grid min-w-0 gap-3">
        <h3>{tr("Review stock count")} · {shop.name}</h3>
        {!review.some((line) => line.difference !== 0) && <p>{tr("All counts match the expected stock.")}</p>}
        <div className="pm-table-wrap">
          <table className="pm-table" aria-label={tr("Reviewed quantities")}>{headers}<tbody>{review.map(({ p, expected, actual, difference }) => <tr key={p.id}>
            <td>{p.name}</td><td>{countLabel(s, expected, p.unit)}</td>
            <td>{countLabel(s, actual, p.unit)}</td><td>{differenceLabel(difference, p.unit)}</td>
          </tr>)}</tbody></table>
        </div>
        <div className="tools-row">
          <ShopButton variant="outline" onClick={() => setReview(null)}>{tr("Back to count")}</ShopButton>
          <ShopButton disabled={!review.some((line) => line.difference !== 0)} onClick={apply}>{tr("Post adjustments")}</ShopButton>
        </div>
      </div>
    </GlassPage>}
    {scan && <Scanner onCode={addCode} onClose={() => setScan(false)} tr={tr} />}
  </>;
}

/* ---------- Reorder suggestions ---------- */
export function ReorderPanel({ s }: { s: erp.ErpState }) {
  const { tr } = useLanguage();
  const list = reorderSuggestions(s);
  const bySupplier = useMemo(() => { const m = new Map<string, Reorder[]>(); for (const l of list) m.set(l.supplier ?? "", [...(m.get(l.supplier ?? "") ?? []), l]); return [...m]; }, [list]);
  return <div className="tools-panel">
    <h3>{tr("Reorder suggestions")}</h3>
    <p className="settings-note">{tr("From the last 4 weeks of sales: what runs out first and how many to order for 2 weeks.")}</p>
    {!list.length ? <p className="settings-note">{tr("Nothing needs ordering yet.")}</p> : bySupplier.map(([sup, lines]) => { const phone = s.suppliers.find((x) => x.name === sup)?.phone; return <section key={sup || "none"} className="tools-group">
      <h4>{sup || tr("No supplier yet")}{sup && <a className="tools-btn is-wa" href={waLink(orderMessage(lines, business(), tr), phone, country())} target="_blank" rel="noopener">{tr("Send order by WhatsApp")}</a>}</h4>
      <ul className="tools-list">{lines.map((l) => <li key={l.product.id}><span><b>{l.product.name}</b><small>{l.left} {tr("left")} · {l.perDay}/{tr("day")} · {l.daysLeft} {tr("days")}</small></span><b className="tools-amount">{tr("Order")} {l.order}</b></li>)}</ul>
    </section>; })}
  </div>;
}

/** Buying price and current retail price side by side, shown wherever prices are set. */
export function PriceGuide({ buy, sell, money: cash }: { buy: number; sell: number; money: (n: number) => string }) {
  const { tr } = useLanguage();
  const margin = buy > 0 && sell > 0 ? Math.round(((sell - buy) / sell) * 100) : null;
  return (
    <p className="price-guide">
      <span>{tr("Buying price")}: <b>{buy > 0 ? cash(buy) : "—"}</b></span>
      <span>{tr("Retail price")}: <b>{cash(sell)}</b></span>
      {margin !== null && <span className={margin < 0 ? "is-loss" : ""}>{tr("Margin")}: <b>{margin}%</b></span>}
    </p>
  );
}
/* ---------- Price per shop ---------- */
export function ShopPrices({ s, money }: { s: erp.ErpState; money: Money }) {
  const { tr } = useLanguage();
  const shops = listLocations(s).filter((l) => l.type === "shop" && l.active !== false);
  const [q, setQ] = useState(""), [pid, setPid] = useState(""), [price, setPrice] = useState(""), [pick, setPick] = useState<string[]>([]);
  const p = s.products.find((x) => x.id === pid);
  const found = erp.searchProducts(s, q).slice(0, 300);
  useEffect(() => { setPick(shops.map((x) => x.id)); }, [pid]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => {
    if (!p) return;
    const v = Number(price);
    if (!(v >= 0)) { toast.error(tr("Enter the new price")); return; }
    // A price below what the product costs is asked about once before it is saved (owner, 2026-12-26).
    if (p.buy > 0 && v < p.buy && !window.confirm(`${tr("Below buying price")}: ${money(v)} < ${money(p.buy)}. ${tr("Save anyway?")}`)) return;
    try {
      erp.runErpTransaction(() => { for (const id of pick) { if (id === MAIN_LOCATION) erp.updateProduct(p.id, { sell: v }); else erp.setShopPrice(p.id, id, v); } });
      toast.success(`${p.name}: ${money(v)} · ${pick.length} ${tr(pick.length === 1 ? "shop" : "shops")}`); setPrice(""); setPid("");
    } catch (e) { fail(tr, e); }
  };
  // Compact (owner, 2026-12-25): title, note and search on one row, one short line per product, and the buying and retail
  // prices beside each, so the owner can decide the new price at a glance.
  return <div className="tools-panel shop-prices-compact">
    <div className="tools-row shop-prices-head">
      <h3>{tr("Shop prices")}</h3>
      <small className="settings-note">{tr("Change a price and choose which shops it applies to. Shops you leave out keep their own price.")}</small>
      <input className="inventory-input" type="search" placeholder={tr("Search products")} aria-label={tr("Search products")} value={q} onChange={(e) => setQ(e.target.value)} />
    </div>
    <ul className="tools-list shop-prices-found">{found.map((x) => <li key={x.id}><b translate="no" title={x.name}>{x.name}</b><small>{tr("Buying price")}: {x.buy > 0 ? money(x.buy) : "—"}</small><small>{tr("Retail price")}: {money(x.sell)}</small><ShopButton variant="outline" onClick={() => { setPid(x.id); setPrice(""); }}>{tr("Choose")}</ShopButton></li>)}</ul>
    {/* The chosen product opens in a window over the list (owner, 2026-12-25), with the shared red Close. */}
    {p && <GlassPage narrow label={`${tr("Shop prices")} · ${p.name}`} onClose={() => setPid("")}>
      <div className="tools-panel shop-prices-compact shop-prices-edit">
        <h3 translate="no">{p.name}</h3>
        <PriceGuide buy={p.buy} sell={p.sell} money={money} />
        <ul className="tools-list">{shops.map((l) => <li key={l.id}><label className="feature-check"><input type="checkbox" checked={pick.includes(l.id)} onChange={(e) => setPick(e.target.checked ? [...pick, l.id] : pick.filter((x) => x !== l.id))} /> {l.name}</label><small>{tr("Now")}: {money(erp.shopPrice(p, l.id))}</small></li>)}</ul>
        <div className="tools-row"><input className="inventory-input" inputMode="decimal" placeholder={tr("New price")} aria-label={tr("New price")} value={price} onChange={(e) => setPrice(e.target.value)} />{p.buy > 0 && price !== "" && Number(price) < p.buy && <small className="price-below-buy">{tr("Below buying price")}</small>}<ShopButton disabled={!pick.length} onClick={save}>{tr("Update chosen shops")}</ShopButton></div>
      </div>
    </GlassPage>}
  </div>;
}

/* ---------- Quick add by voice ---------- */
type Rec = { lang: string; interimResults: boolean; onresult: (e: { results: { 0: { transcript: string } }[] }) => void; onerror: () => void; onend: () => void; start: () => void; stop: () => void };
export function VoiceAdd() {
  const { tr } = useLanguage();
  const [f, setF] = useState({ name: "", sell: "", qty: "" });
  const [listening, setListening] = useState(false);
  const rec = useRef<Rec | null>(null);
  const Speech = typeof window !== "undefined" ? ((window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => Rec }).webkitSpeechRecognition) : undefined;
  const listen = () => {
    if (!Speech) { toast.error(tr("This browser can't listen. Use Chrome on Android or a computer.")); return; }
    const r = new Speech(); rec.current = r; r.lang = "en-KE"; r.interimResults = false;
    r.onresult = (e) => { const got = parseSpokenProduct(e.results[0]?.[0]?.transcript ?? ""); setF({ name: got.name, sell: got.sell ? String(got.sell) : "", qty: got.qty ? String(got.qty) : "" }); };
    r.onerror = () => { setListening(false); toast.error(tr("Didn't catch that. Try again.")); };
    r.onend = () => setListening(false);
    setListening(true); r.start();
  };
  const add = () => {
    try {
      if (!f.name.trim()) throw new erp.ErpError("Enter the product name");
      if (!(Number(f.sell) > 0)) throw new erp.ErpError("Enter the selling price");
      erp.addProduct({ name: f.name.trim(), sell: Number(f.sell), buy: 0, qty: Number(f.qty) || 0, unit: "pcs" });
      toast.success(`${tr("Added")}: ${f.name}`); setF({ name: "", sell: "", qty: "" });
    } catch (e) { fail(tr, e); }
  };
  return <div className="tools-panel">
    <h3>{tr("Quick add by voice")}</h3>
    <p className="settings-note">{tr("Tap the microphone and say the product, price and quantity, for example: “Sugar 1 kilo 180 shillings 20 pieces”. Check it, then Add.")}</p>
    <ShopButton onClick={listen} disabled={listening}><Mic aria-hidden /> {tr(listening ? "Listening…" : "Speak")}</ShopButton>
    <div className="tools-row">
      <label className="inventory-field"><span>{tr("Product name")}</span><input className="inventory-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <label className="inventory-field"><span>{tr("Selling price")}</span><input className="inventory-input" inputMode="decimal" value={f.sell} onChange={(e) => setF({ ...f, sell: e.target.value })} /></label>
      <label className="inventory-field"><span>{tr("Quantity")}</span><input className="inventory-input" inputMode="decimal" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></label>
      <ShopButton onClick={add}>{tr("Add")}</ShopButton>
    </div>
    <PhotoAdd />
  </div>;
}

/** Shrinks a photo to at most 1600px so it uploads quickly, as a JPEG data URL. */
async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  } finally { URL.revokeObjectURL(url); }
}

/** Photo of a price list: the AI reads the lines; the owner checks them and adds the ones they want (normal addProduct). */
function PhotoAdd() {
  const { tr } = useLanguage();
  const [lines, setLines] = useState<(PhotoLine & { pick: boolean })[]>([]), [busy, setBusy] = useState(false);
  const pick = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try { const r = await readPricePhoto({ data: { image: await shrink(file) } }); setLines(r.lines.map((l) => ({ ...l, pick: !!l.sell }))); if (!r.lines.length) toast(tr("No products found in the photo")); }
    catch (e) { fail(tr, e instanceof Error && /sign|auth|401/i.test(e.message) ? new Error("Sign in online to read photos") : e); } finally { setBusy(false); }
  };
  const addAll = () => {
    let n = 0;
    for (const l of lines.filter((x) => x.pick)) {
      try { erp.addProduct({ name: l.name, sell: l.sell ?? 0, buy: 0, qty: l.qty ?? 0, unit: l.unit || "pcs" }); n++; } catch (e) { fail(tr, e); }
    }
    if (n) toast.success(`${tr("Added")}: ${n}`); setLines(lines.filter((x) => !x.pick));
  };
  const set = (i: number, p: Partial<PhotoLine & { pick: boolean }>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  return <>
    <h3>{tr("Quick add from a photo")}</h3>
    <p className="settings-note">{tr("Take a photo of a price list, shelf labels or a supplier invoice. Check each line, then Add the ticked ones. Nothing is saved until you tap Add.")}</p>
    <label className={"shop-button tools-photo" + (busy ? " is-busy" : "")}><Camera aria-hidden /> {tr(busy ? "Reading the photo…" : "Take or choose a photo")}
      <input type="file" accept="image/*" capture="environment" hidden disabled={busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} /></label>
    {lines.length > 0 && <>
      <table className="tools-table"><thead><tr><th /><th>{tr("Product name")}</th><th>{tr("Selling price")}</th><th>{tr("Quantity")}</th><th>{tr("Unit")}</th></tr></thead>
        <tbody>{lines.map((l, i) => <tr key={i}>
          <td><input type="checkbox" checked={l.pick} onChange={(e) => set(i, { pick: e.target.checked })} aria-label={tr("Add")} /></td>
          <td><input className="inventory-input" value={l.name} onChange={(e) => set(i, { name: e.target.value })} /></td>
          <td><input className="inventory-input" inputMode="decimal" value={l.sell ?? ""} onChange={(e) => set(i, { sell: Number(e.target.value) || null })} /></td>
          <td><input className="inventory-input" inputMode="decimal" value={l.qty ?? ""} onChange={(e) => set(i, { qty: Number(e.target.value) || null })} /></td>
          <td><input className="inventory-input" value={l.unit ?? ""} onChange={(e) => set(i, { unit: e.target.value || null })} /></td>
        </tr>)}</tbody></table>
      <ShopButton onClick={addAll} disabled={!lines.some((l) => l.pick)}>{tr("Add ticked products")}</ShopButton>
    </>}
  </>;
}
