import { scaledLaptopLayout } from "@/lib/laptop-view";

/**
 * System-wide label fitting: one root-owned monitor measures every button and summary label against
 * its real box (not the device) and shrinks text and icons until the wording fits. If even the
 * readable minimum cannot fit, the button switches to a controlled two-line label — wording is never
 * clipped or hidden. Purely visual: it only sets inline font-size and a data-fit attribute.
 */

/** Every label whose wording can grow (other languages, long shop names): buttons and tabs, KPI and Dashboard
 *  labels, panel titles, section headings, form labels, Settings categories and the Apps header. */
const TARGETS = [
  "button", ":is(h1, h2, h3, h4).truncate", ".inventory-header h1", "[data-fit-text]",
  ".inv-kpi-label", ".inv-panel-title :is(h3, p)", ".inv-name", ".inv-meta",
  ".dash-kpi-label", ".dash-att-text > span", ".dash-panel-title", ".dash-fin-label", ".dash-header-title h1",
  ".money-heading", ".shop-chart-title", ".inventory-field > span", ".settings-nav-item > span",
  ".apps-brand", ".apps-shop-name", ".apps-label", ".app-header-bar h1",
  ".inv-kpi-value", ".dash-att-text > b", ".dash-row > b", ".dash-kpi-body .dash-chip",
].join(", ");
/** Card amounts behave as money: they may shrink further so every digit shows, and never wrap. */
// Dashboard KPI and balance figures already carry data-fit-text="money" inside, so they are not listed twice.
const MONEY = ".inv-kpi-value, .dash-att-text > b, .dash-row > b";
/** Names inside KPI cards share their row with a large icon, so they may shrink a little more to stay on one line. */
const TIGHT = ".inv-kpi-label, .dash-kpi-label, .dash-att-text > span";
const TIGHT_MIN_RATIO = 0.5;
const TIGHT_MIN_PX = 7;
/** Labels never shrink below this share of their designed size, nor below MIN_PX (long translations shrink
 *  rather than being cut). Money (data-fit-text="money") may shrink further so every digit stays visible. */
const MIN_RATIO = 0.6;
const MIN_PX = 8;
const MONEY_MIN_RATIO = 0.5;
const MONEY_MIN_PX = 6;

/** Labels that change width when the content beside them changes. */
const AROUND = ".app-header-bar h1, .inventory-tab";
const DASHBOARD_CONTENT = ".dashboard-screen .dash-main";

const base = new WeakMap<HTMLElement, string>();
/** Width each label had after its last fit: only a different width (from outside) calls for a new fit. */
const fittedWidth = new WeakMap<HTMLElement, number>();

/** Safety guard: a label that keeps changing size because of its own fit (an animation, a layout that pushes
 *  back) pauses instead of flickering, gets one fresh fit once calm, then stays put until its text changes. */
const recent = new WeakMap<HTMLElement, { n: number; since: number }>();
const retried = new WeakSet<HTMLElement>();
function settling(el: HTMLElement) {
  const now = performance.now(), r = recent.get(el);
  if (!r || now - r.since > 1000) { recent.set(el, { n: 1, since: now }); return false; }
  r.n += 1;
  return r.n > 4;
}

function eligible(el: HTMLElement) {
  if (el.matches(".app-menu-tabs .inventory-tab, .settings-nav-item, .settings-acc-head")
    && (scaledLaptopLayout() || window.matchMedia("(min-width: 1100px) and (pointer: fine) and (hover: hover)").matches)) return false;
  // Buttons that hold whole layouts (list rows, cards) arrange their own content.
  if (el.tagName === "BUTTON" && el.querySelector(":scope :is(div, p, ul, ol, table, h1, h2, h3, h4, .absolute, .fixed, .dash-kpi-body)")) return false;
  // Buttons whose text is designed to end in "…" (pickers such as Currency and Country) keep their own size.
  if (el.tagName === "BUTTON" && el.querySelector(":scope .truncate")) return false;
  // Image tiles have no text to fit, and freeing their height would let a tall logo stretch the row (Business Setup's 44px logos).
  if (el.matches(".bsetup-logo")) return false;
  // Rows of a pick list (currency, country: about 250 each) lay out their own text; measuring every row froze the page.
  if (el.matches("[role=option], .signup-picker-option, .dash-tx-row, .inv-tile")) return false;
  // All Products' rows keep one line each and end long names in "…" by design (owner, 2026-11-26): they are never shrunk, and
  // measuring every row's buttons made Products & Stock slow to open (2026-12-21).
  if (el.closest(".pw-table tbody")) return false;
  // The Dashboard sets its own readable sizes for one page on every screen (owner, 2026-11-26): its cards and bars are never shrunk.
  if (el.closest(DASHBOARD_CONTENT)) return false;
  return el.isConnected && el.clientWidth > 0;
}

/** Sub-pixel room check: scroll metrics round away fractional overflow that still triggers an ellipsis. */
function room(el: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(el);
  const text = range.getBoundingClientRect();
  const box = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const k = box.width / (el.offsetWidth || 1);
  const px = (...v: string[]) => v.reduce((n, x) => n + (parseFloat(x) || 0), 0) * k;
  const w = box.width - px(cs.paddingLeft, cs.paddingRight, cs.borderLeftWidth, cs.borderRightWidth);
  const h = box.height - px(cs.paddingTop, cs.paddingBottom, cs.borderTopWidth, cs.borderBottomWidth);
  // One line of text drawn a little taller than its box (a large font in a fixed-height pill or row) isn't overflow: only text
  // that is too wide, or that has broken onto more lines than fit, is. Inventory had this first; every app since 2026-12-22
  // (owner), because the old rule shrank Sales › Reports' card names and Customers' rows for nothing.
  const rects = [...range.getClientRects()];
  const tallOnly = rects.length > 0 && !rects.some((r) => r.top >= rects[0]!.bottom - 1);
  return { ratio: text.width ? w / text.width : 1, over: text.width > w + 0.05 || (!tallOnly && text.height > h + 0.5) };
}
/** Fits many labels together and returns the ones that are settling and should be fitted again once calm.
 *  Faster in one pass (owner, 2026-12-21): fitting each label by itself reset it and then measured it, and every measure after a
 *  reset made the browser lay out the whole page again. Inventory › Products & Stock has about 200 buttons and amounts, so it
 *  took 20-45 seconds to open. Now every label is reset, then all are measured, then all are set, round by round: a handful of
 *  page layouts whatever the number of labels. Each label ends at exactly the size the one-by-one fit gave. */
function fitAll(list: Iterable<HTMLElement>): { later: HTMLElement[]; wrote: boolean } {
  const later: HTMLElement[] = [];
  let wrote = false;
  // Read: which labels take part (this reads sizes, so it happens before anything is changed).
  const work: HTMLElement[] = [];
  for (const el of list) {
    if (!eligible(el)) continue;
    if (settling(el)) { later.push(el); continue; }
    work.push(el);
  }
  // Write: back to the designed size. A label that was never fitted has nothing to undo; touching it anyway made the browser
  // restyle the page for nothing.
  for (const el of work) {
    base.set(el, el.textContent ?? "");
    if (!el.dataset["fit"] && !el.style.fontSize && !el.style.minHeight) continue;
    wrote = true;
    el.style.removeProperty("font-size");
    el.style.removeProperty("min-height");
    delete el.dataset["fit"];
  }
  // Read: which ones overflow at the designed size, and their limits. A label already fitted once in the same box (same wording,
  // style and box size) gets the same result again straight away, so revisiting a menu does no shrink rounds at all.
  type Job = { el: HTMLElement; min: number; money: boolean; height: number; size: number; over: boolean; key: string };
  const jobs: Job[] = [];
  const hits: { el: HTMLElement; done: FitResult }[] = [];
  for (const el of work) {
    const measurement = room(el);
    if (!measurement.over) continue;
    const cs = getComputedStyle(el);
    const start = parseFloat(cs.fontSize) || 14;
    const box = el.getBoundingClientRect();
    const key = [el.tagName, el.className, el.textContent, Math.round(box.width * 10), Math.round(box.height * 10), cs.fontSize, cs.fontFamily, cs.fontWeight, cs.letterSpacing, cs.lineHeight].join("|");
    const done = fitted.get(key);
    if (done) { hits.push({ el, done }); continue; }
    const money = el.dataset["fitText"] === "money" || el.matches(MONEY);
    const min = money ? Math.max(MONEY_MIN_PX, start * MONEY_MIN_RATIO)
      : el.matches(TIGHT) ? Math.max(TIGHT_MIN_PX, start * TIGHT_MIN_RATIO)
      : Math.max(MIN_PX, start * MIN_RATIO);
    jobs.push({ el, min, money, height: el.offsetHeight, size: Math.max(min, Math.floor(start * Math.min(1, measurement.ratio) * 10) / 10), over: true, key });
  }
  for (const { el, done } of hits) {
    wrote = true;
    el.dataset["fit"] = done.fit;
    el.style.fontSize = done.fontSize;
    if (done.minHeight) el.style.minHeight = done.minHeight;
  }
  // Shrink in rounds: write every size, then read every result (at most six rounds, as before).
  if (jobs.length) wrote = true;
  let active = jobs;
  for (let i = 0; i < 6 && active.length; i++) {
    for (const j of active) { j.el.dataset["fit"] = "shrink"; j.el.style.fontSize = `${j.size}px`; }
    const next: Job[] = [];
    for (const j of active) {
      j.over = room(j.el).over;
      if (!j.over || j.size <= j.min) continue;
      j.size = Math.max(j.min, j.size - 0.5);
      next.push(j);
    }
    active = next;
  }
  // Still too wide at the readable minimum (e.g. one long translated word): a balanced two-line label rather
  // than cutting the wording. Labels that fit at any size above the minimum stay on one line. Money never wraps.
  for (const j of jobs) {
    if (!j.over || j.money) continue;
    j.el.dataset["fit"] = "wrap";
    if (j.el.tagName === "BUTTON") j.el.style.minHeight = `${j.height}px`;
  }
  // Remember each result for the next time the same label appears in the same box.
  if (fitted.size > 3000) fitted.clear();
  for (const j of jobs) fitted.set(j.key, { fit: j.el.dataset["fit"] ?? "shrink", fontSize: j.el.style.fontSize, minHeight: j.el.style.minHeight });
  return { later, wrote };
}
type FitResult = { fit: string; fontSize: string; minHeight: string };
/** Results already worked out, by wording, style and box size (see fitAll). */
const fitted = new Map<string, FitResult>();

export function startFitText() {
  if (typeof window === "undefined" || !("ResizeObserver" in window)) return () => {};
  const queue = new Set<HTMLElement>();
  let frame = 0;
  const flush = () => {
    frame = 0;
    const batch = [...queue];
    queue.clear();
    const { later, wrote } = fitAll(batch);
    // Read once, after every label is set: the width each now has, so only a change from outside calls for a new fit.
    for (const el of batch) fittedWidth.set(el, el.offsetWidth);
    const retry = later.filter((el) => !retried.has(el));
    retry.forEach((el) => retried.add(el));
    if (retry.length) window.setTimeout(() => retry.forEach((el) => { recent.delete(el); schedule(el); }), 1100);
    return wrote;
  };
  const schedule = (el: HTMLElement) => {
    if (el.closest(DASHBOARD_CONTENT)) return;
    queue.add(el);
    if (!frame) frame = requestAnimationFrame(flush);
  };

  const sizes = new ResizeObserver((entries) => {
    entries.forEach((e) => { const el = e.target as HTMLElement; if (fittedWidth.get(el) !== el.offsetWidth) schedule(el); });
  });
  const watch = (root: ParentNode, refit = false) => {
    if (root instanceof HTMLElement && root.closest(DASHBOARD_CONTENT)) return;
    const observe = (el: HTMLElement) => {
      if (el.closest(DASHBOARD_CONTENT)) return;
      sizes.observe(el);
      if (refit) queue.add(el);
    };
    if (root instanceof HTMLElement && root.matches(TARGETS)) observe(root);
    root.querySelectorAll<HTMLElement>(TARGETS).forEach(observe);
  };
  const unwatch = (root: Node) => {
    if (!(root instanceof HTMLElement)) return;
    if (root.matches(TARGETS)) sizes.unobserve(root);
    root.querySelectorAll<HTMLElement>(TARGETS).forEach((el) => sizes.unobserve(el));
  };

  // New screens, translated labels and changed amounts re-fit only the element whose text changed.
  const dom = new MutationObserver((records) => {
    let changed = false;
    for (const r of records) {
      const target = r.target instanceof HTMLElement ? r.target : r.target.parentElement;
      if (target?.closest(DASHBOARD_CONTENT)) continue;
      changed = true;
      r.addedNodes.forEach((n) => { if (n instanceof HTMLElement) watch(n, true); });
      r.removedNodes.forEach(unwatch);
      const host = target?.closest<HTMLElement>(TARGETS);
      if (host && base.get(host) !== host.textContent) { retried.delete(host); recent.delete(host); schedule(host); }
    }
    if (!changed) return;
    // This runs right after the screen is written and before it is painted, so nothing is ever seen at the wrong size.
    // New content can resize the header and menus around it, and fitting one tab can resize its neighbours: hence the second pass.
    for (let pass = 0; pass < 2; pass++) {
      document.querySelectorAll<HTMLElement>(AROUND).forEach((el) => { if (fittedWidth.get(el) !== el.offsetWidth) queue.add(el); });
      if (!queue.size) break;
      if (frame) cancelAnimationFrame(frame);
      // Nothing resized in this pass: nothing around it can have moved, so no second pass (each pass is a full-page layout).
      if (!flush()) break;
    }
  });

  watch(document.body);
  dom.observe(document.body, { childList: true, subtree: true, characterData: true });
  // Web fonts change text widths once they load.
  document.fonts?.ready.then(() => document.querySelectorAll<HTMLElement>(TARGETS).forEach(schedule));

  return () => {
    dom.disconnect();
    sizes.disconnect();
    if (frame) cancelAnimationFrame(frame);
  };
}

/** Ref for the selected tab: scrolls only its own tab row sideways so the active tab is never off-screen. */
export function revealTab(el: HTMLElement | null) {
  if (!el) return;
  // Measured on the next frame (2026-12-21): measuring while the new screen is still being written forced an extra full-page
  // layout on every menu click. By the next frame the browser has laid the page out anyway, so reading it then costs nothing.
  requestAnimationFrame(() => {
    const row = el.parentElement;
    if (!el.isConnected || !row || row.scrollWidth <= row.clientWidth) return;
    const left = el.offsetLeft - row.offsetLeft;
    if (left < row.scrollLeft) row.scrollLeft = left;
    else if (left + el.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = left + el.offsetWidth - row.clientWidth;
  });
}
