// Fresh start: runs before anything reads device storage (src/lib/fresh-start.ts).
import "@/lib/fresh-start";
// A sample shop left open when the browser closed puts the real business back first (sample-shop.ts).
import "@/lib/sample-shop";
import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

// A page file updated while the tab was open can no longer be fetched; reload to get the fresh copy, but at most once a minute
// and twice in all per tab, so a page that keeps failing (a weak phone connection) shows its error instead of reloading forever.
if (typeof window !== "undefined") {
  const KEY = "shopbook.chunk-reloads";
  const reloadOnce = (msg: string) => {
    if (!/dynamically imported module|Importing a module script failed/i.test(msg)) return;
    let list: number[] = [];
    try { list = JSON.parse(sessionStorage.getItem(KEY) || "[]"); } catch { /* none kept */ }
    if (list.length >= 2 || (list.length && Date.now() - list[list.length - 1]! < 60_000)) return;
    try { sessionStorage.setItem(KEY, JSON.stringify([...list, Date.now()])); } catch { return; }
    window.location.reload();
  };
  window.addEventListener("vite:preloadError", () => reloadOnce("dynamically imported module"));
  window.addEventListener("unhandledrejection", e => reloadOnce(String(e.reason?.message ?? e.reason)));
  window.addEventListener("error", e => reloadOnce(String(e.message)));
}

export const getRouter = () => {
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
  });

  return router;
};
