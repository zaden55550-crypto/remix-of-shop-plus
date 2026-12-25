import { firstCard } from "@/lib/daily-brief";
import { AppIdentity, identityStyle } from "./app-identity";
import { APPS } from "@/lib/shopbook";
// The phone Dashboard (owner's picture, 2026-12-22): a phone held upright shows its own arrangement instead of the shrunk laptop
// page: header · six KPI cards three by two · Working Balance | Gross Sales by Payment Method · Shop Locations | Alerts & Approvals
// · Recent Transactions. iPads, laptops and phones held sideways keep the laptop Dashboard. Everything here is read from the same
// figures the laptop Dashboard uses (dashboardView, businessAlerts, transactionRows); nothing is recorded from this screen.
// It is drawn inside the 1280px laptop frame (canvas-frame.ts), so it sets its own zoom to come out at the phone's real size.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft, ArrowRight, Bell, Box, CalendarDays, LayoutGrid, MapPin, Moon, PieChart, Receipt, RefreshCw, ShoppingCart, Store,
  Sun, Trophy, TrendingUp, Wallet, Clock, Landmark, Smartphone, Banknote, WalletCards, Wifi, WifiOff, type LucideIcon,
} from "lucide-react";
import { useTheme } from "@/components/shopbook/ui";
import { connectionLabel, useConnectivity } from "@/lib/connectivity";
import { useSyncStatus } from "@/lib/shop-sync";
import { wholeAmount } from "@/lib/money-format";
import type { ErpState, Sale } from "@/lib/erp";
import { transactionRows, whenShort, type Move, type TxRow } from "@/components/shopbook/dash-extras";
import type { HeaderPeriod } from "@/lib/period";
import { cn } from "@/lib/utils";
import { store, trialDaysLeft } from "@/lib/shopbook";
import { leaveSampleShop } from "@/lib/sample-shop";
import { cachedAnnouncements, dismissedIds, refreshAnnouncements, visibleAnnouncements, type Announcement } from "@/lib/announcements";

type Tr = (t: string) => string;
type Go = { to: string; search: Record<string, unknown> };
type PayRow = { method: string; name: string; amount: number; pct: number; color: string; points?: boolean };
type Alert = { id: string; title: string; action?: string; go?: Go };

const CANVAS_WIDTH = 1280;
const PERIODS = ["Today", "This Week", "This Month", "This Year"] as const;

/** A phone (smallest screen side under 600px) held upright, drawing inside the laptop frame. */
export function usePhoneDashboard() {
  const check = () => {
    if (typeof window === "undefined" || !document.documentElement.classList.contains("in-canvas")) return false;
    const a = window.screen.width, b = window.screen.height;
    return !!a && !!b && Math.min(a, b) < 600 && !!window.matchMedia?.("(orientation: portrait)").matches;
  };
  const [on, setOn] = useState(false);
  // Decided before the first paint, so a reload never shows the laptop picture first.
  useLayoutEffect(() => {
    const update = () => setOn(check());
    update();
    // The page marks itself as inside the frame a moment after it starts: look again when it does.
    const marks = new MutationObserver(update);
    marks.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("resize", update);
    return () => { marks.disconnect(); window.removeEventListener("resize", update); };
  }, []);
  return on;
}

/** The phone's own size: the frame is 1280px wide and shrunk to the phone's width, so zooming by the same amount gives real pixels.
 *  Any zoom already on the page above this screen (the interface size) is divided out. */
function usePhoneBox(ref: { current: HTMLDivElement | null }) {
  const read = () => {
    let w = 390;
    try { w = window.parent !== window ? window.parent.innerWidth : window.innerWidth; } catch { /* another origin: keep the default */ }
    let above = 1;
    for (let e = ref.current?.parentElement ?? null; e; e = e.parentElement) {
      const z = parseFloat(getComputedStyle(e).zoom || "1");
      if (Number.isFinite(z) && z > 0) above *= z;
    }
    const zoom = CANVAS_WIDTH / Math.max(280, w) / above;
    return { zoom, width: window.innerWidth / above / zoom, height: window.innerHeight / above / zoom };
  };
  const [box, setBox] = useState({ zoom: CANVAS_WIDTH / 390, width: 390, height: 844 });
  useLayoutEffect(() => {
    const update = () => setBox(read());
    update();
    window.addEventListener("resize", update);
    window.addEventListener("shopbook-prefs", update);
    return () => { window.removeEventListener("resize", update); window.removeEventListener("shopbook-prefs", update); };
  }, []);
  return box;
}

function Amount({ value, cur, className }: { value: number; cur: string; className?: string }) {
  return <span className={cn("pd-money", value < 0 && "is-neg", className)}><small>{cur}</small> {wholeAmount(value)}</span>;
}

function Card({ title, icon: Icon, tone, go, children, className }: { title: string; icon: LucideIcon; tone: string; go?: Go; children: ReactNode; className?: string }) {
  return <section className={cn("pd-card", className)} style={{ "--pd-tone": tone } as CSSProperties}>
    <header className="pd-card-head">
      <Icon className="pd-card-icon" aria-hidden />
      <h2>{title}</h2>
      {go && <Link to={go.to} search={go.search} className="pd-view-all">View All <ArrowRight aria-hidden /></Link>}
    </header>
    {children}
  </section>;
}

/** Online: green Wi-Fi · Connecting: grey turning arrows · Offline: red crossed-out Wi-Fi (same as every other app). */
function ConnIcon({ tr }: { tr: Tr }) {
  const conn = connectionLabel(useConnectivity(), useSyncStatus().phase === "syncing");
  const tone = conn === "online" ? "online" : conn === "offline" ? "offline" : "connecting";
  const label = tr(tone === "online" ? "Online" : tone === "offline" ? "Offline" : "Connecting");
  return <span className={cn("pd-conn", `is-${tone}`)} role="status" aria-label={label} title={label}>
    {tone === "online" ? <Wifi aria-hidden /> : tone === "offline" ? <WifiOff aria-hidden /> : <RefreshCw aria-hidden className="pd-spin" />}
  </span>;
}

/** ERP trial on the left edge and Sample on the right edge, like the laptop (owner, 2026-12-23); the one tapped opens its details
 *  on one row between them. */
function EdgeTabs({ tr }: { tr: Tr }) {
  const [open, setOpen] = useState<"" | "trial" | "sample">("");
  const [account, setAccount] = useState<ReturnType<typeof store.get>>(null);
  useEffect(() => { setAccount(store.signedIn() ? store.get() : null); }, []);
  if (!account) return null;
  const days = trialDaysLeft(account);
  const trial = account.plan === "trial" && !account.staff && days > 0;
  if (!trial && !account.demo) return null;
  const leave = (to: "/" | "/signup") => { leaveSampleShop(); window.location.replace(to); };
  const flip = (x: "trial" | "sample") => setOpen(open === x ? "" : x);
  return <div className="pd-edge">
    {trial && <button type="button" className="pd-edge-tab is-trial" aria-expanded={open === "trial"} aria-controls="pd-edge-row" onClick={() => flip("trial")}>{tr("ERP trial")} <span aria-hidden>{open === "trial" ? "‹" : "›"}</span></button>}
    {open === "trial" && <div id="pd-edge-row" className="pd-edge-row" role="region" aria-label={tr("ERP Trial")}>
      <span>{tr(days === 1 ? "{x} day left" : "{x} days left").replace("{x}", String(days))}</span><Link to="/plans">{tr("Explore Plans")} →</Link>
    </div>}
    {open === "sample" && <div id="pd-edge-row" className="pd-edge-row" role="region" aria-label={tr("Sample shop")}>
      <span>{tr("Sample business")}</span>
      <button type="button" onClick={() => leave("/signup")}>{tr("Create my business")}</button>
      <button type="button" className="is-exit" onClick={() => leave("/")}>{tr("Exit")}</button>
    </div>}
    {account.demo && <button type="button" className="pd-edge-tab is-sample" aria-expanded={open === "sample"} aria-controls="pd-edge-row" onClick={() => flip("sample")}><span aria-hidden>{open === "sample" ? "›" : "‹"}</span> {tr("Sample")}</button>}
  </div>;
}

const ACCOUNT_ICON: Record<string, LucideIcon> = { cash: Banknote, mpesa: Smartphone, bank: Landmark };

export function PhoneDashboard(p: {
  s: ErpState; business: ErpState; moves: Move[]; cur: string; tr: Tr; shopName: string; period: HeaderPeriod; periodName: string;
  kpis: { sales: number; purchases: number; expenses: number; profit: number; returned: number; lowStock: number; stockValue: number };
  working: { total: number; accounts: { method: string; name: string; amount: number }[] };
  payRows: PayRow[]; payTotal: number; approvals: { inventory?: {menu:string;sub:string;filter:string}; id: string; at: number; text: string; user?: string }[]; duePayments: number; alerts: Alert[];
  go: Record<"sales" | "purchases" | "expenses" | "profit" | "returns" | "lowStock" | "stockValue" | "float" | "payMethods" | "payables" | "locations" | "transactions", Go>;
  privateView?: boolean;
  firstIndex?: number;
  insights?: import('react').ReactNode;
  onSale: (sale: Sale) => void; onApprovals: () => void;
}) {
  const { tr, cur } = p;
  const root = useRef<HTMLDivElement>(null);
  const box = usePhoneBox(root);
  const { dark, toggle } = useTheme();
  const [periodOpen, setPeriodOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [attention, setAttention] = useState<"news" | "alerts" | "approvals">("alerts");
  const [news, setNews] = useState<Announcement[]>([]);
  useEffect(() => { let live = true; const show = (items: Announcement[]) => { if (live) setNews(visibleAnnouncements(items, Date.now(), dismissedIds())); }; show(cachedAnnouncements().list); void refreshAnnouncements().then((r) => show(r.list)).catch(() => undefined); return () => { live = false; }; }, []);
  const rows = useMemo<TxRow[]>(() => transactionRows(p.s, p.moves, tr, p.shopName, true).slice(0, 30), [p.s, p.moves, tr, p.shopName]);
  const places = p.business.locations.filter((l) => l.active !== false);
  const placeRows = places.length ? places.map((l) => ({ id: l.id, name: l.name })) : [{ id: "main", name: p.shopName }];
  const pie = p.payRows.filter((x) => x.amount > 0 && !x.points);
  let turn = 0;
  const conic = pie.length
    ? `conic-gradient(${pie.map((x) => { const from = turn; turn += (x.amount / pie.reduce((t, y) => t + y.amount, 0)) * 360; return `${x.color} ${from}deg ${turn}deg`; }).join(", ")})`
    : "conic-gradient(#334155 0deg 360deg)";
  const initials = p.shopName.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "DQ";

  const kpis: { label: string; icon: LucideIcon; tone: string; go: Go; value: ReactNode }[] = [
    { label: tr("Net Sales"), icon: TrendingUp, tone: "#22c55e", go: p.go.sales, value: <Amount value={p.kpis.sales} cur={cur} /> },
    { label: tr("Purchases"), icon: ShoppingCart, tone: "#3b82f6", go: p.go.purchases, value: <Amount value={p.kpis.purchases} cur={cur} /> },
    { label: tr("Expenses"), icon: Wallet, tone: "#f43f5e", go: p.go.expenses, value: <Amount value={p.kpis.expenses} cur={cur} /> },
    { label: tr("Profit"), icon: Trophy, tone: "#22c55e", go: p.go.profit, value: <Amount value={p.kpis.profit} cur={cur} /> },
    { label: tr("Returns"), icon: RefreshCw, tone: "#8b5cf6", go: p.go.returns, value: <Amount value={p.kpis.returned} cur={cur} /> },
    { label: tr("Stock Value"), icon: Box, tone: "#f59e0b", go: p.go.stockValue, value: <Amount value={p.kpis.stockValue} cur={cur} /> },
  ];

  const ordered = firstCard(kpis, p.firstIndex === 4 ? 5 : p.firstIndex ?? 0);
  return <div ref={root} className={cn("pdash", !dark && "is-light")} style={{ zoom: box.zoom, width: box.width, height: box.height } as CSSProperties}>
    {/* Header */}
    <header className="pd-head has-app-identity" style={identityStyle("dashboard")}>
      <Link to="/apps" aria-label={tr("Apps")} className="pd-apps"><ArrowLeft aria-hidden /><LayoutGrid aria-hidden /><span>{tr("Apps")}</span></Link>
      <AppIdentity app={APPS.find(a=>a.id==="dashboard")!} dark={dark} label={tr("Dashboard")} />
      <ConnIcon tr={tr} />
      <div className="pd-title"><b>{p.shopName.toUpperCase()}</b><span>{p.periodName}</span></div>
      <div className="pd-head-btns">
        {p.insights}
        <button type="button" className="pd-icon-btn is-blue" aria-label={tr("Period")} aria-expanded={periodOpen} onClick={() => { setPeriodOpen(!periodOpen); setBellOpen(false); }}><CalendarDays /></button>
        <button type="button" className="pd-icon-btn" aria-label={tr("Notifications")} aria-expanded={bellOpen} onClick={() => { setBellOpen(!bellOpen); setPeriodOpen(false); }}>
          <Bell />{p.alerts.length > 0 && <i className="pd-badge">{p.alerts.length}</i>}
        </button>
        <button type="button" className="pd-icon-btn is-amber" aria-label={tr("Toggle Theme")} onClick={toggle}>{dark ? <Sun /> : <Moon />}</button>
        <Link to="/settings" className="pd-avatar" aria-label={tr("Settings")}>{initials}</Link>
      </div>
      {periodOpen && <div className="pd-menu" role="menu">
        {PERIODS.map((x) => <button key={x} type="button" role="menuitemradio" aria-checked={p.period.period === x} className={cn(p.period.period === x && "is-on")} onClick={() => { p.period.setPeriod(x); setPeriodOpen(false); }}>{tr(x)}</button>)}
      </div>}
      {bellOpen && <div className="pd-menu is-alerts" role="menu">
        {p.alerts.length ? p.alerts.map((a) => a.go
          ? <Link key={a.id} to={a.go.to} search={a.go.search} role="menuitem" onClick={() => setBellOpen(false)}><span>{a.title}</span>{a.action && <b>{a.action} →</b>}</Link>
          : <span key={a.id} role="menuitem"><span>{a.title}</span></span>) : <span className="pd-empty">{tr("Nothing needs attention")}</span>}
      </div>}
    </header>

    {/* Six KPI cards, three by two */}
    <div inert={p.privateView} className="pd-kpis-wrap">
    {[ordered.slice(0, 3), ordered.slice(3)].map((row, i) => <div key={i} className="pd-kpis-group"><div className="pd-kpis">
      {row.map((k) => <Link key={k.label} to={k.go.to} search={k.go.search} className="pd-kpi" style={{ "--pd-tone": k.tone } as CSSProperties}>
        <span className="pd-kpi-icon"><k.icon aria-hidden /></span>
        <span className="pd-kpi-text"><span className="pd-kpi-label">{k.label}</span>{k.value}</span>
      </Link>)}
    </div></div>)}
    <EdgeTabs tr={tr} />
    </div>

    {/* Working Balance | Gross Sales by Payment Method */}
    <div inert={p.privateView} className="pd-row is-money">
      <Card title={tr("Money you have")} icon={Wallet} tone="#22c55e" go={p.go.float} className="pd-balance">
        <Amount value={p.working.total} cur={cur} className="pd-big" />
        <ul className="pd-list" tabIndex={0} aria-label={tr("Payment Balances")}>
          {p.working.accounts.map((a) => { const Icon = ACCOUNT_ICON[a.method] ?? (/bank/i.test(a.name) ? Landmark : WalletCards); return <li key={a.method}><Icon aria-hidden /><span className="pd-name">{a.name}</span><Amount value={a.amount} cur={cur} /></li>; })}
        </ul>
      </Card>
      <Card title={tr("Gross Sales by Payment Method")} icon={PieChart} tone="#38bdf8" go={p.go.payMethods} className="pd-pay">
        <div className="pd-pay-top">
          <div className="pd-donut" style={{ background: conic }} role="img" aria-label={`${tr("Net Sales")} ${cur} ${wholeAmount(p.kpis.sales)}`}>
            <span><small>{cur}</small><b>{wholeAmount(p.kpis.sales)}</b></span>
          </div>
          <ul className="pd-legend" tabIndex={0} aria-label={tr("Payment methods")}>
            {p.payRows.map((x) => <li key={x.method}><i style={{ background: x.color }} /><span className="pd-name">{x.name}</span><b>{x.pct.toFixed(1)}%</b></li>)}
          </ul>
        </div>
        <ul className="pd-list is-pay" tabIndex={0} aria-label={tr("Payment methods")}>
          {p.payRows.map((x) => <li key={x.method}><i className="pd-dot" style={{ background: x.color }} /><span className="pd-name">{x.name}</span><Amount value={x.amount} cur={cur} /><b className="pd-pct">{x.pct.toFixed(1)}%</b></li>)}
          {!p.payRows.length && <li className="pd-empty">{tr("No sales for this period")}</li>}
        </ul>
      </Card>
    </div>

    {/* Shop Locations | Alerts & Approvals */}
    <div className="pd-row is-places">
      <Card title={tr("Shop Locations")} icon={Store} tone="#22c55e" go={p.go.locations} className="pd-places">
        <ol className="pd-list is-places" tabIndex={0} aria-label={tr("Shop Locations")}>
          {placeRows.map((l, i) => <li key={l.id}><MapPin aria-hidden /><span className="pd-num">{i + 1}.</span><span className="pd-name">{l.name}</span></li>)}
        </ol>
      </Card>
      <Card title={tr("Alerts & Approvals")} icon={Bell} tone="#f43f5e" className="pd-alerts">
        <div className="pd-alert-tiles" role="tablist" aria-label={tr("Alerts & Approvals")}>
          {([["news", "Announcements", news.length, "is-amber"], ["alerts", "Actionable Alerts", p.alerts.length, "is-red"], ["approvals", "Approvals", p.approvals.length, "is-blue"]] as const).map(([key, label, n, tone]) =>
            <button key={key} type="button" role="tab" aria-selected={attention === key} className={cn("pd-tile", tone, attention === key && "is-on")} onClick={() => setAttention(key)}><span>{tr(label)}</span><b>{n}</b></button>)}
        </div>
        <div className="pd-news-list" tabIndex={0} role="tabpanel" aria-label={tr(attention === "news" ? "Announcements" : attention === "alerts" ? "Actionable Alerts" : "Approvals")}>
          {attention === "news" && (news.length ? news.map((a) => <div key={a.id} className="pd-news-item"><span className="pd-news-text">{a.message}</span></div>) : <p className="pd-empty">{tr("No announcements right now")}</p>)}
          {attention === "alerts" && (p.alerts.length ? p.alerts.map((a) => a.go
            ? <Link key={a.id} to={a.go.to} search={a.go.search} className="pd-news-item" title={a.title}><span className="pd-news-text">{a.title}</span>{a.action && <b>{a.action} →</b>}</Link>
            : <div key={a.id} className="pd-news-item"><span className="pd-news-text">{a.title}</span></div>) : <p className="pd-empty">{tr("No urgent alerts right now")}</p>)}
          {attention === "approvals" && (p.approvals.length ? p.approvals.map((a) => <Link key={a.id} to={a.inventory ? "/inventory" : "/sales"} search={a.inventory ?? { menu: "Alerts" }} className="pd-news-item" title={a.text}><span className="pd-news-text">{a.text}</span><b>{tr("Review")} →</b></Link>) : <p className="pd-empty">{tr("Nothing to review")}</p>)}
        </div>
      </Card>
    </div>

    {/* Recent Transactions */}
    <Card title={tr("Recent Transactions")} icon={Clock} tone="#22c55e" go={p.go.transactions} className="pd-tx">
      <div className="pd-table is-tx" tabIndex={0} role="table" aria-label={tr("Recent Transactions")}>
        <div role="row" className="is-head"><span>{tr("Date & Time")}</span><span>{tr("Shop")}</span><span>{tr("Type")}</span><span>{tr("Details")}</span><span>{tr("Amount")}</span></div>
        {rows.map((r) => {
          const cells = <><span>{whenShort(r.at)}</span><span className="pd-name">{r.shopName}</span><span><i className={cn("pd-type", `is-${r.type === "Sale" ? "sale" : r.type === "Purchase" ? "purchase" : "move"}`)}>{tr(r.type)}</i></span><span className="pd-name">{r.details}</span><Amount value={r.amount} cur={cur} className={r.amount < 0 ? "is-out" : "is-in"} /></>;
          return r.sale
            ? <button key={r.key} type="button" role="row" onClick={() => p.onSale(r.sale!)}>{cells}</button>
            : <Link key={r.key} to={r.to} role="row">{cells}</Link>;
        })}
        {!rows.length && <p className="pd-empty"><Receipt aria-hidden /> {tr("No transactions yet")}</p>}
      </div>
    </Card>
  </div>;
}
