import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardFitCell } from "@/components/shopbook/dashboard-fit-cell";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe("dashboard transaction cell fitting", () => {
  it("fits a long laptop value without changing its full text", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
      return Math.max(100, Math.ceil((parseFloat(this.style.getPropertyValue("--tx-fitted-size")) || 16) * 10));
    });
    const text = "−KSh 999,999,999,999,999";
    render(<div style={{ fontSize: "16px" }}><DashboardFitCell className="dash-tx-amount" text={text} /></div>);
    await Promise.resolve(); // cells are fitted together right after they mount (still before paint)
    const cell = screen.getByRole("cell");
    expect(cell.textContent).toBe(text);
    expect(cell.getAttribute("title")).toBe(text);
    expect(parseFloat(cell.style.getPropertyValue("--tx-fitted-size"))).toBeLessThan(16);
    expect(cell.scrollWidth).toBeLessThanOrEqual(cell.clientWidth);
  });
  it("does not change text size on touch layouts", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    render(<div><DashboardFitCell className="dash-tx-method" text="Mobile Money" /></div>);
    await Promise.resolve();
    expect(screen.getByRole("cell").style.getPropertyValue("--tx-fitted-size")).toBe("");
  });
});
