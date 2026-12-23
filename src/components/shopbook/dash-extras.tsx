// Dashboard refinements (owner's reference design, 2026-11-26): the announcement ticker and the one Recent Transactions section
// (tabs Recent Transactions · Sales · Purchases · Cash Moves, one row per transaction, and a Share menu). Read-only over real records.
import { currencyMarker, formatMoney, wholeAmount } from "@/lib/money-format";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  ArrowLeft, ArrowRight, CalendarDays, ChevronDown, ChevronUp, Copy, FileSpreadsheet, FileText, Filter, List, Mail,
  Megaphone, MessageCircle, MessageSquare, Search, Share2,
} from "lucide-react";
import { cachedAnnouncements, refreshAnnouncements, visibleAnnouncements, dismissedIds, type Announcement } from "@/lib/announcements";
import { MAIN_LOCATION, methodLabel, payLines, type Audit, type ErpState, type Sale } from "@/lib/erp";
import { smsLink, waLink } from "@/lib/whatsapp";
import { nonCashMethod } from "@/lib/dashboard";
import { openAsPdf } from "@/lib/share-pdf";
import { sharePdfTable } from "@/components/shopbook/print";
import { downloadBlob } from "@/lib/download";
import { xlsxBytes } from "@/lib/product-export";
import { cn } from "@/lib/utils";
import { DashboardFitCell } from "@/components/shopbook/dashboard-fit-cell";
import { GlassPage } from "@/components/shopbook/glass-page";

type Tr = (t: string) => string;

/* ---------------- Announcement ticker ---------------- */
// Only recognizable operational events with a named actor are shown. The caller supplies
// the already business/location-scoped audit copy and checks the existing audit permission.
const ACTIVITY_ACTIONS = new Set(["SALE", "SALES RETURN", "SALE PAYMENT", "DEBT PAYMENT", "PURCHASE", "PURCHASE RETURN", "STOCK IN", "STOCK OUT", "STOCK ADJUSTMENT", "TRANSFER SENT", "TRANSFER RECEIVED", "CASH UP", "EXPENSE"]);
export function staffActivity(audit: readonly Audit[], allowed: boolean) {
  if (!allowed) return [];
  return audit.filter((a) => ACTIVITY_ACTIONS.has(a.action) && !!a.user?.trim() && a.user.trim().toLowerCase() !== "admin")
    .slice().sort((a, b) => b.at - a.at).slice(0, 20);
}
export function AnnouncementTicker({ tr, audit = [], canViewActivity = false }: { tr: Tr; audit?: readonly Audit[]; canViewActivity?: boolean }) {
  const [list, setList] = useState<Announcement[]>([]);
  const [i, setI] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = (l: Announcement[]) => setList(visibleAnnouncements(l, Date.now(), dismissedIds()));
    show(cachedAnnouncements().list);
    void refreshAnnouncements().then((r) => show(r.list)).catch(() => undefined);
  }, []);
  const activity = staffActivity(audit, canViewActivity).map((a) => ({ id: `activity-${a.id}`, message: `${a.user} · ${tr(a.action)} · ${new Date(a.at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}` }));
  const messages = [...list, ...activity];
  const n = messages.length, now = n ? messages[i % n]! : null;
  const step = (d: number) => n && setI((x) => (x + d + n) % n);
  return (
    <section className={cn("dash-ticker", !now && "is-empty")} aria-label={tr("Announcement")}>
      <button type="button" className="dash-announcement-trigger" onClick={() => setOpen(true)}><Megaphone aria-hidden /> {tr("Announcements")}</button>
      {open && <GlassPage label={tr("Announcements")} onClose={() => setOpen(false)} narrow><div className="dash-popup-content"><h2>{tr("Announcements")}</h2>{messages.length ? <ul>{messages.map((m) => <li key={m.id}>{m.message}</li>)}</ul> : <p>{tr("No announcements right now")}</p>}<button type="button" onClick={() => setOpen(false)}>{tr("Close")}</button></div></GlassPage>}
      <span className="dash-ticker-label"><Megaphone aria-hidden /> {tr("Announcements")}</span>
      <i className={cn("dash-ticker-dot", !now && "is-off")} aria-hidden />
      <span className="dash-ticker-window">
        <span key={now?.id ?? "none"} className="dash-ticker-text">
          {now ? now.message : tr("No announcements right now")}
        </span>
      </span>
      <span className="dash-ticker-ctrl">
        <button type="button" onClick={() => step(-1)} disabled={n < 2} aria-label={tr("Previous announcement")}><ArrowLeft /></button>
        <button type="button" onClick={() => step(1)} disabled={n < 2} aria-label={tr("Next announcement")}><ArrowRight /></button>
      </span>
    </section>
  );
}

/* ---------------- Recent Transactions ---------------- */
export type Move = { id: string; ref: string; at: number; kind: string; amount: number; method: string };
export type TxRow = Row;
type Row = { key: string; ref: string; type: "Sale" | "Purchase" | "Cash Move"; details: string; shopName: string; amount: number; method: string; methodKey: string; at: number; sale?: Sale; to: string };
/** Rows per column before Show More (owner, 2026-11-26). */
export const PER_COLUMN = 8;
/** The scrolling laptop table draws this many rows at a time and adds more as it is scrolled near its end (2026-11-30): drawing every
 *  transaction at once made each page layout so slow that a busy sample business froze Chrome. */
const LAPTOP_BATCH = 30;
/** Scrolled within ~4 rows of the end of a scrolling box. */
const nearEnd = (el: HTMLElement) => el.scrollHeight - el.scrollTop - el.clientHeight < 200;
/** Two columns where there is room: laptops and desktops (a fine pointer and a wide window), or any very wide screen. */
/** One column on every screen (owner's picture, 2026-11-28): the same Dashboard on phones, iPads and laptops. */
export const twoColumns = () => false;
const TABS = ["Recent Transactions", "Sales", "Purchases", "Cash Moves"] as const;
type Tab = (typeof TABS)[number];
const MOVE_LABEL: Record<string, string> = {
  SALE: "Sale receipt", DEBT: "Customer payment", REFUND: "Customer refund", PURCHASE: "Purchase payment", "SUPPLIER PAYMENT": "Supplier payment",
  "SUPPLIER REFUND": "Supplier refund", EXPENSE: "Expense", DEPOSIT: "Deposit", WITHDRAWAL: "Withdrawal", "CASH IN": "Cash in", "CASH OUT": "Cash out",
};
export const whenShort = (t: number) => { const d = new Date(t), p = (n: number) => String(n).padStart(2, "0"); return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`; };
// One shared formatter (2026-12-21): toLocaleString with options builds a new one on every call, which was most of the time spent
// drawing the transaction rows. Same text as before.
const WHEN = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });
const when = (t: number) => WHEN.format(new Date(t));

/** Every sale, purchase and cash move as one row each, newest first. Shared by Recent Transactions and the phone Dashboard. */
export function transactionRows(s: ErpState, moves: Move[], tr: Tr, shop: string, nonCashPoints = false): Row[] {
  const points = (m: string) => nonCashPoints && nonCashMethod(s, m);
  // Cash moves keep the method by its name, not its id.
  const namedPoints = (name: string) => nonCashPoints && /\b(loyalty|points?)\b/i.test(name);
  const methodName = (m: string) => (m === "credit" ? tr("Credit") : points(m) ? tr("Loyalty points (non-cash)") : methodLabel(m, s, tr));
  const placeName = (id?: string) => s.locations.find((l) => l.id === (id || MAIN_LOCATION))?.name || shop;
    const sales: Row[] = s.sales.map((x) => {
      const lines = payLines(s, x.pay), main = lines[0]?.[0] ?? "cash";
      const who = s.customers.find((c) => c.id === x.customerId)?.name ?? tr("Walk-in");
      return { key: `s-${x.id}`, ref: x.ref, type: "Sale", details: `${tr("Customer")}: ${who}`, shopName: placeName(x.locationId), amount: x.total, method: lines.map(([m]) => methodName(m)).join(" + ") || methodName(main), methodKey: lines.some(([m]) => points(m)) ? "noncash" : lines.length > 1 ? "mixed" : main, at: x.at, sale: x, to: "/sales" };
    });
    const purchases: Row[] = s.purchases.map((p) => {
      const lines = payLines(s, p.pay), main = lines[0]?.[0] ?? "cash";
      return { key: `p-${p.id}`, ref: p.ref, type: "Purchase", details: s.suppliers.find((x) => x.id === p.supplierId)?.name ?? p.items.map((i) => i.name).join(", "), shopName: placeName(p.locationId), amount: -p.total, method: lines.map(([m]) => methodName(m)).join(" + ") || methodName(main), methodKey: lines.length > 1 ? "mixed" : main, at: p.at, to: "/purchases" };
    });
    // A cash move keeps the method's name ("M-Pesa"), not its code: show it as it is and pick the colour from the name.
    const keyOf = (m: string) => { const k = m.toLowerCase().replace(/[^a-z]/g, ""); return k === "mpesa" ? "mpesa" : k === "cash" ? "cash" : k === "bank" ? "bank" : m; };
    const isCode = (m: string) => ["cash", "mpesa", "bank", "credit"].includes(m) || m.startsWith("acct-");
    const cash: Row[] = moves.map((m) => ({ key: `m-${m.id}`, ref: m.ref, type: "Cash Move", details: tr(MOVE_LABEL[m.kind] ?? m.kind), shopName: placeName((m as { locationId?: string }).locationId), amount: m.amount, method: isCode(m.method) ? methodName(m.method) : namedPoints(m.method) ? tr("Loyalty points (non-cash)") : tr(m.method), methodKey: isCode(m.method) && points(m.method) || namedPoints(m.method) ? "noncash" : keyOf(m.method), at: m.at, to: "/float" }));
    return [...sales, ...purchases, ...cash].sort((a, b) => b.at - a.at);
}

export function RecentTransactions({ s, moves, cur, tr, shop, phone, country, staff, summary, onSale, compact = false, laptopReference = false, nonCashPoints = false }: {
  s: ErpState; moves: Move[]; cur: string; tr: Tr; shop: string; phone?: string | undefined; country?: string | undefined; staff: boolean;
  summary: () => string; onSale: (sale: Sale) => void; compact?: boolean; laptopReference?: boolean;
  /** Laptops (owner, 2026-12-05): loyalty points taken as payment are shown as non-cash. */
  nonCashPoints?: boolean;
}) {
  const [tab, setTab] = useState<Tab>("Recent Transactions");
  const [shareOpen, setShareOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false), [query, setQuery] = useState("");
  const [filterOpen, setFilterOpen] = useState(false), [method, setMethod] = useState(""), [shopFilter, setShopFilter] = useState("");
  // Laptops and desktops: two columns of eight; phones and iPads: one column of eight (owner, 2026-11-26).
  const [cols, setCols] = useState(1);
  const [shortLaptop, setShortLaptop] = useState(false);
  const [glassLaptop, setGlassLaptop] = useState(false);
  const [pages, setPages] = useState(1);
  useEffect(() => {
    const update = () => {
      const laptop = !compact && !!window.matchMedia?.("(min-width: 1100px)").matches;
      setGlassLaptop(laptop);
      setCols(laptop ? 1 : !compact && twoColumns() ? 2 : 1);
      setShortLaptop(!compact && !!window.matchMedia?.("(min-width: 1100px) and (max-height: 650px)").matches);
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [compact]);
  const shareRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shareOpen) return;
    const close = (e: MouseEvent) => { if (!shareRef.current?.contains(e.target as Node)) setShareOpen(false); };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [shareOpen]);

  const all = useMemo<Row[]>(() => transactionRows(s, moves, tr, shop, nonCashPoints), [s, moves, tr, shop, nonCashPoints]);
  const ofTab = tab === "Recent Transactions" ? all : all.filter((r) => r.type === (tab === "Sales" ? "Sale" : tab === "Purchases" ? "Purchase" : "Cash Move"));
  const methods = [...new Set((laptopReference ? all : ofTab).map((r) => r.method))].sort();
  const shops = [...new Set(all.map((r) => r.shopName))].filter(Boolean).sort();
  const q = query.trim().toLowerCase();
  const filtered = ofTab.filter((r) => (!shopFilter || r.shopName === shopFilter) && (!method || r.method === method) && (!q || `${r.ref} ${r.details} ${r.shopName} ${r.method} ${tr(r.type)} ${Math.round(Math.abs(r.amount))} ${when(r.at)}`.toLowerCase().includes(q)));
  // Short laptop windows show the ten newest in full; larger laptops retain eight per column.
  const step = cols * (compact || shortLaptop || glassLaptop ? 5 : PER_COLUMN), shown = Math.min(filtered.length, pages * (laptopReference ? LAPTOP_BATCH : step));
  const rows = filtered.slice(0, shown);
  const half = Math.ceil(rows.length / cols);
  const columns = cols === 2 ? [rows.slice(0, half), rows.slice(half)].filter((c) => c.length) : [rows];

  const money = (n: number) => formatMoney(n, cur);
  const head = [tr("Type"), tr("Reference"), tr("Details"), tr("Shop"), tr("Payment"), tr("Amount"), tr("Date & Time")];
  const table = rows.map((r) => [tr(r.type), r.ref, r.details, r.shopName, r.method, money(r.amount), when(r.at)]);
  const title = `${shop} · ${tr(tab)}`;
  const text = [title, ...rows.map((r) => `${tr(r.type)} · ${r.ref} · ${r.details} · ${r.shopName} · ${r.method} · ${money(r.amount)} · ${when(r.at)}`)].join("\n");
  const run = (f: () => void | Promise<unknown>) => { setShareOpen(false); void Promise.resolve(f()).catch(() => toast.error(tr("That couldn't be shared. Try again."))); };
  const share = [
    { icon: MessageCircle, label: "WhatsApp", cls: "is-wa", go: () => openAsPdf(waLink(text, phone, country)) },
    { icon: MessageSquare, label: tr("Messages (SMS)"), cls: "is-sms", go: () => openAsPdf(smsLink(text, phone), "_self") },
    { icon: Mail, label: tr("Email"), cls: "is-mail", go: () => { window.location.href = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(text)}`; } },
    { icon: Copy, label: tr("Copy Link"), cls: "is-link", go: async () => { await navigator.clipboard.writeText(`${window.location.origin}/dashboard`); toast.success(tr("Link copied")); } },
    { icon: FileText, label: tr("Export (PDF)"), cls: "is-pdf", go: () => sharePdfTable(title, when(Date.now()), head, table) },
    { icon: FileSpreadsheet, label: tr("Export (Excel)"), cls: "is-xls", go: async () => { const XLSX = await import("xlsx"); downloadBlob(new Blob([xlsxBytes(XLSX, head, table)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `dataquill-solutions-transactions-${new Date().toISOString().slice(0, 10)}.xlsx`); } },
    ...(staff ? [] : [{ icon: List, label: tr("Today's summary (WhatsApp)"), cls: "is-wa", go: () => openAsPdf(waLink(summary(), phone, country)) }]),
  ];
  const viewAll = tab === "Sales" ? "/sales" : tab === "Purchases" ? "/purchases" : tab === "Cash Moves" ? "/float" : "/accounting";
  const typeCls = (t: Row["type"]) => (t === "Sale" ? "sale" : t === "Purchase" ? "purchase" : "move");
  const columnHeader = <div className="dash-tx-row is-head" role="row">
    <span role="columnheader" className="dash-tx-type"><span className="dash-type-standard">{tr("Type")}</span><span className="dash-type-reference">{tr("Transaction")}</span></span>
    <span role="columnheader" className="dash-tx-ref">{tr("Reference")}</span>
    <span role="columnheader" className="dash-tx-details">{tr("Details")}</span>
    <span role="columnheader" className="dash-tx-shop">{tr("Shop")}</span>
    <span role="columnheader" className="dash-tx-method">{tr("Payment")}</span>
    <span role="columnheader" className="dash-tx-amount">{tr("Amount")}</span>
    <span role="columnheader" className="dash-tx-when">{tr("Date & Time")}</span>
  </div>;

  return (
    <section className="dash-panel dash-tx" data-columns={cols} data-more-open={(compact || shortLaptop || glassLaptop) && pages > 1 ? "true" : undefined}>
      <header className="dash-tx-head">
        <h2 className="dash-panel-title"><CalendarDays className="dash-panel-icon" aria-hidden />{tr("Recent Transactions")}</h2>
        <div className="dash-tx-tabs" role="tablist" aria-label={tr("Recent Transactions")}>
          {TABS.map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} aria-label={tr(t)} data-filter={t} className={cn("dash-tx-tab", tab === t && "is-on")} onClick={() => { setTab(t); setPages(1); if (!laptopReference) setMethod(""); }}>{t === "Recent Transactions" ? tr("All") : tr(t)}</button>)}
        </div>
        <div className="dash-tx-tools">
          <button type="button" className={cn("dash-tx-icon", searchOpen && "is-on")} aria-label={tr("Search")} aria-pressed={searchOpen} onClick={() => { setSearchOpen(!searchOpen); if (searchOpen) setQuery(""); }}><Search aria-hidden /></button>
          <button type="button" className={cn("dash-tx-icon", (filterOpen || method || shopFilter) && "is-on")} aria-label={tr("Filter")} aria-pressed={filterOpen} onClick={() => setFilterOpen(!filterOpen)}><Filter aria-hidden /><span className="dash-filter-word">{tr("Filters")}</span></button>
          <div className="dash-tx-share" ref={shareRef}>
            <button type="button" className="dash-tx-icon dash-tx-share-btn" aria-label={tr("Share")} aria-haspopup="menu" aria-expanded={shareOpen} onClick={() => setShareOpen(!shareOpen)}><Share2 aria-hidden /></button>
            {shareOpen && <div className="dash-tx-menu" role="menu">
              {share.map((x) => <button key={x.label} type="button" role="menuitem" className={x.cls} onClick={() => run(x.go)}>{x.label === "WhatsApp" ? <><MessageCircle className="dash-wa-generic" aria-hidden /><svg className="dash-wa-brand" aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M20.5 11.7a8.5 8.5 0 0 1-12.7 7.4L3 20.5l1.4-4.7A8.5 8.5 0 1 1 20.5 11.7Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/><path d="M8.2 7.2c.3-.3.8-.3 1-.2l1.2 2.1c.1.3 0 .5-.4 1-.2.2-.2.4 0 .7.7 1.2 1.7 2.2 3 2.9.3.2.5.1.7-.1l.9-1c.2-.2.5-.2.8-.1l2 1c.3.2.3.6.2.9-.2.8-1.1 1.7-2 1.8-1.1.1-2.8-.4-4.7-1.9-1.9-1.5-3.2-3.4-3.4-4.8-.2-.9.2-1.8.7-2.3Z" fill="currentColor"/></svg></> : <x.icon aria-hidden />} {x.label}</button>)}
            </div>}
          </div>
          <span className="dash-tx-divider" aria-hidden />
          <Link to={viewAll} className="dash-view-all">{tr("View All")} <ArrowRight aria-hidden /></Link>
        </div>
      </header>
      {(searchOpen || filterOpen) && <div className="dash-tx-find">
        {searchOpen && <input autoFocus type="search" value={query} onChange={(e) => { setQuery(e.target.value); setPages(1); }} placeholder={tr("Search")} aria-label={tr("Search")} />}
        {filterOpen && (laptopReference ? <>
          <label className="dash-tx-filter-field"><span>{tr("Transaction type")}</span><select value={tab} onChange={(e) => { setTab(e.target.value as Tab); setPages(1); }} aria-label={tr("Transaction type")}>
            {TABS.map((t) => <option key={t} value={t}>{tr(t === "Recent Transactions" ? "All types" : t)}</option>)}
          </select></label>
          <label className="dash-tx-filter-field"><span>{tr("Shop")}</span><select value={shopFilter} onChange={(e) => { setShopFilter(e.target.value); setPages(1); }} aria-label={tr("Shop")}>
            <option value="">{tr("All shops")}</option>
            {shops.map((name) => <option key={name} value={name}>{name}</option>)}
          </select></label>
          <label className="dash-tx-filter-field"><span>{tr("Payment method")}</span><select value={method} onChange={(e) => { setMethod(e.target.value); setPages(1); }} aria-label={tr("Payment method")}>
            <option value="">{tr("All payment methods")}</option>
            {methods.map((m) => <option key={m} value={m}>{m}</option>)}
          </select></label>
          {(shopFilter || method || tab !== "Recent Transactions") && <button type="button" className="dash-tx-filter-clear" onClick={() => { setShopFilter(""); setMethod(""); setTab("Recent Transactions"); setPages(1); }}>{tr("Clear")}</button>}
        </> : <>
          <select value={shopFilter} onChange={(e) => { setShopFilter(e.target.value); setPages(1); }} aria-label={tr("Shop")}>
            <option value="">{tr("All shops")}</option>
            {shops.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          <select value={method} onChange={(e) => { setMethod(e.target.value); setPages(1); }} aria-label={tr("Payment")}>
            <option value="">{tr("All payment methods")}</option>
            {methods.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          {(shopFilter || method) && <button type="button" onClick={() => { setShopFilter(""); setMethod(""); setPages(1); }}>{tr("Clear")}</button>}
        </>)}
      </div>}
      <div className="dash-tx-table" role="table" aria-label={tr(tab)} tabIndex={laptopReference ? 0 : undefined} onScroll={laptopReference ? (e) => { if (shown < filtered.length && nearEnd(e.currentTarget)) setPages((n) => n + 1); } : undefined}>
        {laptopReference && columnHeader}
        {columns.map((column, i) => <div className="dash-tx-column" role="rowgroup" tabIndex={laptopReference ? 0 : undefined} aria-label={laptopReference ? tr("Transaction rows") : undefined} key={i} onScroll={laptopReference ? (e) => { if (shown < filtered.length && nearEnd(e.currentTarget)) setPages((n) => n + 1); } : undefined}>
          {!laptopReference && columnHeader}
          {column.map((r) => {
            const description = `${tr(r.type)} · ${r.ref} · ${r.details} · ${r.shopName} · ${r.method} · ${money(r.amount)} · ${when(r.at)}`;
            const body = <>
              <span role="cell" className="dash-tx-type"><b className={cn("dash-tx-badge", `is-${typeCls(r.type)}`)}>{tr(r.type)}</b></span>
              <span role="cell" className="dash-tx-ref">{r.ref}</span>
              <DashboardFitCell className="dash-tx-details" text={r.details} />
              <DashboardFitCell className="dash-tx-shop" text={r.shopName} />
              <DashboardFitCell className={cn("dash-tx-method", `is-${r.methodKey}`)} text={r.method} />
              <span role="cell" className={cn("dash-tx-amount", r.amount < 0 ? "is-out" : "is-in")}><span className={cn("dash-money", currencyMarker(cur).before ? "is-prefix" : "is-suffix")} data-currency={currencyMarker(cur).text} aria-label={money(r.amount)}>{currencyMarker(cur).before && <small className="money-marker is-before">{currencyMarker(cur).text}</small>}<span className="dash-money-full">{r.amount < 0 && <span className="dash-tx-minus">-</span>}{wholeAmount(Math.abs(r.amount))}</span>{!currencyMarker(cur).before && <small className="money-marker is-after">{currencyMarker(cur).text}</small>}</span></span>
              <span role="cell" className="dash-tx-when"><span className="dash-when-full">{when(r.at)}</span><span className="dash-when-short">{whenShort(r.at)}</span></span>
            </>;
            return r.sale
              ? <button key={r.key} type="button" role="row" className="dash-tx-row" title={description} aria-label={description} onClick={() => onSale(r.sale!)}>{body}</button>
              : <Link key={r.key} to={r.to} role="row" className="dash-tx-row" title={description} aria-label={description}>{body}</Link>;
          })}
        </div>)}
        {!rows.length && <p className="dash-tx-empty">{q || method || shopFilter ? tr("No matching transactions") : <>{tr("No transactions yet")} · <Link to="/pos">{tr("Record a sale")} <ArrowRight /></Link></>}</p>}
      </div>
      {!laptopReference && (filtered.length > shown || pages > 1) && <div className="dash-tx-foot">
        {filtered.length > shown && <button type="button" className="dash-more" onClick={() => setPages((n) => n + 1)}>{tr("Show More")} <ChevronDown aria-hidden /></button>}
        {pages > 1 && <button type="button" className="dash-more" onClick={() => setPages(1)}>{tr("Show Less")} <ChevronUp aria-hidden /></button>}
      </div>}
    </section>
  );
}
