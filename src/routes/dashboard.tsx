import { createFileRoute, Link, } from "@tanstack/react-router";
import { scaledLaptopLayout } from "@/lib/laptop-view";
import type { ViewSearch } from "@/lib/deep-link";
import { GlobalApplicationHeader } from "@/components/shopbook/global-application-header";
import { MoneyAmount, moneyAmountLabel } from "@/components/shopbook/money-amount";
import { dashboardMetrics, firstCard, firstMetricKey, readFirstMetric } from "@/lib/daily-brief";
import { Eye, EyeOff, ChartNoAxesCombined } from "lucide-react";
import { DashboardTest } from "@/components/shopbook/dashboard-test";
import { AccountChecks, DayReport } from "@/components/shopbook/account-checks";
import { pendingReviews } from "@/lib/account-checks";
import { RetailInsights } from "@/components/shopbook/retail-insights";
import { DashboardFitCell } from "@/components/shopbook/dashboard-fit-cell";
import { DocHead, PrintPreview } from "@/components/shopbook/print";
import { createPortal } from "react-dom";
import { CurvedSliceLabel, donutLabelStyle } from "@/components/shopbook/dashboard-donut-label";
import { KPI_COLOR } from "@/components/shopbook/kpi";
import { Component, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  AlertTriangle,
  BarChart3,
  RotateCcw,
  ArrowRight,
  Banknote,
  WalletCards,
  Bell,
  Boxes,
  Building2,
  CalendarDays,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Info,
  Printer,
  Coins,
  CreditCard,
  Landmark,
  PackageOpen,
  Store,
  Smartphone,
  Users,
  Wallet,
  X,
  type LucideIcon,
  MessageCircle, MessageSquare,
} from "lucide-react";
import { dailySummary, smsLink, waLink } from "@/lib/whatsapp";
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from "recharts";
import { ReceiptSheet, moneyFor, useAccount } from "@/components/shopbook/selling";
import { useBusinessErp, useShopErp } from "@/components/shopbook/product-search";
import { useLanguage } from "@/hooks/use-language";
import { usePeriod } from "@/lib/period";
import { businessMonthStart } from "@/lib/business-month-range";
import { readSettings, DEFAULT_SETTINGS } from "@/lib/settings-config";
import { activeCounter, activeShop, atShop, cashSession, cashUp, MAIN_LOCATION, methodLabel, namedAccounts, payLines, selectShop, empty, stockStatus, type Method, type Sale, type ErpState } from "@/lib/erp";
import { floatBalances, floatDeposit, floatTransfer, totalMoney } from "@/lib/finance";
import { store, trialDaysLeft } from "@/lib/shopbook";
import { leaveSampleShop } from "@/lib/sample-shop";
import { tillCashier } from "@/lib/till-cashier";
import { ERP_KEY } from "@/lib/outbox";
import { cn } from "@/lib/utils";
import { TrialBanner } from "@/components/shopbook/trial-banner";
import { SetupChecklist } from "@/components/shopbook/setup-checklist";
import { ALERT_GO, businessAlerts, dashboardView } from "@/lib/dashboard";
import { cardFigure, toCurrencySymbol } from "@/lib/exact-amount";
import { useSyncStatus } from "@/lib/shop-sync";
import { AnnouncementTicker, RecentTransactions } from "@/components/shopbook/dash-extras";
import { PhoneDashboard, usePhoneDashboard } from "@/components/shopbook/phone-dashboard";
import { useFitFont } from "@/lib/fit-font";
import { batchFit } from "@/lib/layout-batch";
import { useFitBalanceTiles } from "@/lib/fit-balance-tiles";
import { DashboardMarginControl } from "@/components/shopbook/dashboard-margin";
import { GlassPage } from "@/components/shopbook/glass-page";
import { AccountTransfer, CashClosing, DashboardDesk, LaptopNews, Reconciliation, ReviewList } from "@/components/shopbook/dashboard-laptop-panels";
import { tillClosedToday } from "@/lib/dashboard-desk";
import { MODULES } from "@/lib/staff-access";
import { dashboardAccess } from "@/lib/dashboard";
import { Kpi, KpiRow } from "@/components/shopbook/kpi";
import reconciliationIcon from "@/assets/dashboard-actions/reconciliation.png";
import cashClosingIcon from "@/assets/dashboard-actions/cash-closing.png";
import transfersIcon from "@/assets/dashboard-actions/transfers.png";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — DataQuill Solutions" },
      { name: "description", content: "Real-time retail business performance overview and analytics." },
      { property: "og:title", content: "Dashboard — DataQuill Solutions" },
      { property: "og:description", content: "Live financial KPIs, trends, and recent store activity." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});


const compactFmt = cardFigure;
const exactFmt = (curr: string, n: number) => moneyAmountLabel(curr, Math.round(n).toLocaleString());

/** Amount with a small currency symbol. Narrow cards switch to the card form (819,000 / 1.03M) via CSS
 *  and fit-text shrinks the figure until it fits; hover or long-press shows the exact amount. */
function Money({ value, curr, className }: { value: number; curr: string; className?: string }) {
  return <MoneyAmount currency={curr} digits={Math.round(value).toLocaleString()} compact={compactFmt(value)} className={className} />;
}

// Fitting changes line height. Only a width change requires measuring the text again.
function observeSlotWidth(schedule: () => void) {
  if (typeof ResizeObserver === "undefined") return null;
  let width: number | undefined;
  return new ResizeObserver(([entry]) => {
    if (!entry) return;
    const next = entry.contentRect.width;
    if (width !== undefined && next !== width) schedule();
    width = next;
  });
}

/** Fit each bold laptop total to its actual header slot without truncating the amount. */
function PaymentHeaderTotal({ label, value, curr, kind }: { label: string; value: number; curr: string; kind: string }) {
  const ref = useRef<HTMLAnchorElement>(null);
  useLayoutEffect(() => {
    const item = ref.current;
    if (!item) return;
    const laptop = window.matchMedia?.("(min-width: 1100px) and (pointer: fine) and (hover: hover)");
    let frame = 0;
    // Measured together with the other Dashboard fitters (layout-batch.ts), so they share one restyle.
    const fit = () => { frame = 0; batchFit(item, { reset: () => item.style.removeProperty("--pay-total-size"), measure: (): (() => void) | void => {
      if ((!scaledLaptopLayout() && !laptop?.matches) || !item.clientWidth) return;
      const labelEl = item.firstElementChild as HTMLElement | null;
      const money = item.querySelector<HTMLElement>(".dash-money");
      const currency = money?.querySelector<HTMLElement>("small");
      const digits = money?.querySelector<HTMLElement>(".dash-money-full");
      if (!labelEl || !money || !currency || !digits) return;
      const box = item.getBoundingClientRect(), scale = box.width / item.offsetWidth;
      const style = getComputedStyle(item), ms = getComputedStyle(money);
      const px = (s: string) => (parseFloat(s) || 0) * scale;
      const width = (e: HTMLElement) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().width; };
      const available = box.width - px(style.paddingLeft) - px(style.paddingRight) - px(style.borderLeftWidth) - px(style.borderRightWidth) - 2;
      const need = width(labelEl) + width(currency) + width(digits) + px(style.columnGap) + px(ms.columnGap) + px(getComputedStyle(currency).marginRight);
      if (need > available && available > 0) { const size = `${(parseFloat(style.fontSize) * available / need * .98).toFixed(2)}px`; return () => item.style.setProperty("--pay-total-size", size); }
      return undefined;
    } }); };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fit); };
    const observer = observeSlotWidth(schedule);
    if (item.parentElement) observer?.observe(item.parentElement);
    window.addEventListener("resize", schedule);
    laptop?.addEventListener?.("change", schedule);
    fit();
    return () => { cancelAnimationFrame(frame); observer?.disconnect(); window.removeEventListener("resize", schedule); laptop?.removeEventListener?.("change", schedule); };
  }, [label, value, curr]);
  return <Link ref={ref} to={GO.sales.to} search={GO.sales.search} className={`dash-pay-header-total ${kind}`}><span>{label}</span><Money value={value} curr={curr} /></Link>;
}

/** Fit the complete amount and inline badge into their actual laptop card, without changing the data. */
function KpiFigures({ value, curr, chip, inline }: { value: number; curr: string; chip: ReactNode; inline?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  /** The text last fitted: a redraw with the same text (any Dashboard click redraws it) needs no new measuring (2026-12-21). */
  const fittedText = useRef<string | null>(null);
  useLayoutEffect(() => {
    const fig = ref.current;
    if (!fig) return;
    const laptop = window.matchMedia?.("(min-width: 1100px)");
    let frame = 0;
    // Measured together with the other Dashboard fitters (layout-batch.ts), so they share one restyle.
    const fit = () => { frame = 0; batchFit(fig, { reset: () => fig.style.removeProperty("--kpi-fitted-size"), measure }); };
    const measure = (): (() => void) | void => {
      if (!laptop?.matches) return;
      const money = fig.querySelector<HTMLElement>(".dash-kpi-value");
      const currency = money?.querySelector<HTMLElement>("small");
      const digits = money?.querySelector<HTMLElement>(".dash-money-full");
      if (!money || !currency || !digits) return;
      const box = fig.getBoundingClientRect();
      if (!box.width || !fig.clientWidth) return;
      const scale = box.width / fig.clientWidth;
      const textWidth = (el: HTMLElement) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect().width;
      };
      const px = (s: string) => (parseFloat(s) || 0) * scale;
      const badge = fig.querySelector<HTMLElement>(".dash-margin, .dash-now");
      const need = textWidth(currency) + textWidth(digits)
        + px(getComputedStyle(currency).marginRight) + px(getComputedStyle(money).columnGap)
        + (badge ? badge.getBoundingClientRect().width + px(getComputedStyle(fig).columnGap) : 0);
      if (need > box.width) {
        const initial = parseFloat(getComputedStyle(fig).fontSize);
        const size = `${Math.max(5, initial * box.width / need * 0.97)}px`;
        return () => fig.style.setProperty("--kpi-fitted-size", size);
      }
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fit); };
    const observer = observeSlotWidth(schedule);
    if (fig.parentElement) observer?.observe(fig.parentElement);
    window.addEventListener("resize", schedule);
    laptop?.addEventListener?.("change", schedule);
    if (fittedText.current !== fig.textContent) { fittedText.current = fig.textContent; fit(); }
    return () => { cancelAnimationFrame(frame); observer?.disconnect(); window.removeEventListener("resize", schedule); laptop?.removeEventListener?.("change", schedule); };
  }, [value, curr, chip, inline]);
  return <span ref={ref} className="dash-kpi-figures"><Money value={value} curr={curr} className={cn("dash-kpi-value", value < 0 && "is-negative")} />{inline && chip}</span>;
}

/** Laptop-only trial tab; the regular banner stays mounted on smaller devices and for trial notices. */
function DashboardTrialTab({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { tr } = useLanguage();
  return <div className="dash-trial-edge"><button type="button" className="dash-trial-edge-tab account-edge-handle" onClick={onToggle} aria-label={tr(open ? "Hide ERP Trial" : "Show ERP Trial")} aria-expanded={open} aria-controls="dash-trial-row"><span className="dash-edge-label">{tr("ERP trial")}</span><span className="dash-edge-arrow" aria-hidden="true">{open ? "‹" : "›"}</span></button></div>;
}

const PAY_COLOR: Record<string, string> = { cash: "#22c55e", mpesa: "#2563eb", bank: "#a855f7", credit: "#facc15" };
/** Named money accounts take these in the order they were added. */
const ACCOUNT_COLORS = ["#f97316", "#ec4899", "#14b8a6", "#84cc16", "#6366f1", "#ef4444", "#0ea5e9"];
const payColor = (m: Method, s: ErpState) => PAY_COLOR[m] ?? ACCOUNT_COLORS[Math.max(0, namedAccounts(s).findIndex((a) => a.id === m)) % ACCOUNT_COLORS.length] ?? "#94a3b8";
const ACCOUNT_ICON = { cash: Banknote, mpesa: Smartphone, bank: Landmark } as Record<string, typeof Banknote>;

function BalanceTiles({ accounts, currency, tr }: { accounts: { method: string; name: string; amount: number }[]; currency: string; tr: (text: string) => string }) {
  return <>{accounts.map(({ method, name, amount }) => {
    const Icon = ACCOUNT_ICON[method] ?? (/bank/i.test(name) ? Landmark : WalletCards);
    return <span key={method} className="dash-wb-tile"><Icon /><span className="dash-wb-tile-text"><span>{method.startsWith("acct-") ? name : tr(name)}</span><Money value={amount} curr={currency} /></span></span>;
  })}</>;
}

/** Hovering a slice: the method, its exact amount and its share. */
function PayTip({ active, payload, curr, laptop = false }: { active?: boolean; payload?: { name?: string; value?: number; payload?: { pct?: number; color?: string } }[]; curr: string; laptop?: boolean }) {
  const p = active ? payload?.[0] : undefined;
  if (!p) return null;
  return (
    <div className="dash-pay-tip">
      <i style={{ background: p.payload?.color }} />
      <span>{p.name}</span>
      <b>{laptop && curr === "KSh" ? <Money value={p.value ?? 0} curr={curr} /> : <>{curr} {Math.round(p.value ?? 0).toLocaleString()}</>}</b>
      <span>{p.payload?.pct ?? 0}%</span>
    </div>
  );
}
/** Inside each slice: its method and share; small slices show the share only, so labels never overlap. */
function PieLabel(p: { cx?: number; cy?: number; midAngle?: number; outerRadius?: number; percent?: number; name?: string; color?: string; fill?: string }) {
  const { cx = 0, cy = 0, midAngle = 0, outerRadius = 0, percent = 0, name = "" } = p;
  if (percent < 0.28) return null;
  const r = outerRadius * (percent > 0.9 ? 0.05 : 0.56), a = (-midAngle * Math.PI) / 180;
  const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a), pct = `${(percent * 100).toFixed(1)}%`, small = percent < 0.12;
  return <text x={x} y={y} textAnchor="middle" dominantBaseline="central" className="dash-pie-label" style={donutLabelStyle(p)}>
    {!small && <tspan x={x} dy="-0.55em">{(name.split(" (")[0] ?? name).slice(0, 12)}</tspan>}
    <tspan x={x} dy={small ? 0 : "1.15em"}>{pct}</tspan>
  </text>;
}
/** Listed before Show More: Working Balance tiles (two by two) and payment-method rows (owner, 2026-11-26). */
const tone = (color: string) => ({ "--tone": color }) as CSSProperties;
/** Dashboard card with a title row; `to` makes the title open the detailed screen. */
/** Where each Dashboard figure leads: the app plus the tab (and filter) that lists the records behind it. */
const GO = {
  sales: { to: "/sales", search: { menu: "Sales", sub: "All Sales" } },
  returns: { to: "/sales", search: { menu: "Returns", sub: "All Returns" } },
  purchases: { to: "/purchases", search: { menu: "Purchases", sub: "All Purchases" } },
  expenses: { to: "/expenses", search: { menu: "Expenses" } },
  profit: { to: "/reports", search: { menu: "Financial", sub: "Profit & Loss" } },
  stockValue: { to: "/reports", search: { menu: "Inventory", sub: "Valuation" } },
  ...ALERT_GO,
  payMethods: { to: "/reports", search: { menu: "Sales", sub: "Payment Methods" } },
  float: { to: "/float", search: {} },
  cashFlow: { to: "/reports", search: { menu: "Financial", sub: "Cash Flow" } },
} satisfies Record<string, { to: string; search: ViewSearch }>;
type Go = (typeof GO)[keyof typeof GO];

function Panel({ title, icon: Icon, go, extra, className, children }: { title: string; icon?: LucideIcon; go?: Go; extra?: ReactNode; className?: string; children: ReactNode }) {
  const label = <>{Icon && <Icon className="dash-panel-icon" />}{title}</>;
  return (
    <section className={cn("dash-panel", className)}>
      <header className="dash-panel-head">
        {go ? <Link to={go.to} search={go.search} className="dash-panel-title">{label}</Link> : <h2 className="dash-panel-title">{label}</h2>}
        {extra}
      </header>
      {children}
    </section>
  );
}

function Empty({ text, action, to }: { text: string; action: string; to: string }) {
  return (
    <div className="dash-empty">
      <span>{text}</span>
      <Link to={to}>{action} <ArrowRight /></Link>
    </div>
  );
}

/** A chart that cannot be drawn says so, instead of looking like no activity or taking the page down with it. */
class ChartGuard extends Component<{ message: string; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() { return this.state.failed ? <span role="alert" className="dash-chart-empty">{this.props.message}</span> : this.props.children; }
}

const dayLabel = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

const MOVE_LABEL: Record<string, string> = {
  SALE: "Sale receipt", DEBT: "Customer payment", REFUND: "Customer refund", PURCHASE: "Purchase payment",
  "SUPPLIER PAYMENT": "Supplier payment", "SUPPLIER REFUND": "Supplier refund", EXPENSE: "Expense",
  DEPOSIT: "Deposit", WITHDRAWAL: "Withdrawal", "CASH IN": "Cash in", "CASH OUT": "Cash out",
};

function moneyAt(s: ErpState, id: string) {
  const here = { ...s, payments: s.payments.filter((p) => atShop(p, id)), payrollPayments: s.payrollPayments.filter((p) => atShop(p, id)), cash: s.cash.filter((e) => atShop(e, id)) };
  return totalMoney(floatBalances(here));
}

/** Real shops and warehouses on this business. Money is the accounts recorded at that place. */
function ShopLocations({ s, cur, tr, shopName, total, owner, reference }: { s: ErpState; cur: string; tr: (text: string) => string; shopName: string; total: number; owner: boolean; reference: boolean }) {
  const places = s.locations.filter((l) => l.active !== false);
  const rows = places.length ? places.map((l) => ({ id: l.id, name: l.name, type: l.type, amount: moneyAt(s, l.id) })) : [{ id: MAIN_LOCATION, name: shopName || tr("Shop"), type: "shop" as const, amount: total }];
  const shops = rows.filter((r) => r.type === "shop").length;
  const warehouses = rows.filter((r) => r.type !== "shop").length;
  const users = s.employees.filter((e) => e.active !== false).length + (owner ? 1 : 0);
  return <section className="dash-panel dash-locations" aria-label={tr("Shop Locations")}>
    <header className="dash-panel-head">
      <h2 className="dash-panel-title"><span className="dash-title-icon"><Store /></span>{tr(reference ? "Shop Locations & Workings" : "Shop Locations")}</h2>
      <Link to="/settings" search={{ menu: "Organisation Management", sub: "Locations" }} className="dash-view-all">{tr("View All")} <ArrowRight aria-hidden /></Link>
    </header>
    <div className="dash-loc-counts">
      <span className="is-shops">{tr("Shops")} <b>{shops}</b></span>
      <span className="is-warehouses">{tr("Warehouses")} <b>{warehouses}</b></span>
      <span className="is-users">{tr("Users")} <b>{users}</b></span>
    </div>
    <div className="dash-loc-table" tabIndex={0} aria-label={tr("Shop Locations")}><table>
      <thead><tr><th>#</th><th>{tr("Location")}</th><th>{tr("Type")}</th><th>{tr("Money you have")}</th><th>{tr("Status")}</th></tr></thead>
      <tbody>{rows.map((r, i) => <tr key={r.id}><td>{i + 1}</td><td><DashboardFitCell className="dash-loc-name" text={r.name} inTable /></td><td>{tr(r.type === "shop" ? "Shop" : "Warehouse")}</td><td><Money value={r.amount} curr={cur} /></td><td><i className="dash-loc-dot" aria-hidden />{tr("Active")}</td></tr>)}</tbody>
    </table></div>
  </section>;
}

export default function Dashboard() {
  const account = useAccount("basic");
  const businessState = useBusinessErp();
  const erpState = useShopErp();
  // Text keeps its readable size on tablets, laptops and desktops: a page too long for the screen scrolls instead of shrinking.
  const screenRef = useRef<HTMLDivElement>(null);
  // Preserve the current phone composition, while wider devices use the restored laptop design.
  const isPhoneScreen = () => window.screen.width > 0 && window.screen.height > 0 && Math.min(window.screen.width, window.screen.height) < 600;
  const [phoneWidth, setPhoneWidth] = useState(() => typeof window !== "undefined" && (!!window.matchMedia?.("(max-width: 599px)").matches || isPhoneScreen()));
  useEffect(() => {
    const query = window.matchMedia?.("(max-width: 599px)");
    if (!query) return;
    const update = () => setPhoneWidth(query.matches || isPhoneScreen());
    update(); query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  const scaled = scaledLaptopLayout();
  // A phone held upright gets its own arrangement (owner's picture, 2026-12-22); iPads, laptops and sideways phones keep the laptop one.
  const phoneView = usePhoneDashboard();
  const compact = phoneWidth && !scaled;
  const phoneDashboard = compact;
  // One page on every screen (owner, 2026-11-26): shrinks until nothing in the page needs scrolling; the transactions list scrolls inside.
  // One page on every screen: the text is as large as fits; the transactions list scrolls inside its box (owner, 2026-11-26).
  useFitFont(screenRef, { scroller: ".dash-main", min: 9.5 });
  const s: ErpState = erpState || empty();
  const { tr: translate } = useLanguage();
  // Some short words are stored lower-case in the translation table ("credit", "out"); labels start upper-case.
  const tr = (text: string) => { const t = translate(text); return t.charAt(0).toUpperCase() + t.slice(1); };
  const sync = useSyncStatus();

  // Each new dashboard view starts this month; a manual choice lasts for this view.
  const laptopDefault = !compact;
  const tablet = typeof window !== "undefined" && (/iPad|Android/i.test(navigator.userAgent) || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
  const laptopReference = laptopDefault && (!tablet || scaled);
  // The laptop wording (owner, 2026-12-05) on every device drawing the laptop layout: since 2026-12-22 a phone or tablet shows the
  // Dashboard exactly as a laptop does.
  const laptopOnly = laptopDefault;
  const laptopEdgeTabs = laptopReference && (scaled || (typeof window !== "undefined" && !!window.matchMedia?.("(min-width: 1100px) and (pointer: fine) and (hover: hover)").matches));
  const per = usePeriod("This Month", false);

  // State drawers & modals
  const [viewSale, setViewSale] = useState<Sale | null>(null);
  const [showAlerts, setShowAlerts] = useState(false);
  const [showApprovals, setShowApprovals] = useState(false);
  const [showPayments, setShowPayments] = useState(false);
  const [printPayments, setPrintPayments] = useState(false);
  const [showTrial, setShowTrial] = useState(false);
  const [showSample, setShowSample] = useState(false);
  const [showReconciliation, setShowReconciliation] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [firstMetric, setFirstMetric] = useState(readFirstMetric);
  const firstIndex = dashboardMetrics.indexOf(firstMetric);
  // Keep the measured layout. Hide every numeric text node's container, including
  // inline chart labels, while fresh transactions arrive in the background.
  useLayoutEffect(()=>{
    if(!hidden) return;
    const root=document.querySelector<HTMLElement>("[data-dash-private]");
    if(!root) return;
    const mask=()=>{
      for(const box of root.querySelectorAll<HTMLElement>("main, .pdash > :not(header), .dash-bell-pop, .pd-menu.is-alerts")) {
        box.inert=true;
        box.setAttribute("data-masked-area","");
        const walker=document.createTreeWalker(box,NodeFilter.SHOW_TEXT);
        for(let node=walker.nextNode();node;node=walker.nextNode()){
          if(/\p{N}/u.test(node.textContent??"")) node.parentElement?.setAttribute("data-mask-value","");
        }
      }
    };
    mask();
    const observer=new MutationObserver(mask);
    observer.observe(root,{subtree:true,childList:true,characterData:true});
    return ()=>{
      observer.disconnect();
      root.querySelectorAll("[data-mask-value]").forEach(el=>el.removeAttribute("data-mask-value"));
      root.querySelectorAll<HTMLElement>("[data-masked-area]").forEach(el=>{el.inert=false;el.removeAttribute("data-masked-area");});
    };
  },[hidden,phoneView]);
  const privacy = hidden ? <button type="button" className={phoneView ? "pd-icon-btn" : "dash-hbtn dash-round"} title={tr("Show figures")} aria-label={tr("Show figures")} onClick={()=>setHidden(false)}><Eye /></button> : <button type="button" className={phoneView ? "pd-icon-btn" : "dash-hbtn dash-round"} aria-label={tr("Hide figures")} title={tr("Hide figures")} onClick={() => setHidden(true)}><EyeOff /></button>;
  const [insights, setInsights] = useState(false);
  useEffect(() => {
    if (window.location.hash === "#retail-insights") setInsights(true);
  }, []);
  const [testStep,setTestStep]=useState(() => typeof window!=="undefined" && window.location.hash==="#dashboard-test" ? 0 : -1);
  const [reportShop,setReportShop] = useState<string>();
  const [dailyOpen,setDailyOpen] = useState(false);
  const [showCash, setShowCash] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  // Working Balance and payment methods show their first seven; Show More lists every one.
  const [balanceMenuOpen, setBalanceMenuOpen] = useState(false);
  const balanceMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!balanceMenuOpen) return;
    const outside = (e: PointerEvent) => { if (!balanceMenuRef.current?.contains(e.target as Node)) setBalanceMenuOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setBalanceMenuOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [balanceMenuOpen]);

  const cur = toCurrencySymbol(account?.currency || "KSh");
  const money = moneyFor(account?.currency || "KSh");

  let dateWindow = per.range;
  if (laptopDefault && per.period === "This Month") {
    let start: number;
    try { start = businessMonthStart(per.range.to, readSettings().timezone); }
    catch { start = businessMonthStart(per.range.to, DEFAULT_SETTINGS.timezone); }
    dateWindow = { from: start, to: per.range.to };
  }

  // Every figure below comes from the shared ERP snapshot (read-only).
  const v = useMemo(() => dashboardView(s, dateWindow.from, dateWindow.to), [s, dateWindow.from, dateWindow.to]);

  // Real days left in trial
  const daysLeft = useMemo(() => trialDaysLeft(account), [account]);

  // Actionable alerts, from actual records only; the header bell lists the same ones.
  const actionableAlerts = businessAlerts(s, { cur, tr, sync });
  useFitBalanceTiles(screenRef, `${!!account}:${cur}:${v.receivables.amount}:${v.payables.amount}:${tr("Customers owe you")}:${tr("You owe suppliers")}:${tr("Net Balance")}`);

  // Like every other app: draw nothing until the signed-in account is known on the device.
  // The server has no device data, so rendering figures here caused a hydration mismatch.
  if (!account) return <div ref={screenRef} data-fitted="" className="dashboard-screen min-h-screen w-full bg-background" />;

  // An employee's device gets its records from the server: until the first copy arrives, empty is not the same as zero.
  const staff = store.get()?.staff;
  const summaryText = () => dailySummary(erpState, { business: account?.shopName ?? "", money, tr });
  const loading = !!staff && localStorage.getItem(ERP_KEY) === null;
  const periodName = per.period === "Custom" ? `${dayLabel(dateWindow.from)} – ${dayLabel(dateWindow.to)}` : tr(per.period ?? "All time");
  const chartFailed = tr("This chart could not be drawn. Your records are not affected.");

  const k = v.kpis;
  if (account.staff || store.get()?.staff) {
    const permissions = (account.staff ?? staff)?.permissions ?? [];
    const access = dashboardAccess(permissions);
    const alerts = actionableAlerts.filter(access.alert);
    return <div data-dash-private={hidden||undefined} className="shop-app min-h-screen p-2">
      <GlobalApplicationHeader title="Dashboard" headerAction={privacy} shop={account.shopName || ""} {...(access.sales || access.expenses || access.purchases ? {period: per} : {})} />
      {loading ? <p role="status">{tr("Loading records\u2026")}</p> : <main inert={hidden} className="grid gap-3 mt-3">
        <KpiRow>
          {access.sales && <Kpi label={tr("Net Sales")} value={exactFmt(cur,k.sales)} tone="good" />}
          {access.purchases && <Kpi label={tr("Purchases")} value={exactFmt(cur,k.purchases)} />}
          {access.expenses && <Kpi label={tr("Expenses")} value={exactFmt(cur,k.expenses)} tone="bad" />}
          {access.profit && <Kpi label={tr("Profit")} value={exactFmt(cur,k.profit)} tone="profit" />}
          {access.inventory && <Kpi label={tr("Low Stock")} value={v.lowStock} tone="warn" />}
          {access.stockValue && <Kpi label={tr("Stock Value")} value={exactFmt(cur,v.stockValue)} />}
        </KpiRow>
        <section className="dash-panel p-3">
          <h2 className="dash-panel-head">{tr("Actionable Alerts")}</h2>
          {!alerts.length && <p>{tr("No alerts")}</p>}
          {alerts.map(a => <Link key={a.id} to={a.go.to} search={a.go.search} className="flex items-center justify-between gap-2 py-3 border-b"><span>{a.title}</span><strong>{a.action}</strong></Link>)}
        </section>
        <nav className="flex flex-wrap gap-2">{MODULES.filter(([app]) => app !== "dashboard" && permissions.includes("module." + app + ".view"))
          .map(([app,label]) => <Link className="dash-panel px-4 py-3" key={app} to={`/${app}`}>{tr(label)}</Link>)}</nav>
      </main>}
    </div>;
  }
  const versus = per.period === "This Month" ? tr("vs last month") : per.period === "Today" ? tr("vs yesterday") : per.period === "This Week" ? tr("vs last week") : per.period === "This Year" ? tr("vs last year") : tr("vs previous period");
  const trendChip = (pct: number | null, goodWhenUp: boolean) =>
    pct === null ? null : (
      <span className={cn("dash-trend", pct >= 0 === goodWhenUp ? "is-good" : "is-bad")}>
        <b>{pct >= 0 ? "↑" : "↓"} {pct >= 0 ? "+" : "-"}{Math.abs(pct)}%</b> <small>{versus}</small>
      </span>
    );
  const kpiCards: { go: Go; label: string; qualifier?: string; define?: string; icon: string; color: string; value: number; chip: ReactNode; inline?: boolean }[] = [
    { go: GO.sales, label: tr("Net Sales"), icon: "net-sales", color: KPI_COLOR.good, value: k.sales, chip: trendChip(k.salesChange, true) },
    { go: GO.purchases, label: tr("Purchases"), icon: "purchases", color: KPI_COLOR.info, value: k.purchases, chip: trendChip(k.purchasesChange, false) },
    { go: GO.expenses, label: tr("Expenses"), icon: "expenses", color: KPI_COLOR.bad, value: k.expenses, chip: trendChip(k.expensesChange, false) },
    {
      go: GO.profit, label: tr("Profit"), qualifier: tr("After expenses"), define: tr("Sales minus cost of goods sold and expenses for this period. Payroll and stock adjustments are not deducted. Margin is this profit divided by sales."), icon: "profit", color: KPI_COLOR.profit, value: k.profit,
      chip: k.margin === null ? null : <span className="dash-margin" aria-label={`${tr("Margin")} ${k.margin}%`}><span className="dash-margin-original">(<span className="dash-margin-word">{tr("Margin")} </span><b className={k.margin >= 0 ? "is-good" : "is-bad"}>{k.margin}%</b>)</span><b className={cn("dash-margin-compact", k.margin >= 0 ? "is-good" : "is-bad")} aria-hidden="true">{k.margin}% M</b></span>, inline: true,
    },
    { go: GO.stockValue, label: tr("Stock Value"), qualifier: tr("At cost"), define: tr("Current stock quantity multiplied by each product's buying price. A balance right now, not period activity."), icon: "stock-value", color: KPI_COLOR.warn, value: v.stockValue, chip: <span className="dash-now">{tr("Now")}</span>, inline: true },
  ];
  const reviews = !staff && !tillCashier() ? pendingReviews(s,tr) : [];
  // Four indicators, two by two. POS cash-up and sync problems surface in Actionable Alerts when they need attention.
  const attention: { go?: Go; press?: () => void; label: string; icon: LucideIcon; color: string; value: string; exact?: string; state: "ok" | "warn" | "bad" }[] = [
    { go: GO.lowStock, label: tr("Low Stock"), icon: PackageOpen, color: KPI_COLOR.warn, value: `${v.lowStock} ${tr("Items")}`, state: v.lowStock > 0 ? "warn" : "ok" },
    { go: GO.payables, label: tr("You owe suppliers"), icon: Building2, color: KPI_COLOR.bad, value: moneyAmountLabel(cur, compactFmt(v.payables.amount)), exact: exactFmt(cur, v.payables.amount), state: v.payables.amount > 0 ? "bad" : "ok" },
    { go: GO.receivables, label: tr("Customers owe you"), icon: Users, color: KPI_COLOR.good, value: moneyAmountLabel(cur, compactFmt(v.receivables.amount)), exact: exactFmt(cur, v.receivables.amount), state: v.receivables.amount > 0 ? "warn" : "ok" },
    { label: tr("Approvals"), icon: CheckSquare, color: KPI_COLOR.profit, value: `${reviews.length} ${tr("Pending")}`, state: reviews.length ? "warn" : "ok", press: () => setShowApprovals(true) },
  ];
  // Each payment method by the business's own name; Credit is what is still owed, so it reads "Unpaid (credit)" in its own last row.
  // On laptops, loyalty points taken as payment read "Loyalty Points Redeemed", are marked non-cash and are named once (in the
  // table only, not on the donut or in its legend); they still count in gross sales (owner, 2026-12-05).
  const pointsRow = (p: { method: Method; nonCash?: boolean }) => laptopOnly && !!p.nonCash;
  const payRows = v.payments.map((p) => ({ ...p, name: p.method === "credit" ? tr("Credit (Unpaid)") : pointsRow(p) ? tr("Loyalty Points Redeemed") : methodLabel(p.method, s, tr), short: p.method === "credit" ? tr("Credit") : pointsRow(p) ? "" : methodLabel(p.method, s, tr), color: payColor(p.method, s), points: pointsRow(p) }));
  const recordedMoney = payRows.filter((p) => p.method !== "credit").reduce((t, p) => t + p.amount, 0);
  const insightButton = <>{privacy}{!hidden && !staff && !tillCashier() && <button type="button" data-retail-insights="" className={phoneView ? "pd-icon-btn is-blue" : "dash-hbtn dash-round"} title={tr("Retail insights")} aria-label={tr("Retail insights")} onClick={() => setInsights(true)}><ChartNoAxesCombined /></button>}</>;
  const cashState = showCash && !staff ? businessState : s;
  const cashShop = activeShop(cashState);
  const desk = <DashboardDesk recordedLabel={exactFmt(cur, recordedMoney)} reviewCount={reviews.length} closed={tillClosedToday(s)} tr={tr} onPayments={() => setShowPayments(true)} onReview={() => setShowApprovals(true)} />;
  const pieRows = payRows.filter((p) => p.amount > 0);
  const paymentListTotal = <div className="dash-pay-list-total"><strong>{tr("Total")}</strong><Money value={v.payTotal} curr={cur} /><strong>{v.payTotal > 0 ? "100%" : "0%"}</strong></div>;
  const saleWho = (sale: Sale) =>
    s.customers.find((c) => c.id === sale.customerId)?.name ??
    payLines(s, sale.pay).map(([m]) => (m === "credit" ? tr("Credit") : methodLabel(m, s, tr))).join(" + ");


  return (
    <div ref={screenRef} data-dash-private={hidden||undefined} data-fitted="" data-trial-open={showTrial ? "true" : undefined} className={cn("dashboard-screen relative min-h-screen w-full text-foreground pb-20 font-sans select-none antialiased bg-background bg-[radial-gradient(ellipse_80%_50%_at_50%_-10%,rgba(56,189,248,0.08),transparent_70%),radial-gradient(ellipse_60%_40%_at_100%_100%,rgba(16,185,129,0.05),transparent_70%)] dark:bg-[radial-gradient(ellipse_80%_50%_at_50%_-10%,rgba(56,189,248,0.10),transparent_70%),radial-gradient(ellipse_60%_40%_at_100%_100%,rgba(16,185,129,0.07),transparent_70%)] bg-fixed", compact && "is-compact-dashboard", laptopReference && "is-laptop-reference", phoneView && "is-phone-view")}>
      {account.demo && !staff && !tillCashier() && testStep>=0 && !showReconciliation && !dailyOpen && !showApprovals && !insights && !showCash &&
        <DashboardTest step={testStep} setStep={setTestStep} launch={()=>{
          if(testStep===0)setShowReconciliation(true);
          if(testStep===1)setDailyOpen(true);
          if(testStep===2)setShowApprovals(true);
          if(testStep===3)setInsights(true);
          setTestStep(testStep+1);
        }}/>}
      {dailyOpen && !staff && !tillCashier() && <DayReport business={businessState} currency={cur} initialShop={reportShop} onClose={()=>{setDailyOpen(false);setReportShop(undefined)}} />}
      {insights && !staff && !tillCashier() && <RetailInsights firstMetric={firstMetric} chooseMetric={metric=>{
        setFirstMetric(metric);
        try { localStorage.setItem(firstMetricKey, metric); } catch { /* session only */ }
      }} preview={()=>setTestStep(0)} daily={()=>{setInsights(false);setDailyOpen(true)}} reconcile={()=>{setInsights(false);setShowReconciliation(true)}} s={s} business={businessState} cur={cur} figures={v.kpis} range={dateWindow} period={periodName} close={() => setInsights(false)} cashUp={() => { setInsights(false); setShowCash(true); }} />}
      {phoneView && <PhoneDashboard privateView={hidden} firstIndex={firstIndex} insights={insightButton} s={s} business={businessState} moves={v.allMoves} cur={cur} tr={tr} shopName={account.shopName || ""} period={per} periodName={periodName}
        kpis={{ sales: k.sales, purchases: k.purchases, expenses: k.expenses, profit: k.profit, returned: v.returned, lowStock: v.lowStock, stockValue: v.stockValue }}
        working={v.working} payRows={payRows} payTotal={v.payTotal} approvals={reviews} duePayments={v.payables.count} alerts={actionableAlerts}
        go={{ sales: GO.sales, purchases: GO.purchases, expenses: GO.expenses, profit: GO.profit, returns: GO.returns, lowStock: GO.lowStock, stockValue: GO.stockValue, float: GO.float, payMethods: GO.payMethods, payables: GO.payables, locations: { to: "/settings", search: { menu: "Organisation Management", sub: "Locations" } }, transactions: GO.sales }}
        onSale={setViewSale} onApprovals={() => setShowApprovals(true)} />}
      {/* 1. HEADER: the one shared application header; the Dashboard adds its period picker */}
      <header className="sticky top-0 z-40">
        <GlobalApplicationHeader
          headerAction={!phoneView && insightButton}
          title="Dashboard"
          shop={account.shopName || ""}
          period={per}
          compactDashboard={compact}
          pills
        />
        {laptopEdgeTabs && ((account.plan === "trial" && daysLeft > 0) || account.demo) && <div className="dash-edge-row">
          {account.plan === "trial" && daysLeft > 0 && <DashboardTrialTab open={showTrial} onToggle={() => setShowTrial((open) => !open)} />}
          {account.demo && <button type="button" className="dash-trial-edge-tab dash-sample-handle account-edge-handle" aria-label={tr(showSample ? "Hide sample shop information" : "Show sample shop information")} aria-expanded={showSample} aria-controls="dash-sample-row" onClick={() => setShowSample((open) => !open)}><span className="dash-edge-arrow" aria-hidden="true">{showSample ? "›" : "‹"}</span><span className="dash-edge-label">{tr("Sample")}</span></button>}
        </div>}
        {laptopDefault && (showTrial || (laptopEdgeTabs && showSample && account.demo)) && <div className="dash-reveals">
          {account.plan === "trial" && daysLeft > 0 && showTrial && <div id="dash-trial-row" className="dash-trial-row account-edge-reveal" role="region" aria-label={tr("ERP Trial")}><strong>{tr("ERP Trial")}</strong><strong>{daysLeft} {tr(daysLeft === 1 ? "day left" : "days left")}</strong><Link to="/plans">{tr("Explore Plans")} →</Link></div>}
          {laptopEdgeTabs && showSample && account.demo && <div id="dash-sample-row" className="dash-sample-row account-edge-reveal" role="region" aria-label={tr("Sample shop")}><strong>{tr("This is a sample business")} · {tr("Nothing here is real")}</strong><button type="button" onClick={() => { leaveSampleShop(); window.location.replace("/signup"); }}>{tr("Create my business")}</button><button type="button" onClick={() => { leaveSampleShop(); window.location.replace("/"); }}>{tr("Exit")}</button></div>}
        </div>}
      </header>

      <main className="dash-main">
        {/* TRIAL: "You are on a Full ERP Trial" · days left · Explore Plans. Paid accounts have no bar. */}
        {account.plan === "trial" && (
          <div className="dash-strip is-trial">
            <TrialBanner days={daysLeft} variant="dashboard" className="dash-trial" />
          </div>
        )}

        <SetupChecklist />

        {/* FIVE KPI CARDS: one row on every screen; each opens the report behind it */}
        <div className="dash-kpis">
          {firstCard(kpiCards, firstIndex).map((c) => {
            const card = <Link to={c.go.to} search={c.go === GO.profit ? { ...c.go.search, period: per.period ?? undefined, from: dateWindow.from, to: dateWindow.to } : c.go.search} className="dash-kpi" style={{ ...tone(c.color), "--kpi-chars": c.label.length + exactFmt(cur, c.value).length + (c.inline ? (c.go === GO.profit ? tr("Margin").length + String(k.margin).length + 4 : tr("Now").length + 2) : 0) + 3 } as CSSProperties} title={c.define}>
              <span className="dash-kpi-top">
                <span className="dash-kpi-icon"><img src={`/dashboard-kpi-icons/${c.icon}.png`} alt="" /></span>
                {/* Laptops: Profit's margin sits beside its label so the full amount fits on the line below (owner, 2026-12-05). */}
                <span className="dash-kpi-label" data-exact={c.define}>{c.label}{laptopOnly && c.go === GO.profit && c.chip && <span className="dash-kpi-label-chip">{c.chip}</span>}</span>
              </span>
              <KpiFigures value={c.value} curr={cur} chip={laptopOnly && c.go === GO.profit ? null : c.chip} inline={!!c.inline && !(laptopOnly && c.go === GO.profit)} />
              {!c.inline && c.chip && <span className="dash-kpi-sub">{c.chip}</span>}
            </Link>;
            return c.go === GO.profit && k.margin !== null
              ? <div key={c.label} className="dash-profit-card">{card}<DashboardMarginControl margin={k.margin} label={tr("Margin")} /></div>
              : <div key={c.label} className="dash-kpi-wrapper">{card}</div>;
          })}
          <Link to={GO.returns.to} search={GO.returns.search} className="dash-kpi dash-kpi-returns dash-laptop-only" style={tone("#a855f7")}>
            <span className="dash-kpi-top"><span className="dash-kpi-icon"><img src="/dashboard-kpi-icons/returns.png" alt="" /></span><span className="dash-kpi-label">{tr("Returns")}</span></span>
            <KpiFigures value={v.returned} curr={cur} chip={null} />
          </Link>
        </div>

        {phoneDashboard && <div className="dash-phone-layout">
          <div className="dash-phone-balances">
            <section className="dash-panel dash-phone-working">
              <header className="dash-phone-heading"><h2><Wallet aria-hidden />{tr("Money you have")}</h2><Link to={GO.float.to} search={GO.float.search} aria-label={`${tr("Available business funds")}: ${exactFmt(cur, v.working.total)}`}><Money value={v.working.total} curr={cur} /></Link></header>
              <div className="dash-phone-accounts" tabIndex={0} aria-label={tr("Payment Balances")}>{v.working.accounts.map(({ method, name, amount }) => {
                const Icon = ACCOUNT_ICON[method] ?? (/bank/i.test(name) ? Landmark : WalletCards);
                return <div key={method}><Icon aria-hidden /><span>{method.startsWith("acct-") ? name : tr(name)}</span><Money value={amount} curr={cur} /></div>;
              })}</div>
            </section>
            <div className="dash-phone-owed">
              <Link to={GO.receivables.to} search={GO.receivables.search}><span>{tr("Customers owe you")}</span><Money value={v.receivables.amount} curr={cur} /></Link>
              <Link to={GO.payables.to} search={GO.payables.search}><span>{tr("You owe suppliers")}</span><Money value={v.payables.amount} curr={cur} /></Link>
              <div><span>{tr("Net Balance")}</span><Money value={v.receivables.amount - v.payables.amount} curr={cur} className={v.receivables.amount - v.payables.amount < 0 ? "is-negative" : ""} /></div>
            </div>
          </div>
          <div className="dash-phone-totals">
            <PaymentHeaderTotal label={tr("Sales")} value={v.payTotal} curr={cur} kind="is-gross" />
            <PaymentHeaderTotal label={tr("Returns")} value={v.returned} curr={cur} kind="is-returns" />
            <PaymentHeaderTotal label={tr("Net")} value={k.sales} curr={cur} kind="is-net" />
          </div>
          <section className="dash-panel dash-phone-payment">
            <Link to={GO.payMethods.to} search={GO.payMethods.search} className="dash-panel-title"><CreditCard aria-hidden />{tr("Sales by Payment Method")}</Link>
            <div className="dash-phone-pay-content">
              <div className={cn("dash-donut dash-pie", v.payTotal <= 0 && "is-empty")}>
                {v.payTotal > 0 ? <ChartGuard message={chartFailed}><ResponsiveContainer width="100%" height="100%"><PieChart><Tooltip content={<PayTip curr={cur} />} /><Pie data={pieRows} dataKey="amount" nameKey="short" innerRadius="49%" outerRadius="98%" labelLine={false} label={PieLabel} stroke="none" startAngle={90} endAngle={-270} isAnimationActive={false}>{pieRows.map((p) => <Cell key={p.method} fill={p.color} />)}</Pie></PieChart></ResponsiveContainer></ChartGuard> : <span className="dash-donut-ring" aria-hidden="true" />}
                <div className="dash-phone-pie-center">{loading ? tr("Loading records…") : v.payTotal <= 0 ? tr("No sales for this period") : <><Money value={k.sales} curr={cur} /><small>{tr("Net Sales")}</small></>}</div>
              </div>
              <div className="dash-phone-pay-figures">
                <div className="dash-phone-pay-list" tabIndex={0} aria-label={tr("Payment methods")}><table><thead><tr><th>{tr("Payment Method")}</th><th>{tr("Amount")}</th><th>{tr("Share")}</th></tr></thead><tbody>{payRows.map((p) => <tr key={p.method}><td><i style={{ background: p.color }} />{p.name}</td><td>{cur} {Math.round(p.amount).toLocaleString()}</td><td>{Number(p.pct).toFixed(1)}%</td></tr>)}</tbody></table></div>
                {paymentListTotal}
              </div>
            </div>
          </section>
          <div className="dash-phone-actions"><button type="button" onClick={() => setShowReconciliation(true)}><img className="dash-action-icon" src={reconciliationIcon} alt="" />{tr("Reconciliations")}</button><button type="button" onClick={() => setShowCash(true)}><img className="dash-action-icon" src={cashClosingIcon} alt="" />{tr("Cash Closing")}</button><button type="button" onClick={() => setShowTransfer(true)}><img className="dash-action-icon" src={transfersIcon} alt="" />{tr("Transfers")}</button></div>
          <div className="dash-phone-news-health"><LaptopNews alerts={actionableAlerts} reviews={reviews} tr={tr} />{desk}</div>
        </div>}
        {/* WORKING BALANCE | SALES BY PAYMENT METHOD */}
        <div className="dash-grid">
          <section className="dash-panel dash-working dash-area-wb" style={tone("#22c55e")}>
            <header className="dash-panel-head">
              <h2 className="dash-panel-title"><span className="dash-title-icon"><Wallet /></span>{tr("Money you have")}{laptopDefault && <span className="dash-balance-now">{tr("Now")}</span>}<Info className="dash-info" aria-label={tr("Available business funds")} /></h2>
            </header>
            <Link to={GO.float.to} search={GO.float.search} className="dash-wb-total" aria-label={`${tr("Available business funds")}: ${exactFmt(cur, v.working.total)} · ${tr("View Details")}`}>
              <Coins className="dash-wb-total-icon" aria-hidden />
              <span className="dash-wb-total-text">
                <Money value={v.working.total} curr={cur} className="dash-fin-value" />
                <small>{tr("Available business funds")}</small>
              </span>
              <ArrowRight className="dash-wb-total-go" aria-hidden />
            </Link>
            <div className="dash-wb-list" ref={balanceMenuRef}>
              {laptopDefault && (laptopEdgeTabs ? <button type="button" className="dash-balances-label dash-balances-toggle" aria-expanded={balanceMenuOpen} aria-controls="dash-balances-dropdown" onClick={() => setBalanceMenuOpen(open => !open)}>{tr("Payment Balances")}<ChevronDown aria-hidden="true" /></button> : <p className="dash-balances-label">{tr("Payment Balances")}</p>)}
              <div className="dash-wb-scroll" tabIndex={0} aria-label={tr("Payment Balances")}>
                <BalanceTiles accounts={v.working.accounts} currency={cur} tr={tr} />
              </div>
              {laptopEdgeTabs && balanceMenuOpen && <div id="dash-balances-dropdown" className="dash-balances-dropdown" role="region" aria-label={tr("All payment balances")} tabIndex={0}>
                <BalanceTiles accounts={v.working.accounts} currency={cur} tr={tr} />
              </div>}
              {/* What customers owe: always last, shown apart and never part of the total above. */}
            </div>
            <div className="dash-wb-foot">
              <span className="dash-wb-owed dash-wb-owed-original">
                <Users />
                <span className="dash-wb-tile-text"><span>{tr("Customers owe you")}</span><small className="dash-wb-note">{tr("Owed by customers, not included")}</small></span>
                <Money value={v.receivables.amount} curr={cur} />
              </span>
              <Link to={GO.receivables.to} search={GO.receivables.search} className="dash-wb-owed dash-laptop-only dash-wb-footer-link">
                <span className="dash-wb-tile-text"><span>{tr("Customers owe you")}</span></span><Money value={v.receivables.amount} curr={cur} />
              </Link>
              <Link to={GO.payables.to} search={GO.payables.search} className="dash-wb-owed dash-laptop-only dash-wb-footer-link is-payables">
                <span className="dash-wb-tile-text"><span>{tr("You owe suppliers")}</span></span><Money value={v.payables.amount} curr={cur} />
              </Link>
              <Link to={GO.cashFlow.to} search={GO.cashFlow.search} className="dash-cta dash-touch-cash-flow"><BarChart3 aria-hidden /> {tr("Cash Flow")} <ArrowRight aria-hidden /></Link>
              <div className="dash-wb-tile dash-laptop-only dash-wb-net" style={tone(v.receivables.amount - v.payables.amount < 0 ? KPI_COLOR.bad : KPI_COLOR.good)}><span className="dash-wb-tile-text"><b>{tr("Net Balance")}</b></span><Money value={v.receivables.amount - v.payables.amount} curr={cur} className={v.receivables.amount - v.payables.amount < 0 ? "is-negative" : ""} /></div>
              <button type="button" className="dash-wb-shortcut dash-laptop-only dash-recon-button" onClick={() => setShowReconciliation(true)}><img className="dash-action-icon" src={reconciliationIcon} alt="" /><span>{tr("Reconciliations")}</span></button>
              <button type="button" className="dash-wb-shortcut dash-laptop-only dash-cash-button" onClick={() => setShowCash(true)}><img className="dash-action-icon" src={cashClosingIcon} alt="" /><span>{tr("Cash Closing")}</span></button>
              <button type="button" className="dash-wb-shortcut dash-laptop-only dash-transfer-button" onClick={() => setShowTransfer(true)}><img className="dash-action-icon" src={transfersIcon} alt="" /><span>{tr("Transfers")}</span></button>
            </div>
          </section>

          <section className="dash-panel dash-pay dash-area-pay">
            <header className="dash-panel-head">
              <Link to={GO.payMethods.to} search={GO.payMethods.search} className="dash-panel-title"><span className="dash-title-icon is-blue"><CreditCard /></span>{tr(laptopOnly ? "Gross Sales by Payment Method" : "Sales by Payment Method")}<Info className="dash-info" aria-label={tr(laptopOnly ? "Gross Sales by Payment Method" : "Sales by Payment Method")} /></Link>
              {!compact && <div className="dash-pay-header-totals" aria-label={tr("Sales totals")}>
                <PaymentHeaderTotal label={tr("Sales")} value={v.payTotal} curr={cur} kind="is-gross" />
                <PaymentHeaderTotal label={tr("Returns")} value={v.returned} curr={cur} kind="is-returns" />
                <PaymentHeaderTotal label={tr("Net")} value={k.sales} curr={cur} kind="is-net" />
              </div>}
              {!laptopDefault && <label className="dash-period-cal"><CalendarDays aria-hidden />
              <select className="dash-period-pick" aria-label={tr("Period")} value={per.period ?? "This Month"} onChange={(e) => per.setPeriod(e.target.value as typeof per.period)}>
                {(["Today", "This Week", "This Month", "This Year", "Custom"] as const).map((p) => <option key={p} value={p}>{p === "Custom" ? tr("Custom Range") : tr(p)}</option>)}
              </select></label>}
            </header>
            {!laptopDefault && per.period === "Custom" && <p className="dash-range">
              <input type="date" value={per.custom[0]} max={per.custom[1]} onChange={(e) => per.setCustom([e.target.value, per.custom[1]])} aria-label={tr("From")} /> – <input type="date" value={per.custom[1]} min={per.custom[0]} onChange={(e) => per.setCustom([per.custom[0], e.target.value])} aria-label={tr("To")} />
            </p>}
            <div className="dash-pay-body">
              <div className={cn("dash-donut dash-pie", v.payTotal <= 0 && "is-empty")}>
                {/* No sales: a plain ring, never invented shares. Real shares only when there are real sales. */}
                <div className="dash-pie-graphic">
                {v.payTotal > 0 ? (
                <ChartGuard message={chartFailed}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart {...(laptopEdgeTabs ? { margin: { top: 0, right: 0, bottom: 0, left: 0 } } : {})}>
                    <Tooltip content={<PayTip curr={cur} laptop={laptopReference} />} />
                    <Pie data={pieRows} dataKey="amount" nameKey="short" innerRadius={laptopDefault ? "64%" : 0} outerRadius={laptopEdgeTabs ? "100%" : "98%"} labelLine={false} label={laptopDefault ? CurvedSliceLabel : PieLabel}
                      paddingAngle={0} stroke="none" startAngle={90} endAngle={-270} isAnimationActive={false}>
                      {pieRows.map((p) => <Cell key={p.method} fill={p.color} />)}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                </ChartGuard>
                ) : <span className="dash-donut-ring" aria-hidden="true" />}
                {laptopDefault && v.payTotal > 0 && !loading && <div className="dash-donut-center"><Money value={k.sales} curr={cur} /><small>{tr("Net Sales")}</small></div>}
                {(loading || v.payTotal <= 0) && <div className="dash-donut-center">
                  <small role={loading ? "status" : undefined}>{loading ? tr("Loading records…") : tr(per.period === "Today" ? "No sales today" : "No sales for this period")}</small>
                </div>}
                </div>
                {laptopOnly && v.returned > 0 && !loading && <div className="dash-return-caption"><span>{tr("Returns")}</span> <Money value={v.returned} curr={cur} /></div>}
              </div>
              {compact && <Link to={GO.sales.to} search={GO.sales.search} className="dash-sum-tile is-net dash-compact-net"><Coins aria-hidden /><span>{tr("Net Sales")}</span><Money value={k.sales} curr={cur} /></Link>}
              {/* Every method keeps its row, zero included. */}
              <div className="dash-pay-fit">
                <div className="dash-pay-list" role="region" tabIndex={0} aria-label={tr("Payment methods")}>
                <table className="dash-pay-table">
                  <thead>
                    <tr><th>{tr("Payment Method")}</th>{compact ? <><th>{tr("Share")}</th><th>{tr("Amount")}</th></> : <><th>{tr("Amount")}</th><th>{tr("Share")}</th></>}</tr>
                  </thead>
                  <tbody>
                    {payRows.map((p) => (
                      <tr key={p.method} className={cn(p.method === "credit" && "dash-pay-unpaid", p.points && "dash-pay-noncash")}>
                        <td><i style={tone(p.color)} />{p.name}{p.points && <small className="dash-noncash-tag" title={tr("Not money: kept out of Payment Balances and Working Balance")}>{tr("Non-cash")}</small>}</td>
                        {compact ? <><td>{Number(p.pct).toFixed(1)}%</td><td data-exact={exactFmt(cur, p.amount)}>{cur} {Math.round(p.amount).toLocaleString()}</td></> : <><td data-exact={exactFmt(cur, p.amount)}>{laptopReference && cur === "KSh" ? <Money value={p.amount} curr={cur} /> : <>{cur} {Math.round(p.amount).toLocaleString()}</>}</td><td>{Number(p.pct).toFixed(1)}%</td></>}
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
                {laptopDefault && <footer className="dash-pay-list-total dash-pay-footer">
                  <strong>{tr(laptopOnly ? "Total Sales" : "Total")} {laptopEdgeTabs && <button type="button" className="dash-pay-print" aria-label={tr("Print payment methods")} title={tr("Print payment methods")} onClick={() => setPrintPayments(true)}><Printer aria-hidden /></button>}</strong>
                  <MoneyAmount className="dash-payment-total-amount" currency={cur} digits={Math.round(v.payTotal).toLocaleString()} />
                  <strong>{v.payTotal > 0 ? "100%" : "0%"}</strong>
                </footer>}
              </div>
            </div>
            <div className="dash-pay-totals">
              <Link to={GO.sales.to} search={GO.sales.search} className="dash-sum-tile is-gross"><BarChart3 aria-hidden /><span>{tr("Gross Sales")}</span><Money value={v.payTotal} curr={cur} /></Link>
              <Link to={GO.sales.to} search={GO.sales.search} className="dash-sum-tile is-returns"><RotateCcw aria-hidden /><span>{tr("Returns")}</span><Money value={v.returned} curr={cur} /></Link>
              <Link to={GO.sales.to} search={GO.sales.search} className="dash-sum-tile is-net"><Coins aria-hidden /><span>{tr("Net Sales")}</span><Money value={k.sales} curr={cur} /></Link>
            </div>
          </section>
          <section className="dash-panel dash-stock-health dash-laptop-only" aria-label={tr("Stock")}>
            <header className="dash-panel-head"><h2 className="dash-panel-title"><span className="dash-title-icon"><Boxes /></span>{tr("Stock")}</h2></header>
            <div className="dash-stock-rows">
              <Link to="/inventory" search={{ menu: "products & stock", sub: "All Products" }}><Boxes /><span>{tr("Total Products")}</span><b>{s.products.filter((p) => !p.archived).length.toLocaleString()}</b></Link>
              <Link to={GO.lowStock.to} search={GO.lowStock.search}><AlertTriangle /><span>{tr("Low Stock")}</span><b>{s.products.filter((p) => stockStatus(p) === "LOW").length.toLocaleString()}</b></Link>
              <Link to={GO.lowStock.to} search={GO.lowStock.search}><PackageOpen /><span>{tr("Out of Stock")}</span><b>{s.products.filter((p) => stockStatus(p) === "OUT").length.toLocaleString()}</b></Link>
              <Link to={GO.stockValue.to} search={GO.stockValue.search}><Coins /><span>{tr("Stock Value")} <small className="dash-balance-now">{tr("Now")}</small></span><Money value={v.stockValue} curr={cur} /></Link>
            </div>
            {laptopDefault && desk}
          </section>
        </div>

        {/* NEEDS ATTENTION: four cards, each opens its list; View All opens every alert */}
        <section className="dash-panel dash-needs-row">
          <header className="dash-panel-head">
            <h2 className="dash-panel-title"><AlertTriangle className="dash-panel-icon is-warn" />{tr("Needs Attention")}</h2>
            <button type="button" className="dash-view-all" onClick={() => setShowAlerts(true)}>{tr("View All")} <ArrowRight aria-hidden /></button>
          </header>
          <div className="dash-attention">
            {attention.map((a) => {
              const body = <><span className="dash-att-icon"><a.icon /></span><span className="dash-att-text"><span>{a.label}</span><b className={`is-${a.state}`} data-exact={a.exact}>{a.value}</b></span><ChevronRight className="dash-att-go" aria-hidden /></>;
              return a.press || !a.go
                ? <button key={a.label} type="button" className="dash-att" style={tone(a.color)} onClick={a.press}>{body}</button>
                : <Link key={a.label} to={a.go.to} search={a.go.search} className="dash-att" style={tone(a.color)}>{body}</Link>;
            })}
          </div>
        </section>

        {/* ANNOUNCEMENTS | ACTIONABLE ALERTS */}
        <LaptopNews alerts={actionableAlerts} reviews={reviews} tr={tr} floating={laptopEdgeTabs} />
        <div className="dash-news-row dash-original-news">
          <AnnouncementTicker tr={tr} audit={s.audit} canViewActivity={!tillCashier() && (!staff || ((staff.role === "manager" || staff.role === "admin") && staff.permissions.includes("audit.view")))} />
          <section className="dash-panel dash-alerts">
            <button type="button" className="dash-alerts-head" onClick={() => setShowAlerts(!showAlerts)} aria-expanded={showAlerts}>
              <Bell className="dash-alerts-bell" />
              <span className="dash-panel-title">{tr("Actionable Alerts")}</span>
              <span className="dash-alerts-count">{actionableAlerts.length}</span>
              <span className="dash-view-all">{showAlerts ? tr("Hide") : tr("View All")} {showAlerts ? <ChevronUp aria-hidden /> : <ArrowRight aria-hidden />}</span>
            </button>
            {showAlerts && (
              <div className="dash-alerts-list">
                {actionableAlerts.map((a) => (
                  <Link key={a.id} to={a.go.to} search={a.go.search} className="dash-alert">
                    <i className={`is-${a.tone}`} />
                    <span>{a.id === "lowstock" ? tr("Low or out-of-stock products") : a.title}{a.action && <small className="dash-alert-action">{a.action}</small>}</span>
                    <ArrowRight />
                  </Link>
                ))}
                {!actionableAlerts.length && <p className="dash-alert">{tr("No urgent alerts right now")}</p>}
              </div>
            )}
          </section>
          <button type="button" onClick={() => setShowApprovals(true)} className="dash-panel dash-laptop-only dash-approval-tile">
            <CheckSquare aria-hidden /><span>{tr("Approvals")}</span><strong>{reviews.length}</strong><ChevronRight aria-hidden />
          </button>
        </div>

        {laptopDefault && <ShopLocations s={businessState} cur={cur} tr={tr} shopName={account.shopName || ""} total={v.working.total} owner={!staff} reference={laptopReference} />}
        {/* RECENT TRANSACTIONS: laptops two columns of eight, phones and iPads one column of eight */}
        <RecentTransactions s={s} moves={v.allMoves} cur={cur} tr={tr} shop={account.shopName || ""} phone={account.phone} country={account.country} staff={!!staff} summary={summaryText} onSale={setViewSale} compact={compact} nonCashPoints={laptopOnly} laptopReference={laptopEdgeTabs} />
      </main>

      {/* 14. SHOPBOT: shared floating icon + right-docked panel (same as every app) */}

      {showApprovals && <GlassPage label={tr("Approvals")} onClose={() => setShowApprovals(false)} narrow><div className="dash-popup-content"><h2>{tr("Approvals")}</h2><p>{tr("Open a request to review it.")}</p><ReviewList items={reviews} tr={tr} /><button type="button" onClick={() => setShowApprovals(false)}>{tr("Close")}</button></div></GlassPage>}
      {printPayments && createPortal(<PrintPreview title="Sales by Payment Method" onClose={() => setPrintPayments(false)}>
        <DocHead shop={account.shopName || ""} title={tr("Sales by Payment Method")} />
        <table className="pm-print dash-payment-print w-full">
          <thead><tr><th scope="col">{tr("Payment Method")}</th><th scope="col">{tr("Amount")}</th><th scope="col">{tr("Share")}</th></tr></thead>
          <tbody>
            {payRows.map((p) => <tr key={p.method}><td>{p.name}</td><td><MoneyAmount currency={cur} digits={Math.round(p.amount).toLocaleString()} /></td><td>{p.pct.toFixed(1)}%</td></tr>)}
            <tr className="font-bold"><td>{tr("Total")}</td><td><MoneyAmount currency={cur} digits={Math.round(v.payTotal).toLocaleString()} /></td><td>{v.payTotal > 0 ? "100%" : "0%"}</td></tr>
          </tbody>
        </table>
      </PrintPreview>, document.body)}
      {showPayments && <GlassPage label={tr("Payments")} onClose={() => setShowPayments(false)} narrow><div className="dash-popup-content"><h2>{tr("Payments")}</h2><p>{tr("These amounts are how the sale was marked. A bank or M-Pesa confirmation appears here only after that provider accepts the payment.")}</p><table className="dash-pay-desk"><thead><tr><th>{tr("Payment Method")}</th><th>{tr("Recorded")}</th><th>{tr("Not confirmed")}</th></tr></thead><tbody>{payRows.map((p) => <tr key={p.method}><td>{p.name}</td><td>{exactFmt(cur, p.amount)}</td><td>{p.method === "credit" ? tr("Credit") : tr("Not confirmed")}</td></tr>)}</tbody></table><button type="button" onClick={() => setShowPayments(false)}>{tr("Close")}</button></div></GlassPage>}
      {showReconciliation && !staff && !tillCashier() && <AccountChecks key={activeShop(businessState)} business={businessState} currency={cur} onClose={()=>setShowReconciliation(false)} />}
      {showReconciliation && (staff || !!tillCashier()) && <Reconciliation accounts={v.working.accounts} currency={cur} tr={tr} compact={laptopEdgeTabs} shop={account.shopName || ""} onClose={() => setShowReconciliation(false)} />}
      {showCash && <CashClosing compact={laptopEdgeTabs} expected={cashSession(cashState).expected} opening={cashSession(cashState).opening} initialShop={cashShop} shop={account.shopName || ""} shops={staff ? [] : cashState.locations.filter((l) => l.active !== false && (l.type === "shop" || l.type === "store")).map((l) => { const session = cashSession(cashState, activeCounter(cashState, l.id), l.id); return { id: l.id, name: l.name, opening: session.opening, expected: session.expected, closed: tillClosedToday(cashState, undefined, l.id) }; })} closed={tillClosedToday(s)} currency={cur} tr={tr} onClose={() => setShowCash(false)} {...(!staff && !tillCashier() ? {onReport:(id:string)=>{setReportShop(id || undefined);setShowCash(false);setDailyOpen(true)}} : {})} onPickShop={(id) => { if (id !== activeShop(s)) selectShop(id); }} onSave={(counted, note) => cashUp(counted, note)} />}
      {showTransfer && <AccountTransfer accounts={v.working.accounts} shop={account.shopName || ""} currency={cur} tr={tr} onClose={() => setShowTransfer(false)} onSave={(from, to, amount, note) => floatTransfer(from as Method, to as Method, amount, note)} onWithdraw={laptopEdgeTabs ? (from, amount, note) => floatDeposit(from as Method, amount, "WITHDRAWAL", note) : undefined} />}
      {/* Receipt preview for a recent sale */}
      {viewSale && (
        <ReceiptSheet
          sale={viewSale}
          s={s}
          money={money}
          tr={tr}
          shop={account.shopName || "Shop"}
          onClose={() => setViewSale(null)}
        />
      )}
    </div>
  );
}
