import { useEffect, useState } from "react";

/** Physical touch devices, not a laptop merely resized to a narrow window. */
export function compactDashboardWanted() {
  if (typeof window === "undefined") return false;
  const { width, height } = window.screen;
  const ua = window.navigator.userAgent;
  // iPadOS can identify as Macintosh; Windows touch laptops must keep the laptop layout.
  const mobile = /iPhone|iPad|iPod|Android/i.test(ua) || (/Macintosh/i.test(ua) && window.navigator.maxTouchPoints > 1);
  return mobile && Math.min(width, height) < 1100 && Math.max(width, height) <= 1400;
}
export function useCompactDashboard() {
  const [compact, setCompact] = useState(compactDashboardWanted);
  useEffect(() => {
    const update = () => setCompact(compactDashboardWanted());
    update(); window.addEventListener("resize", update); window.addEventListener("orientationchange", update);
    return () => { window.removeEventListener("resize", update); window.removeEventListener("orientationchange", update); };
  }, []);
  return compact;
}
