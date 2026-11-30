// The Dashboard stays at its own size. Scaling the page with zoom piled the payment
// figures on top of each other, so this only clears a zoom left from an earlier visit.
// Recent Transactions keeps its own scroll. The page itself does not scroll.
import { useEffect, useLayoutEffect, type RefObject } from "react";

const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function useFitFont(ref: RefObject<HTMLElement | null>, o: { scroller: string; min?: number }) {
  useBeforePaint(() => {
    let frame = 0;
    const fit = () => {
      frame = 0;
      const root = ref.current;
      if (!root) return;
      root.style.removeProperty("--d-fs");
      root.removeAttribute("data-scroll");
      const area = root.querySelector<HTMLElement>(o.scroller);
      const tx = area?.querySelector<HTMLElement>(".dash-tx");
      if (area) {
        for (const name of ["zoom", "height", "flex", "max-height", "overflow"]) area.style.removeProperty(name);
      }
      tx?.style.removeProperty("min-height");
      root.setAttribute("data-fitted", "");
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(fit); };
    fit();
    window.addEventListener("resize", schedule);
    window.addEventListener("shopbook-prefs", schedule);
    return () => {
      window.removeEventListener("resize", schedule);
      window.removeEventListener("shopbook-prefs", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref.current]);
}
