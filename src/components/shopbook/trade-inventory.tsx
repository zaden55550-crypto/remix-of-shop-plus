import type { Ctx } from "@/routes/inventory";
import type { ReactNode } from "react";
import type { KpiTone } from "./kpi";
import { readSettings, useSettings } from "@/lib/settings-config";
type Go = Ctx["go"];
type Cells = (string | number)[];
type Props = Ctx & { tab: string };
import { useState } from "react";
import { GlassPage } from "@/components/shopbook/glass-page";
import { Kpi, KpiRow } from "@/components/shopbook/kpi";
import { useBusinessErp } from "@/components/shopbook/product-search";
import { ExpiryList } from "@/components/shopbook/expiry-list";
import { StockCount } from "@/components/shopbook/shop-tools-panels";
import { saveAdjustment } from "@/lib/stock-docs";
import { expiringStock } from "@/lib/batches";
import { listLocations } from "@/lib/locations";
import { remaining } from "@/lib/inventory-flow";
import { toast } from "sonner";
import * as e from "@/lib/erp";
import { BreakdownPage } from "@/components/shopbook/trade-docs";
import { ListScreen } from "@/components/shopbook/purchase-ui";
import { productBatches } from "@/lib/batches";
export const overviewTabs = ["Summary", "Pending Approvals", "Expiring Soon", "Alerts"];
export const productTabs = ["Stock Count", "Stock by Location", "Stock Conversion"];
export const configTabs = ["Pricing Setup", "Inventory Preferences"] as const;
export const reportTabs = [
  "Stock Valuation",
  "Stock Movement",
  "Stock Performance",
  "Stock Aging",
  "Loss & Waste",
  "Expiry Report",
  "Reorder Report",
  "Count Variance",
  "Returns & Transfers",
];

const O = "overview",
  P = "products & stock",
  R = "returns & transfers",
  C = "configuration",
  D = "reports";
const defaultRules = { expiry: 7, delay: 24, pending: true };
const industry: Record<string, string> = {
  "Retail shop": "Shelf|Supplier code|Pack size",
  Grocery: "Selling weight|Batch|Expiry date",
  "Jewellery shop": "Weight in grams|Purity|Certificate number",
  Agrovet: "Batch|Expiry date|Pack size",
  Mitumba: "Bale reference|Grade|Size",
  Supermarket: "Aisle|Shelf|Carton size",
  "Hardware shop": "Dimensions|Grade|Length per roll",
  "General merchandise": "Model|Colour|Pack size",
  Butchery: "Cut|Weight in kg|Use by",
  "Gas / LPG dealer": "Cylinder size|Cylinder brand|Deposit",
  "Wholesale business": "Case size|Minimum order|Trade tier",
  "Cosmetics shop": "Shade|Volume|Batch",
  "Building materials": "Grade|Length|Pieces per bundle",
  "Wines & spirits": "Bottle volume|Crate size|Returnable deposit",
  Cereals: "Sack weight|Grade|Origin",
  "Mini mart / kiosk": "Shelf|Pack size",
  "Mobile phones & accessories": "Model|IMEI or serial|Warranty months",
  "Automotive parts": "Part number|Compatible vehicles|Alternative part",
  "Furniture shop": "Dimensions|Material|Finish",
  "Electronics shop": "Model|Serial number|Warranty months",
  "Clothing & fashion shop": "Size|Colour|Style",
  Pharmacy: "Batch|Expiry date|Tablets per strip",
  "Stationery & book shop": "ISBN|Author|Edition",
  "Shoe shop": "Shoe size|Colour|Style",
  "General trade shop": "Reference|Pack size|Specification",
};
const sold = (s: e.ErpState, p: e.Product, since = 0) =>
  s.sales
    .filter((d) => d.at >= since)
    .reduce(
      (n, d) =>
        n + d.items.filter((l) => l.productId === p.id).reduce((t, l) => t + l.qty - l.returned, 0),
      0,
    );
const run = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    toast.error(err instanceof Error ? err.message : String(err));
  }
};
function table(head: string, rows: ReactNode[][]) {
  return (
    <div className="inventory-box dash-panel pv-table">
      <table>
        <thead>
          <tr>
            {head.split("|").map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="dash-empty">No matching records</p>}
    </div>
  );
}
function metrics(...data: [string, ReactNode, KpiTone?][]) {
  return (
    <KpiRow>
      {data.map(([k, v, t]) => (
        <Kpi key={k} label={k} value={v} tone={t} />
      ))}
    </KpiRow>
  );
}
function button(label: string, fn: () => unknown, main = false) {
  return (
    <button className={"pw-btn " + (main ? "is-primary" : "")} onClick={() => run(fn)}>
      {label}
    </button>
  );
}
function pick(
  label: string,
  options: readonly (string | number)[],
  v: string | number,
  set: (v: string) => void,
) {
  return (
    <label className="pv-field">
      {label}
      <select className="inventory-input" value={v} onChange={(ev) => set(ev.target.value)}>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  );
}
type CountDraft = { values: Record<string,string>; expected: Record<string,number>; blind: boolean };
function readCount(key: string): CountDraft {
  try {
    const data = key && JSON.parse(localStorage.getItem(key) ?? "null");
    if (data?.values && data.expected && typeof data.blind === "boolean") return data;
  } catch { toast.error("Could not restore the stock count on this device"); }
  return { values: {}, expected: {}, blind: false };
}
export function Extra({ tab, s, go, tr, money, shop, acct }: Props) {
  const [settings, saveSettings] = useSettings(),
    rules = settings.inventoryAlerts ?? defaultRules,
    cash = money;
  const full = useBusinessErp(),
    site = e.activeShop(full),
    locations = listLocations(full).filter((l) => l.active !== false);
  const draftKey = tab === "Stock Count" ? "shopbook.count." + JSON.stringify([acct?.email,e.activeBusiness(full),site]) : "";
  const [draft,setDraft] = useState(()=>readCount(draftKey));
  const {values: vals, blind} = draft;
  const [saved,setSaved] = useState(true);
  function storeCount(next:CountDraft) {
    setDraft(next);
    try {
      if (Object.keys(next.values).length) localStorage.setItem(draftKey,JSON.stringify(next));
      else localStorage.removeItem(draftKey);
      setSaved(true);
    } catch { setSaved(false); }
  }
  const [q, query] = useState(""),
    [mode, choose] = useState(""),
    industryName = settings.tradeProfile ?? "Retail shop";
  const all = s.products.filter((p) => !p.archived),
    items = all.filter((p) => (p.name + " " + p.sku).toLowerCase().includes(q.toLowerCase()));
  const search = (
    <input
      className="inventory-input"
      type="search"
      placeholder="Search product or SKU"
      aria-label="Search product or SKU"
      value={q}
      onChange={(ev) => query(ev.target.value)}
    />
  );
  const inlineTools = ["Pending Approvals", "Expiring Soon", "Alerts", "Stock Count", "Stock by Location"].includes(tab);
  const page = (description: string, controls: ReactNode, content: ReactNode) => (
    <div className={inlineTools ? "pv-body pv-compact" : "pv-body"}>
      <header className="sd-head">
        <div>
          <h2>{tab}</h2>
          {description && <p>{description}</p>}
        </div>
        {inlineTools && controls && <div className="pv-tools">{controls}</div>}
      </header>
      {!inlineTools && controls && <div className="pv-tools">{controls}</div>}
      {content}
    </div>
  );
  const jump = (m: Parameters<Go>[0], t: string) => button(t, () => go(m, t));
  const transit = s.transfers.filter((t) => t.status === "SENT");
  const onto = (id: string) =>
    full.transfers
      .filter((t) => t.status === "SENT")
      .flatMap((t) => t.lines ?? [])
      .filter((l) => l.productId === id)
      .reduce((a, l) => a + remaining(l), 0);
  if (tab === "Stock Count") {
    if (mode === "scan")
      return page(
        "Scan stock at a shop.",
        button("Count sheet", () => choose("")),
        <StockCount />,
      );
    const carried = e.carriedAt(full, site),
      rows = full.products
        .filter((p) => !p.archived && carried.has(p.id))
        .map((p) => ({ ...p, qty: e.shopStock(full, p, site) }));
    const counted = rows.filter((p) => vals[p.id] !== undefined && vals[p.id] !== ""),
      diff = counted.filter((p) => Number(vals[p.id]) !== p.qty);
    const submit = () => {
      if (counted.length !== Object.keys(vals).length) throw Error("A counted product is unavailable. Clear the draft and recount.");
      const stale = counted.find(p=>draft.expected[p.id] !== p.qty);
      if (stale) throw Error("Stock changed. Recount and re-enter the quantity for " + stale.name);
      if (!diff.length) throw Error("Enter a count that differs from expected stock");
      saveAdjustment(
        {
          reason: "Physical Stock Count",
          explanation: "Physical stock count",
          lines: diff.map((p) => ({
            productId: p.id,
            method: "count",
            counted: Number(vals[p.id]),
          })),
        },
        { submit: true },
      );
      try { localStorage.removeItem(draftKey); } catch { toast.error("Count submitted. Clear the local draft before counting again."); }
      toast.success("Count submitted for approval");
      go(P, "Stock Adjustment");
    };
    return page(
      (locations.find((l) => l.id === site)?.name ?? shop) + (!saved ? " · Draft not saved" : Object.keys(vals).length ? " · Draft saved on device" : ""),
      <>
        {search}
        {button("Scan items", () => choose("scan"))}
        <label>
          <input type="checkbox" checked={blind} onChange={() => storeCount({...draft,blind:!blind})} /> Blind count
        </label>
        {Object.keys(vals).length > 0 && button("Clear draft",()=>{ if(window.confirm("Discard all counts in this draft?")) storeCount({values:{},expected:{},blind}); })}
        {button("Submit for approval", submit, true)}
      </>,
      <>
        {metrics(
          ["Counted", counted.length],
          ["Differences", blind ? "—" : diff.length, "warn"],
          [
            "Net value",
            blind ? "—" : cash(diff.reduce((a, p) => a + (Number(vals[p.id]) - p.qty) * p.buy, 0)),
            "good",
          ],
        )}
        {table(
          "Product|Expected|Counted|Difference|Cost impact",
          rows
            .filter(
              (p) =>
                p.name.toLowerCase().includes(q.toLowerCase()) ||
                p.sku?.toLowerCase().includes(q.toLowerCase()),
            )
            .map((p) => {
              const delta = Number(vals[p.id]) - p.qty,
                show = !blind && counted.includes(p);
              return [
                p.name,
                blind ? "—" : p.qty,
                <input
                  aria-label={p.name}
                  type="number"
                  min="0"
                  step="any"
                  className="inventory-input"
                  value={vals[p.id] ?? ""}
                  onChange={(ev) => {
                    const values={...vals},expected={...draft.expected};
                    if(ev.target.value===""){delete values[p.id];delete expected[p.id];}
                    else {values[p.id]=ev.target.value;expected[p.id]=p.qty;}
                    storeCount({values,expected,blind});
                  }}
                />,
                show ? delta : "—",
                show ? cash(delta * p.buy) : "—",
              ];
            }),
        )}
      </>,
    );
  }
  if (tab === "Stock by Location")
    return page(
      "",
      <>
        {search}
        {jump(R, "Sent")}
        {jump(R, "Received")}
        {button("Manage transfers", () => go(R, "Transfers"), true)}
      </>,
      table(
        ["Product", ...locations.map((l) => l.name), "Available", "In transit"].join("|"),
        full.products
          .filter(
            (p) => !p.archived && (p.name + " " + p.sku).toLowerCase().includes(q.toLowerCase()),
          )
          .map((p) => [
            p.name,
            ...locations.map((l) => e.shopStock(full, p, l.id)),
            p.qty,
            onto(p.id),
          ]),
      ),
    );
  if (tab === "Expiring Soon")
    return page(
      "Expiry dates across the business.",
      jump(P, "Stock In"),
      <ExpiryList tr={tr} money={money} />,
    );
  if (tab === "Stock Conversion") return <BreakdownPage s={s} money={money} />;
  if (tab === "Pricing Setup")
    return page(
      "Retail and wholesale use checkout settings. Other prices are for reference.",
      <>
        {search}
        {jump(C, "Shop Prices")}
      </>,
      table(
        "Product|Retail|Wholesale|Bulk|Minimum|Special customer|Promotion|Edit",
        items.map((p) => [
          p.name,
          cash(p.sell),
          p.wholesale ? cash(p.wholesale.price) + " · " + p.wholesale.from + "+" : "—",
          ...priceKeys.map((key) => (p.tradePrices?.[key] ? cash(p.tradePrices[key]!) : "—")),
          <EditPrices key={p.id} p={p} />,
        ]),
      ),
    );
  if (tab === "Inventory Preferences")
    return page(
      "Choose a shop type to adapt the Add Product form.",
      null,
      <div className="inventory-box dash-panel pv-example">
        <label><input type="checkbox" checked={settings.compactInventory ?? false} onChange={ev=>saveSettings({compactInventory:ev.target.checked})}/> Compact inventory lists</label>
        {pick("Business type", Object.keys(industry), industryName, (v) =>
          saveSettings({ tradeProfile: v }),
        )}
        <h3>Additional product fields</h3>
        <p>{industry[industryName]?.split("|").join(" · ")}</p>
        <div className="pv-inline">
          {button("Add Product", () => go(P, "Add Product"), true)}
          {jump(C, "Product Setup")}
        </div>
      </div>,
    );
  if (reportTabs.includes(tab)) return <Reports {...{ s, tab, go, money, tr, shop }} />;
  const alerts: ReactNode[][] = [];
  if (rules.pending || tab === "Pending Approvals") {
    for (const r of s.stockOuts.filter((r) => r.status === "pending"))
      alerts.push([r.ref, r.reason, "Approval", jump(P, "Stock Out")]);
    for (const r of s.stockAdjustments.filter((r) => r.status === "pending"))
      alerts.push([r.ref, r.reason, "Approval", jump(P, "Stock Adjustment")]);
    for (const [docs, t] of [
      [s.sales, "Customer Returns"],
      [s.purchases, "Supplier Returns"],
    ] as const)
      for (const d of docs)
        for (const r of d.cases ?? [])
          if (r.status === "Pending") alerts.push([r.ref, r.reason, "Approval", jump(R, t)]);
    for (const t of s.transfers.filter((t) => t.status === "PENDING"))
      alerts.push([t.ref, t.to, "Approval", jump(R, "Transfers")]);
  }
  if (tab === "Pending Approvals")
    return page(
      "Requests waiting for a decision.",
      jump(C, "Stock Setup"),
      table("Reference|Item or reason|Status|Open", alerts),
    );
  for (const l of expiringStock(full, rules.expiry))
    alerts.push([
      l.batch,
      l.name,
      l.daysLeft < 0 ? "Expired" : l.daysLeft + " days left",
      jump(D, "Expiry Report"),
    ]);
  for (const t of transit)
    if (
      Date.now() - (t.events?.find((x) => x.action === "Dispatch")?.at ?? t.at) >=
      rules.delay * 3600000
    )
      alerts.push([t.ref, t.to, "In transit", jump(R, "Sent")]);
  for (const p of items.filter((p) => e.stockStatus(p) !== "OK"))
    alerts.push([
      p.sku,
      p.name,
      e.stockStatus(p),
      button("All Products", () => go(P, "All Products")),
    ]);
  return page(
    "Stock warnings and requests for review.",
    <>
      {jump(C, "Stock Setup")}
      {jump(R, "All")}
    </>,
    table("Reference|Item or reason|Status|Open", alerts),
  );
}

const priceKeys = ["bulk", "minimum", "special", "promo"] as const;
export function TradeFields({
  value,
  onChange,
}: {
  value: Record<string, string>;
  onChange: (v: Record<string, string>) => void;
}) {
  const [settings] = useSettings();
  const fields = industry[settings.tradeProfile ?? "Retail shop"];
  return (
    <div className="pv-attributes">
      {fields?.split("|").map((k) => (
        <label key={k} className="sd-field">
          {k}
          <input
            className="inventory-input"
            value={value[k] ?? ""}
            onChange={(ev) => onChange({ ...value, [k]: ev.target.value })}
          />
        </label>
      ))}
    </div>
  );
}
export function RuleEditor({ go }: { go: Go }) {
  const { inventoryAlerts: rules = defaultRules } = readSettings();
  const [, save] = useSettings();
  const [r, set] = useState({ ...rules });
  return (
    <div className="sd-section">
      <h3>Alert rules</h3>
      <div className="pv-tools">
        {pick("Expiry warning · days", [1, 7, 14, 30], r.expiry, (v) => set({ ...r, expiry: +v }))}
        {pick("Transfer reminder · hours", [0, 12, 24, 48], r.delay, (v) =>
          set({ ...r, delay: +v }),
        )}
        <label>
          <input
            type="checkbox"
            checked={r.pending}
            onChange={() => set({ ...r, pending: !r.pending })}
          />{" "}
          Pending approvals
        </label>
        {button(
          "Apply and view alerts",
          () => {
            save({ inventoryAlerts: r });
            go(O, "Alerts");
          },
          true,
        )}
      </div>
    </div>
  );
}
function EditPrices({ p }: { p: e.Product }) {
  const [open, setOpen] = useState(false);
  const [prices, set] = useState<Record<string, number | string>>({
    retail: p.sell,
    wholesale: p.wholesale?.price ?? "",
    from: p.wholesale?.from ?? 6,
    ...p.tradePrices,
  });
  const save = () => {
    const { retail = 0, wholesale = 0, from = 0, ...tradePrices } = prices;
    if (!+retail || +from < 1 || Object.values(prices).some((x) => +x < 0 || !Number.isFinite(+x)))
      throw Error("Check the prices and quantity");
    if (
      [retail, wholesale, prices["bulk"], prices["special"], prices["promo"]].some(
        (x) => x && +x < Number(prices["minimum"]),
      )
    )
      throw Error("A price is below the minimum");
    e.updateProduct(p.id, {
      sell: +retail,
      wholesale: +wholesale ? { price: +wholesale, from: +from } : undefined,
      tradePrices: Object.fromEntries(Object.entries(tradePrices).map(([k, v]) => [k, +v])),
    });
    setOpen(false);
    toast.success("Prices saved");
  };
  return (
    <>
      {button("Set prices", () => setOpen(true))}
      {open && (
        <GlassPage narrow label={"Pricing · " + p.name} onClose={() => setOpen(false)}>
          <div className="pv-attributes">
            {Object.entries({
              retail: "Retail price",
              wholesale: "Wholesale price",
              from: "Wholesale quantity",
              bulk: "Bulk price",
              minimum: "Minimum price",
              special: "Special customer price",
              promo: "Promotional price",
            }).map(([k, label]) => (
              <label key={k} className="sd-field">
                {label}
                <input
                  type="number"
                  min="0"
                  className="inventory-input"
                  value={prices[k] ?? ""}
                  onChange={(ev) => set({ ...prices, [k]: ev.target.value })}
                />
              </label>
            ))}
          </div>
          <div className="pv-inline">
            {button("Save prices", save, true)}
            {button("Cancel", () => setOpen(false))}
          </div>
        </GlassPage>
      )}
    </>
  );
}
export function ProductTrade({
  s,
  p,
  money: cash,
}: {
  s: e.ErpState;
  p: e.Product;
  money: Ctx["money"];
}) {
  const [view, set] = useState("Availability"),
    [n, qty] = useState(1),
    [k, kind] = useState("Reserved");
  const full = useBusinessErp(),
    site = e.activeShop(full);
  const [managing, manage] = useState(false);
  const kinds = e.holdKinds;
  const counts = kinds.map((v) => e.heldUnits(s, p.id, v, e.selectedShop(full) ?? undefined)),
    stock = p.qty + counts.reduce((a, b) => a + b, 0);
  const lots = productBatches(full, full.products.find((x) => x.id === p.id) ?? p);
  const orders = s.purchaseOrders
    .filter((o) => ["Sent", "Partially Received"].includes(o.status))
    .flatMap((o) => o.lines)
    .filter((l) => l.productId === p.id)
    .reduce((a, l) => a + l.qty - l.received, 0);
  const transit = s.transfers
    .filter((t) => t.status === "SENT" && (!e.selectedShop(full) || t.toId === site))
    .flatMap((t) => t.lines ?? [])
    .filter((l) => l.productId === p.id)
    .reduce((a, l) => a + remaining(l), 0);
  const suppliers = s.purchases
    .filter((d) => !d.cancelled)
    .flatMap((d) =>
      d.items
        .filter((i) => i.productId === p.id)
        .map(
          (i) =>
            [
              s.suppliers.find((x) => x.id === d.supplierId)?.name || "—",
              d.ref,
              new Date(d.at).toLocaleDateString("en-GB"),
              i.qty,
              i.cost,
            ] as const,
        ),
    );

  const hold = (release: boolean) => {
    e.changeStockHold(p.id, k as (typeof e.holdKinds)[number], n, release);
    manage(false);
    toast.success(release ? "Released to available stock" : "Units set aside");
  };
  return (
    <div className="pv-detail">
      <div className="pv-tools">
        <div className="pw-list-controls pw-toolbar-filters">
          <div className="pw-stock-filter">
            {["Availability", "Batches & Expiry", "Suppliers", "Pricing", "Trade fields"].map(
              (v) => (
                <button
                  className={"pw-stock-chip " + (view === v ? "is-on" : "")}
                  key={v}
                  onClick={() => set(v)}
                >
                  {v}
                </button>
              ),
            )}
          </div>
        </div>
      </div>
      {view === "Availability" && (
        <>
          {table("Physical|Reserved|Damaged|Quarantined|Available|Incoming orders|In transit", [
            [stock, ...counts, p.qty, orders, transit],
          ])}
          {button("Manage holds", () => manage(true))}
          {managing && (
            <GlassPage narrow label="Manage holds" onClose={() => manage(false)}>
              <h3>{p.name}</h3>
              <div className="pv-tools">
                {pick("Set aside", kinds, k, kind)}
                <input
                  aria-label="Hold quantity"
                  className="inventory-input"
                  type="number"
                  min="0"
                  step="any"
                  value={n}
                  onChange={(ev) => qty(+ev.target.value)}
                />
                {button("Hold", () => hold(false), true)}
                {button("Release", () => hold(true))}
                <small>{listLocations(full).find((x) => x.id === site)?.name}</small>
              </div>
              {button("Cancel", () => manage(false))}
            </GlassPage>
          )}
        </>
      )}
      {view === "Batches & Expiry" &&
        table(
          "Batch · all locations|Expiry|Remaining",
          lots.map((l) => [l.batch, l.expiry, l.qty]),
        )}
      {view === "Suppliers" && (
        <>
          {suppliers.length > 0 && (
            <p>
              Last supplier · {suppliers[0]![0]} · Lowest{" "}
              {cash(Math.min(...suppliers.map((l) => l[4])))} · Weighted average{" "}
              {cash(
                suppliers.reduce((a, l) => a + l[3] * l[4], 0) /
                  suppliers.reduce((a, l) => a + l[3], 0),
              )}
            </p>
          )}
          {table(
            "Supplier|Purchase|Date|Quantity|Unit cost",
            suppliers.map((l) => [...l.slice(0, 4), cash(l[4])]),
          )}
        </>
      )}
      {view === "Pricing" && (
        <>
          {table("Retail|Wholesale|Bulk|Minimum|Special|Promo", [
            [
              cash(p.sell),
              p.wholesale ? cash(p.wholesale.price) : "—",
              ...priceKeys.map((k) => (p.tradePrices?.[k] ? cash(p.tradePrices[k]!) : "—")),
            ],
          ])}
          <EditPrices p={p} />
        </>
      )}
      {view === "Trade fields" &&
        table(
          "Field|Value",
          Object.entries(p.tradeFields ?? {}).filter(([, v]) => v),
        )}
    </div>
  );
}
function Reports({
  tab,
  s,
  go,
  money,
  tr,
  shop,
}: Pick<Props, "tab" | "s" | "go" | "money" | "tr" | "shop">) {
  const cash = money,
    business = useBusinessErp();
  const [days, set] = useState(14),
    [loss, type] = useState("Losses");
  const p = s.products.filter((x) => !x.archived),
    label = (id: string) => p.find((x) => x.id === id)?.name ?? "Archived",
    day = (at: number) => new Date(at).toLocaleDateString("en-GB");
  const list = (columns: string, data: Cells[], empty = "No records for this report") => (
    <ListScreen
      key={tab + loss}
      title={tab}
      shop={shop}
      tr={tr}
      money={money}
      items={data.map((cells, i) => ({ cells, id: String(i) }))}
      idOf={(r) => r.id}
      text={(r) => r.cells.join(" ")}
      empty={empty}
      columns={columns
        .split("|")
        .map((label, i) => ({ label, value: (r: { cells: Cells }) => r.cells[i] ?? "—" }))}
    />
  );
  const { cost: total, retail, potential, holds } = e.stockValuation(s);
  let content, tools;
  if (tab === "Stock Valuation")
    content = (
      <>
        {metrics(
          ["Stock at cost", cash(total)],
          ["Available at retail", cash(retail), "good"],
          ["Potential gross profit", cash(potential), "profit"],
        )}
        {list(
          "Product|Available|Held|Unit cost|Stock value|Available at retail",
          p.map((x) => [
            x.name,
            x.qty,
            holds.get(x.id) ?? 0,
            cash(x.buy),
            cash((x.qty + (holds.get(x.id) ?? 0)) * x.buy),
            cash(x.qty * x.sell),
          ]),
        )}
      </>
    );
  if (tab === "Stock Movement")
    content = list(
      "Date|Reference|Product|Type|Change|Reason|User",
      s.movements.map((m) => [
        day(m.at),
        m.source || "—",
        label(m.productId),
        m.type,
        m.qty,
        m.reason || "—",
        m.user,
      ]),
    );
  if (tab === "Stock Performance")
    content = list(
      "Product|Net units sold|Sales value|Gross profit|Available",
      p
        .map((x) => {
          const lines = s.sales.flatMap((d) =>
            d.items
              .filter((i) => i.productId === x.id)
              .map((i) => ({ ...i, price: i.price * (d.subtotal ? d.total / d.subtotal : 1) })),
          );
          return [
            x.name,
            sold(s, x),
            cash(lines.reduce((a, l) => a + l.price * (l.qty - l.returned), 0)),
            cash(lines.reduce((a, l) => a + (l.price - l.cost) * (l.qty - l.returned), 0)),
            x.qty,
          ];
        })
        .sort((a, b) => Number(b[1]) - Number(a[1])),
    );
  if (tab === "Stock Aging") {
    tools = "Aging by time since last sale or registration";
    content = list(
      "Product|Last sale|Inactive days|Available|Value at cost",
      p
        .filter((x) => x.qty > 0)
        .map((x) => {
          const last = s.sales.find((d) => d.items.some((l) => l.productId === x.id))?.at;
          return [
            x.name,
            last ? day(last) : "Never sold",
            Math.floor((Date.now() - (last || x.createdAt)) / 86400000),
            x.qty,
            cash(x.qty * x.buy),
          ];
        })
        .sort((a, b) => Number(b[2]) - Number(a[2])),
    );
  }
  if (tab === "Loss & Waste") {
    const rows = s.stockOuts.filter(
      (d) =>
        d.status === "approved" &&
        /damage|expired|missing|theft|breakage|leakage|spoilage/i.test(d.reason) ===
          (loss === "Losses"),
    );
    tools = (
      <>
        {pick("Category", ["Losses", "Other stock outs"], loss, type)}
        {button("Open Stock Out", () => go(P, "Stock Out"))}
      </>
    );
    content = (
      <>
        {metrics(
          ["Records", rows.length],
          [
            "Value at cost",
            cash(rows.reduce((a, d) => a + d.total, 0)),
            loss === "Losses" ? "bad" : "info",
          ],
        )}
        {list(
          "Reference|Date|Product|Reason|Units|Value|Approved by",
          rows.map((d) => [
            d.ref,
            d.date,
            d.lines.map((l) => l.name).join(", "),
            d.reason,
            d.totalQty,
            cash(d.total),
            d.decidedBy ?? "—",
          ]),
        )}
      </>
    );
  }
  if (tab === "Expiry Report") {
    tools = pick("All locations · days ahead", [7, 14, 30, 90, 365], days, (v) => set(+v));
    content = list(
      "Product|Batch|Expiry|Days left|Units|Value",
      expiringStock(business, days).map((l) => [
        l.name,
        l.batch,
        l.expiry,
        l.daysLeft,
        l.qty,
        cash(l.value),
      ]),
    );
  }
  if (tab === "Reorder Report") {
    const daily = (x: e.Product) => sold(s, x, Date.now() - 30 * 86400000) / 30;
    const plan = p
      .map((x) => {
        const incoming = s.purchaseOrders
          .filter((o) => ["Sent", "Partially Received"].includes(o.status))
          .flatMap((o) => o.lines)
          .filter((l) => l.productId === x.id)
          .reduce((a, l) => a + l.qty - l.received, 0);
        return [
          x,
          incoming,
          Math.ceil(
            Math.max(x.minStock ?? e.DEFAULT_MIN_STOCK, daily(x) * days) - x.qty - incoming,
          ),
        ] as const;
      })
      .filter((l) => l[2] > 0);
    tools = (
      <>
        {pick("Days of cover", [3, 7, 14, 30], days, (v) => set(+v))}
        <small>Average daily sales over the last 30 days. No orders are placed.</small>
      </>
    );
    content = (
      <>
        {metrics(
          ["Products", plan.length],
          ["Estimated spend", cash(plan.reduce((a, [x, i, n]) => a + x.buy * n, 0)), "warn"],
        )}
        {list(
          "Product|Daily demand|Available|On order|Minimum|Suggested|Cost",
          plan.map(([x, i, n]) => [
            x.name,
            e.roundQty(daily(x)),
            x.qty,
            i,
            x.minStock ?? e.DEFAULT_MIN_STOCK,
            n,
            cash(n * x.buy),
          ]),
        )}
      </>
    );
  }
  if (tab === "Count Variance") {
    tools = button("Start stock count", () => go(P, "Stock Count"));
    content = list(
      "Reference|Product|Expected|Counted|Difference|Cost impact|Status",
      s.stockAdjustments.flatMap((d) =>
        d.lines
          .filter((l) => l.method === "count")
          .map((l) => [
            d.ref,
            l.name,
            l.system,
            l.counted ?? "—",
            l.delta,
            cash(l.delta * l.cost),
            d.status,
          ]),
      ),
    );
  }
  if (tab === "Returns & Transfers") {
    tools = button("Manage returns and transfers", () => go(R, "All"));
    content = list("Reference|Type|Original or route|Product|Units|Status", [
      ...s.transfers.map((t) => [
        t.ref,
        "Transfer",
        t.from + " → " + t.to,
        t.lines?.map((l) => l.name).join(", ") || label(t.productId),
        t.lines?.map((l) => l.qty).join(", ") || t.qty,
        t.status === "SENT" && t.lines?.some((l) => l.received) ? "Partial" : t.status,
      ]),
      ...[...s.sales, ...s.purchases].flatMap((d) =>
        (d.cases ?? []).map((r) => [
          r.ref,
          "channel" in d ? "Customer return" : "Supplier return",
          d.ref,
          label(r.productId),
          r.qty,
          r.status,
        ]),
      ),
      ...[...s.returns, ...s.purchaseReturns]
        .filter(
          (r) =>
            ![...s.sales, ...s.purchases].some((d) => d.cases?.some((c) => c.postedId === r.id)),
        )
        .map((r) => [
          r.ref,
          "saleId" in r ? "Customer return" : "Supplier return",
          "saleRef" in r ? r.saleRef : r.purchaseRef,
          r.items.map((l) => l.name).join(", "),
          r.items.map((l) => l.qty).join(", "),
          "Completed",
        ]),
    ]);
  }
  return (
    <div className="pv-body">
      <header className="sd-head">
        <div>
          <h2>{tab}</h2>
        </div>
        {tools && <div className="pv-inline">{tools}</div>}
      </header>
      {content}
    </div>
  );
}
