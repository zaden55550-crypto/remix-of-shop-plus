// Mounted once in __root: keeps Log In, Create Account, Plans and Business Setup (and their windows) on one screen (src/lib/one-page.ts).
import { useEffect, useLayoutEffect } from "react";

const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;
import { useRouterState } from "@tanstack/react-router";
import { fitOnePage, isOnePageRoute } from "@/lib/one-page";

export function OnePageFit() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const on = isOnePageRoute(pathname);
  // Fit before paint. Every fit starts again from full size in the same step (no paint in between, so nothing flashes): fitting
  // only ever shrank, so a page that measured too tall for a moment (arriving at Log In from an app, while the old page was still
  // on screen) stayed drawn at half size for good.
  useBeforePaint(() => {
    if (!on) return;
    fitOnePage(true);
    const grow = () => fitOnePage(true);
    window.addEventListener("resize", grow);
    window.addEventListener("orientationchange", grow);
    window.addEventListener("dq-viewport-settled", grow);
    // Fit again when the page's fonts arrive and when its content changes (cards rendering, a window opening): fitting only
    // before the first paint left Plans on a phone held sideways part-fitted, its buttons hanging out of the cards.
    let frame = 0;
    const again = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; fitOnePage(true); }); };
    void document.fonts?.ready.then(again);
    const watch = new MutationObserver(again);
    watch.observe(document.body, { childList: true, subtree: true });
    return () => { watch.disconnect(); cancelAnimationFrame(frame); window.removeEventListener("resize", grow); window.removeEventListener("orientationchange", grow); window.removeEventListener("dq-viewport-settled", grow); };
  }, [on, pathname]);
  // No "turn your phone sideways" tip any more (owner, 2026-12-22): the page shows at once, upright or sideways.
  return null;
}
