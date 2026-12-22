// The one application header: every one of the 13 apps renders this component, so changing it changes them all.
// < Apps | Online — SHOP NAME / app name — notifications · theme · calendar · profile. Styles: the dash-header block in styles.css.
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Type, Bell, Building2, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Info, LayoutGrid, MapPin, Moon, Settings as SettingsIcon, Store, Sun, Users } from "lucide-react";
import { APPS } from "@/lib/shopbook";
import { ConnectionStatus } from "@/components/shopbook/connection-status";
import { useBusinessErp, useErp, useShopErp } from "@/components/shopbook/product-search";
import { useTheme } from "@/components/shopbook/ui";
import { useLanguage } from "@/hooks/use-language";
import { cachedAnnouncements, dismissedIds, visibleAnnouncements, type Announcement } from "@/lib/announcements";
import { businessAlerts } from "@/lib/dashboard";
import { APP_BADGE_LABEL, appBadges, appsGlance } from "@/lib/apps-glance";
import { activeBusiness, listBusinesses, selectedShop, selectBusiness, selectShop, type ErpState } from "@/lib/erp";
import { isActiveLocation, listLocations } from "@/lib/locations";
import { toCurrencySymbol } from "@/lib/exact-amount";
import { useSyncStatus } from "@/lib/shop-sync";
import { store, trialDaysLeft } from "@/lib/shopbook";
import { inSampleShop, leaveSampleShop } from "@/lib/sample-shop";
import { SampleHeaderBadge } from "@/components/shopbook/try-and-tour";
import { ANALYTICS_PERIODS, type HeaderPeriod } from "@/lib/period";
import { setTextSize, TEXT_SIZES, usePrefs } from "@/lib/prefs";
import { cn } from "@/lib/utils";

const POPOVER = "absolute end-0 top-full mt-1.5 z-50 rounded-xl border border-border/60 dark:border-white/10 backdrop-blur-xl shadow-2xl dark:shadow-[inset_0_1px_1px_rgba(255,255,255,0.12)]";
const MENU_ROW = "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-xs text-foreground hover:bg-muted dark:hover:bg-white/10";

/** The bell counts the same waiting records as the app tiles and shows related alerts and system notices. */
export function NotificationBell({ s, open, setOpen, launcher = false, badges = appBadges(appsGlance(s)) }: {
  s: ErpState; open: boolean; setOpen: (v: boolean) => void; launcher?: boolean; badges?: Record<string, number>;
}) {
  const { tr } = useLanguage();
  const sync = useSyncStatus();
  const [notices, setNotices] = useState<Announcement[]>([]);
  useEffect(() => { if (open) setNotices(visibleAnnouncements(cachedAnnouncements().list, Date.now(), dismissedIds())); }, [open]);
  const alerts = open ? businessAlerts(s, { cur: toCurrencySymbol(store.get()?.currency || "KSh"), tr, sync }) : [];
  const count = Object.values(badges).reduce((total, value) => total + value, 0);
  const waiting = [
    { count: badges["sales"] ?? 0, label: APP_BADGE_LABEL.sales, to: "/sales", search: { menu: "Credit book" } },
    { count: badges["purchases"] ?? 0, label: APP_BADGE_LABEL.purchases, to: "/purchases", search: { menu: "Orders & Invoices", sub: "Purchase Orders" } },
  ] as const;
  const label = count ? `${tr("Notifications")}: ${count}` : tr("Notifications");
  const trigger = useRef<HTMLButtonElement>(null);
  const [drawer, setDrawer] = useState(false);
  useEffect(() => {
    if (!launcher || !window.matchMedia) return;
    const media = window.matchMedia("(min-width: 1100px)");
    const update = () => setDrawer(media.matches && document.documentElement.matches(".laptop-layout:not(.scaled-laptop-layout)"));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [launcher]);
  const host = open && drawer ? trigger.current?.closest(".apps-glass") : null;
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  const panel = open && (
        <div className={cn(!host && POPOVER, "dash-bell-pop bg-popover/95")}>
          <div className="dash-bell-title">{tr("Notifications")}
            {host && <button type="button" autoFocus aria-label={tr("Close")} onClick={close}><X size={18} /></button>}
          </div>
          {notices.map((n) => (
            <div key={n.id} className="dash-bell-row">
              <Info />
              <span>{n.message}</span>
            </div>
          ))}
          {waiting.filter((item) => item.count > 0).map((item) => (
            <Link key={item.to} to={item.to} search={item.search} className="dash-bell-row" onClick={() => setOpen(false)}>
              <i /><span>{item.count} {tr(item.label)}</span><ChevronRight className="rtl:rotate-180" />
            </Link>
          ))}
          {alerts.map((a) => (
            <Link key={a.id} to={a.go.to} search={a.go.search} className="dash-bell-row" onClick={() => setOpen(false)}>
              <i className={`is-${a.tone}`} />
              <span data-fit-text={host ? "true" : undefined}>{a.title}{a.action && <small className="dash-alert-action">{a.action}</small>}</span>
              <ChevronRight className="rtl:rotate-180" />
            </Link>
          ))}
          {!count && !alerts.length && !notices.length && <div className="dash-bell-none">{tr("No urgent alerts right now")}</div>}
        </div>
  );
  return (
    <div className="dash-bell-wrap relative">
      <button ref={trigger} type="button" onClick={() => setOpen(!open)} className={launcher ? "apps-gbtn apps-bell cursor-pointer relative" : "dash-hbtn dash-round dash-bell"} title={label} aria-label={label} aria-expanded={open}>
        <Bell aria-hidden="true" />
        {count > 0 && <span className="dash-bell-count">{count}</span>}
      </button>
      {host ? createPortal(
        <div id="apps-notifications" className="apps-notification-drawer dash-bell-wrap" onClick={e => {
          if (e.target === e.currentTarget) close();
        }} onKeyDown={e => { if (e.key === "Escape") close(); }}>
          {panel}
        </div>, host
      ) : panel}
    </div>
  );
}

function BusinessChoices({ grouped, children }: { grouped: boolean; children: ReactNode }) {
  const { tr } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  if (!grouped) return <>{children}</>;
  return (
    <div>
      <button type="button" className={MENU_ROW} aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
        <Building2 className="h-3.5 w-3.5 text-emerald-500" />
        <span className="flex-1">{tr("Manage businesses")}</span>
        <ChevronDown aria-hidden className={cn("h-4 w-4", expanded && "rotate-180")} />
      </button>
      <div id={id} hidden={!expanded} className="max-h-[28vh] overflow-y-auto ps-2">
        {expanded && children}
      </div>
    </div>
  );
}

export function GlobalApplicationHeader({
  title,
  shop,
  moduleFirst = false,
  menus = [],
  menu,
  onMenu,
  period,
  branded = false,
  pills = false,
  compactDashboard = false,
  hideSampleBadge = false,
}: {
  title: string;
  shop: string;
  /** Put the module name first and the shop name second in app screens; Dashboard keeps its benchmark order. */
  moduleFirst?: boolean;
  /** The app's own sections, listed in the profile menu. */
  menus?: string[];
  menu?: string;
  onMenu?: (m: string) => void;
  /** The page's working period. A page that cannot filter by date passes nothing and has no calendar. */
  period?: HeaderPeriod | undefined;
  branded?: boolean | undefined;
  /** Dashboard (owner's reference, 2026-11-26): the business name and the period are pills with a ⌄ in the middle of the bar. */
  pills?: boolean | undefined;
  compactDashboard?: boolean | undefined;
  hideSampleBadge?: boolean;
}) {
  const nav = useNavigate();
  const { tr } = useLanguage();
  const { textSize } = usePrefs();
  const sizeIndex = TEXT_SIZES.indexOf(textSize);
  const [appsExpanded, setAppsExpanded] = useState(true);
  const gridId = useId();
  const { dark, toggle } = useTheme();
  const [calOpen, setCalOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  // The Dashboard's shop name opens its own list right under it (owner, 2026-11-26): all shops, or one.
  const [shopListOpen, setShopListOpen] = useState(false);
  const [sample, setSample] = useState(false);
  useEffect(() => { if (compactDashboard) setSample(inSampleShop()); }, [compactDashboard]);
  const whole = useErp();
  const businessState = useBusinessErp();
  const shopState = useShopErp();
  // An owner with several businesses chooses which one they are working in. An employee's login decides theirs, so they get no choice.
  const businesses = store.get()?.staff ? [] : listBusinesses(whole);
  const activeBiz = activeBusiness(whole);
  // An owner with several shops chooses which one they are working in. An employee's login decides theirs, so they get no choice.
  // Only the open business's shops: a shop of another business can never be chosen here.
  const shops = store.get()?.staff ? [] : listLocations(businessState).filter((l) => isActiveLocation(l) && l.type === "shop");
  const chosen = selectedShop(whole), chosenName = shops.length > 1 && chosen ? shops.find((l) => l.id === chosen)?.name : undefined;
  // Working in one shop: that shop's own name (Kilimani), not "Business · Kilimani". All shops: the business name.
  const name = chosenName || shop;
  const sampleSuffix = name.match(/\s*\(sample\)$/i);
  const nameWithoutSample = sampleSuffix ? name.slice(0, -sampleSuffix[0].length) : name;
  const bizName = businesses.find((b) => b.id === activeBiz)?.name || shop;
  const initials = name.trim().split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
  const inventoryHeader = moduleFirst && title === "Inventory";
  const appMenu = APPS.some((app) => app.id !== "settings" && app.name === title);
  const groupBusinesses = !store.get()?.staff && appMenu;
  const avatarShops = shops.length > 1
    ? [{ id: null, name: tr("All Shops") }, ...shops]
    : groupBusinesses ? shops : [];
  const go = (to: string) => { setMenuOpen(false); nav({ to }); };

  return (
    <><div className={cn("dash-header app-header-bar", pills && "is-pills")}>
      <div className="dash-header-row">
        <div className={cn("dash-header-left", inventoryHeader && "inventory-header-left")}>
          <Link to="/apps" className="dash-hbtn dash-apps dash-apps-control" title={tr("Back to Apps")} aria-label={tr("Back to Apps")}>
            <ChevronLeft className="rtl:rotate-180" aria-hidden="true" />
            <LayoutGrid aria-hidden="true" />
            <span>{tr("Apps")}</span>
          </Link>
          <span className="dash-divider" />
          {inventoryHeader ? <><span className="app-header-module inventory-header-module-desktop">{tr(title)}</span><span className="dash-divider inventory-header-divider-desktop" /></> : !branded && moduleFirst && <><span className="app-header-module app-header-module-desktop">{tr(title)}</span><span className="dash-divider app-header-divider-desktop" /></>}
          {branded && <span className="app-header-module app-header-module-phone">{tr(title)}</span>}
          <ConnectionStatus />
        </div>

        <div className={cn("dash-header-title", moduleFirst && "dash-header-title--module-first", inventoryHeader && "inventory-header-title--center")}>
          {inventoryHeader ? (
            <>
              <span className="app-header-module inventory-header-module-mobile">{tr(title)}</span>
              <span className="app-header-title-divider inventory-header-divider-mobile" aria-hidden="true" />
              <h1>{name.toUpperCase()}</h1>
            </>
          ) : moduleFirst ? (
            <>
              <span className="app-header-module">{tr(title)}</span>
              <span className="app-header-title-divider" aria-hidden="true" />
              <h1>{name.toUpperCase()}</h1>
            </>
          ) : pills ? (
            // The business pill opens the same menu as the profile button, where the business and shop are chosen.
            <div className="dash-shop-pick">
              <button type="button" className="dash-biz-pill" onClick={() => { setShopListOpen(!shopListOpen); setMenuOpen(false); setCalOpen(false); setBellOpen(false); }} aria-haspopup="menu" aria-expanded={shopListOpen} title={name}>
                <Building2 aria-hidden="true" /><h1>{compactDashboard ? <><span className="dash-shop-name-text">{nameWithoutSample}</span>{sampleSuffix ? <span className="dash-sample-suffix">{sampleSuffix[0]}</span> : sample && <span className="dash-sample-suffix dash-compact-only-label"> (SAMPLE)</span>}</> : name}</h1><ChevronDown aria-hidden="true" className={cn(shopListOpen && "rotate-180")} />
              </button>
              {shopListOpen && <>
                <button type="button" className="dash-shop-scrim" aria-label={tr("Close")} onClick={() => setShopListOpen(false)} />
                <div role="menu" className="dash-shop-menu">
                  {businesses.length > 1 && <>
                    <p className="dash-shop-menu-head">{tr("Businesses")}</p>
                    {businesses.map((b) => (
                      <button key={b.id} type="button" role="menuitemradio" aria-checked={activeBiz === b.id} className={cn("dash-shop-row", activeBiz === b.id && "is-on")} onClick={() => { setShopListOpen(false); selectBusiness(b.id); }}>
                        <Building2 aria-hidden="true" /><span>{b.name}</span>{activeBiz === b.id && <Check aria-hidden="true" />}
                      </button>
                    ))}
                  </>}
                  <p className="dash-shop-menu-head">{tr("Shops")}</p>
                  {[{ id: null as string | null, name: tr("All Shops") }, ...shops].map((l) => (
                    <button key={l.id ?? "all"} type="button" role="menuitemradio" aria-checked={chosen === l.id} className={cn("dash-shop-row", chosen === l.id && "is-on")} onClick={() => { setShopListOpen(false); selectShop(l.id); }}>
                      {l.id ? <MapPin aria-hidden="true" /> : <Store aria-hidden="true" />}<span>{l.name}</span>{chosen === l.id && <Check aria-hidden="true" />}
                    </button>
                  ))}
                  {!store.get()?.staff && <Link to="/setup" className="dash-shop-row is-link" onClick={() => setShopListOpen(false)}><SettingsIcon aria-hidden="true" /><span>{tr("Add or edit shops")}</span></Link>}
                  {compactDashboard && store.get()?.plan === "trial" && <Link to="/plans" className="dash-shop-row is-link" onClick={() => setShopListOpen(false)}><span>{tr("ERP Trial")} · {trialDaysLeft(store.get())} {tr("days left")} · {tr("Explore Plans")}</span></Link>}
                  {compactDashboard && sample && <div className="dash-compact-sample-actions"><p className="dash-shop-menu-head">{tr("This is a sample business")} · {tr("Nothing here is real")}</p><button type="button" role="menuitem" className="dash-shop-row" onClick={() => { leaveSampleShop(); window.location.replace("/signup"); }}>{tr("Create my business")}</button><button type="button" role="menuitem" className="dash-shop-row" onClick={() => { leaveSampleShop(); window.location.replace("/"); }}>{tr("Exit")}</button></div>}
                </div>
              </>}
            </div>
          ) : (
            <>
              <h1>{name.toUpperCase()}</h1>
              <span>{tr(title)}</span>
            </>
          )}
        </div>

        <div className="dash-header-right">
          <NotificationBell s={shopState} open={bellOpen} setOpen={(v) => { setBellOpen(v); if (v) { setCalOpen(false); setMenuOpen(false); } }} />

          <button
            type="button"
            onClick={toggle}
            className="dash-hbtn dash-round"
            title={dark ? tr("Switch to Light Mode") : tr("Switch to Dark Mode")}
            aria-label={tr("Toggle Theme")}
          >
            {dark ? <Sun className="text-amber-400" /> : <Moon className="text-muted-foreground" />}
          </button>

          {period && (
            <div className={cn("relative", pills && "dash-period-wrap")}>
              <button
                type="button"
                onClick={() => { setCalOpen(!calOpen); setMenuOpen(false); setBellOpen(false); }}
                className={cn(pills ? "dash-period-pill" : "dash-hbtn dash-round", period.period && "dash-cal-on")}
                title={period.period ? `${tr("Period")}: ${tr(period.period)}` : tr("Period")}
                aria-label={period.period ? `${tr("Period")}: ${tr(period.period)}` : tr("Period")}
                aria-haspopup="menu"
                aria-expanded={calOpen}
              >
                {!pills && <CalendarDays className="text-sky-400" />}
                {pills && <><CalendarDays className="dash-laptop-calendar" aria-hidden="true" /><span>{period.period === "Custom" ? tr("Custom Range") : tr(period.period ?? "All time")}</span><ChevronDown aria-hidden="true" /></>}
              </button>
              {calOpen && (
                <div role="menu" className={cn(POPOVER, "w-56 bg-popover/95 p-2 space-y-1")}>
                  {ANALYTICS_PERIODS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      role="menuitemradio"
                      aria-checked={period.period === p}
                      onClick={() => {
                        period.setPeriod(period.period === p && period.clearable && p !== "Custom" ? null : p);
                        if (p !== "Custom") setCalOpen(false);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs transition-colors cursor-pointer",
                        period.period === p ? "bg-primary text-primary-foreground font-bold shadow-xs" : "text-foreground hover:bg-muted dark:hover:bg-white/10",
                      )}
                    >
                      <span>{tr(p)}</span>
                      {period.period === p && <Check className="h-3.5 w-3.5" />}
                    </button>
                  ))}
                  {period.period === "Custom" && (
                    <div className="space-y-1.5 border-t border-border/50 pt-2 dark:border-white/10">
                      <label className="block text-[11px] font-semibold text-muted-foreground">{tr("From")}
                        <input type="date" value={period.custom[0]} max={period.custom[1]} onChange={(e) => period.setCustom([e.target.value, period.custom[1]])} className="mt-0.5 w-full px-2 py-1 text-xs" />
                      </label>
                      <label className="block text-[11px] font-semibold text-muted-foreground">{tr("To")}
                        <input type="date" value={period.custom[1]} min={period.custom[0]} onChange={(e) => period.setCustom([period.custom[0], e.target.value])} className="mt-0.5 w-full px-2 py-1 text-xs" />
                      </label>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => { setAppsExpanded(true); setMenuOpen(!menuOpen); setCalOpen(false); setBellOpen(false); }}
              className="dash-hbtn dash-round dash-avatar"
              title={name}
              aria-label={tr("Shop Menu")}
              aria-expanded={menuOpen}
            >
              {initials}
            </button>
            {menuOpen && (
              <div className={cn(POPOVER, "avatar-menu-surface w-56 bg-popover/90 p-2 space-y-1", appMenu && "max-h-[85dvh] overflow-y-auto")}>
                <div className="px-2 py-1 border-b border-border/60 mb-1">
                  <div className="text-xs font-bold text-foreground truncate">{bizName}</div>
                  <div className="text-[11px] text-muted-foreground flex items-center justify-between mt-0.5">
                    <span className="capitalize">{store.get()?.plan || "Basic"} Plan</span>
                    <Link to="/plans" className="text-primary hover:underline font-semibold">{tr("Manage")}</Link>
                  </div>
                </div>
                <BusinessChoices grouped={groupBusinesses}>
                  {/* One business at a time: records are never shown mixed, so there is no "all businesses" choice. */}
                  {businesses.length > 1 && businesses.map((b) => (
                    <button key={b.id} type="button" onClick={() => { setMenuOpen(false); selectBusiness(b.id); }} className={cn(MENU_ROW, activeBiz === b.id && "font-bold")} aria-pressed={activeBiz === b.id}>
                      <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{b.name}</span>
                      {activeBiz === b.id && <Check className="h-3.5 w-3.5" />}
                    </button>
                  ))}
                  {!store.get()?.staff && (
                    <Link to="/businesses" onClick={() => setMenuOpen(false)} className={MENU_ROW}>
                      <Building2 className="h-3.5 w-3.5 text-emerald-500" />
                      <span className="min-w-0 flex-1 truncate">{tr(groupBusinesses ? "All Businesses" : "Manage businesses")}</span>
                    </Link>
                  )}
                  {avatarShops.map((l) => (
                    <button key={l.id ?? "all"} type="button" onClick={() => { setMenuOpen(false); selectShop(l.id); }} className={cn(MENU_ROW, chosen === l.id && "font-bold")} aria-pressed={chosen === l.id}>
                      <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{l.name}</span>
                      {chosen === l.id && <Check className="h-3.5 w-3.5" />}
                    </button>
                  ))}
                </BusinessChoices>
                {/* Go straight to another app without going back to the Apps page (owner, 2026-11-26). */}
                <div className="app-switch" role="group" aria-label={tr("Go to another app")}>
                  {appMenu ? (
                    <button type="button" className={cn(MENU_ROW, "justify-between font-bold")} aria-expanded={appsExpanded} aria-controls={gridId} onClick={() => setAppsExpanded(open => !open)}>
                      {tr("Go to another app")}
                      <ChevronDown aria-hidden className={cn("h-4 w-4", !appsExpanded && "rotate-180")} />
                    </button>
                  ) : <div className="app-switch-title">{tr("Go to another app")}</div>}
                  <div id={gridId} className="app-switch-grid" style={appMenu && !appsExpanded ? { display: "none" } : undefined}>
                    {APPS.filter((a) => a.name !== title).map((a) => (
                      <button key={a.id} type="button" className="app-switch-btn" title={tr(a.name)} onClick={() => go(`/${a.id}`)}>
                        <img src={a.iconDark} alt="" /><span>{tr(a.name)}</span>
                      </button>
                    ))}
                  </div>
                </div>
                {menus.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => { setMenuOpen(false); onMenu?.(m); }}
                    className={cn(MENU_ROW, menu === m && "font-bold")}
                  >
                    {tr(m)}
                  </button>
                ))}
                {appMenu ? (
                  <div className="grid grid-cols-2 gap-1">
                    {([-1, 1] as const).map(step => {
                      const next = TEXT_SIZES[sizeIndex + step];
                      return (
                        <button key={step} type="button" disabled={!next} onClick={() => next && setTextSize(next)}
                          className={cn(MENU_ROW, "avatar-size-button justify-center gap-1 px-1 font-bold", step < 0 ? "is-smaller" : "is-larger")}>
                          <Type aria-hidden className={step < 0 ? "size-3" : "size-4"} />
                          {tr(step < 0 ? "Smaller Text" : "Larger Text")}
                        </button>
                      );
                    })}
                  </div>
                ) : <button type="button" aria-pressed={textSize === "extra-large"} onClick={() => { setTextSize(textSize === "extra-large" ? "large" : "extra-large"); setMenuOpen(false); }} className={MENU_ROW}>
                  <Type className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>{tr("Larger Text")}</span>
                </button>}
                {!store.get()?.staff && <button type="button" onClick={() => go("/setup")} className={MENU_ROW}>
                  <Store className="h-3.5 w-3.5 text-emerald-500" />
                  <span>{tr("Business Setup")}</span>
                </button>}
                <button type="button" onClick={() => go("/settings")} className={MENU_ROW}>
                  <SettingsIcon className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>{tr("Settings")}</span>
                </button>
                <button type="button" onClick={() => go("/settings")} className={MENU_ROW}>
                  <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>{tr("Business Profile")}</span>
                </button>
                <button type="button" onClick={() => go("/settings")} className={MENU_ROW}>
                  <Users className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>{tr("Business Switcher")}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>{!hideSampleBadge && <SampleHeaderBadge />}</>
  );
}
