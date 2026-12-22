// Mounted once in __root: keeps Log In, Create Account, Plans and Business Setup (and their windows) on one screen (src/lib/one-page.ts).
import { useEffect, useLayoutEffect } from "react";

const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;
import { useRouterState } from "@tanstack/react-router";
import { fitOnePage, isOnePageRoute } from "@/lib/one-page";

export function OnePageFit() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const on = isOnePageRoute(pathname);
  // Fit once before paint, at the size the page already has. Resetting to full size after paint made
  // Log In and Create Account flash large and then shrink.
  useBeforePaint(() => {
    if (!on) return;
    fitOnePage(false);
    const grow = () => fitOnePage(true);
    window.addEventListener("resize", grow);
    window.addEventListener("orientationchange", grow);
    window.addEventListener("dq-viewport-settled", grow);
    // Fit again when the page's fonts arrive and when its content changes (cards rendering, a window opening): fitting only
    // before the first paint left Plans on a phone held sideways part-fitted, its buttons hanging out of the cards.
    let frame = 0;
    const again = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; fitOnePage(false); }); };
    void document.fonts?.ready.then(again);
    const watch = new MutationObserver(again);
    watch.observe(document.body, { childList: true, subtree: true });
    return () => { watch.disconnect(); cancelAnimationFrame(frame); window.removeEventListener("resize", grow); window.removeEventListener("orientationchange", grow); window.removeEventListener("dq-viewport-settled", grow); };
  }, [on, pathname]);
  // No "turn your phone sideways" tip any more (owner, 2026-12-22): the page shows at once, upright or sideways.
  return null;
}
