import { afterEach, describe, expect, it, vi } from "vitest";
import { keepsPhoneDesign, laptopViewWanted } from "@/lib/laptop-view";

const oldWidth = window.screen.width, oldHeight = window.screen.height, oldMatch = window.matchMedia;
afterEach(() => {
  Object.defineProperty(window.screen, "width", { configurable: true, value: oldWidth });
  Object.defineProperty(window.screen, "height", { configurable: true, value: oldHeight });
  window.matchMedia = oldMatch;
  localStorage.removeItem("shopbook.phoneLayout");
});
function device(width: number, height: number, landscape = false) {
  Object.defineProperty(window.screen, "width", { configurable: true, value: width });
  Object.defineProperty(window.screen, "height", { configurable: true, value: height });
  window.matchMedia = vi.fn((q: string) => ({ matches: q.includes("orientation: landscape") && landscape })) as unknown as typeof window.matchMedia;
}
describe("dashboard device viewport", () => {
  it("keeps the existing phone viewport in both orientations", () => {
    device(390, 844); expect(keepsPhoneDesign("/dashboard")).toBe(true); expect(laptopViewWanted("/dashboard")).toBe(false);
    device(844, 390, true); expect(keepsPhoneDesign("/dashboard")).toBe(true); expect(laptopViewWanted("/dashboard")).toBe(false);
  });
  it("uses the laptop canvas for iPad portrait and leaves phone opt-out untouched elsewhere", () => {
    device(820, 1180); localStorage.setItem("shopbook.phoneLayout", "1");
    expect(keepsPhoneDesign("/dashboard")).toBe(false); expect(laptopViewWanted("/dashboard")).toBe(true);
    expect(laptopViewWanted("/inventory")).toBe(false);
  });
  it("uses the iPad landscape width when already wide enough", () => {
    device(1180, 820, true); expect(laptopViewWanted("/dashboard")).toBe(false);
  });
});
