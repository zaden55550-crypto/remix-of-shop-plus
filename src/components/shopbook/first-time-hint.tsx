// First-time tips are shown once per screen and dismiss themselves after a few seconds.
import { useEffect, useState } from "react";
import { useLocation } from "@tanstack/react-router";
import { Lightbulb, X } from "lucide-react";
import { useLanguage } from "@/hooks/use-language";
import { store } from "@/lib/shopbook";
import { useDraggable } from "@/lib/use-draggable";

export const HINTS: Record<string, string> = {
  setup: "Fill in your business name, phone and type, add your shops and warehouses and your staff, then tap Activate.",
  apps: "Every part of your business is an app. Start with POS to sell, Inventory for stock, and Dashboard to see your day.",
  dashboard: "Your day at a glance: sales, money, what needs attention. The bell lists anything to check.",
  pos: "Tap a product to add it to the cart, or scan its barcode. Tap the cart to take payment.",
  inventory: "All your products and stock. Stock In adds goods, Stock Count checks the shelves, Reorder tells you what to buy.",
  sales: "Every sale, customer and payment. Credit book reminds customers who owe; Alerts shows anything suspicious.",
  purchases: "Record what you buy from suppliers. Stock and supplier balances update by themselves.",
  float: "Your money in cash, M-Pesa and the bank, and moves between them.",
  contacts: "Customers, suppliers and other contacts in one place.",
  settings: "Your business details, payment methods, receipts, people and access.",
};
const KEY = "shopbook.hintsSeen";
const seen = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } };
export const HINT_DURATION_MS = 4500;
function rememberHint(page: string) {
  try { localStorage.setItem(KEY, JSON.stringify([...new Set([...seen(), page])])); } catch { /* storage is optional */ }
}

export function FirstTimeHint() {
  const { tr } = useLanguage();
  const { pathname } = useLocation();
  const page = pathname.split("/").filter(Boolean)[0] ?? "";
  const [show, setShow] = useState<string | null>(null);
  const { onClick: _tap, ...drag } = useDraggable("shopbook.dashboardHintSpot", () => {}, true);
  // Read after mount (device storage is never read during the first render); only for a signed-in owner or employee.
  useEffect(() => {
    const saved = seen();
    const showPage = HINTS[page] && store.signedIn() && !saved.includes(page);
    setShow(showPage ? page : null);
    if (!showPage) return;
    const timer = window.setTimeout(() => { rememberHint(page); setShow(null); }, HINT_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [page]);
  if (!show || show !== page) return null;
  const done = () => { rememberHint(show); setShow(null); };
  const dashboard = show === "dashboard";
  return <div className={dashboard ? "first-hint is-dashboard-hint" : "first-hint"} role="status"
    data-moved={dashboard && drag.style ? "true" : undefined}
    style={dashboard ? drag.style : undefined}
    onPointerDown={dashboard ? (event) => { if (!(event.target as Element).closest("button")) drag.onPointerDown(event); } : undefined}
    onPointerMove={dashboard ? drag.onPointerMove : undefined}
    onPointerUp={dashboard ? drag.onPointerUp : undefined}
    onPointerCancel={dashboard ? drag.onPointerCancel : undefined}>
    <Lightbulb aria-hidden className="first-hint-icon" />
    <p>{tr(HINTS[show]!)}</p>
    <button type="button" className="first-hint-ok" onClick={done}>{tr("Got it")}</button>
    <button type="button" className="first-hint-x" aria-label={tr("Close")} onClick={done}><X aria-hidden /></button>
  </div>;
}
