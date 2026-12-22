import { useLayoutEffect, useRef } from "react";
import { scaledLaptopLayout } from "@/lib/laptop-view";

// All transaction cells are fitted together in one pass (2026-11-30): measuring each cell by itself forced up to four page layouts
// per cell, and with ~200 cells on a big Dashboard Chrome stopped responding. Now every cell is reset, read, set and read again
// as a group, so the whole table costs two layouts. One shared ResizeObserver replaces one per cell.
const LAPTOP = "(min-width: 1100px) and (pointer: fine) and (hover: hover)";
const cells = new Set<HTMLElement>();
const pending = new Set<HTMLElement>();
const fittedWidth = new WeakMap<HTMLElement, number>();
let queued = false, frame = 0;

function fitAll() {
  queued = false; frame = 0;
  const list = [...pending].filter((c) => c.isConnected);
  pending.clear();
  if (!list.length) return;
  // Write: clear earlier fits.
  for (const c of list) c.style.removeProperty("--tx-fitted-size");
  const laptop = scaledLaptopLayout() || !!window.matchMedia?.(LAPTOP).matches;
  if (!laptop) { for (const c of list) fittedWidth.set(c, c.clientWidth); return; }
  // Read (one layout): each cell's natural size.
  const base = list.map((c) => parseFloat(getComputedStyle(c).fontSize) || parseFloat(getComputedStyle(c.parentElement!).fontSize) || 0);
  const width = list.map((c) => c.clientWidth);
  // Read (same layout): what each needs at its natural size. Pinning every cell to the size it already had changed nothing on
  // screen (each rule's fallback is that same size) but cost a second full-page layout on every tab click (2026-12-21).
  const needed = list.map((c) => c.scrollWidth);
  // Write: shrink only the ones that overflow.
  list.forEach((c, i) => {
    if (base[i] && width[i] && needed[i]! > width[i]!) c.style.setProperty("--tx-fitted-size", `${Math.max(4, base[i]! * (width[i]! - 2) / needed[i]!).toFixed(2)}px`);
    fittedWidth.set(c, width[i]!);
  });
}
/** Right away (still before paint) for newly mounted cells; on the next frame for resizes. */
function queue(cell: HTMLElement, now: boolean) {
  pending.add(cell);
  if (now) { if (!queued) { queued = true; queueMicrotask(fitAll); } return; }
  if (!frame && !queued) frame = requestAnimationFrame(fitAll);
}
let observer: ResizeObserver | null = null;
const onResize = () => { for (const c of cells) queue(c, false); };
function watch(cell: HTMLElement) {
  if (!cells.size) window.addEventListener("resize", onResize);
  cells.add(cell);
  if (typeof ResizeObserver !== "undefined") {
    observer ??= new ResizeObserver((entries) => { for (const e of entries) { const c = e.target as HTMLElement; if (c.clientWidth !== fittedWidth.get(c)) queue(c, false); } });
    observer.observe(cell);
  }
}
function unwatch(cell: HTMLElement) {
  cells.delete(cell); pending.delete(cell); observer?.unobserve(cell);
  if (!cells.size) { window.removeEventListener("resize", onResize); if (frame) cancelAnimationFrame(frame); frame = 0; }
}

/** Preserve the full value while fitting a laptop transaction cell; touch layouts are unchanged. */
export function DashboardFitCell({ className, text, inTable = false }: { className: string; text: string; inTable?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const cell = ref.current;
    if (!cell) return;
    watch(cell);
    queue(cell, true);
    return () => unwatch(cell);
  }, [text]);
  return <span ref={ref} role={inTable ? undefined : "cell"} className={`dash-tx-fit ${className}`} title={text}>{text}</span>;
}
