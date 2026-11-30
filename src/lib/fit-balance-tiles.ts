import { useLayoutEffect, type RefObject } from "react";

/** Fit the complete inline figures at a shared laptop size, never affecting compact views. */
export function useFitBalanceTiles(root: RefObject<HTMLElement | null>, contentKey: string) {
  useLayoutEffect(() => {
    const screen = root.current;
    if (!screen || !window.matchMedia?.("(min-width: 1100px)").matches || screen.classList.contains("is-compact-dashboard")) return;
    const tiles = Array.from(screen.querySelectorAll<HTMLElement>(".dash-wb-foot > .dash-wb-footer-link, .dash-wb-foot > .dash-wb-net"));
    let frame = 0;
    const fit = () => {
      frame = 0;
      // Read every tile, then write, then read again: two page layouts in all instead of several per tile (a big Dashboard froze).
      const px = (v: string) => parseFloat(v) || 0;
      const parts = tiles.map((tile) => {
        const label = tile.querySelector<HTMLElement>(".dash-wb-tile-text");
        const money = tile.querySelector<HTMLElement>(".dash-money");
        if (!label || !money || !tile.clientWidth) return null;
        const style = getComputedStyle(tile), base = parseFloat(style.fontSize) * 1.08;
        return base ? { tile, label, money, style, base } : null;
      }).filter((p) => p !== null);
      parts.forEach(({ tile, base }) => tile.style.setProperty("--wb-total-size", `${base}px`));
      const candidates = parts.map(({ tile, label, money, style, base }) => {
        const scale = tile.offsetWidth ? tile.getBoundingClientRect().width / tile.offsetWidth : 1;
        const available = tile.clientWidth - px(style.paddingLeft) - px(style.paddingRight) - px(style.columnGap);
        const needed = (label.getBoundingClientRect().width + money.getBoundingClientRect().width) / (scale || 1);
        return needed > available && available > 0 ? base * available / needed * 0.98 : base;
      });
      if (candidates.length) {
        const shared = `${Math.min(...candidates).toFixed(2)}px`;
        tiles.forEach((tile) => tile.style.setProperty("--wb-total-size", shared));
      }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(fit); };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    tiles.forEach((tile) => observer?.observe(tile));
    window.addEventListener("resize", schedule);
    fit();
    return () => { if (frame) cancelAnimationFrame(frame); observer?.disconnect(); window.removeEventListener("resize", schedule); tiles.forEach((tile) => tile.style.removeProperty("--wb-total-size")); };
  }, [root, contentKey]);
}
