// Ways to win a new owner over (owner, 2026-11-23): Try a sample shop (Log In), the sample-shop bar while inside it, English /
// Kiswahili on the first screen, a 30-second sale tour (Plans) and real customer words (shown only once some exist).
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { PLAN_CHANGED_EVENT } from "@/lib/plan-change";

import { CheckCircle2, Printer, ShoppingCart, Smartphone, Store, LogOut } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/hooks/use-language";
import { inSampleShop, leaveSampleShop, sampleBlocked, startSampleShop } from "@/lib/sample-shop";
import { store, trialDaysLeft } from "@/lib/shopbook";
import { TESTIMONIALS } from "@/lib/testimonials";
import { cn } from "@/lib/utils";

/** Opens a sample business and goes to its Dashboard. A full reload so nothing of the device's own business (such as its online
 *  sign-in) stays in memory during the sample. */
export function openSample(tr: (s: string) => string) {
  try { startSampleShop("group"); window.location.assign(["#retail-tour","#dashboard-test"].includes(window.location.hash) ? "/dashboard"+window.location.hash : "/dashboard"); }
  catch (e) { toast.error(tr(e instanceof Error ? e.message : "The sample shop can't open here")); }
}

/** Log In: open a sample business without signing up. */
export function SampleShopButton() {
  const { tr } = useLanguage();
  return <button type="button" className="sample-shop-btn" onClick={() => openSample(tr)} title={tr(sampleBlocked() ?? "A full sample shop with products and sales. Nothing you do there is real.")}>
    <Store aria-hidden /> <span><b>Baraka Group</b><small>{tr("No sign-up · tap around every app")}</small></span>
  </button>;
}

/** The Dashboard?s edge controls on the launcher and ERP modules. */
export function AppAccountTabs({ erp = false, launcher = false }: { erp?: boolean; launcher?: boolean } = {}) {
  const id = useId();
  const trialId = `${id}-trial`;
  const sampleId = `${id}-sample`;
  const { tr } = useLanguage();
  const [account, setAccount] = useState<ReturnType<typeof store.get>>(null);
  const [trialOpen, setTrialOpen] = useState(false);
  const [sampleOpen, setSampleOpen] = useState(false);
  useEffect(() => {
    const read = () => setAccount(store.signedIn() ? store.get() : null);
    read();
    const events = ["shopbook-session", "storage", PLAN_CHANGED_EVENT];
    events.forEach((event) => window.addEventListener(event, read));
    return () => events.forEach((event) => window.removeEventListener(event, read));
  }, []);
  useEffect(() => {
    if (!trialOpen && !sampleOpen) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") { setTrialOpen(false); setSampleOpen(false); } };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [trialOpen, sampleOpen]);
  if (!account) return null;
  const days = trialDaysLeft(account);
  const trial = account.plan === "trial" && !account.staff && days > 0;
  if (!trial && !account.demo) return null;
  const leave = (to: "/" | "/signup") => { leaveSampleShop(); window.location.replace(to); };
  return <div className={cn("app-account-tabs", erp && "erp-account-tabs", launcher && "apps-account-tabs")} data-sample={account.demo ? "" : undefined}>
    {trial && <button type="button" className="account-edge-handle app-account-tab is-trial" aria-expanded={trialOpen} aria-controls={trialId} onClick={() => setTrialOpen((open) => !open)}>
      {tr("ERP trial")} <span className="app-account-arrow" aria-hidden>{trialOpen ? "‹" : "›"}</span>
    </button>}
    {account.demo && <button type="button" className="account-edge-handle app-account-tab is-sample" aria-expanded={sampleOpen} aria-controls={sampleId} onClick={() => setSampleOpen((open) => !open)}>
      {launcher && tr("Sample")} <span className="app-account-arrow" aria-hidden>{sampleOpen ? "›" : "‹"}</span> {!launcher && tr("Sample")}
    </button>}
    {trial && trialOpen && <div className="account-edge-reveal app-account-details is-trial" id={trialId} role="region" aria-label={tr("ERP Trial")}>
      <span>{tr(days === 1 ? "{x} day left" : "{x} days left", days)}</span><Link to="/plans">{tr("Explore Plans")} →</Link>
    </div>}
    {account.demo && sampleOpen && <div className="account-edge-reveal app-account-details is-sample" id={sampleId} role="region" aria-label={tr("Sample shop")}>
      <span>{tr("This is a sample business")}</span><Link to="/" onClick={(event) => { event.preventDefault(); leave("/"); }}>{tr("Exit")}</Link>
      <Link to="/signup" onClick={(event) => { event.preventDefault(); leave("/signup"); }}>{tr("Create my business")}</Link>
    </div>}
  </div>;
}

/** The laptop header reserves a line for the sample label and its actions. */
export function SampleHeaderBadge({ previousOnly = false }: { previousOnly?: boolean } = {}) {
  const { tr } = useLanguage();
  const [sample, setSample] = useState(false);
  useEffect(() => {
    const read = () => setSample(store.signedIn() && inSampleShop() &&
      (!previousOnly || document.documentElement.classList.contains("previous-device-layout")));
    read();
    window.addEventListener("shopbook-session", read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener("shopbook-session", read);
      window.removeEventListener("storage", read);
    };
  }, [previousOnly]);
  if (!sample) return null;
  const leave = (path: "/" | "/signup") => { leaveSampleShop(); window.location.replace(path); };
  return <details className="sample-header-badge">
    <summary>{tr("Sample")}</summary>
    <div className="sample-header-details">
      <span>{tr("This is a sample business")} · {tr("Nothing here is real")}</span>
      <button type="button" onClick={() => leave("/signup")}>{tr("Create my business")}</button>
      <button type="button" onClick={() => leave("/")}>{tr("Exit")}</button>
    </div>
  </details>;
}

/** Shown on every page while inside the sample shop. */
const unpush = () => document.querySelectorAll<HTMLElement>(".is-after-sample").forEach((e) => { e.style.removeProperty("padding-left"); e.classList.remove("is-after-sample"); });

export function SampleShopBar() {
  const { tr } = useLanguage();
  const [on, setOn] = useState(false);
  useEffect(() => {
    const f = () => setOn(inSampleShop() && store.signedIn());
    f(); window.addEventListener("shopbook-session", f); window.addEventListener("storage", f);
    return () => { window.removeEventListener("shopbook-session", f); window.removeEventListener("storage", f); };
  }, []);
  // Floating like ShopBot (owner, 2026-11-26): the whole bar is carried by finger or mouse (its buttons still work). Its home is the middle
  // of the free-trial strip where a page has one (the shop name in the header is never covered), otherwise the top bar just after the
  // status, with the shop name pushed after it; it goes home when another page opens.
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  // Pushed mostly off the screen it tucks away behind the edge; a small arrow there brings it back (owner, 2026-11-26).
  // Folded by default (owner, 2026-11-27): a small arrow at the right edge; tapping it opens the bar.
  const folded = { side: "right" as const, at: 96 };
  const [tucked, setTucked] = useState<null | { side: "left" | "right" | "top" | "bottom"; at: number }>(folded);
  const [home, setHome] = useState<{ x: number; y: number } | null>(null);
  const [onStrip, setOnStrip] = useState(false);
  const drag = useRef<{ dx: number; dy: number; moved: boolean } | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!on) return;
    const place = () => {
      const bar = barRef.current;
      // After the last thing on the left (the Online status), even when the left side takes a whole line on phones.
      const anchor = document.querySelector(".dash-header-left > :last-child, .apps-header-side");
      setOnStrip(false);
      unpush();
      if (!bar || !anchor || !bar.getClientRects().length) { setHome(null); return; }
      const b = bar.getBoundingClientRect();
      // On the glass laptop dashboard the bar unfolds from the right, below the header controls.
      // Dragging still supplies an explicit position; other pages and touch layouts retain their existing home.
      const laptopDashboard = document.querySelector(".dashboard-screen:not(.is-compact-dashboard) .dash-header") && (document.documentElement.classList.contains("scaled-laptop-layout") || !!window.matchMedia?.("(min-width: 1100px) and (pointer: fine) and (hover: hover)").matches);
      if (laptopDashboard) {
        const header = document.querySelector(".dashboard-screen .dash-header")!.getBoundingClientRect();
        // The app may be CSS-zoomed: fixed-position style coordinates use its local pixels.
        const scale = b.width / (bar.offsetWidth || b.width) || 1;
        setHome({ x: Math.max(4, (window.innerWidth - b.width - 4) / scale), y: (header.bottom + 4) / scale });
        return;
      }
      // The laptop Apps launcher keeps Sample tucked at the right below the profile.
      const laptopApps = document.querySelector(".apps-glass .apps-header") && (document.documentElement.classList.contains("scaled-laptop-layout") || !!window.matchMedia?.("(min-width: 1100px) and (pointer: fine) and (hover: hover)").matches);
      if (laptopApps) {
        const header = document.querySelector(".apps-glass .apps-header")!.getBoundingClientRect();
        const scale = b.width / (bar.offsetWidth || b.width) || 1;
        setHome({ x: Math.max(4, (window.innerWidth - b.width - 4) / scale), y: (header.bottom + 4) / scale });
        return;
      }
      // Phones: the header is one line, so the bar floats over the trial strip (still carried and tucked like ShopBot).
      const strip = window.innerWidth < 600 ? document.querySelector(".dash-strip") : null;
      if (strip) { const sr = strip.getBoundingClientRect(); setHome({ x: Math.max(4, sr.left + sr.width / 2 - b.width / 2), y: Math.max(4, sr.top + sr.height / 2 - b.height / 2) }); return; }
      const r = anchor!.getBoundingClientRect(), x = Math.max(4, Math.min(r.right + 10, window.innerWidth - b.width - 4));
      setHome({ x, y: Math.max(4, r.top + r.height / 2 - b.height / 2) });
      // The shop name starts after the bar, so part of it still shows on the right. The header may be zoomed: work in its own pixels.
      const title = document.querySelector<HTMLElement>(".dash-header-title, .apps-shop");
      const tr0 = title?.getBoundingClientRect(), barTop = r.top + r.height / 2 - b.height / 2;
      if (title && tr0 && tr0.top < barTop + b.height && tr0.bottom > barTop) { const t = title.getBoundingClientRect(), k = t.width / (title.offsetWidth || 1) || 1; title.style.setProperty("padding-left", `${Math.max(0, (x + b.width + 10 - t.left) / k)}px`, "important"); title.classList.add("is-after-sample"); }
    };
    const goHome = () => { setPos(null); setTucked(folded); window.setTimeout(place, 60); };
    place(); const t = window.setTimeout(place, 600);
    const dashboard = document.querySelector(".dashboard-screen");
    const changes = dashboard ? new MutationObserver(place) : null;
    if (dashboard) changes?.observe(dashboard, { childList: true });
    window.addEventListener("resize", place); window.addEventListener("dq-floating-home", goHome);
    return () => { unpush(); changes?.disconnect(); window.clearTimeout(t); window.removeEventListener("resize", place); window.removeEventListener("dq-floating-home", goHome); };
  }, [on, tucked]);
  const grab = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest("button")) return;
    const bar = e.currentTarget.getBoundingClientRect();
    drag.current = { dx: e.clientX - bar.left, dy: e.clientY - bar.top, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current; if (!d) return;
    const bar = e.currentTarget.getBoundingClientRect(); d.moved = true;
    setPos({ x: Math.min(Math.max(-bar.width + 30, e.clientX - d.dx), window.innerWidth - 30), y: Math.min(Math.max(-bar.height + 12, e.clientY - d.dy), window.innerHeight - 12) });
  };
  const drop = () => {
    const d = drag.current; drag.current = null;
    const bar = barRef.current?.getBoundingClientRect();
    if (!d?.moved || !bar) return;
    const shown = (Math.min(bar.right, window.innerWidth) - Math.max(bar.left, 0)) * (Math.min(bar.bottom, window.innerHeight) - Math.max(bar.top, 0)) / (bar.width * bar.height);
    if (shown > 0.55) return;
    const side = bar.left < 0 && -bar.left >= bar.width / 3 ? "left" : bar.right > window.innerWidth && bar.right - window.innerWidth >= bar.width / 3 ? "right" : bar.top < 0 ? "top" : "bottom";
    setTucked({ side, at: side === "left" || side === "right" ? Math.min(Math.max(8, bar.top + bar.height / 2), window.innerHeight - 40) : Math.min(Math.max(8, bar.left + bar.width / 2), window.innerWidth - 40) });
  };
  // The bar is smaller on the strip: measure its home again once it has its strip size.
  useEffect(() => { if (on) window.dispatchEvent(new Event("resize")); }, [on, onStrip]);
  // Moved or tucked away, the shop name gets its whole space back.
  useEffect(() => { if (pos || tucked) unpush(); }, [pos, tucked]);
  const bringBack = () => { setTucked(null); setPos(null); window.dispatchEvent(new Event("resize")); };
  const at = pos ?? home;
  useEffect(() => { document.documentElement.classList.toggle("in-sample", on); return () => document.documentElement.classList.remove("in-sample"); }, [on]);
  if (!on) return null;
  const leave = (to: "/" | "/signup") => { leaveSampleShop(); setOn(false); window.location.replace(to); };
  if (tucked) {
    const Arrow = tucked.side === "left" ? "›" : tucked.side === "right" ? "‹" : tucked.side === "top" ? "⌄" : "⌃";
    const style = tucked.side === "left" ? { left: 0, top: tucked.at } : tucked.side === "right" ? { right: 0, top: tucked.at } : tucked.side === "top" ? { top: 0, left: tucked.at } : { bottom: 0, left: tucked.at };
    return <button type="button" className={`sample-tab is-${tucked.side}`} style={style} onClick={bringBack} title={tr("Show the sample shop bar")} aria-label={tr("Show the sample shop bar")} aria-expanded="false" aria-controls="sample-shop-bar"><span className="sample-tab-text">{tr("Sample")}</span>{Arrow}</button>;
  }
  return <div id="sample-shop-bar" ref={barRef} className={cn("sample-bar", at && "is-moved", onStrip && !pos && "is-on-strip")} role="status" title={tr("Drag to move")} data-short={tr("Sample shop")} style={at ? { left: at.x, top: at.y, right: "auto", bottom: "auto", transform: "none" } : undefined}
    onPointerDown={grab} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}>
    <span className="sample-grip"><Store aria-hidden /></span><span><b>{tr("This is a sample business")}</b><span className="sample-more"> · {tr("Nothing here is real")}</span></span>
    <button type="button" className="is-go" onClick={() => leave("/signup")}>{tr("Create my business")}</button>
    <button type="button" className="is-fold" onClick={() => { setPos(null); setTucked(folded); }} title={tr("Hide")} aria-label={tr("Hide")} aria-expanded="true" aria-controls="sample-shop-bar">›</button>
    <button type="button" className="is-leave" onClick={() => leave("/")} title={tr("Leave the sample shop")}><LogOut aria-hidden /> {tr("Exit")}</button>
  </div>;
}

/** English / Kiswahili on the first screen; every other language stays in the language menu. */
export function LangQuick() {
  const { language, setLanguage } = useLanguage();
  return <div className="lang-quick" role="group" aria-label="Language / Lugha" translate="no">
    {(["English", "Swahili"] as const).map((l) => <button key={l} type="button" aria-pressed={language === l} className={cn(language === l && "is-on")} onClick={() => setLanguage(l)}>{l === "Swahili" ? "Kiswahili" : "English"}</button>)}
  </div>;
}

const FRAMES = [
  { icon: ShoppingCart, title: "Tap what the customer buys", text: "Sugar 2 kg, Bread, Milk 500 ml go into the cart. Prices come from your shop." },
  { icon: Smartphone, title: "Customer pays by M-Pesa", text: "A payment prompt goes to the customer's phone. They enter their PIN." },
  { icon: CheckCircle2, title: "Paid, confirmed", text: "The sale is marked paid, stock goes down and the money shows in M-Pesa." },
  { icon: Printer, title: "Receipt printed or sent", text: "Print it, or send it by WhatsApp or SMS. Today's totals update on the Dashboard." },
] as const;
const CART = [["Sugar 2 kg", 360], ["Bread", 65], ["Milk 500 ml", 60]] as const;

/** A 30-second animated sale: four scenes of about 7 seconds each, looping; tap a step to jump to it. */
export function SaleTour() {
  const { tr } = useLanguage();
  const [i, setI] = useState(0);
  useEffect(() => { const t = window.setTimeout(() => setI((i + 1) % FRAMES.length), 7500); return () => window.clearTimeout(t); }, [i]);
  const total = CART.reduce((a, [, p]) => a + p, 0);
  return <div className="sale-tour">
    <ol className="sale-tour-steps">{FRAMES.map((f, k) => <li key={k}><button type="button" className={cn(k === i && "is-on", k < i && "is-done")} onClick={() => setI(k)}><f.icon aria-hidden /> <span>{tr(f.title)}</span></button></li>)}</ol>
    <div className="sale-tour-stage" key={i}>
      <div className="sale-tour-screen">
        {i === 0 && <ul className="sale-tour-cart">{CART.map(([n, p], k) => <li key={n} style={{ animationDelay: `${0.6 + k * 1.2}s` }}><span>{n}</span><b>KSh {p}</b></li>)}<li className="is-total" style={{ animationDelay: "4.4s" }}><span>{tr("Total")}</span><b>KSh {total}</b></li></ul>}
        {i === 1 && <div className="sale-tour-phone"><div className="sale-tour-prompt"><b>M-PESA</b><p>{tr("Pay")} KSh {total} · Mama Njeri Shop</p><span className="sale-tour-pin">● ● ● ●</span><em>{tr("Send")}</em></div></div>}
        {i === 2 && <div className="sale-tour-paid"><CheckCircle2 aria-hidden /><b>{tr("Paid")} · KSh {total}</b><small>M-Pesa · QJK7X2LM9P</small><span>{tr("Stock")}: Sugar 2 kg 24 → 23</span></div>}
        {i === 3 && <div className="sale-tour-receipt"><b>Mama Njeri Shop</b>{CART.map(([n, p]) => <p key={n}><span>{n}</span><span>{p}</span></p>)}<p className="is-total"><span>{tr("Total")}</span><span>KSh {total}</span></p><small>{tr("Paid by")} M-Pesa · {tr("Thank you!")}</small></div>}
      </div>
      <div className="sale-tour-text"><h4>{i + 1}. {tr(FRAMES[i]!.title)}</h4><p>{tr(FRAMES[i]!.text)}</p></div>
    </div>
    <div className="sale-tour-bar"><span style={{ width: `${((i + 1) / FRAMES.length) * 100}%` }} /></div>
  </div>;
}

/** Real customers' words; renders nothing until TESTIMONIALS has entries. */
export function Testimonials() {
  if (!TESTIMONIALS.length) return null;
  return <section className="testimonials" aria-label="What shop owners say">
    {TESTIMONIALS.slice(0, 3).map((t) => <figure key={t.name + t.business}>
      {t.photo && <img src={t.photo} alt="" loading="lazy" />}
      <blockquote>“{t.quote}”</blockquote>
      <figcaption><b>{t.name}</b> · {t.business}, {t.town}</figcaption>
    </figure>)}
  </section>;
}

