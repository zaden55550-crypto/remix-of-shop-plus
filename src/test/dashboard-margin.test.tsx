import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DashboardMarginControl } from "@/components/shopbook/dashboard-margin";

describe("dashboard margin details", () => {
  it("reveals and hides the dynamic margin without activating the Profit link", () => {
    const followProfit = vi.fn();
    const view = render(<div><a href="/reports" onClick={followProfit}>Profit</a><DashboardMarginControl margin={-17.2} label="Margin" /></div>);
    const button = screen.getByRole("button", { name: "Margin: -17.2%" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("region", { name: "Margin" }).textContent).toBe("Margin: -17.2%");
    expect(followProfit).not.toHaveBeenCalled();
    fireEvent.keyDown(button, { key: "Escape" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    view.rerender(<div><a href="/reports" onClick={followProfit}>Profit</a><DashboardMarginControl margin={23.4} label="Margin" /></div>);
    fireEvent.click(screen.getByRole("button", { name: "Margin: 23.4%" }));
    expect(screen.getByRole("region", { name: "Margin" }).textContent).toBe("Margin: 23.4%");
    expect(followProfit).not.toHaveBeenCalled();
  });
});
