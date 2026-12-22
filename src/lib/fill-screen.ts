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
      // The normal size on every app. Shrinking or growing after the page opens made Settings, Accounting
      // and the Dashboard jump to a different size when you clicked between them.
      set(root, 1);
      fillSpare(root, o);
      root.setAttribute("data-fitted", "");
    };
    fit();
    const onResize = () => { if (!frame) frame = requestAnimationFrame(fit); };
    window.addEventListener("resize", onResize);
    window.addEventListener("shopbook-prefs", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("shopbook-prefs", onResize);
      if (frame) cancelAnimationFrame(frame);
    };
    // The options are fixed per screen; refits come from the observers above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref.current]);
}
