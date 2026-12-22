import { afterEach, describe, expect, it, vi } from "vitest";
import { keepsPhoneDesign, laptopViewWanted } from "@/lib/laptop-view";

const oldWidth = window.screen.width, oldHeight = window.screen.height, oldMatch = window.matchMedia;
afterEach(() => {
  Object.defineProperty(window.screen, "width", { configurable: true, value: oldWidth });
  Object.defineProperty(window.screen, "height", { configurable: true, value: oldHeight });
  window.matchMedia = oldMatch;
  localStorage.removeItem("shopbook.phoneLayout");
  localStorage.removeItem("shopbook.previousLayout");
});
function device(width: number, height: number, landscape = false, touch = true) {
  Object.defineProperty(window.screen, "width", { configurable: true, value: width });
  Object.defineProperty(window.screen, "height", { configurable: true, value: height });
  window.matchMedia = vi.fn((q: string) => ({ matches: q.includes("orientation: landscape") ? landscape : q.includes("pointer: coarse") && touch })) as unknown as typeof window.matchMedia;
}
describe("dashboard device viewport", () => {
  it.each(["/dashboard", "/apps", "/setup", "/plans", "/pos", "/inventory"])("scales %s on phones in either orientation", (path) => {
    device(390, 844); expect(laptopViewWanted(path)).toBe(true);
    device(844, 390, true); expect(laptopViewWanted(path)).toBe(true);
  });
  it("scales iPad and leaves laptop and public entry widths alone", () => {
    device(820, 1180); expect(laptopViewWanted("/dashboard")).toBe(true);
    device(1180, 820, true); expect(laptopViewWanted("/dashboard")).toBe(true);
    device(1366, 1024, true); expect(laptopViewWanted("/dashboard")).toBe(true);
    expect(laptopViewWanted("/signup")).toBe(false);
    expect(laptopViewWanted("/")).toBe(false);
    device(1280, 800, true, false); expect(laptopViewWanted("/dashboard")).toBe(false);
  });
  it("restores the existing phone viewport in both orientations", () => {
    localStorage.setItem("shopbook.previousLayout", "1");
    device(390, 844); expect(keepsPhoneDesign("/dashboard")).toBe(true); expect(laptopViewWanted("/dashboard")).toBe(false);
    expect(laptopViewWanted("/plans")).toBe(false);
    device(844, 390, true); expect(keepsPhoneDesign("/dashboard")).toBe(true); expect(laptopViewWanted("/dashboard")).toBe(false);
  });
  it("uses the laptop canvas for iPad portrait and leaves phone opt-out untouched elsewhere", () => {
    localStorage.setItem("shopbook.previousLayout", "1");
    device(820, 1180); localStorage.setItem("shopbook.phoneLayout", "1");
    expect(keepsPhoneDesign("/dashboard")).toBe(false); expect(laptopViewWanted("/dashboard")).toBe(true);
    expect(laptopViewWanted("/inventory")).toBe(false);
  });
  it("restores the previous iPad landscape width", () => {
    localStorage.setItem("shopbook.previousLayout", "1");
    device(1180, 820, true); expect(laptopViewWanted("/dashboard")).toBe(false);
  });
});
