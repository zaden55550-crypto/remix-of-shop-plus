// Full-screen layout: from 600px wide an app screen is one viewport tall and fills the width.
// The zoom stays at the normal size (--fit-zoom 1). A longer page scrolls inside its content area.
// Spare height still goes to charts (fillSpare). Nothing about the data changes.
import { useEffect, useLayoutEffect, type RefObject } from "react";

// Runs before the screen is painted, so its first frame is already fitted. (The server has no layout to fit.)
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

const MIN_WIDTH = 600;
export type ScreenFit = {
  /** Lowest zoom allowed before giving up and scrolling inside (Dashboard 0.55, apps 0.7). */
  min?: number;
  /** Elements that must show their whole content (no hidden overflow). */
  panels?: string;
  /** Charts that must keep at least `chartHeight` px. */
  charts?: string;
  chartHeight?: number;
  /** Scrolling content area that must not need to scroll. */
  scroller?: string;
};

const CARDS = ".dash-panel, .inventory-box, .glass-section, .shop-chart-section";

function clearFill(root: HTMLElement) {
  for (const el of root.querySelectorAll<HTMLElement>("[data-filled]")) {
    el.style.removeProperty("min-height");
    el.removeAttribute("data-filled");
  }
}

/** On every screen size a page shorter than the screen hands its spare height to its charts, or else its last row of
 *  cards, so the page always reaches the bottom. A page longer than the screen is left alone. */
function fillSpare(root: HTMLElement, o: ScreenFit) {
  const area = o.scroller ? root.querySelector<HTMLElement>(o.scroller) : null;
  if (!area) return;
  const cards = [...area.querySelectorAll<HTMLElement>(CARDS)].filter((el) => el.offsetParent && !el.parentElement?.closest(CARDS));
  if (!cards.length) return;
  const bottom = (el: Element) => el.getBoundingClientRect().bottom;
  const last = cards.reduce((a, b) => (bottom(b) > bottom(a) ? b : a));
  // Anything after the last card (a row of buttons, a note) stays below it.
  let end = bottom(last);
  for (let n: Element | null = last; n && n !== area; n = n.parentElement)
    for (let sib = n.nextElementSibling; sib; sib = sib.nextElementSibling)
      if ((sib as HTMLElement).offsetParent) end = Math.max(end, bottom(sib));
  const box = area.getBoundingClientRect();
  const k = box.height / (area.offsetHeight || 1);
  // On phones the area may not have stretched yet (browsers differ on viewport units): measure against the real screen.
  const floor = window.innerWidth < MIN_WIDTH ? Math.max(box.bottom, window.innerHeight) : box.bottom;
  const spare = Math.floor(floor - parseFloat(getComputedStyle(area).paddingBottom) * k - end) - 1;
  if (spare < 4) return;
  // On an upright phone (laptop layout drawn on a tall screen, owner 2026-12-02) the spare height goes to the last row of cards,
  // the lists, so charts keep their laptop height instead of stretching down the whole phone.
  const tall = document.documentElement.classList.contains("scaled-laptop-layout") && window.innerHeight > window.innerWidth;
  const charts = tall ? [] : cards.filter((el) => el.matches(".shop-chart-section"));
  const targets = charts.length ? charts : cards.filter((el) => bottom(el) > bottom(last) - 2);
  const rows = new Set(targets.map((el) => Math.round(el.getBoundingClientRect().top))).size;
  const page = document.documentElement;
  const overflow = () => Math.max(area.scrollHeight - area.clientHeight, page.scrollHeight - page.clientHeight);
  const before = overflow();
  const sized = targets.map((el) => {
    const h = el.getBoundingClientRect().height;
    const height = (h + spare / rows) / (h / (el.offsetHeight || 1));
    el.style.minHeight = `${height}px`;
    el.setAttribute("data-filled", "");
    return { el, height };
  });
  // Margins and wrappers can take part of the spare height: give back whatever would now overflow.
  const over = overflow() - before;
  if (over > 0) for (const { el, height } of sized) el.style.minHeight = `${height - Math.ceil(over / rows) - 2}px`;
}

const scaled = () => document.documentElement.classList.contains("scaled-laptop-layout");
/** Smallest height (in screen px) a docked list keeps, so a few rows always show. */
const MIN_LIST = 150;

function clearDock(root: HTMLElement) {
  const kept: [HTMLElement, number][] = [];
  for (const el of root.querySelectorAll<HTMLElement>("[data-docked]")) {
    kept.push([el, el.scrollTop]);
    el.style.removeProperty("max-height");
    el.removeAttribute("data-docked");
  }
  return kept;
}

/** The part of a card that holds its rows: walk down while one child takes most of the height, then step out of table parts
 *  (a table can't scroll by itself). Only something with several rows counts as a list. */
function listIn(card: HTMLElement, need: number) {
  let el = card;
  for (;;) {
    const kids = [...el.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.offsetHeight > 0);
    const big = kids.reduce<HTMLElement | null>((a, b) => (!a || b.offsetHeight > a.offsetHeight ? b : a), null);
    if (!big || big.offsetHeight < el.offsetHeight * 0.5 || big.offsetHeight - need < MIN_LIST) break;
    el = big;
  }
  while (el !== card && /^(TABLE|THEAD|TBODY|TFOOT|TR|TD|TH)$/.test(el.tagName)) el = el.parentElement!;
  const rows = el.querySelector("tbody")?.children.length ?? el.children.length;
  return rows >= 4 ? el : null;
}

/** Phones and tablets drawing the laptop layout (owner, 2026-12-22): the content area should not scroll as a whole. When it is
 *  longer than the screen, its longest lists (tables, records, transactions) take the height that is left and scroll inside their
 *  own glass card, with their headings pinned (CSS), so the header, tabs and KPI cards stay in view. Charts and forms keep their
 *  size; if the lists can't absorb it all, the area still scrolls for the rest. */
function dockLists(root: HTMLElement, o: ScreenFit) {
  const area = o.scroller ? root.querySelector<HTMLElement>(o.scroller) : null;
  if (!area || !area.clientHeight) return;
  const ratio = () => area.getBoundingClientRect().height / (area.offsetHeight || 1);
  const over = () => (area.scrollHeight - area.clientHeight) * ratio();
  const cards = [...area.querySelectorAll<HTMLElement>(CARDS)]
    .filter((el) => el.offsetParent && !el.parentElement?.closest(CARDS) && !el.matches(".shop-chart-section"))
    .sort((a, b) => b.offsetHeight - a.offsetHeight);
  // Lists outside a card (Accounting's transactions, the customer rows): a block whose children are mostly alike.
  const sig = (e: Element) => `${e.tagName}.${typeof e.className === "string" ? e.className : ""}`;
  const rowLists = [...area.querySelectorAll<HTMLElement>("div, ul, ol, tbody")].filter((e) => {
    if (e === area || e.children.length < 6 || e.offsetHeight < MIN_LIST + 8) return false;
    const counts = new Map<string, number>();
    for (const c of e.children) counts.set(sig(c), (counts.get(sig(c)) ?? 0) + 1);
    return Math.max(...counts.values()) >= e.children.length * 0.7;
  }).sort((a, b) => b.offsetHeight - a.offsetHeight);
  const lists = [...cards.map((card) => listIn(card, 0)), ...rowLists.map((e) => (e.tagName === "TBODY" ? e.closest("table")?.parentElement ?? e : e))];
  for (const list of lists) {
    let left = over();
    if (left < 1) return;
    if (!list || list.closest("form, .inventory-form, [data-docked]") || list.querySelector("[data-docked]")) continue;
    const k = list.getBoundingClientRect().height / (list.offsetHeight || 1);
    const h = list.getBoundingClientRect().height;
    const take = Math.min(left, h - MIN_LIST);
    if (take < 8) continue;
    list.style.maxHeight = `${Math.floor((h - take) / k)}px`;
    list.setAttribute("data-docked", "");
    // Margins below the list can keep some of the overflow: take that too, if the list still has room.
    left = over();
    if (left >= 1) {
      const now = list.getBoundingClientRect().height;
      const more = Math.min(left, now - MIN_LIST);
      if (more >= 1) list.style.maxHeight = `${Math.floor((now - more) / k) - 1}px`;
    }
  }
}

/** Keeps `ref`'s screen filling the viewport with nothing cut off. */
export function useScreenFit(ref: RefObject<HTMLElement | null>, o: ScreenFit) {
  useBeforePaint(() => {
    let frame = 0;
    const set = (root: HTMLElement, z: number) => root.style.setProperty("--fit-zoom", String(+z.toFixed(3)));
    const fit = () => {
      frame = 0;
      const root = ref.current;
      if (!root) return;
      clearFill(root);
      const kept = clearDock(root);
      // The normal size on every app. Shrinking or growing after the page opens made Settings, Accounting
      // and the Dashboard jump to a different size when you clicked between them.
      set(root, 1);
      fillSpare(root, o);
      if (scaled()) dockLists(root, o);
      // A list that was scrolled stays where it was after a refit.
      for (const [el, top] of kept) if (el.hasAttribute("data-docked")) el.scrollTop = top;
      root.setAttribute("data-fitted", "");
    };
    fit();
    const onResize = () => { if (!frame) frame = requestAnimationFrame(fit); };
    window.addEventListener("resize", onResize);
    window.addEventListener("shopbook-prefs", onResize);
    // On the laptop layout drawn on a phone or tablet, a new tab, a filter or rows arriving change the content: fit it again.
    // Only added and removed elements count, never style changes, so the fit itself can't set it off.
    const content = o.scroller ? ref.current?.querySelector(o.scroller) : null;
    const watch = content ? new MutationObserver(() => { if (scaled()) onResize(); }) : null;
    if (content) watch!.observe(content, { childList: true, subtree: true });
    return () => {
      watch?.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("shopbook-prefs", onResize);
      if (frame) cancelAnimationFrame(frame);
    };
    // The options are fixed per screen; refits come from the observers above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref.current]);
}
