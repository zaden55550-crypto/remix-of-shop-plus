import {Extra,overviewTabs,productTabs,configTabs,reportTabs,TradeFields,RuleEditor} from "@/components/shopbook/trade-inventory";
import { ReturnsDesk } from "@/components/shopbook/returns-desk";
import { clean } from "@/lib/format";
import { currencyMarker, wholeAmount } from "@/lib/money-format";
import { openBusinessTypes, useFeature, useFeatures } from "@/lib/use-features";
import { Pin } from "lucide-react";
import { WholesaleFields, readWholesale, wholesaleDraft } from "@/components/shopbook/wholesale-fields";
import { GasCylinders } from "@/components/shopbook/gas-cylinders";
import { BreakdownPage, PrescriptionsPage } from "@/components/shopbook/trade-docs";
import { ReorderPanel, ShopPrices, StockCount, VoiceAdd } from "@/components/shopbook/shop-tools-panels";
import { ExpiryList } from "@/components/shopbook/expiry-list";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useScreenFit } from "@/lib/fill-screen";
import { wholeFigures } from "@/lib/exact-amount";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  MoreVertical,
  Package,
  Coins,
  TriangleAlert,
  ArchiveX,
  Layers,
  ShoppingCart,
  Plus,
  Trash2,
  X,
  Sun,
  Moon,
  Search,
  ScanLine,
  ArrowRight,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  RotateCcw,
  Truck,
  SlidersHorizontal,
  Settings2,
  Download,
  AlertTriangle,
  Building2,
  ShieldAlert,
  Database,
  Ban,
  Upload,
  Boxes,
} from "lucide-react";
import { findByCurrency } from "@/lib/world-data";
import { toast } from "sonner";
import { ShopButton } from "@/components/ui/shop-button";
import { store, canOpen, APPS, type Account } from "@/lib/shopbook";
import { useLanguage } from "@/hooks/use-language";
import { GlobalApplicationHeader } from "@/components/shopbook/global-application-header";
import { GlassPage } from "@/components/shopbook/glass-page";
import { KPI_COLOR } from "@/components/shopbook/kpi";
import { usePeriod } from "@/lib/period";
import { Kpi, KpiRow } from "@/components/shopbook/kpi";
import { translateCurrent } from "@/lib/interface-translations";
import { cn } from "@/lib/utils";
import { Tabs } from "@/components/shopbook/erp-shell";
import { AppAccountTabs } from "@/components/shopbook/try-and-tour";
import * as erp from "@/lib/erp";
import { lastBackup } from "@/lib/backup";
import { startView, viewSearch } from "@/lib/deep-link";
import { StockHistoryScreen } from "@/components/shopbook/stock-history";
import { StockInPage, StockOutPage } from "@/components/shopbook/stock-docs-ui";
import { StockAdjustmentPage } from "@/components/shopbook/stock-adjust-ui";
import { stockOutReasons } from "@/lib/stock-docs";
import * as fin from "@/lib/finance";
import { BackupStatus } from "@/components/shopbook/backup-status";
import { ConnectionStatus } from "@/components/shopbook/connection-status";
import { useShopErp } from "@/components/shopbook/product-search";
import { ProductListHead, ProductRow } from "@/components/shopbook/product-catalog";
import { AttributePicker, BarcodeInput, ImageChooser, NamedSearch, ProductWorkspace, PwField } from "@/components/shopbook/product-workspace";
import { moneyAmountLabel } from "@/components/shopbook/money-amount";
import { ProductSetup } from "@/components/shopbook/product-setup";
import { activeAttributes, countLabel, unitNames } from "@/lib/catalog";
import { useSettings } from "@/lib/settings-config";
import { connectedShops, isActiveLocation, listLocations, saveStorageBin, storageStock, type StorageStock } from "@/lib/locations";
import { ListScreen, type Col } from "@/components/shopbook/purchase-ui";
import { BarcodeLabels } from "@/components/shopbook/daily-tools";
import {
  InventoryField,
  BarcodeField,
  InventoryProductPicker,
  inventoryProducts,
  inventoryInput,
} from "@/components/shopbook/inventory-controls";

export const Route = createFileRoute("/inventory")({
  head: () => ({
    meta: [
      { title: "Inventory — DataQuill Solutions" },
      {
        name: "description",
        content: "Products, stock levels, stock in/out, customer and supplier returns, transfers and configuration.",
      },
      { property: "og:title", content: "Inventory — DataQuill Solutions" },
      { property: "og:description", content: "The single source of truth for products and stock in DataQuill Solutions." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: viewSearch,
  component: Inventory,
});

/** Inventory navigation */
const TOOL_GROUPS = [
  { label: "Stock", items: ["Stock Count", "Reorder", "Expiry", "Breakdown"] },
  { label: "Products", items: ["Variant Manager", "Shop Prices", "Quick Add", "Labels"] },
  { label: "Other", items: ["Gas Cylinders", "Prescriptions"] },
] as const;
const CONFIG_TOOLS = TOOL_GROUPS.flatMap(group => [...group.items]);
function suggestedTools(types: readonly string[]) {
  const suggestions = new Set<string>();
  for (const type of types) {
    const picks = type === "Pharmacy" ? ["Expiry", "Prescriptions"]
      : type === "Supermarket" ? ["Stock Count", "Reorder", "Expiry"]
      : ["Clothing & Fashion Shop", "Shoe Shop", "Mitumba (Second-hand Clothes)"].includes(type) ? ["Variant Manager", "Labels"]
      : [];
    picks.forEach(tool => suggestions.add(tool));
  }
  return [...suggestions].slice(0, 3);
}

function ConfigurationNav({ sub, setSub, tr, owner }: { sub: string; setSub: (value: string) => void; tr: Ctx["tr"]; owner: boolean }) {
  const features = useFeatures();
  const [settings, save] = useSettings();
  const [editing, setEditing] = useState(false);
  const available = (tool: string) => (tool !== "Gas Cylinders" || features.gas) &&
    (tool !== "Breakdown" || features.breakdown) && (tool !== "Prescriptions" || features.prescriptions);
  const groups = TOOL_GROUPS.map(group => ({ label: group.label, items: group.items.filter(available) }));
  const choices = groups.flatMap(group => group.items);
  const suggested = suggestedTools(openBusinessTypes()).filter(available);
  const pinned = owner && Array.isArray(settings.inventoryShortcuts) ? settings.inventoryShortcuts : suggested;
  const visible = pinned.filter(tool => choices.some(choice => choice === tool));
  const remaining = groups.map(group => ({
    ...group, items: group.items.filter(tool => !visible.includes(tool)),
  })).filter(group => group.items.length > 0);
  const count = remaining.reduce((total, group) => total + group.items.length, 0);
  const toggle = (tool: string) => {
    if (!owner || store.get()?.staff) return;
    save({ inventoryShortcuts: pinned.includes(tool) ? pinned.filter(t => t !== tool) : [...pinned, tool] });
  };
  return (
    <div className="inv-config-nav">
      <Tabs small ariaLabel="Inventory submenu" items={["Product Setup", "Stock Setup", configTabs[0], "Barcode & Labels", configTabs[1], ...visible]} value={sub} onChange={setSub} tr={tr} />
      {(owner || count > 0) && <div className="flex items-center gap-1">
        {count > 0 && <select className="inventory-input" aria-label={tr("More tools")}
          value={!visible.includes(sub) && choices.some(tool => tool === sub) ? sub : ""} onChange={e => setSub(e.target.value)}>
          <option value="" disabled>{tr("More tools")} ({count})</option>
          {remaining.map(group => <optgroup key={group.label} label={tr(group.label)}>
            {group.items.map(tool => <option key={tool} value={tool}>{tr(tool)}</option>)}
          </optgroup>)}
        </select>}
        {owner && <button className="pw-btn" type="button" title={tr("Shortcuts")} onClick={() => setEditing(true)}>
          <Pin size={16} />{tr("Shortcuts")}
        </button>}
      </div>}
      {owner && editing && <GlassPage label={tr("Shortcuts")} narrow onClose={() => setEditing(false)}>
        <div className="inventory-box grid gap-2">
          <div className="flex items-center justify-between">
            <h2>{tr("Shortcuts")}</h2>
            <button type="button" className="pw-btn" onClick={() => setEditing(false)}>{tr("Done")}</button>
          </div>
          {groups.map(group => group.items.length > 0 && <fieldset key={group.label} className="grid gap-1">
            <legend className="font-bold">{tr(group.label)}</legend>
            {group.items.map(tool => <label key={tool} className="flex items-center gap-2 py-1">
              <input type="checkbox" aria-label={tr(tool)} checked={pinned.includes(tool)} onChange={() => toggle(tool)} />
              {tr(tool)}
              {suggested.includes(tool) && <span className="ms-auto text-muted-foreground">{tr("Recommended")}</span>}
            </label>)}
          </fieldset>)}
          <button type="button" className="pw-btn" onClick={() => save({ inventoryShortcuts: undefined })}>{tr("Restore defaults")}</button>
        </div>
      </GlassPage>}
    </div>
  );
}
const MENUS = {
  overview: overviewTabs,
  "products & stock": ["All Products", "Add Product", "Stock In", "Stock Out", "Stock History", "Stock Adjustment", ...productTabs, "Warehouse Stock"],
  "returns & transfers": ["All", "Customer Returns", "Supplier Returns", "Transfers", "Sent", "Received"],
  reports: reportTabs,
  configuration: ["Product Setup", "Stock Setup", ...configTabs, "Barcode & Labels", ...CONFIG_TOOLS],
} as const;

type Menu = keyof typeof MENUS;
const INVENTORY_VIEWS: Record<string, (ctx: Ctx) => React.ReactElement> = {
  "Stock In": StockInScreen, "Stock Out": StockOutScreen, "Stock History": StockHistoryScreen, "Stock Adjustment": AdjustmentsScreen,
  "Warehouse Stock": WarehouseStockScreen, "Stock Setup": StockSetupScreen,
  "Stock Count": StockCount,
  Reorder: ({ s }) => <ReorderPanel s={s} />,
  "Shop Prices": ({ s, money }) => <ShopPrices s={s} money={money} />,
  "Quick Add": () => <VoiceAdd />,
  "Barcode & Labels": ({ s, money }) => <BarcodeLabels s={s} money={money} />,
  Labels: ({ s, money }) => <BarcodeLabels s={s} money={money} />,
  Breakdown: ({ s, money }) => <BreakdownPage s={s} money={money} />,
  Prescriptions: ({ s }) => <PrescriptionsPage s={s} />,
  "Gas Cylinders": ({ s, money }) => <GasCylinders s={s} money={money} />,
  Expiry: ({ tr, money }) => <ExpiryList tr={tr} money={money} />,
};

const run = (fn: () => unknown, ok: string) => {
  try {
    fn();
    toast.success(ok);
    return true;
  } catch (e) {
    toast.error(translateCurrent(e instanceof Error ? e.message : "Failed"));
    return false;
  }
};

const dt = (n: number) =>
  new Date(n).toLocaleString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Compact number formatter: full numbers with commas on big screens; elsewhere M for >=1M, B for >=1B */
function compactFmt(n: number): string {
  if (typeof n !== "number" || isNaN(n) || Object.is(n, -0) || Math.abs(n) < 0.0001) return "0";
  const abs = Math.abs(n);
  if (!wholeFigures() && abs >= 1_000_000_000) return (n / 1_000_000_000).toFixed(1).replace(/\.0$/, "") + "B";
  if (!wholeFigures() && abs >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M";
  const [intPart, decPart] = n.toFixed(2).split(".");
  const formattedInt = Number(intPart).toLocaleString("en-US");
  return decPart && decPart !== "00" ? `${formattedInt}.${decPart}` : formattedInt;
}
/** Universal currency symbol resolver for all global currencies */
function toCurrencySymbol(code?: string): string {
  if (!code) return "";
  const upper = code.trim().toUpperCase();

  // 1. Regional East African standard notations
  if (upper === "KES" || upper === "KSH" || code === "KSh") return "KSh";
  if (upper === "UGX" || upper === "USH" || code === "USh") return "USh";
  if (upper === "TZS" || upper === "TSH" || code === "TSh") return "TSh";
  if (upper === "RWF" || code === "FRw") return "FRw";
  if (upper === "SOS" || upper === "SH.SO." || code === "Sh.So.") return "Sh.So.";

  // 2. Project curated world currency symbols (150+ countries)
  const fromWorld = findByCurrency(upper);
  if (fromWorld?.currencySymbol) return fromWorld.currencySymbol;

  // 3. Native Intl engine covering all remaining global ISO currencies ($ for USD, € for EUR, ¥, ₹, etc.)
  try {
    const parts = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: upper,
      currencyDisplay: "narrowSymbol",
    }).formatToParts(1);
    const sym = parts.find((p) => p.type === "currency")?.value;
    if (sym && sym !== upper) return sym;

    const partsFallback = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: upper,
      currencyDisplay: "symbol",
    }).formatToParts(1);
    const symFallback = partsFallback.find((p) => p.type === "currency")?.value;
    if (symFallback) return symFallback;
  } catch {
    // If an unknown string is provided, fall back cleanly
  }

  return code;
}
/** Fluid KPI number component */
function Amt({
  value,
  curr,
  tone,
  size = "md",
}: {
  value: number;
  curr?: string;
  tone?: "info" | "good" | "warn" | "bad";
  size?: "sm" | "md" | "lg" | "xs";
}) {
  const formatted = compactFmt(value);
  const isLarge = formatted.length > 7;
  const isHuge = formatted.length > 10;
  const symbol = curr ? toCurrencySymbol(curr) : undefined;
  const toneClass = cn(
    tone === "info" && "text-sky-500 dark:text-sky-400",
    tone === "good" && "text-emerald-500 dark:text-emerald-400",
    tone === "warn" && "text-amber-500 dark:text-amber-400",
    tone === "bad" && "text-rose-500 dark:text-rose-400",
    !tone && "text-foreground",
  );

  return (
    <div className="flex items-start gap-0.5 leading-none min-w-0 max-w-full">
      <span
        data-fit-text
        className={cn(
          "font-extrabold tracking-tight tabular-nums truncate",
          toneClass,
          size === "xs" && "text-xs",
          size === "sm" && "text-sm",
          size === "md" && (isHuge ? "text-sm" : isLarge ? "text-base" : "text-lg"),
          // Fluid on phones: a fixed 20px hid digits ("56....") in four narrow cards at 320px.
          size === "lg" &&
            (isHuge ? "text-[clamp(12px,3.2vw,16px)]" : isLarge ? "text-[clamp(13px,3.6vw,18px)]" : "text-[clamp(14px,4vw,20px)]"),
        )}
      >
        {formatted}
      </span>
      {symbol && (
        <sup
          className={cn(
            "font-semibold shrink-0 select-none ml-0.5 relative top-0 leading-tight",
            toneClass,
            size === "xs" && "text-[10px]",
            size === "sm" && "text-[10px]",
            size === "md" && "text-[10px]",
            size === "lg" && "text-[11px]",
          )}
        >
          {symbol}
        </sup>
      )}
    </div>
  );
}

function Inventory() {
  const nav = useNavigate();
  const { tr } = useLanguage();
  const [acct, setAcct] = useState<Account | null>(null);
  // Tablets, laptops and desktops: the whole Inventory screen on one full screen (src/lib/fill-screen.ts).
  const screenRef = useRef<HTMLElement>(null);
  useScreenFit(screenRef, { min: 1, scroller: ".inventory-content" });
  // A Dashboard link may name the starting tab and a product filter (?menu=…&sub=…&filter=LOW).
  const search = Route.useSearch();
  const [start] = useState(() => startView(MENUS,
    search.menu === "products & stock" && search.sub !== "Stock Count" && CONFIG_TOOLS.some((tool) => tool === search.sub)
      ? { ...search, menu: "configuration" }
      : search,
    "overview", "Summary"));
  const [menu, setMenu] = useState<Menu>(start[0] as Menu);
  const [sub, setSub] = useState<string>(start[1]);
  const [linkFilter, setLinkFilter] = useState(search.filter ?? "all");
  const [prefillBarcode, setPrefill] = useState("");
  const [addDraft, setAddDraft] = useState<AddDraft | null>(null);
  const [registering, setRegistering] = useState<{ kind: "categories" | "brands"; name: string } | null>(null);
  const per = usePeriod(null);

  useLayoutEffect(() => {
    const a = store.get();
    if (!a) {
      nav({ to: "/" });
      return;
    }
    if (!canOpen(a, "basic")) {
      toast.error(tr("Upgrade to access Inventory"));
      nav({ to: "/apps" });
      return;
    }
    setAcct(a);
  }, [nav]);

  const s = useShopErp();
  const [inventorySettings] = useSettings();
  const cur = acct?.currency || "USD";
  const currencyLabel = /^[A-Za-z]{3,5}$/.test(cur) ? cur.toLocaleLowerCase() : cur;
  // Read-only prices on screen are whole units (900.00 → 900); the stored price keeps its decimals.
  const priceDigits = (n: number) => wholeAmount(n);
  const money = (n: number) => moneyAmountLabel(currencyLabel, priceDigits(n));

  const go = (m: Menu, sm?: string) => {
    setLinkFilter("all");
    setMenu(m);
    setSub(sm ?? MENUS[m][0] ?? "");
  };

  const ctx: Ctx = {
    s,
    money,
    tr,
    go,
    cur,
    acct,
    since: per.range.from,
    until: per.range.to,
    shop: acct?.shopName || "Main Shop",
    onUnknown: (code: string) => {
      setPrefill(code);
      go("products & stock", "Add Product");
    },
    showProducts: (filter: string) => {
      go("products & stock", "All Products");
      setLinkFilter(filter);
    },
  };


  // Like the other apps: wait for the device account, so the server render (no device data) matches.
  if (!acct) return <main className="shop-app inventory-app inventory-screen app-screen flex flex-col min-h-screen" />;

  const InventoryView = Object.hasOwn(INVENTORY_VIEWS, sub) ? INVENTORY_VIEWS[sub] : undefined;
  return (
    <main ref={screenRef} data-inventory-compact={inventorySettings.compactInventory ? "" : undefined} data-fitted="" data-erp-account-layout="" data-products-stock={menu === "products & stock" ? "" : undefined} className="shop-app inventory-app inventory-screen app-screen fit-screen dashboard-app-shell flex flex-col min-h-screen">
      {/* 1. The shared app header (the Dashboard's), with Inventory's working date filter */}
      <header className="sticky top-0 z-30">
        <GlobalApplicationHeader
          title="Inventory"
          shop={acct?.shopName || ""}
          pills
          hideSampleBadge
          period={menu === "overview" && sub === "Summary" ? per : undefined}
        />
      </header>

      {/* 2. 4 MAIN NAVIGATION MENUS & SUBMENUS */}
      <nav aria-label={tr("Inventory navigation")} className="inventory-nav-wrap">
        <Tabs
          items={Object.keys(MENUS)}
          value={menu}
          onChange={(k) => go(k as Menu)}
          ariaLabel="Inventory navigation"
          tr={(k) =>
            k === "overview"
              ? tr("Overview")
              : k === "products & stock"
                ? tr("Products & Stock")
                : k === "returns & transfers"
                  ? tr("Returns & Transfers")
                  : k === "reports" ? tr("Reports") : tr("Configuration")
          }
        />
        <AppAccountTabs erp />
        {menu === "configuration" ? (
          <ConfigurationNav sub={sub} setSub={setSub} tr={tr} owner={!acct.staff && acct.role !== "staff"} />
        ) : MENUS[menu].length > 0 && (
          // Add Product opens from the button on All Products, which stays the lit tab behind it.
          <Tabs small ariaLabel="Inventory submenu" items={[...MENUS[menu]].filter(k => k !== "Add Product")} value={sub === "Add Product" ? "All Products" : sub} onChange={setSub} tr={tr} />
        )}
      </nav>

      {/* 3. Stock workflows take the same content area as the product list. */}
      <section className="inventory-content flex-1">
        {(menu === "reports" || (menu === "overview" && sub !== "Summary") || (menu === "products & stock" && productTabs.includes(sub)) || (menu === "configuration" && configTabs.some(t=>t===sub))) ? (
          <Extra key={JSON.stringify([sub, erp.activeBusiness(s), erp.activeShop(s), acct.email])} tab={sub} {...ctx}/>
        ) : menu === "overview" ? (
          <Overview {...ctx} />
        ) : menu === "returns & transfers" ? (
          <div className="inventory-stock-view inventory-workflow"><ReturnsDesk key={sub} {...ctx} tab={sub} /></div>
        ) : InventoryView ? (
          <div className="inventory-stock-view inventory-workflow"><InventoryView {...ctx} /></div>
        ) : menu === "configuration" ? (
          <div className="inventory-stock-view inventory-workflow">
            <ProductSetup
              {...ctx}
              key={sub}
              variantsOpen={sub === "Variant Manager"}
              onVariantsClose={() => setSub("Product Setup")}
              registering={registering}
              onRegistered={(id) => {
                const kind = registering?.kind;
                if (id && kind && addDraft) setAddDraft({ ...addDraft, f: { ...addDraft.f, [kind === "categories" ? "categoryId" : "brandId"]: id } });
                setRegistering(null);
                go("products & stock", "Add Product");
              }}
            />
          </div>
        ) : (
          <ProductWorkspace
            key={linkFilter}
            s={s}
            tr={tr}
            money={ctx.money}
            currency={currencyLabel}
            priceDigits={priceDigits}
            shop={ctx.shop}
            initialStatus={linkFilter}
            onAdd={() => setSub("Add Product")}
            onUnknown={(code) => {
              setPrefill(code);
              setSub("Add Product");
            }}
          />
        )}
      </section>

      {/* Inventory forms and histories use the same translucent, blurred page as Add Purchase. */}
      {menu === "products & stock" && sub === "Add Product" && (
        <GlassPage label={tr("Register New Product")} onClose={() => go("products & stock", "All Products")}>
          <AddProduct
            {...ctx}
            barcode={prefillBarcode}
            draft={addDraft}
            onRegister={(kind, name, draft) => {
              setAddDraft(draft);
              setRegistering({ kind, name });
              setMenu("configuration");
              setSub("Product Setup");
            }}
            done={() => {
              setAddDraft(null);
              setPrefill("");
              setSub("All Products");
            }}
          />
        </GlassPage>
      )}
    </main>
  );
}
export type Ctx = {
  s: erp.ErpState;
  money: (n: number) => string;
  tr: (t: string) => string;
  go: (m: Menu, sm?: string) => void;
  cur: string;
  shop: string;
  acct?: Account | null;
  /** Start of the header date filter; history lists show records from here on. */
  since: number;
  until: number;
  onUnknown?: (code: string) => void;
  /** Opens All Products with a status filter (all, LOW, OUT, ATTENTION). */
  showProducts: (filter: string) => void;
};
type Range = "today" | "week" | "month" | "all";
function rangeStart(r: Range) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (r === "today") return d.getTime();
  if (r === "week") return d.getTime() - 6 * 864e5;
  if (r === "month") return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  return 0;
}
function Status({ p, className }: { p: erp.Product; className?: string }) {
  const st = erp.stockStatus(p);
  return (
    <span
      data-status={st}
      className={cn(
        "px-2 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wider shrink-0",
        className,
        st === "OK" && "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30",
        st === "LOW" && "bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30",
        st === "OUT" && "bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30",
      )}
    >
      {st}
    </span>
  );
}

function Box({ title, sub, extra, children }: { title: string; sub?: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="inventory-box rounded-xl bg-card/65 backdrop-blur-xl border border-border/40 p-3 sm:p-4 shadow-sm mb-4">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="font-bold text-sm sm:text-base text-foreground tracking-tight">{title}</h3>
          {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
        </div>
        {extra}
      </div>
      {children}
    </section>
  );
}
function Empty({ children, compact }: { children: ReactNode; compact?: boolean }) {
  if (compact) {
    return (
      <div className="py-2.5 text-center text-xs text-muted-foreground/80 font-medium flex items-center justify-center gap-1.5">
        <ArchiveX className="w-3.5 h-3.5 stroke-1 text-muted-foreground/50 shrink-0" />
        <span>{children}</span>
      </div>
    );
  }
  return (
    <div className="py-3 sm:py-4 text-center text-xs text-muted-foreground font-medium flex flex-col items-center justify-center gap-1">
      <ArchiveX className="w-5 h-5 stroke-1 text-muted-foreground/60 mb-0.5" />
      {children}
    </div>
  );
}

/* =========================================================================
   1. OVERVIEW
   ========================================================================= */

function Overview({ s, tr, go, cur, since, until, showProducts }: Ctx) {
  const {cost: totalStockVal, potential} = erp.stockValuation(s);
  const lowStock = s.products.filter((p) => erp.stockStatus(p) === "LOW");
  const outOfStock = s.products.filter((p) => erp.stockStatus(p) === "OUT");
  const attention = [...outOfStock, ...lowStock];
  const midpoint = Math.ceil(attention.length / 2);
  const attentionColumns = attention.length > 1 ? [attention.slice(0, midpoint), attention.slice(midpoint)] : [attention];

  // Panels hold up to 12 rows and scroll inside themselves, so the page layout never changes.
  const recentIn = s.movements.filter((m) => m.at >= since && m.at <= until && m.qty > 0).slice(0, 12);
  const recentOut = s.movements.filter((m) => m.at >= since && m.at <= until && m.qty < 0 && m.type !== "SALE").slice(0, 12);
  const name = (id: string) => s.products.find((p) => p.id === id)?.name || tr("Deleted product");

  // Same five cards in one row on every screen; each opens the product list behind its figure.
  const kpis = [
    { label: "Total Products", icon: Package, tone: KPI_COLOR.info, value: compactFmt(s.products.filter((p) => !p.archived).length), curr: "", open: () => showProducts("all") },
    { label: "Stock Value", icon: Database, tone: KPI_COLOR.good, value: compactFmt(totalStockVal), curr: toCurrencySymbol(cur), open: () => showProducts("all") },
    { label: "Potential Profit", icon: Coins, tone: KPI_COLOR.profit, value: compactFmt(potential), curr: toCurrencySymbol(cur), open: () => go("reports","Stock Valuation") },
    { label: "Low Stock", icon: TriangleAlert, tone: KPI_COLOR.warn, value: compactFmt(lowStock.length), curr: "", open: () => showProducts("LOW") },
    { label: "Out of Stock", icon: Ban, tone: KPI_COLOR.bad, value: compactFmt(outOfStock.length), curr: "", open: () => showProducts("OUT") },
  ];

  const activity = (p: {
    title: string;
    sub: string;
    icon: typeof Package;
    tone: string;
    rows: erp.Movement[];
    empty: string;
  }) => (
    <section className="inventory-box inv-panel" style={{ "--tone": p.tone } as CSSProperties}>
      <div className="inv-panel-head">
        <span className="inv-icon">
          <p.icon />
        </span>
        <div className="inv-panel-title">
          <h3>{tr(p.title)}</h3>
          <p>{tr(p.sub)}</p>
        </div>
      </div>
      {p.rows.length ? (
        <div className="inv-rows inv-overview-table-scroll" role="region" tabIndex={0} aria-label={tr(p.title)}>
          <table className="inv-overview-table inv-movement-table" aria-label={tr(p.title)}>
            <thead><tr>
              <th scope="col">{tr("No.")}</th><th scope="col">{tr("Product")}</th><th scope="col">{tr("Date & Time")}</th>
              <th scope="col">{tr("Reference")}</th><th scope="col">{tr("Quantity")}</th>
            </tr></thead>
            <tbody>{p.rows.map((m, index) => {
              const product = name(m.productId);
              const reference = m.source || m.reason || tr(m.type);
              return <tr key={m.id}>
                <td>{index + 1}</td>
                <td title={product}>{product}</td>
                <td>{dt(m.at)}</td>
                <td title={m.reason && m.reason !== reference ? `${reference} · ${m.reason}` : reference}>{reference}</td>
                <td><i className={m.qty > 0 ? "inv-sign is-in" : "inv-sign is-out"}>{m.qty > 0 ? "+" : "-"}</i>{Math.abs(m.qty)}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      ) : (
        <Empty compact>{tr(p.empty)}</Empty>
      )}
    </section>
  );

  return (
    <div className="inv-overview app-overview">
      {/* 1. Four KPI cards in one row on every screen */}
      <div className="inv-kpis app-overview-metrics">
        {kpis.map((k) => (
          <button key={k.label} type="button" className="dash-kpi" style={{ "--tone": k.tone } as CSSProperties} onClick={k.open}>
            <span className="dash-kpi-icon">
              <k.icon />
            </span>
            <span className="dash-kpi-body">
              <span className="dash-kpi-label">{tr(k.label)}</span>
              <span className="dash-money dash-kpi-value" data-fit-text="money">
                {k.curr && currencyMarker(k.curr).before && <small className="money-marker is-before">{currencyMarker(k.curr).text}</small>}
                {k.value}
                {k.curr && !currencyMarker(k.curr).before && <small className="money-marker is-after">{currencyMarker(k.curr).text}</small>}
              </span>
            </span>
          </button>
        ))}
      </div>

      {/* 2. Recent Stock In | Recent Stock Out — two columns on every screen */}
      <div className="inv-activity app-overview-panels">
        {activity({
          title: "Recent Stock In",
          sub: "Goods received into inventory",
          icon: Download,
          tone: "#22c55e",
          rows: recentIn,
          empty: "No recent receipts",
        })}
        {activity({
          title: "Recent Stock Out",
          sub: "Non-sale inventory removals",
          icon: Upload,
          tone: "#f43f5e",
          rows: recentOut,
          empty: "No non-sale write-offs",
        })}
      </div>

      {/* 3. Stock needs attention (low and out together) — full width below */}
      <section className="inventory-box inv-panel app-overview-featured" style={{ "--tone": "#f59e0b" } as CSSProperties}>
        <div className="inv-panel-head">
          <span className="inv-icon">
            <Boxes />
          </span>
          <div className="inv-panel-title">
            <h3>{tr("Stock needs attention")}</h3>
            <p>{tr("Low-stock and out-of-stock products requiring replenishment")}</p>
          </div>
        </div>
        {attention.length ? (
          <div className="inv-rows inv-low inv-overview-table-scroll" role="region" tabIndex={0} aria-label={tr("Stock needs attention")}>
            <div className="inv-attention-columns">
              {attentionColumns.map((rows, index) => (
                <table key={index} className="inv-overview-table inv-attention-table" aria-label={tr("Stock needs attention")}>
                  <thead><tr>
                    <th scope="col">{tr("No.")}</th><th scope="col">{tr("Product")}</th><th scope="col">{tr("Availability")}</th>
                    <th scope="col">{tr("Reorder level")}</th><th scope="col">{tr("Status")}</th>
                  </tr></thead>
                  <tbody>
                    {/* Numbered straight through both columns: the right column carries on from the left. */}
                    {rows.map((p, n) => <tr key={p.id}>
                      <td>{attentionColumns.slice(0, index).reduce((sum, c) => sum + c.length, 0) + n + 1}</td>
                      <td title={p.name}>{p.name}</td><td>{countLabel(s, p.qty, p.unit)}</td>
                      <td>{p.minStock ?? erp.DEFAULT_MIN_STOCK}</td><td><Status p={p} className="inv-status" /></td>
                    </tr>)}
                  </tbody>
                </table>
              ))}
            </div>
          </div>
        ) : (
          <div className="inv-empty">
            <CheckCircle2 />
            <span>{tr("All products are well stocked")}</span>
          </div>
        )}
      </section>
    </div>
  );
}

/* =========================================================================
   2. PRODUCTS & STOCK
   ========================================================================= */

/** 2.2 Add Product */
/** An unfinished Add Product form, kept while its category or brand is being registered. */
type AddDraft = {
  f: { tradeFields: Record<string,string>; name: string; buy: string; sell: string; qty: string; categoryId: string; brandId: string; sku: string; barcode: string; unit: string; pieces: string; description: string; image: string };
  ticks: { category: boolean; brand: boolean; sku: boolean; barcode: boolean };
  hasVariants: boolean;
  variants: { id: string; name: string; qty: string; sell?: string; barcode?: string; attributes?: Record<string, string[]> }[];
  attributes: Record<string, string[]>;
  showAttributes: boolean;
};

function AddProduct({ s, tr, barcode, done, draft, onRegister }: Ctx & { barcode: string; done: () => void; draft: AddDraft | null; onRegister: (kind: "categories" | "brands", name: string, draft: AddDraft) => void }) {
  const blank = {
    tradeFields: {} as Record<string,string>,
    name: "",
    buy: "0",
    sell: "0",
    qty: "0",
    categoryId: "",
    brandId: "",
    sku: "",
    barcode: barcode || "",
    unit: "Piece",
    pieces: "1",
    description: "",
    image: "",
  };
  const [f, setF] = useState(draft?.f ?? blank);
  // Wholesale & retail prices: an optional wholesale price from a set quantity (shown while the feature is on).
  const levels = useFeature("priceLevels");
  const [ws, setWs] = useState(() => wholesaleDraft());
  const noTicks = { category: false, brand: false, sku: false, barcode: Boolean(barcode) };
  const [ticks, setTicks] = useState(draft?.ticks ?? noTicks);
  /** Unticking clears that detail, so what isn't ticked is never saved. */
  const tick = (k: keyof typeof ticks, on: boolean) => {
    setTicks({ ...ticks, [k]: on });
    if (!on) setF({ ...f, ...{ category: { categoryId: "" }, brand: { brandId: "" }, sku: { sku: "" }, barcode: { barcode: "" } }[k] });
  };
  const usedBy = (value: string, key: "sku" | "barcode") => {
    const code = value.trim().toLowerCase();
    return code ? s.products.find((p) => p[key]?.toLowerCase() === code) : undefined;
  };
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const saving = useRef(false);
  const [attributes, setAttributes] = useState<Record<string, string[]>>(draft?.attributes ?? {});
  const [showAttributes, setShowAttributes] = useState(draft?.showAttributes ?? false);

  // Variant generator state
  const [hasVariants, setHasVariants] = useState(draft?.hasVariants ?? false);
  const [variants, setVariants] = useState<AddDraft["variants"]>(draft?.variants ?? []);
  const [fromSize, setFromSize] = useState("");
  const [toSize, setToSize] = useState("");
  const [stepSize, setStepSize] = useState("1");
  const [freeform, setFreeform] = useState("");

  const generateRange = () => {
    const from = Number(fromSize);
    const to = Number(toSize);
    const step = Number(stepSize || "1");
    // A zero/negative step never reaches `to` and froze the page; a size range above 200 rows is a typo.
    if (!fromSize.trim() || !toSize.trim() || ![from, to, step].every(Number.isFinite) || from > to || step <= 0 || (to - from) / step >= 200) {
      toast.error(tr("Enter valid from/to range"));
      return;
    }
    const added: typeof variants = [];
    for (let index = 0; index <= Math.floor((to - from) / step + 1e-9); index++) {
      const i = Number((from + step * index).toFixed(6));
      added.push({ id: String(i), name: `Size ${i}`, qty: "0" });
    }
    addVariants(added);
    setFromSize("");
    setToSize("");
  };

  const addFreeformTokens = () => {
    const tokens = freeform
      .split(/[,/ ]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (!tokens.length) return;
    addVariants(tokens.map((t) => ({ id: t, name: `Size ${t}`, qty: "0" })));
    setFreeform("");
  };

  /** Sizes already listed are skipped so one size can't hold two separate stock rows. */
  const addVariants = (rows: typeof variants) =>
    setVariants((prev) => {
      const seen = new Set(prev.map((v) => v.name.trim().toLowerCase()));
      return [...prev, ...rows.filter((v) => !seen.has(v.name.toLowerCase()) && seen.add(v.name.toLowerCase()))];
    });

  const totalVariantQty = useMemo(() => {
    return variants.reduce((sum, v) => sum + (Number(v.qty) || 0), 0);
  }, [variants]);
  const choices = activeAttributes(s).map(a =>
    a.values.filter(v => v.active !== false && attributes[a.id]?.includes(v.id)).map(v => ({ ...v, attribute: a.id }))
  ).filter(group => group.length > 0);
  const combinations = choices.length ? choices.reduce((count, group) => count * group.length, 1) : 0;
  const generateSelected = () => {
    if (combinations > 200) {
      toast.error(tr("Select fewer values to generate up to 200 variants at a time."));
      return;
    }
    const rows = choices.reduce<{ name: string; attributes: Record<string, string[]> }[]>((prefixes, group) =>
      prefixes.flatMap(prefix => group.map(value => ({
        name: prefix.name ? prefix.name + " / " + value.name : value.name,
        attributes: { ...prefix.attributes, [value.attribute]: [value.id] },
      }))), [{ name: "", attributes: {} }]);
    setHasVariants(true);
    addVariants(rows.map(row => ({ ...row, id: erp.uid(), qty: "0" })));
  };

  const save = (another = false) => {
    if (saving.current) return; // a second click while saving never creates a second product
    if (!f.name.trim()) {
      toast.error(tr("Enter a product name"));
      return;
    }
    const pieces = Number(f.pieces);
    if (!Number.isInteger(pieces) || pieces < 1) {
      toast.error(tr("Pieces must be a whole number of 1 or more"));
      return;
    }
    const withVariants = hasVariants && variants.length > 0;
    if (hasVariants && !withVariants) {
      toast.error(tr("Add at least one value"));
      return;
    }
    if (Number(f.qty) < 0 || variants.some((v) => Number(v.qty) < 0)) {
      toast.error(tr("Quantity can't be negative"));
      return;
    }
    const wholesale = readWholesale(ws, f.unit, s.units);
    if (!wholesale.ok) {
      toast.error(tr(wholesale.message));
      return;
    }
    // addProduct checks any supplied identifiers and records opening stock as a movement.
    saving.current = true;
    const made = run(() => {
      const base = {
        name: f.name, tradeFields: f.tradeFields,
        buy: Number(f.buy) || 0,
        sell: Number(f.sell) || 0,
        categoryId: f.categoryId || undefined,
        brandId: f.brandId || undefined,
        sku: f.sku,
        unit: f.unit,
        pieces,
        description: f.description.trim() || undefined,
        image: f.image || undefined,
        attributes: Object.keys(attributes).length ? attributes : undefined,
        ...(levels && wholesale.value ? { wholesale: wholesale.value } : {}),
      };
      if (!withVariants) return erp.addProduct({ ...base, qty: Number(f.qty), barcode: f.barcode });
      return erp.addVariantProducts(base, variants.map((v, i) => ({
        name: v.name, qty: Number(v.qty), sell: v.sell ? Number(v.sell) : undefined,
        barcode: v.barcode ?? (i === 0 ? f.barcode : ""), attributes: v.attributes,
      })));
    },
      tr("Product registered successfully"),
    );
    saving.current = false;
    if (!made) return;
    if (!another) {
      done();
      return;
    }
    setF({ ...blank, barcode: "" });
    setTicks({ category: false, brand: false, sku: false, barcode: false });
    setHasVariants(false);
    setVariants([]);
    setAttributes({});
    setShowAttributes(false);
  };

  return (
    <div className="inventory-box dash-panel pw-page pw-form">
      <div className="pw-page-head">
        <span />
        <h2>{tr("Register New Product")}</h2>
        <span />
      </div>
      <div className="fluid-form space-y-2.5">
        <div className="pw-row6a">
          <PwField label={tr("Product Name")} required>
            <input className={inventoryInput} value={f.name} onChange={set("name")} placeholder={tr("e.g. Cotton T-Shirt, Milk 1L")} required />
          </PwField>
          <PwField label={tr("Unit")}>
            <select className={inventoryInput} value={f.unit} onChange={set("unit")}>
              {unitNames(s, f.unit).map((u) => (
                <option key={u} value={u}>
                  {tr(u)}
                </option>
              ))}
            </select>
          </PwField>
          <PwField label={tr("Pieces")}>
            <input type="number" min="1" step="1" className={inventoryInput} value={f.pieces} onChange={set("pieces")} />
          </PwField>
          <PwField label={tr("Opening Stock")}>
            <input
              type="number"
              min="0"
              step="any"
              disabled={hasVariants}
              className={inventoryInput}
              value={hasVariants ? totalVariantQty : f.qty}
              onChange={set("qty")}
            />
          </PwField>
          <PwField label={tr("Buying Price")} required>
            <input type="number" min="0" step="any" className={inventoryInput} value={f.buy} onChange={set("buy")} />
          </PwField>
          <PwField label={tr("Selling Price")} required>
            <input type="number" min="0" step="any" className={inventoryInput} value={f.sell} onChange={set("sell")} />
          </PwField>
          {levels && <WholesaleFields value={ws} onChange={setWs} sell={f.sell} Field={PwField} />}
        </div>

        <div className="pw-ticks">
          {(["category", "brand", "sku", "barcode"] as const).filter(k => k !== "barcode" || !hasVariants).map((k) => (
            <label key={k}>
              <input type="checkbox" checked={ticks[k]} onChange={(e) => tick(k, e.target.checked)} />
              <span>{tr({ category: "Category", brand: "Brand", sku: "SKU", barcode: "Barcode" }[k])}</span>
            </label>
          ))}
          <label>
            <input
              type="checkbox"
              checked={hasVariants}
              onChange={(e) => {
                setHasVariants(e.target.checked);
                if (!e.target.checked) setVariants([]);
              }}
            />
            <span>{tr("Variant")}</span>
          </label>
          {activeAttributes(s).length > 0 && (
            <label>
              <input type="checkbox" checked={showAttributes} onChange={(e) => { setShowAttributes(e.target.checked); if (!e.target.checked) setAttributes({}); }} />
              <span>{tr("Attributes")}</span>
            </label>
          )}
        </div>
        {showAttributes && <AttributePicker s={s} value={attributes} onChange={setAttributes} tr={tr} />}
        {showAttributes && combinations > 0 && (
          <button type="button" className="pw-btn" onClick={generateSelected}>
            <Plus />{tr("Generate variants")} ({combinations})
          </button>
        )}

        {(ticks.category || ticks.brand || ticks.sku || (ticks.barcode && !hasVariants)) && (
          <div className="pw-tick-details">
            {ticks.category && (
              <div className="pw-tick-detail" role="group" aria-label={tr("Category")}>
                <span>{tr("Category")}</span>
                <NamedSearch kind="categories" value={f.categoryId} onChange={(categoryId) => setF({ ...f, categoryId })} s={s} tr={tr} onRegister={(name) => onRegister("categories", name, { f, ticks, hasVariants, variants, attributes, showAttributes })} />
              </div>
            )}
            {ticks.brand && (
              <div className="pw-tick-detail" role="group" aria-label={tr("Brand")}>
                <span>{tr("Brand")}</span>
                <NamedSearch kind="brands" value={f.brandId} onChange={(brandId) => setF({ ...f, brandId })} s={s} tr={tr} onRegister={(name) => onRegister("brands", name, { f, ticks, hasVariants, variants, attributes, showAttributes })} />
              </div>
            )}
            {ticks.sku && (
              <label className="pw-tick-detail">
                <span>{tr("SKU")}</span>
                <input className={inventoryInput} aria-label={tr("SKU")} value={f.sku} onChange={set("sku")} />
                {usedBy(f.sku, "sku") && <p className="pw-warn">{tr("Already used by")} {usedBy(f.sku, "sku")?.name}</p>}
              </label>
            )}
            {ticks.barcode && !hasVariants && (
              <div className="pw-tick-detail" role="group" aria-label={tr("Barcode")}>
                <span>{tr("Barcode")}</span>
                <BarcodeInput value={f.barcode} onChange={(code) => setF({ ...f, barcode: code })} tr={tr} />
                {usedBy(f.barcode, "barcode") && <p className="pw-warn">{tr("Already used by")} {usedBy(f.barcode, "barcode")?.name}</p>}
              </div>
            )}
          </div>
        )}

        <PwField label={tr("Description (optional)")} wide>
          <textarea className={inventoryInput} rows={2} value={f.description} onChange={set("description")} />
        </PwField>
        <ImageChooser value={f.image} onChange={(image) => setF({ ...f, image })} tr={tr} />

        {/* Variants / Sizes */}
        <div className="space-y-3">
          {hasVariants && (
            <div className="p-3 rounded-lg bg-muted/40 border border-border/40 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {/* Numeric range generator */}
                <div className="p-2 rounded bg-background/60 border border-border/30 space-y-1.5">
                  <p className="font-semibold text-foreground">{tr("Generate Numeric Range (e.g. 44 to 60)")}</p>
                  <div className="flex items-center gap-1.5">
                    <input
                      className={cn(inventoryInput, "h-7 text-xs")}
                      placeholder={tr("From")}
                      value={fromSize}
                      onChange={(e) => setFromSize(e.target.value)}
                    />
                    <input
                      className={cn(inventoryInput, "h-7 text-xs")}
                      placeholder={tr("To")}
                      value={toSize}
                      onChange={(e) => setToSize(e.target.value)}
                    />
                    <input
                      className={cn(inventoryInput, "h-7 text-xs w-14")}
                      placeholder={tr("Step")}
                      value={stepSize}
                      onChange={(e) => setStepSize(e.target.value)}
                    />
                    <ShopButton type="button" size="sm" className="h-7 text-xs shrink-0" onClick={generateRange}>
                      {tr("Add")}
                    </ShopButton>
                  </div>
                </div>

                {/* Freeform text generator */}
                <div className="p-2 rounded bg-background/60 border border-border/30 space-y-1.5">
                  <p className="font-semibold text-foreground">{tr("Add Custom Sizes (comma or space separated)")}</p>
                  <div className="flex items-center gap-1.5">
                    <input
                      className={cn(inventoryInput, "h-7 text-xs")}
                      placeholder="S, M, L, XL, 2XL"
                      value={freeform}
                      onChange={(e) => setFreeform(e.target.value)}
                    />
                    <ShopButton type="button" size="sm" className="h-7 text-xs shrink-0" onClick={addFreeformTokens}>
                      {tr("Add")}
                    </ShopButton>
                  </div>
                </div>
              </div>

              {/* Variant Rows Table */}
              {variants.length > 0 && (
                <div className="space-y-1.5 pt-1 overflow-x-auto">
                  <p>{tr("Each variant has its own stock. Blank barcodes are generated on save.")}</p>
                  <div className="inv-variant-line font-semibold text-muted-foreground">
                    <span>{tr("Size / Variant")}</span>
                    <span>{tr("Barcode")}</span>
                    <div className="contents">
                      <span>{tr("Opening Qty")}</span>
                      <span>{tr("Sell Price (Opt)")}</span>
                      <span className="w-6"></span>
                    </div>
                  </div>

                  <div className="max-h-56 min-w-[38rem] overflow-y-auto space-y-1">
                    {variants.map((v, i) => (
                      <div
                        key={v.id + i}
                        className="inv-variant-line rounded bg-muted/40 border border-border/30"
                      >
                        <input
                          className={cn(inventoryInput, "h-7 text-xs font-semibold flex-1 min-w-0")}
                          aria-label={tr("Size / Variant") + " " + (i + 1)}
                          value={v.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            setVariants((prev) => prev.map((x, idx) => (idx === i ? { ...x, name: val } : x)));
                          }}
                        />
                        <input className={inventoryInput} aria-label={tr("Barcode") + " · " + v.name}
                          placeholder={tr("Auto")} value={v.barcode ?? (i === 0 ? f.barcode : "")}
                          onChange={e => {
                            const barcode = e.target.value;
                            setVariants(prev => prev.map((row, index) => index === i ? { ...row, barcode } : row));
                          }} />
                        <div className="contents">
                          <input
                            type="number"
                            step="any"
                            className={cn(inventoryInput, "h-7 text-xs w-20 text-right")}
                            aria-label={tr("Opening Qty") + " · " + v.name}
                            placeholder="0"
                            value={v.qty}
                            onChange={(e) => {
                              const val = e.target.value;
                              setVariants((prev) => prev.map((x, idx) => (idx === i ? { ...x, qty: val } : x)));
                            }}
                          />
                          <input
                            type="number"
                            step="any"
                            className={cn(inventoryInput, "h-7 text-xs w-24 text-right")}
                            aria-label={tr("Sell Price (Opt)") + " · " + v.name}
                            placeholder={f.sell || "Default"}
                            value={v.sell || ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              setVariants((prev) => prev.map((x, idx) => (idx === i ? { ...x, sell: val } : x)));
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => setVariants((prev) => prev.filter((_, idx) => idx !== i))}
                            aria-label={tr("Remove") + " " + v.name}
                            className="p-1 text-muted-foreground hover:text-destructive transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1 px-1 font-bold text-foreground border-t border-border/20">
                    <span>{tr("Total Opening Stock across all sizes")}:</span>
                    <span className="tabular-nums text-sm">
                      {totalVariantQty} {f.unit}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <TradeFields value={f.tradeFields} onChange={tradeFields=>setF({...f,tradeFields})}/>
      <div className="pw-foot">
        <span />
        <span className="pw-foot-right">
          <button type="button" className="pw-btn" onClick={done}>
            {tr("Cancel")}
          </button>
          <button type="button" className="pw-btn" onClick={() => save(true)}>
            {tr("Save & Add Another")}
          </button>
          <button type="button" className="pw-btn is-primary" onClick={() => save()}>
            {tr("Save Product")}
          </button>
        </span>
      </div>
    </div>
  );
}
/** 2.2 Stock In and 2.3 Stock Out: receipts and stock-out records (stock-docs-ui.tsx, engine stock-docs.ts). */
function StockInScreen({ s, tr, shop, money }: Ctx) {
  return <StockInPage s={s} tr={tr} shop={shop} money={money} />;
}
function StockOutScreen({ s, tr, shop, money }: Ctx) {
  return <StockOutPage s={s} tr={tr} shop={shop} money={money} />;
}

/** 2.5 Stock Adjustment: correction documents with approval (stock-adjust-ui.tsx, engine stock-docs.ts). */
function AdjustmentsScreen({ s, tr, shop, money }: Ctx) {
  return <StockAdjustmentPage s={s} tr={tr} shop={shop} money={money} />;
}
/* =========================================================================
   3. RETURNS & TRANSFERS
   ========================================================================= */

/** Read-only. Viewing moves nothing; a transfer is the only way this stock reaches a shop. */
function WarehouseStockScreen({ s, tr, shop, acct }: Ctx) {
  const [editing,edit]=useState<StorageStock|null>(null);
  const labels=(r:StorageStock)=>r.location.storageBins?.[r.productId];
  const columns: Col<StorageStock>[] = [
    { label: "Location", value: (r) => r.location.name }, { label: "Type", value: () => "Warehouse" }, { label: "Product", value: (r) => r.name },
    { label: "Shelf", value: r=>labels(r)?.shelf || "—" }, { label: "Bin", value: r=>labels(r)?.bin || "—" },
    { label: "Available", value: (r) => `${r.qty}${r.unit ? ` ${r.unit}` : ""}` }, { label: "Connected Shops", value: (r) => connectedShops(s, r.location.id).map((l) => l.name).join(", ") },
  ];
  return (
    <div className="pm-form">
      <p className="pw-note">{tr("You are only viewing this stock. To bring it to a shop, create a New Transfer, then confirm receipt in Transfers.")}</p>
      <ListScreen title="Warehouse Stock" shop={shop} items={storageStock(s)} columns={columns} idOf={(r) => r.key} money={String} tr={tr} empty="No stock recorded in a store or warehouse yet" ph="Search products..." text={(r) => [r.name,r.location.name,labels(r)?.shelf,labels(r)?.bin].join(" ")}
        actions={erp.isAdmin() && !acct?.staff ? r=><button className="pw-btn" onClick={()=>edit(r)}>{tr("Shelf & bin")}</button> : undefined}
        filters={[{ label: "Location", get: (r) => r.location.name }]} />
      {editing && <GlassPage narrow label={tr("Shelf & bin")} onClose={()=>edit(null)}>
        <form className="pm-form" onSubmit={event=>{
          event.preventDefault();
          const data=new FormData(event.currentTarget);
          if(run(()=>saveStorageBin(editing.location.id,editing.productId,String(data.get("shelf")),String(data.get("bin"))),tr("Storage labels saved"))) edit(null);
        }}>
          <h3>{editing.location.name} · {editing.name}</h3>
          <label>{tr("Shelf")}<input className="inventory-input" name="shelf" maxLength={60} defaultValue={labels(editing)?.shelf}/></label>
          <label>{tr("Bin")}<input className="inventory-input" name="bin" maxLength={60} defaultValue={labels(editing)?.bin}/></label>
          <div className="pv-tools"><button className="pw-btn" type="button" onClick={()=>edit(null)}>{tr("Cancel")}</button>
          <button className="pw-btn is-primary">{tr("Save")}</button></div>
        </form>
      </GlassPage>}
    </div>
  );
}

/** 4.2 Stock Setup */
/** Stock In and Stock Out choices, per business. Switching a column off only hides it; recorded documents keep what they hold. */
function StockDocSettings({ tr }: { tr: Ctx["tr"] }) {
  const [settings, save] = useSettings();
  const cfg = settings.stockDocs ?? {};
  const [reason, setReason] = useState("");
  const owner = !store.get()?.staff;
  const extra = cfg.reasons ?? [];
  const put = (patch: Partial<NonNullable<typeof settings.stockDocs>>) => save({ stockDocs: { ...cfg, ...patch } });
  const toggles: [keyof typeof cfg, string, string][] = [
    ["approval", "Stock out needs approval", "Off: recording a stock out removes the stock at once"],
    ["batches", "Batch numbers and expiry dates", "Groceries, pharmacies and anything with a shelf life"],
    ["units", "Other units of measure", "Receive or remove in cartons, sacks or other units that convert to stock units"],
    ["ordered", "Ordered quantity on receipts", "Compare what was ordered with what arrived (partial deliveries)"],
  ];
  const addReason = () => {
    const r = reason.trim();
    if (!r) return;
    if (stockOutReasons(extra).some((x) => x.toLowerCase() === r.toLowerCase())) { toast.error(tr("This reason is already listed")); return; }
    put({ reasons: [...extra, r] }); setReason("");
  };
  return (
    <Box title={tr("Stock In & Stock Out")} sub={tr("Choose what your receipts and stock-out records ask for")}>
      <div className="grid gap-2">
        {toggles.map(([k, title, detail]) => (
          <label key={k} className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" disabled={!owner} checked={cfg[k] !== false} onChange={(e) => put({ [k]: e.target.checked })} />
            <span className="min-w-0"><span className="block text-xs font-semibold text-foreground">{tr(title)}</span><span className="block text-[11px] text-muted-foreground">{tr(detail)}</span></span>
          </label>
        ))}
        <p className="text-[11px] text-muted-foreground">{tr("Serial / IMEI numbers are asked for only on products set to track them. Stock can never go below zero.")}</p>
        <div className="mt-2">
          <p className="text-xs font-semibold text-foreground">{tr("Stock out reasons")}</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {stockOutReasons(extra).map((r) => (
              <span key={r} className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-muted text-foreground font-medium">{tr(r)}
                {extra.includes(r) && owner && <button type="button" aria-label={tr("Remove")} title={tr("Remove")} onClick={() => put({ reasons: extra.filter((x) => x !== r) })}><X className="h-3 w-3" /></button>}
              </span>
            ))}
          </div>
          {owner && <div className="mt-2 flex gap-2">
            <input className="inventory-input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr("Add a reason, e.g. Theft")} aria-label={tr("Add a reason")} maxLength={80}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addReason(); } }} />
            <button type="button" className="pw-btn" onClick={addReason}><Plus size={16} />{tr("Add")}</button>
          </div>}
        </div>
      </div>
    </Box>
  );
}

function StockSetupScreen({ tr, go }: Ctx) {
  // These describe rules the stock engine (erp.ts) always applies; they were toggles that saved nothing.
  const rules: [string, string][] = [
    ["Negative stock is always prevented", "Sales, stock out, transfers and adjustments stop when stock would go below zero"],
    ["Adjustments always need a reason", "Every correction records the previous, new and difference in the audit trail"],
    ["Whole units stay whole", "Pieces, boxes, packets and similar units can't be received, removed or counted in fractions"],
    ["Unique barcodes and SKUs", "A barcode or SKU can belong to one product only"],
    ["Batch and expiry", "Review recorded batches under Reports > Expiry Report"],
    [`Default reorder level: ${erp.DEFAULT_MIN_STOCK}`, "Used for low-stock alerts when a product has no level of its own"],
  ];

  return (
    <div className="w-full space-y-4">
      <h2 className="text-base font-bold text-foreground">{tr("Stock Setup & Warehouse Rules")}</h2>

      <RuleEditor go={go}/>
      {/* Rules the stock engine always applies */}
      <Box title={tr("Stock Management Safeguards")} sub={tr("Always on for every inventory movement")}>
        <ul className="space-y-2.5">
          {rules.map(([title, detail]) => (
            <li key={title} className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-500" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground">{tr(title)}</p>
                <p className="text-[11px] text-muted-foreground">{tr(detail)}</p>
              </div>
            </li>
          ))}
        </ul>
      </Box>

      <StockDocSettings tr={tr} />
    </div>
  );
}
