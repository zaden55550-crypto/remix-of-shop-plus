// Keep the previous device layouts available while reviewing the shared laptop layout.
export const LAPTOP_WIDTH = 1280;
const DEVICE = "width=device-width, initial-scale=1, viewport-fit=cover";
const PREVIOUS_LAYOUT_KEY = "shopbook.previousLayout";
const OWN_PHONE_DESIGN = ["/", "/signup", "/terms", "/privacy", "/welcome"];
/** Canvas width used by the previous phone layout. */
export const PHONE_LAPTOP_WIDTH = 900;
const isPhone = () => Math.min(window.screen.width, window.screen.height) < 600;

/** The window name of the 1280px frame a narrow desktop window draws the app in (canvas-frame.ts). */
export const CANVAS_NAME = "dq-canvas";
/** True inside that frame: the page is already 1280px wide, so it is laid out like a phone drawing the laptop layout. */
export const insideCanvas = () => typeof window !== "undefined" && window.name === CANVAS_NAME && window.parent !== window;

export function previousLayout() {
  try { return typeof window !== "undefined" && localStorage.getItem(PREVIOUS_LAYOUT_KEY) === "1"; }
  catch { return false; }
}

export const scaledLaptopLayout = () => typeof document !== "undefined"
  && document.documentElement.classList.contains("scaled-laptop-layout");

/** Pages that keep their own phone layout instead of the shrunk laptop one. */
export function keepsPhoneDesign(pathname: string) {
  if (previousLayout() && (pathname === "/apps" || pathname === "/plans" || (pathname === "/dashboard" && isPhone()))) return true;
  return OWN_PHONE_DESIGN.includes(pathname) || pathname.startsWith("/auth") || pathname.startsWith("/shop/") || pathname.startsWith("/invite");
}

/** The screen's width in CSS pixels for its current orientation, whatever the page's viewport is set to. */
function deviceWidth() {
  const a = window.screen.width, b = window.screen.height;
  const orientation = window.screen.orientation?.type;
  const landscape = orientation ? orientation.startsWith("landscape") : window.matchMedia?.("(orientation: landscape)").matches ?? a > b;
  return landscape ? Math.max(a, b) : Math.min(a, b);
}

export function laptopViewWanted(pathname: string) {
  if (typeof window === "undefined" || keepsPhoneDesign(pathname)) return false;
  if (!previousLayout()) {
    const width = deviceWidth();
    const touch = window.matchMedia?.("(pointer: coarse)").matches;
    return width > 0 && (width < 1100 || !!touch);
  }
  // The dashboard's tablet presentation always uses the restored laptop canvas.
  if (pathname === "/dashboard") return deviceWidth() < 1100;
  try { if (localStorage.getItem("shopbook.phoneLayout") === "1") return false; } catch { /* default: laptop view */ }
  // Selling on a phone held upright (owner, 2026-11-23): POS keeps its own large phone layout so a cashier can read and tap it.
  if (pathname.startsWith("/pos") && Math.min(window.screen.width, window.screen.height) < 600 && deviceWidth() < 600) return false;
  return deviceWidth() < 1100;
}

/** Sets the page's viewport for this route: laptop width on small screens, the device's own width otherwise.
 *  Returns true when the viewport is changing and the page must stay hidden until `onViewportSettled`. */
let switchFrame = 0;
let switchTimer = 0;
let switchToken = 0;
export function applyLaptopView(pathname: string) {
  if (typeof document === "undefined") return false;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!meta) return false;
  const preview = new URLSearchParams(window.location.search).get("layout");
  try {
    if (preview === "previous") localStorage.setItem(PREVIOUS_LAYOUT_KEY, "1");
    if (preview === "laptop") localStorage.removeItem(PREVIOUS_LAYOUT_KEY);
  } catch { /* the browser may block storage */ }
  if (insideCanvas()) {
    // The frame is already the laptop width and its viewport setting is ignored: only the classes change.
    const html = document.documentElement;
    for (const c of ["previous-device-layout", "phone-device", "laptop-view", "vp-switching"]) html.classList.remove(c);
    html.classList.add("scaled-laptop-layout", "laptop-layout", "in-canvas");
    return false;
  }
  const on = laptopViewWanted(pathname);
  // The scale is given exactly (screen width / layout width), so a phone applies it at once instead of zooming in steps.
  const previous = previousLayout();
  const scaled = on && !previous;
  const width = deviceWidth();
  const layout = scaled ? Math.max(width, LAPTOP_WIDTH) : previous && isPhone() ? PHONE_LAPTOP_WIDTH : LAPTOP_WIDTH;
  const content = on && layout !== width ? `width=${layout}, initial-scale=${+(width / layout).toFixed(4)}, viewport-fit=cover` : DEVICE;
  const html = document.documentElement;
  html.classList.toggle("previous-device-layout", previous);
  html.classList.toggle("phone-device", isPhone() && !scaled);
  html.classList.toggle("laptop-view", on && previous);
  html.classList.toggle("scaled-laptop-layout", scaled);
  html.classList.toggle("laptop-layout", scaled || !!window.matchMedia?.("(pointer: fine) and (hover: hover)").matches);
  if (meta.content === content) return false;
  // The browser may take several frames to update the viewport. Reveal after the width settles.
  html.classList.add("vp-switching");
  meta.content = content;
  const want = on ? layout : width;
  const started = performance.now();
  const token = ++switchToken;
  cancelAnimationFrame(switchFrame);
  window.clearTimeout(switchTimer);
  let last = -1, stable = 0;
  const check = () => {
    if (token !== switchToken) return;
    const w = window.innerWidth;
    const close = Math.abs(w - want) <= 2;
    stable = close && w === last ? stable + 1 : 0;
    last = w;
    if ((close && stable >= 3) || performance.now() - started > 400) {
      switchTimer = window.setTimeout(() => {
        if (token !== switchToken) return;
        window.dispatchEvent(new Event("dq-viewport-settled"));
      }, 80);
      return;
    }
    switchFrame = requestAnimationFrame(check);
  };
  switchFrame = requestAnimationFrame(check);
  return true;
}
