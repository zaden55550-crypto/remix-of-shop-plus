import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ScanLine, Search, X } from "lucide-react";
import { ShopButton } from "@/components/ui/shop-button";
import { store } from "@/lib/shopbook";
import * as erp from "@/lib/erp";
import { scopeToBusiness, scopeToShop } from "@/lib/shop-scope";

type Tr = (t: string) => string;
export const inputCls = "h-11 w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary";
const serverSnapshot = erp.empty();
const readServerSnapshot = () => serverSnapshot;
export function useErp() {
  const [s, set] = useState<erp.ErpState>(() => erp.load());
  useEffect(() => { set(erp.load()); return erp.subscribe(() => set(erp.load())); }, []);
  return s;
}
/** What an app screen shows: the active business's records, then the shop chosen on this device, or all shops together.
 *  Imports and backups use useErp, which is always everything. `selling`: a till works at one shop, so with all shops
 *  showing it shows the business's default shop (the first business's main shop), where the sale would be recorded. */
export const businessView = (s: erp.ErpState) => scopeToBusiness(s, erp.activeBusiness(s));
const shopForView = (s: erp.ErpState, selling: boolean) => {
  const another = erp.activeBusiness(s) !== erp.MAIN_BUSINESS;
  return erp.selectedShop(s) ?? (selling && (another || s.locations.some((l) => l.id !== erp.MAIN_LOCATION)) ? erp.defaultShop(s) : null);
};
const shopSnapshots = new WeakMap<erp.ErpState, Map<string, erp.ErpState>>();
export const shopView = (s: erp.ErpState, selling = false) => {
  const shop = shopForView(s, selling);
  if (!shop || store.get()?.staff) return s;
  let views = shopSnapshots.get(s);
  if (!views) { views = new Map(); shopSnapshots.set(s, views); }
  const cached = views.get(shop);
  if (cached) return cached;
  const view = scopeToShop(s, shop);
  views.set(shop, view);
  return view;
};

let businessSnapshot: { source: erp.ErpState; business: string; view: erp.ErpState } | undefined;
function readBusinessSnapshot() {
  const source = erp.readSnapshot(), business = erp.activeBusiness(source);
  if (businessSnapshot?.source !== source || businessSnapshot.business !== business) {
    businessSnapshot = { source, business, view: scopeToBusiness(source, business) };
  }
  return businessSnapshot.view;
}
export function useShopErp(selling = false) {
  return useSyncExternalStore(erp.subscribe, () => shopView(readBusinessSnapshot(), selling), readServerSnapshot);
}
/** The active business across all its shops: what Settings lists (its locations, its people), without another business's records. */
export function useBusinessErp() {
  return useSyncExternalStore(erp.subscribe, readBusinessSnapshot, readServerSnapshot);
}
// ---------- Shared search + scan (reused by Sales/POS/Purchases later) ----------
export function ProductSearch({ q, setQ, onScan, tr, scanOnOpen = false }: { q: string; setQ: (v: string) => void; onScan: (code: string) => void; tr: Tr; scanOnOpen?: boolean }) {
  const [scan, setScan] = useState(scanOnOpen);
  return (
    <>
      <div className="shop-input-box flex items-center gap-2 rounded-xl border border-border bg-card px-3">
        <Search className="h-4 w-4 text-muted-foreground" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search product...")} className="h-11 flex-1 bg-transparent text-sm outline-none" />
        <button onClick={() => setScan(true)} className="flex items-center gap-1 text-xs font-bold text-primary"><ScanLine className="h-4 w-4" />{tr("SCAN")}</button>
      </div>
      {scan && <Scanner tr={tr} onClose={() => setScan(false)} onCode={(c) => { setScan(false); onScan(c); }} />}
    </>
  );
}

export function Scanner({ onCode, onClose, tr }: { onCode: (c: string) => void; onClose: () => void; tr: Tr }) {
  const video = useRef<HTMLVideoElement>(null);
  const [manual, setManual] = useState("");
  const [camOk, setCamOk] = useState(true);
  const [denied, setDenied] = useState(false);
  const cb = useRef(onCode); cb.current = onCode;
  useEffect(() => {
    let stream: MediaStream | null = null; let stop = false;
    type Det = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera");
        // Asks the phone for camera permission only now, when the user chose to scan.
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        if (!video.current) return;
        video.current.srcObject = stream; await video.current.play();
        const Native = (window as unknown as { BarcodeDetector?: new () => Det }).BarcodeDetector;
        const det: Det = Native ? new Native() : new (await import("barcode-detector/ponyfill")).BarcodeDetector() as unknown as Det;
        const tick = async () => {
          if (stop || !video.current) return;
          try { const r = await det.detect(video.current); if (r[0]?.rawValue) { if (navigator.vibrate) navigator.vibrate(60); cb.current(r[0].rawValue); return; } } catch { /* keep scanning */ }
          setTimeout(tick, 150);
        };
        tick();
      } catch (e) { setDenied(e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError")); setCamOk(false); }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <div className="glass-scrim fixed inset-0 z-50 grid place-items-center px-6" onClick={onClose}>
      <div className="glass-card w-full max-w-sm rounded-2xl border border-border bg-card p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between"><p className="font-semibold">{tr("Scan barcode")}</p><button onClick={onClose} aria-label={tr("Close")}><X className="h-5 w-5" /></button></div>
        {camOk ? <video ref={video} playsInline muted className="aspect-video w-full rounded-xl bg-muted object-cover" />
          : <p className="mb-2 text-xs text-muted-foreground">{tr(denied ? "Camera permission is needed for barcode scanning. Allow camera access in your browser settings, or type the barcode or search instead." : "Camera scanning isn't available on this device. Type the barcode instead.")}</p>}
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (manual.trim()) onCode(manual.trim()); }}>
          <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder={tr("Barcode")} className={inputCls} />
          <ShopButton className="h-11 w-24">{tr("OK")}</ShopButton>
        </form>
      </div>
    </div>
  );
}

