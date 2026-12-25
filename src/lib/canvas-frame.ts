// The laptop picture on every device that can't show it by itself (owner, 2026-12-22). A desktop browser in a narrow window
// (Lovable's mobile preview, phone simulators, a small window) ignores the page's viewport setting and would stack the app in its
// phone design; a phone or tablet held upright is far taller than a laptop screen, so the laptop layout came out stretched. In both
// cases the window loads the app inside a frame shaped like a laptop screen: 1280px wide and as tall as this screen is when held
// sideways (or the window itself, when it is wider than tall). The frame is shrunk to the window's width and fills its height; held
// upright, the screens stretch their rows to the extra height, and a phone held sideways shows the laptop picture as it is. Turning the phone
// only resizes the frame; nothing reloads. The app runs only inside the frame, never twice. Log In, Create Account and the other
// pages with their own phone design leave the frame and load normally.
import { CANVAS_NAME, LAPTOP_WIDTH, insideCanvas, keepsPhoneDesign, laptopViewWanted, previousLayout } from "@/lib/laptop-view";

const NARROW = 1100;
type CanvasMessage = { type: "dq-canvas-path" | "dq-canvas-leave"; href: string; title?: string };

const touch = () => !!window.matchMedia?.("(pointer: coarse)").matches;

/** Whether this window should draw the app in the frame. */
export function canvasWanted(pathname = typeof window === "undefined" ? "/" : window.location.pathname) {
  if (typeof window === "undefined" || insideCanvas() || previousLayout() || keepsPhoneDesign(pathname)) return false;
  const mouse = !!window.matchMedia?.("(pointer: fine)").matches && !touch();
  // Phones and tablets: whenever they would draw the laptop layout (laptop-view.ts).
  return mouse ? window.innerWidth < NARROW : laptopViewWanted(pathname);
}

/** The frame's size in its own pixels, its scale, and how far down it sits. */
export function canvasBox() {
  const w = window.innerWidth, h = window.innerHeight;
  const scale = w / LAPTOP_WIDTH;
  // The frame always fills the window's height (owner, 2026-12-22). Upright, the laptop arrangement is stretched taller inside
  // it: the Dashboard's cards and rows grow to share the height (UPRIGHT CANVAS in dashboard-laptop-reference.css), so it
  // shows what a laptop shows, only taller, instead of a short laptop picture with space above and below.
  const height = h / scale;
  return { width: LAPTOP_WIDTH, height, scale, top: Math.max(0, (h - height * scale) / 2) };
}

const here = () => window.location.pathname + window.location.search + window.location.hash;

/** Moves this window into the frame, but never round and round: a third move within 10 seconds is refused, so a page that can't
 *  decide whether it belongs in the frame stays where it is instead of reloading again and again (owner, 2026-12-22). Leaving the
 *  frame is counted too but always happens, so a loop always ends outside the frame, drawn normally. */
const HOPS = "dq.canvasHops";
function hop(href: string) {
  let list: number[] = [];
  try { list = (JSON.parse(sessionStorage.getItem(HOPS) || "[]") as number[]).filter((t) => Date.now() - t < 10_000); } catch { /* none kept */ }
  if (list.length >= 2) return false;
  try { sessionStorage.setItem(HOPS, JSON.stringify([...list, Date.now()])); } catch { /* storage blocked: still move once */ }
  window.location.assign(href);
  return true;
}

/** Shows the page again after the head script hid it while this was decided (__root.tsx). */
export function revealPage() {
  if (typeof document !== "undefined") document.getElementById("dq-canvas-hide")?.remove();
}

/** Shows the page after the head script hid its first paint until the app had applied its size and fitting (__root.tsx). */
export function revealBoot() {
  if (typeof document !== "undefined") document.getElementById("dq-boot-hide")?.remove();
}

/** Puts the frame on the page and keeps it sized and in step with the window. */
export function startCanvas(host: HTMLElement) {
  const frame = document.createElement("iframe");
  frame.name = CANVAS_NAME;
  frame.title = document.title || "DataQuill Solutions";
  frame.src = here();
  frame.setAttribute("allow", "clipboard-read; clipboard-write; camera; microphone; fullscreen; geolocation; web-share");
  const size = () => {
    const box = canvasBox();
    frame.style.cssText = `position:fixed;left:0;top:${box.top}px;z-index:2147483647;margin:0;border:0;display:block;background:transparent;width:${box.width}px;height:${box.height}px;transform:scale(${box.scale});transform-origin:0 0;`;
  };
  size();
  document.documentElement.classList.add("canvas-host");
  const style = document.createElement("style");
  // overscroll-behavior: none stops a phone's pull-down-to-refresh, which a swipe at the top of a list inside the frame set off
  // (the page kept reloading while scrolling); the fixed body stops the window itself from being dragged.
  style.textContent = "html.canvas-host,html.canvas-host body{margin:0;height:100%;overflow:hidden;overscroll-behavior:none;background:#0b1630}html.canvas-host body{position:fixed;inset:0}html.canvas-host body::before,html.canvas-host body::after{display:none!important}";
  document.head.appendChild(style);
  host.appendChild(frame);
  revealPage();
  revealBoot();
  let frameId = 0;
  const refit = () => {
    cancelAnimationFrame(frameId);
    // A phone or tablet always keeps the frame (its address bar showing or hiding is a resize too); only a desktop window that
    // grew wide enough leaves it.
    frameId = requestAnimationFrame(() => { if (touch() || canvasWanted() || !hop(here())) size(); });
  };
  window.addEventListener("resize", refit);
  window.addEventListener("orientationchange", refit);
  window.addEventListener("message", (e: MessageEvent<CanvasMessage>) => {
    if (e.origin !== window.location.origin || e.source !== frame.contentWindow || !e.data || typeof e.data !== "object") return;
    if (e.data.type === "dq-canvas-path") {
      if (e.data.href !== here()) history.replaceState(null, "", e.data.href);
      if (e.data.title) document.title = e.data.title;
    } else if (e.data.type === "dq-canvas-leave") {
      // Never "leave" to a page that would put this window straight back into the frame: that reloaded the page every two
      // seconds (Dashboard → Log In while signed out, in VS Code's preview pane). Such a page stays drawn inside the frame.
      let path = e.data.href;
      try { path = new URL(e.data.href, window.location.origin).pathname; } catch { /* keep the href */ }
      if (canvasWanted(path)) return;
      hop(e.data.href) || window.location.assign(e.data.href);
    }
  });
}

/** Replaces the server-drawn page with the frame, without starting the app here (src/client.tsx). */
export function mountCanvas() {
  document.body.replaceChildren();
  startCanvas(document.body);
}

/** Run on every page change inside the app: keeps the outer address in step, hands pages with their own phone design back to the
 *  window, and puts a narrow desktop window that reached an app page (after logging in) into the frame. */
export function followCanvas(pathname: string) {
  if (typeof window === "undefined") return;
  if (insideCanvas()) {
    // A redirect (Dashboard → Log In while signed out) reaches here before the address bar has changed: send the page being
    // opened, not the one being left, or the window reloads the old page and the frame redirects again, round and round.
    const href = window.location.pathname === pathname ? here() : pathname;
    const message: CanvasMessage = keepsPhoneDesign(pathname) ? { type: "dq-canvas-leave", href } : { type: "dq-canvas-path", href, title: document.title };
    window.parent.postMessage(message, window.location.origin);
    // The new page sets its title just after this: send it again once it has.
    if (message.type === "dq-canvas-path") window.setTimeout(() => window.parent.postMessage({ ...message, href: here(), title: document.title }, window.location.origin), 400);
  } else if (canvasWanted(pathname)) hop(here());
}
