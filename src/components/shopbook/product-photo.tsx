// Know a product by its photo (owner, 2026-12-25): Add Product's Take photo (phone camera, or the laptop webcam in a window) and
// Choose image (a picture already on the device; drop and paste work too) send the photo at once; the
// server's AI says what it is and checks online for it (src/lib/ai/product-photo.functions.ts), and the form is filled for the
// owner to check. Nothing is saved until Save Product. The panel shows what was found: whether it was checked online, the usual
// price found online (used as the selling price only when the owner taps it), a category or brand the shop doesn't have yet
// (created only when tapped, through the normal register step), a product already in the shop, and the pages it came from.
import { useEffect, useRef, useState } from "react";
import { Camera, ExternalLink, Globe, ImageUp, Sparkles } from "lucide-react";
import { GlassPage } from "@/components/shopbook/glass-page";
import { toast } from "sonner";
import { identifyProductPhoto, type ProductGuess } from "@/lib/ai/product-photo.functions";
import * as erp from "@/lib/erp";
import { store } from "@/lib/shopbook";
import { shrinkPhoto } from "@/lib/photo-shrink";

type Tr = (t: string) => string;

/** Plain-words reason when the photo can't be identified. */
function problem(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/limit reached/i.test(m)) return "Photo limit reached for today. Type the product in, or try again tomorrow.";
  if (/fetch|network|failed to|offline/i.test(m)) return "Connect to the internet to identify products from photos";
  if (/AI isn't set up/i.test(m)) return "AI isn't set up on the server";
  if (/image/i.test(m)) return m;
  return "The product could not be identified. Try a clearer photo of the front of the packet.";
}

/** True on phones and tablets, where the browser's own camera opens straight from a file input. */
const touchDevice = () => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches === true;

/** Laptop and desktop webcam (owner, 2026-12-26): a live view in a small window; Capture sends the picture at once. */
function CameraWindow({ tr, onShot, onClose }: { tr: Tr; onShot: (image: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false), [error, setError] = useState("");
  useEffect(() => {
    let stream: MediaStream | null = null, live = true;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false })
      .then((got) => {
        if (!live) { got.getTracks().forEach((t) => t.stop()); return; }
        stream = got;
        if (video.current) { video.current.srcObject = got; void video.current.play().then(() => setReady(true)).catch(() => setReady(true)); }
      })
      .catch(() => setError("The camera could not be opened. Allow camera access, or choose an image instead."));
    // The camera light goes off the moment the window closes.
    return () => { live = false; stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  const capture = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
    onShot(c.toDataURL("image/jpeg", 0.85));
  };
  return (
    <GlassPage narrow label={tr("Take photo")} onClose={onClose}>
      <div className="pp-camera">
        <h3>{tr("Take photo")}</h3>
        {error ? <p className="pp-warn">{tr(error)}</p> : <video ref={video} playsInline muted aria-label={tr("Camera")} />}
        <div className="pp-camera-actions">
          <button type="button" className="pw-btn">{tr("Cancel")}</button>
          {!error && <button type="button" className="pw-btn is-primary" disabled={!ready} onClick={capture}><Camera aria-hidden />{tr("Capture")}</button>}
        </div>
      </div>
    </GlassPage>
  );
}

export function PhotoIdentifyButton({ s, units, tr, onFound }: { s: erp.ErpState; units: string[]; tr: Tr; onFound: (guess: ProductGuess, photo: string) => void }) {
  const camera = useRef<HTMLInputElement>(null), gallery = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false), [preview, setPreview] = useState(""), [webcam, setWebcam] = useState(false), [over, setOver] = useState(false);
  /** The moment a photo is taken or chosen it is sent and named: no extra step. */
  const identify = async (image: string) => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) { toast.error(tr("Connect to the internet to identify products from photos")); return; }
    setBusy(true); setPreview(image);
    try {
      const acct = store.get();
      const live = <T extends { active?: boolean | undefined; name: string }>(xs: T[]) => xs.filter((x) => x.active !== false).map((x) => x.name);
      const guess = await identifyProductPhoto({ data: {
        image,
        country: acct?.country ?? "",
        currency: acct?.currency ?? "",
        categories: live(s.categories),
        brands: live(s.brands),
        units: [...new Set(["Piece", ...units])].slice(0, 60),
      } });
      onFound(guess, image);
      if (!guess.found) toast(tr("Couldn't tell what this product is. Type its name."));
    } catch (e) { toast.error(tr(problem(e))); } finally { setBusy(false); setPreview(""); }
  };
  const fromFile = async (file?: File | null) => {
    if (!file || busy) return;
    try { await identify(await shrinkPhoto(file)); } catch (e) { toast.error(tr(problem(e))); }
  };
  // Phones open their own camera; laptops show the webcam window; with no camera at all, the image picker opens.
  const takePhoto = () => {
    if (touchDevice() || !navigator.mediaDevices?.getUserMedia) camera.current?.click();
    else setWebcam(true);
  };
  // A picture copied to the clipboard (Ctrl+V) is identified too, but never text pasted into a field.
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (!file) return;
      e.preventDefault(); void fromFile(file);
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  });
  return (
    <div
      className={over ? "pp-bar is-over" : "pp-bar"}
      onDragOver={(e) => { if ([...e.dataTransfer.items].some((i) => i.type.startsWith("image/"))) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { const file = [...e.dataTransfer.files].find((f) => f.type.startsWith("image/")); setOver(false); if (file) { e.preventDefault(); void fromFile(file); } }}
    >
      <button type="button" className="pw-btn is-primary pp-btn" disabled={busy} onClick={takePhoto}>
        <Camera aria-hidden /><span>{tr("Take photo")}</span>
      </button>
      <button type="button" className="pw-btn pp-btn" disabled={busy} onClick={() => gallery.current?.click()}>
        <ImageUp aria-hidden /><span>{tr("Choose image")}</span>
      </button>
      {busy ? <span className="pp-busy">{preview && <img src={preview} alt="" />}<Sparkles className="pp-spin" aria-hidden />{tr("Identifying product…")}</span>
        : <small>{tr("Take a photo or choose one from this device (or drop or paste it here). It is named at once and checked online; you check the details before saving.")}</small>}
      <input ref={camera} hidden type="file" accept="image/*" capture="environment" onChange={(e) => { void fromFile(e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={gallery} hidden type="file" accept="image/*" onChange={(e) => { void fromFile(e.target.files?.[0]); e.target.value = ""; }} />
      {webcam && <CameraWindow tr={tr} onClose={() => setWebcam(false)} onShot={(image) => { setWebcam(false); void identify(image); }} />}
    </div>
  );
}

export function PhotoGuessPanel({ guess, s, tr, money, newCategory, newBrand, onUsePrice, onCreate, onDismiss }: {
  guess: ProductGuess; s: erp.ErpState; tr: Tr; money: (n: number) => string;
  newCategory: string | null; newBrand: string | null;
  onUsePrice: (price: number) => void; onCreate: (kind: "categories" | "brands", name: string) => void; onDismiss: () => void;
}) {
  const key = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const name = key(guess.name);
  const already = name ? s.products.find((p) => !p.archived && (key(p.name) === name || (guess.barcode && p.barcode === guess.barcode))) : undefined;
  const low = guess.priceLow, high = guess.priceHigh ?? guess.priceLow;
  const usual = low != null && high != null ? Math.round((low + high) / 2) : null;
  return (
    <div className="pp-panel" role="status">
      <div className="pp-line">
        <b>{guess.found ? `${tr("Found")}: ${guess.name}` : tr("Couldn't tell what this product is. Type its name.")}</b>
        {guess.found && <span className={`pp-tag is-${guess.confidence}`}>{tr(guess.confidence === "high" ? "Sure" : guess.confidence === "medium" ? "Fairly sure" : "Not sure: check it")}</span>}
        <span className={guess.checkedOnline ? "pp-tag is-online" : "pp-tag"}><Globe aria-hidden />{tr(guess.checkedOnline ? "Checked online" : "Not checked online")}</span>
        <button type="button" className="pp-x" onClick={onDismiss} aria-label={tr("Hide")}>×</button>
      </div>
      {already && <p className="pp-warn">{tr("Already in your products")}: <b translate="no">{already.name}</b></p>}
      <div className="pp-line">
        {usual != null && <>
          <span>{tr("Usual price online")}: <b>{low === high ? money(low!) : `${money(low!)} – ${money(high!)}`}</b></span>
          <button type="button" className="pw-btn" onClick={() => onUsePrice(usual)}>{tr("Use as selling price")} ({money(usual)})</button>
        </>}
        {guess.found && usual == null && <span>{tr("No shop price found online")}</span>}
        {newCategory && <button type="button" className="pw-btn" onClick={() => onCreate("categories", newCategory)}>+ {tr("New category")}: {newCategory}</button>}
        {newBrand && <button type="button" className="pw-btn" onClick={() => onCreate("brands", newBrand)}>+ {tr("New brand")}: {newBrand}</button>}
      </div>
      {guess.sources.length > 0 && <div className="pp-sources">
        <span>{tr("Sources")}:</span>
        {guess.sources.map((src) => <a key={src.url} href={src.url} target="_blank" rel="noopener noreferrer" data-plain="1" title={src.url}>{src.title}<ExternalLink aria-hidden /></a>)}
      </div>}
    </div>
  );
}
