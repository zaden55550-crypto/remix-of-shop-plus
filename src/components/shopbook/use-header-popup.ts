import { useLayoutEffect, useRef } from "react";

/** Bound the open menu in viewport pixels, even when the app has its own zoom. */
export function useHeaderPopup(open: boolean, close: () => void) {
  const panel = useRef<HTMLDivElement>(null);
  const dismiss = useRef(close);
  useLayoutEffect(() => { dismiss.current = close; });
  useLayoutEffect(() => {
    const el = panel.current;
    if (!open || !el) return;
    const host = el.parentElement;
    const trigger = host?.querySelector<HTMLElement>(":scope > button[aria-expanded]");
    const place = () => {
      for (const prop of ["max-width","max-height","translate"]) el.style.removeProperty(prop);
      const zoom = el.getBoundingClientRect().width / el.offsetWidth || 1;
      const gap = 8;
      const width = document.documentElement.clientWidth;
      if (!width) return;
      if (el.getBoundingClientRect().width > width - 2 * gap)
        el.style.setProperty("max-width", (width - 2 * gap) / zoom + "px", "important");
      const rect = el.getBoundingClientRect();
      const dx = Math.min(Math.max(0, gap - rect.left), width - gap - rect.right);
      if (dx) el.style.setProperty("translate", dx / zoom + "px 0", "important");
      const room = (window.innerHeight - rect.top - gap) / zoom;
      const limit = parseFloat(getComputedStyle(el).maxHeight);
      if (room > 0 && (!Number.isFinite(limit) || room < limit)) {
        el.style.setProperty("max-height", Math.floor(room) + "px", "important");
      }
      el.style.setProperty("overflow-y", "auto", "important");
      el.style.overscrollBehavior = "contain";
    };
    const outside = (event: Event) => {
      if (event.target instanceof Node && !host?.contains(event.target)) dismiss.current();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      dismiss.current();
      trigger?.focus({ preventScroll: true });
    };
    place();
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", place);
    window.addEventListener("shopbook-prefs", place);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", place);
      window.removeEventListener("shopbook-prefs", place);
    };
  }, [open]);
  return panel;
}
