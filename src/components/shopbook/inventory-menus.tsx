// Inventory's simpler menus (owner, 2026-12-25, from preview 2): Overview · Products · Stock · Reports · ⚙.
// Only the navigation changes: every tab opens a screen that already exists, through the same (menu, sub) state and
// `go` the previous menus use, so links, Dashboard shortcuts and every workflow keep working. The previous menus stay
// one tap away (`shopbook.inventoryMenus` = "previous", per device).
import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft, ArrowRight, BarChart3, CalendarClock, Clock3, Coins, Gauge, Hourglass, LayoutList, PackageX, Repeat,
  ShoppingCart, Trash2, Truck, TrendingDown, Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Tabs } from "@/components/shopbook/erp-shell";
import { reportTabs } from "@/components/shopbook/trade-inventory";
import "./inventory-menus.css";

const KEY = "shopbook.inventoryMenus";
const EVENT = "shopbook-inventory-menus";

export type MenuStyle = "new" | "previous";
export function readMenuStyle(): MenuStyle {
  try { return localStorage.getItem(KEY) === "previous" ? "previous" : "new"; } catch { return "new"; }
}
export function setMenuStyle(style: MenuStyle) {
  try { style === "previous" ? localStorage.setItem(KEY, "previous") : localStorage.removeItem(KEY); } catch { /* private mode */ }
  window.dispatchEvent(new Event(EVENT));
}
/** The device's choice, read after mount so the server render (no storage) matches the first client render. */
export function useMenuStyle(): MenuStyle {
  const [style, setStyle] = useState<MenuStyle>("new");
  useEffect(() => {
    const read = () => setStyle(readMenuStyle());
    read();
    window.addEventListener(EVENT, read);
    window.addEventListener("storage", read);
    return () => { window.removeEventListener(EVENT, read); window.removeEventListener("storage", read); };
  }, []);
  return style;
}

type Tr = (t: string) => string;
type Go = (menu: string, sub?: string) => void;
type Place = readonly [menu: string, sub: string];

export const NEW_MENUS = ["overview", "products", "stock", "reports", "settings"] as const;
export type NewMenu = (typeof NEW_MENUS)[number];

/** Each new tab and the existing screen it opens. */
const PRODUCTS: Record<string, Place> = {
  "All Products": ["products & stock", "All Products"],
  Prices: ["configuration", "Pricing Setup"],
  "Warehouse Stock": ["products & stock", "Warehouse Stock"],
  "Labels & Barcodes": ["configuration", "Barcode & Labels"],
  "Variant Manager": ["configuration", "Variant Manager"],
  "Shop Prices": ["configuration", "Shop Prices"],
};
const STOCK: Record<string, Place> = {
  "Stock In": ["products & stock", "Stock In"],
  "Stock Out": ["products & stock", "Stock Out"],
  "Count & Adjust": ["products & stock", "Stock Adjustment"],
  Returns: ["returns & transfers", "Customer Returns"],
  Transfers: ["returns & transfers", "Transfers"],
  History: ["products & stock", "Stock History"],
};
/** Special tools: shown under Stock only for the businesses that use them (or while one is open). */
export const STOCK_TOOLS: Record<string, Place> = {
  Expiry: ["configuration", "Expiry"],
  "Stock Count": ["configuration", "Stock Count"],
  Reorder: ["configuration", "Reorder"],
  Breakdown: ["configuration", "Breakdown"],
  "Gas Cylinders": ["configuration", "Gas Cylinders"],
  Prescriptions: ["configuration", "Prescriptions"],
  "Quick Add": ["configuration", "Quick Add"],
};
const SETTINGS: Record<string, Place> = {
  "Product Setup": ["configuration", "Product Setup"],
  "Stock Setup": ["configuration", "Stock Setup"],
  "Business Features": ["configuration", "Business Features"],
};
/** Where each special tool shows (owner, 2026-12-26): Stock Count inside Count & Adjust, Breakdown inside Stock Out, Expiry
 *  and Reorder from the Overview, Prescriptions and Gas Cylinders under Products, Quick Add beside Add Product. */
const TOOL_HOME: Record<string, { menu: NewMenu; tab: string }> = {
  "Stock Count": { menu: "stock", tab: "Count & Adjust" },
  Breakdown: { menu: "stock", tab: "Stock Out" },
  Expiry: { menu: "overview", tab: "Expiring Soon" },
  Reorder: { menu: "overview", tab: "Reorder" },
  Prescriptions: { menu: "products", tab: "Prescriptions" },
  "Gas Cylinders": { menu: "products", tab: "Gas Cylinders" },
  "Quick Add": { menu: "products", tab: "All Products" },
};
/** Tools shown as Products tabs for the businesses that use them. */
const PRODUCT_TOOLS = ["Prescriptions", "Gas Cylinders"] as const;
/** Everything else the previous menus had, so nothing is lost: listed under ⚙ › More. */
export const MORE_SCREENS: Record<string, Place> = {
  Alerts: ["overview", "Alerts"],
  "Stock by Location": ["products & stock", "Stock by Location"],
  "Stock Conversion": ["products & stock", "Stock Conversion"],
  ...STOCK_TOOLS,
  Labels: ["configuration", "Labels"],
};

const sameSub = (a: Place, menu: string, sub: string) => a[0] === menu && a[1] === sub;
const findIn = (table: Record<string, Place>, menu: string, sub: string) => Object.keys(table).find((k) => sameSub(table[k]!, menu, sub));

/** Which new menu and tab is lit for the screen that is open. */
export function newPlace(menu: string, sub: string): { menu: NewMenu; tab: string } {
  if (menu === "overview") return { menu: "overview", tab: sub };
  if (menu === "reports") return { menu: "reports", tab: sub };
  if (menu === "returns & transfers")
    return { menu: "stock", tab: ["Transfers", "Sent", "Received"].includes(sub) ? "Transfers" : "Returns" };
  if (menu === "products & stock" && sub === "Add Product") return { menu: "products", tab: "All Products" };
  if (menu === "configuration" && sub === "Labels") return { menu: "products", tab: "Labels & Barcodes" };
  // Each special tool lives inside the page it belongs to (owner, 2026-12-26), so the Stock bar keeps its six jobs.
  const home = TOOL_HOME[sub];
  if (menu === "configuration" && home) return home;
  const product = findIn(PRODUCTS, menu, sub);
  if (product) return { menu: "products", tab: product };
  const stock = findIn(STOCK, menu, sub) ?? findIn(STOCK_TOOLS, menu, sub);
  if (stock) return { menu: "stock", tab: stock };
  if (menu === "products & stock") return { menu: "stock", tab: sub };
  const setting = findIn(SETTINGS, menu, sub);
  return { menu: "settings", tab: setting ?? sub };
}

/** Plain names for the report tiles (preview 2): what each report answers. */
const REPORTS: Record<string, { icon: LucideIcon; about: string }> = {
  "Stock Valuation": { icon: Coins, about: "What your stock is worth, and the profit if it all sells" },
  Profitability: { icon: Wallet, about: "Which products make you the most money" },
  "Slow-moving stock": { icon: Hourglass, about: "Goods selling slowly: money waiting on the shelf" },
  "Dead stock": { icon: PackageX, about: "Goods that have not sold at all" },
  Reservations: { icon: Clock3, about: "Stock held for customers and not yet collected" },
  "Stock Movement": { icon: Repeat, about: "For each product: what came in, went out and was sold" },
  "Stock Performance": { icon: Gauge, about: "How fast each product sells" },
  "Stock Aging": { icon: CalendarClock, about: "How long goods have been waiting to sell" },
  "Loss & Waste": { icon: Trash2, about: "Damaged, expired and lost goods, and what they cost you" },
  "Expiry Report": { icon: TrendingDown, about: "Batches expired or about to expire" },
  "Reorder Report": { icon: ShoppingCart, about: "What to buy, and how many" },
  "Count Variance": { icon: LayoutList, about: "Differences found when counting stock" },
  "Returns & Transfers": { icon: Truck, about: "Goods returned and moved between locations" },
};

export function ReportTiles({ tr, open }: { tr: Tr; open: (report: string) => void }) {
  return (
    <section className="inventory-box inv-report-tiles" aria-label={tr("Reports")}>
      <h2 className="money-heading">{tr("Reports")} <small>{tr("Tap a report to open it")}</small></h2>
      <div className="inv-tiles">
        {reportTabs.map((report) => {
          const info = REPORTS[report] ?? { icon: BarChart3, about: "" };
          const Icon = info.icon;
          return (
            <button key={report} type="button" className="inv-tile" onClick={() => open(report)}>
              <Icon aria-hidden className="inv-tile-icon" />
              <b>{tr(report)}</b>
              {info.about && <small>{tr(info.about)}</small>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** The new menu bar and its submenu row. `tools` are the Stock tools this business uses. */
export function NewInventoryNav({ menu, sub, go, tr, owner, tools, variants, shopPrices, children }: {
  menu: string; sub: string; go: Go; tr: Tr; owner: boolean;
  tools: string[]; variants: boolean; shopPrices: boolean; children?: ReactNode;
}) {
  const nav = useNavigate();
  const here = newPlace(menu, sub);
  const open = (place: Place) => go(place[0], place[1]);
  const products = [
    ...Object.keys(PRODUCTS).filter((k) => (k !== "Variant Manager" || variants || here.tab === k) && (k !== "Shop Prices" || shopPrices || here.tab === k)),
    ...PRODUCT_TOOLS.filter((k) => tools.includes(k) || here.tab === k),
  ];
  const openProduct = (k: string) => open(PRODUCTS[k] ?? STOCK_TOOLS[k]!);
  const stock = Object.keys(STOCK);
  const breakdown = tools.includes("Breakdown") || sub === "Breakdown";
  const settings = Object.keys(SETTINGS).filter((k) => k !== "Business Features" || owner);
  // Every tool stays listed here too, as a second way in.
  const more = Object.keys(MORE_SCREENS);
  const label = (k: string) => k === "overview" ? tr("Overview") : k === "products" ? tr("Products") : k === "stock" ? tr("Stock")
    : k === "reports" ? tr("Reports") : `⚙ ${tr("Settings")}`;
  const first: Record<NewMenu, Place> = {
    overview: ["overview", "Summary"], products: PRODUCTS["All Products"]!, stock: STOCK["Stock In"]!,
    reports: ["reports", ""], settings: SETTINGS["Product Setup"]!,
  };
  return (
    <>
      <Tabs items={[...NEW_MENUS]} value={here.menu} onChange={(k) => open(first[k as NewMenu])} ariaLabel="Inventory navigation" tr={label} />
      {children}
      {/* Waiting for approval and Expiring soon are KPI cards on the Overview (owner, 2026-12-25); their pages keep a way back. */}
      {here.menu === "overview" && sub !== "Summary" && (
        <div className="inv-sub-row">
          <button type="button" className="pw-btn" onClick={() => open(["overview", "Summary"])}><ArrowLeft size={16} />{tr("Overview")}</button>
        </div>
      )}
      {here.menu === "products" && (
        <div className="inv-sub-row">
          <Tabs small ariaLabel="Inventory submenu" items={products} value={here.tab} onChange={openProduct} tr={tr} />
          {/* Inventory never sells: selling happens at the POS (owner, 2026-12-25). */}
          <button type="button" className="pw-btn inv-go-sell" onClick={() => nav({ to: "/sales" })}>{tr("Go to sell")}<ArrowRight size={16} /></button>
        </div>
      )}
      {here.menu === "stock" && (
        <div className="inv-sub-row">
          <Tabs small ariaLabel="Inventory submenu" items={stock} value={here.tab} onChange={(k) => open(STOCK[k]!)} tr={tr} />
          {here.tab === "Count & Adjust" && (
            <Tabs small ariaLabel="Count & Adjust" items={["Adjustments", "Stock Count"]} value={sub === "Stock Count" ? "Stock Count" : "Adjustments"}
              onChange={(k) => open(k === "Stock Count" ? STOCK_TOOLS["Stock Count"]! : STOCK["Count & Adjust"]!)} tr={(k) => tr(k === "Stock Count" ? "Scan count" : k)} />
          )}
          {here.tab === "Stock Out" && breakdown && (
            <Tabs small ariaLabel="Stock Out" items={["Stock Out", "Breakdown"]} value={sub === "Breakdown" ? "Breakdown" : "Stock Out"}
              onChange={(k) => open(k === "Breakdown" ? STOCK_TOOLS["Breakdown"]! : STOCK["Stock Out"]!)} tr={(k) => tr(k === "Breakdown" ? "Break down" : "Records")} />
          )}
          {here.tab === "Returns" && (
            <Tabs small ariaLabel="Returns" items={["Customer Returns", "Supplier Returns"]} value={sub === "Supplier Returns" ? sub : "Customer Returns"}
              onChange={(k) => open(["returns & transfers", k])} tr={(k) => tr(k === "Customer Returns" ? "From customers" : "To suppliers")} />
          )}
          {here.tab === "Transfers" && (
            <Tabs small ariaLabel="Transfers" items={["Transfers", "Sent", "Received"]} value={["Sent", "Received"].includes(sub) ? sub : "Transfers"}
              onChange={(k) => open(["returns & transfers", k])} tr={(k) => tr(k === "Transfers" ? "All transfers" : k)} />
          )}
        </div>
      )}
      {here.menu === "reports" && sub !== "" && (
        <div className="inv-sub-row">
          <button type="button" className="pw-btn" onClick={() => open(["reports", ""])}><ArrowLeft size={16} />{tr("All reports")}</button>
          <b className="inv-sub-title">{tr(sub)}</b>
        </div>
      )}
      {here.menu === "settings" && (
        <div className="inv-sub-row">
          <Tabs small ariaLabel="Inventory submenu" items={settings} value={here.tab} onChange={(k) => open(SETTINGS[k]!)} tr={tr} />
          <select className="inventory-input" aria-label={tr("More tools")} value={findIn(MORE_SCREENS, menu, sub) && !settings.includes(here.tab) ? findIn(MORE_SCREENS, menu, sub) : ""}
            onChange={(e) => { const place = MORE_SCREENS[e.target.value]; if (place) open(place); }}>
            <option value="" disabled>{tr("More tools")}</option>
            {more.map((k) => <option key={k} value={k}>{tr(k)}</option>)}
          </select>
        </div>
      )}
    </>
  );
}
