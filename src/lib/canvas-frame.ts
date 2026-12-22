// The laptop layout in a narrow desktop window (owner, 2026-12-22): Lovable's mobile preview, phone simulators and small browser
// windows. A phone or tablet honours the page's viewport setting and draws the 1280px laptop layout itself (laptop-view.ts), but a
// desktop browser ignores that setting and measures every layout rule at the window's own width, so the app there would stack in
// its phone design. Instead the window loads the app inside a 1280px-wide frame and shrinks the frame to fit, exactly as a phone
// shrinks the page; the app runs only inside the frame, never twice. Log In, Create Account and the other pages with their own
// phone design leave the frame and load normally.
import { CANVAS_NAME, LAPTOP_WIDTH, insideCanvas, keepsPhoneDesign, previousLayout } from "@/lib/laptop-view";

const NARROW = 1100;
type CanvasMessage = { type: "dq-canvas-path" | "dq-canvas-leave"; href: string; title?: string };

/** Whether this window should draw the app in the frame. */
export function canvasWanted(pathname = typeof window === "undefined" ? "/" : window.location.pathname) {
  if (typeof window === "undefined" || insideCanvas() || previousLayout() || keepsPhoneDesign(pathname)) return false;
  const mouse = !!window.matchMedia?.("(pointer: fine)").matches && !window.matchMedia?.("(pointer: coarse)").matches;
  return mouse && window.innerWidth < NARROW;
}

const here = () => window.location.pathname + window.location.search + window.location.hash;

/** Replaces the page with the frame (called instead of starting the app, src/client.tsx). */
export function mountCanvas() {
  const frame = document.createElement("iframe");
  frame.name = CANVAS_NAME;
  frame.title = document.title || "DataQuill Solutions";
  frame.src = here();
  frame.setAttribute("allow", "clipboard-read; clipboard-write; camera; microphone; fullscreen; geolocation; web-share");
  const size = () => {
    const scale = window.innerWidth / LAPTOP_WIDTH;
    frame.style.cssText = `position:fixed;left:0;top:0;margin:0;border:0;display:block;background:transparent;width:${LAPTOP_WIDTH}px;height:${window.innerHeight / scale}px;transform:scale(${scale});transform-origin:0 0;`;
  };
  size();
  const html = document.documentElement;
  html.classList.add("canvas-host");
  html.style.visibility = "";
  const style = document.createElement("style");
  style.textContent = "html.canvas-host,html.canvas-host body{margin:0;height:100%;overflow:hidden;background:#0b1630}html.canvas-host body::before,html.canvas-host body::after{display:none!important}";
  document.head.appendChild(style);
  document.body.replaceChildren(frame);
  let frameId = 0;
  window.addEventListener("resize", () => {
    cancelAnimationFrame(frameId);
    frameId = requestAnimationFrame(() => (canvasWanted() ? size() : window.location.assign(here())));
  });
  window.addEventListener("message", (e: MessageEvent<CanvasMessage>) => {
    if (e.origin !== window.location.origin || e.source !== frame.contentWindow || !e.data || typeof e.data !== "object") return;
    if (e.data.type === "dq-canvas-path") {
      if (e.data.href !== here()) history.replaceState(null, "", e.data.href);
      if (e.data.title) document.title = e.data.title;
    } else if (e.data.type === "dq-canvas-leave") window.location.assign(e.data.href);
  });
}

/** Run on every page change inside the app: keeps the outer address in step, hands pages with their own phone design back to the
 *  window, and puts a narrow desktop window that reached an app page (after logging in) into the frame. */
export function followCanvas(pathname: string) {
  if (typeof window === "undefined") return;
  if (insideCanvas()) {
    const message: CanvasMessage = keepsPhoneDesign(pathname) ? { type: "dq-canvas-leave", href: here() } : { type: "dq-canvas-path", href: here(), title: document.title };
    window.parent.postMessage(message, window.location.origin);
    // The new page sets its title just after this: send it again once it has.
    if (message.type === "dq-canvas-path") window.setTimeout(() => window.parent.postMessage({ ...message, title: document.title }, window.location.origin), 400);
  } else if (canvasWanted(pathname)) window.location.assign(here());
}
