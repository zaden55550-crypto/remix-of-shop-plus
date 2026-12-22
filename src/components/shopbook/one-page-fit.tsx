// Mounted once in __root: keeps Log In, Create Account, Plans and Business Setup (and their windows) on one screen (src/lib/one-page.ts),
// and on a phone held upright tells Setup's visitor, in English and Kiswahili, that turning the phone sideways gives the better view
// (owner, 2026-11-24: the page stays usable upright; the tip can be closed).
import { useEffect, useLayoutEffect, useState } from "react";

const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;
import { RotateCw } from "lucide-react";
import { useRouterState } from "@tanstack/react-router";
import { useLanguage } from "@/hooks/use-language";
import { fitOnePage, isOnePageRoute, phoneUpright } from "@/lib/one-page";
import { scaledLaptopLayout } from "@/lib/laptop-view";
import { HINT_DURATION_MS } from "@/components/shopbook/first-time-hint";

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
  return <TurnSideways pathname={pathname} />;
}

/** Both languages always (owner, 2026-11-24): many owners haven't changed the language yet when they first reach Setup. */
export const TURN_SIDEWAYS_SW = "Geuza simu yako ilale upande kwa mwonekano bora";
function TurnSideways({ pathname }: { pathname: string }) {
  const { tr, language } = useLanguage();
  const [upright, setUpright] = useState(false);
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    try { setClosed(sessionStorage.getItem("zakrio.setupTilt") === "1"); } catch { /* show */ }
    const f = () => setUpright((pathname === "/setup" || scaledLaptopLayout()) && phoneUpright());
    f(); window.addEventListener("resize", f); window.addEventListener("orientationchange", f);
    window.addEventListener("dq-viewport-settled", f);
    return () => { window.removeEventListener("resize", f); window.removeEventListener("orientationchange", f); window.removeEventListener("dq-viewport-settled", f); };
  }, [pathname]);
  const close = () => { try { sessionStorage.setItem("zakrio.setupTilt", "1"); } catch { /* this visit only */ } setClosed(true); };
  useEffect(() => {
    if (!upright || closed) return;
    const timer = window.setTimeout(close, HINT_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [upright, closed]);
  if (!upright || closed) return null;
  return <div className="turn-sideways" role="status">
    <RotateCw aria-hidden />
    <div className="turn-sideways-text">
      <b>{language === "Swahili" ? TURN_SIDEWAYS_SW : tr("Turn your phone sideways for the best view")}</b>
      <span lang={language === "Swahili" ? "en" : "sw"}>{language === "Swahili" ? "Turn your phone sideways for the best view" : TURN_SIDEWAYS_SW}</span>
    </div>
    <button type="button" onClick={close}>{tr("OK")}</button>
  </div>;
}
