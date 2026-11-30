// Laptop view on every screen (owner, 2026-11-23): phones and iPads show the app screens exactly as a laptop does (the one-page
// Setup, the Dashboard and every app), only smaller. The page is laid out at LAPTOP_WIDTH CSS pixels and the browser shrinks it to
// the screen, so every laptop layout rule applies unchanged; pinch-zoom still works. Log In, Create Account and the public pages
// keep their own phone design. A device can opt out with localStorage "shopbook.phoneLayout" = "1".
export const LAPTOP_WIDTH = 1280;
const DEVICE = "width=device-width, initial-scale=1, viewport-fit=cover";
const OWN_PHONE_DESIGN = ["/", "/signup", "/terms", "/privacy", "/welcome", "/plans", "/apps", "/dashboard"];
/** Phones (owner, 2026-11-26): the laptop layout of every app, laid out a little narrower so it reads closer. 1100 is the narrowest
 *  width where every laptop layout still applies. */
export const PHONE_LAPTOP_WIDTH = 900;
const isPhone = () => Math.min(window.screen.width, window.screen.height) < 600;

/** Pages that keep their own phone layout instead of the shrunk laptop one. */
export function keepsPhoneDesign(pathname: string) {
  // Dashboard keeps the existing phone design; tablets use the 1280px laptop canvas.
  if (pathname === "/dashboard" && typeof window !== "undefined" && !isPhone()) return false;
  return OWN_PHONE_DESIGN.includes(pathname) || pathname.startsWith("/auth") || pathname.startsWith("/shop/") || pathname.startsWith("/invite");
}

/** The screen's width in CSS pixels for its current orientation, whatever the page's viewport is set to. */
function deviceWidth() {
  const a = window.screen.width, b = window.screen.height;
  const landscape = window.matchMedia?.("(orientation: landscape)").matches ?? a > b;
  return landscape ? Math.max(a, b) : Math.min(a, b);
}

export function laptopViewWanted(pathname: string) {
  if (typeof window === "undefined" || keepsPhoneDesign(pathname)) return false;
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
  const on = laptopViewWanted(pathname);
  // The scale is given exactly (screen width / layout width), so a phone applies it at once instead of zooming in steps.
  const layout = isPhone() ? PHONE_LAPTOP_WIDTH : LAPTOP_WIDTH;
  const content = on ? `width=${layout}, initial-scale=${+(deviceWidth() / layout).toFixed(4)}, viewport-fit=cover` : DEVICE;
  const html = document.documentElement;
  html.classList.toggle("phone-device", isPhone());
  html.classList.toggle("laptop-view", on);
  if (meta.content === content) return false;
  // Back to Applications on a phone leaves the shrunk laptop width. The browser changes that width over several
  // frames, and showing the page during those frames makes the tiles jump size. Keep it hidden until the phone
  // width has stayed still, then size it once.
  html.classList.add("vp-switching");
  meta.content = content;
  const want = on ? layout : deviceWidth();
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
