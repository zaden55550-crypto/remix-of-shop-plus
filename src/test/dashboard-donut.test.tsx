import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// One navigate function for every render, like the real router. A new function per render re-runs
// useAccount's [nav] effect, which sets a fresh account and renders again: an endless loop inside render().
const navigate = vi.hoisted(() => () => {});
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  createFileRoute: () => (options: object) => options,
  Link: ({ children, className, to, search }: { children: React.ReactNode; className?: string; to?: string; search?: { menu?: string; sub?: string; period?: string; from?: number; to?: number } }) => <a className={className} href={to} data-menu={search?.menu} data-sub={search?.sub} data-period={search?.period} data-from={search?.from} data-to={search?.to}>{children}</a>,
  useNavigate: () => navigate,
}));
vi.mock("@/components/shopbook/global-application-header", () => ({ GlobalApplicationHeader: ({ period }: { period: { period: string } }) => <span data-testid="header-period">{period.period}</span> }));
vi.mock("@/components/shopbook/setup-checklist", () => ({ SetupChecklist: () => null }));
vi.mock("@/components/shopbook/trial-banner", () => ({ TrialBanner: () => null }));
vi.mock("@/lib/fill-screen", () => ({ useScreenFit: () => {} }));
const pie = vi.hoisted(() => ({ data: [] as { amount: number }[][] }));
vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  PieChart: ({ children }: { children: React.ReactNode }) => <div data-testid="pie">{children}</div>,
  Pie: ({ data }: { data: { amount: number }[] }) => { pie.data.push(data); return null; },
  Cell: () => null,
  Tooltip: () => null,
}));

import Dashboard from "@/routes/dashboard";
import { addProduct, confirmSale } from "@/lib/erp";

const signIn = () => {
  localStorage.setItem("shopbook.account", JSON.stringify({ shopName: "Test", email: "t@e.com", phone: "", currency: "KSh", password: "", plan: "business" }));
  localStorage.setItem("shopbook.session", "1");
};

describe("Sales by payment method doughnut", () => {
  afterEach(() => { cleanup(); localStorage.clear(); pie.data = []; });

  it("with no sales this month: a plain ring, no shares, and the real zero total", async () => {
    signIn();
    localStorage.setItem("shopbook.erp", "{}");
    const { container } = render(<Dashboard />);
    await waitFor(() => expect(screen.getAllByText("No sales for this period").length).toBeGreaterThan(0));
    expect(container.querySelector(".dash-donut-ring")).toBeTruthy();
    expect(screen.queryByTestId("pie")).toBeNull();
    expect(pie.data).toHaveLength(0);
  });

  it("with sales: real shares only, no placeholder slices", async () => {
    signIn();
    localStorage.removeItem("shopbook.erp");
    const p = addProduct({ name: "Cable", buy: 100, sell: 200, qty: 10 });
    confirmSale({ cart: [{ productId: p.id, qty: 3 }], discount: 0, pay: { cash: 400, mpesa: 200, bank: 0, credit: 0 }, channel: "POS" });
    const { container } = render(<Dashboard />);
    await waitFor(() => expect(screen.getByTestId("pie")).toBeTruthy());
    expect(container.querySelector(".dash-donut-ring")).toBeNull();
    expect(pie.data.at(-1)!.map((x) => x.amount)).toEqual([400, 200]);
    const totals = [...container.querySelectorAll(".dash-pay-header-total")];
    expect(totals.map((e) => e.querySelector("span")?.textContent)).toEqual(["Sales", "Returns", "Net"]);
    expect(totals.map((e) => e.querySelector(".dash-money")?.getAttribute("aria-label"))).toEqual(["KSh 600", "KSh 0", "KSh 600"]);
    expect(totals.map((e) => e.getAttribute("href"))).toEqual(["/sales", "/sales", "/sales"]);
    const shares = screen.getByRole("region", { name: "Payment shares" });
    expect([...shares.querySelectorAll(":scope > span")].slice(0, 3).map((row) => [
      row.querySelector("span")?.textContent, row.querySelector("strong")?.textContent,
    ])).toEqual([["Cash", "66.7%"], ["M-Pesa", "33.3%"], ["Bank", "0.0%"]]);
    expect(container.querySelector(".dash-pay-fit > .dash-pay-list-total .dash-money")?.getAttribute("aria-label")).toBe("KSh 600");
  });

  it("defaults the laptop to This Week and derives the six tiles and stock facts from records", async () => {
    const previous = window.matchMedia;
    window.matchMedia = vi.fn((query: string) => ({ matches: query.includes("pointer: fine"), addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    try {
      signIn();
      localStorage.removeItem("shopbook.erp");
      addProduct({ name: "Cable", buy: 100, sell: 200, qty: 2 });
      const { container } = render(<Dashboard />);
      await waitFor(() => expect(screen.getByTestId("header-period").textContent).toBe("This Month"));
      expect(container.querySelectorAll(".dash-kpis .dash-kpi")).toHaveLength(6);
      expect([...container.querySelectorAll(".dash-kpis .dash-kpi")].map((link) => [
        link.querySelector(".dash-kpi-label")?.textContent,
        link.getAttribute("href"),
        link.getAttribute("data-menu"),
        link.getAttribute("data-sub"),
      ])).toEqual([
        ["Net Sales", "/sales", "Sales", "All Sales"],
        ["Purchases", "/purchases", "Purchases", "All Purchases"],
        ["Expenses", "/expenses", "Expenses", null],
        ["Profit", "/reports", "Financial", "Profit & Loss"],
        ["Stock Value", "/reports", "Inventory", "Valuation"],
        ["Returns", "/sales", "Returns", "All Returns"],
      ]);
      const profit = container.querySelector('.dash-kpi[data-sub="Profit & Loss"]');
      expect(profit?.getAttribute("data-period")).toBe("This Month");
      expect(Number(profit?.getAttribute("data-to"))).toBeGreaterThan(Number(profit?.getAttribute("data-from")));
      expect(container.querySelector(".dash-locations")?.textContent).toContain("Shop Locations");
      expect(container.querySelector(".dash-locations")?.textContent).toContain("Active");
      expect(container.querySelector(".dash-business-health")).toBeNull();
      expect(container.querySelector(".dash-pay .dash-period-pick")).toBeNull();
      expect(container.querySelector(".dash-working .dash-balance-now")?.textContent).toBe("Now");
      expect(container.querySelector(".dash-balances-label")?.textContent).toBe("Payment Balances");
      expect(screen.getByRole("button", { name: "Cash Closing" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Transfers" })).toBeTruthy();
    } finally { window.matchMedia = previous; }
  });

  it("opens independent trial and sample details after the KPIs, and closes each", async () => {
    const previous = window.matchMedia;
    window.matchMedia = vi.fn((query: string) => ({ matches: query.includes("pointer: fine"), addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    try {
      signIn();
      const account = JSON.parse(localStorage.getItem("shopbook.account")!);
      localStorage.setItem("shopbook.account", JSON.stringify({ ...account, plan: "trial", trialStart: Date.now(), demo: true }));
      const { container } = render(<Dashboard />);
      const button = await screen.findByRole("button", { name: "Show ERP Trial" });
      expect(screen.getByRole("button", { name: "Reconciliations" })).toBeTruthy();
      expect(container.querySelector(".dash-business-health")).toBeNull();
      fireEvent.click(button);
      const row = container.querySelector("#dash-trial-row")!;
      const reveals = container.querySelector(".dash-reveals")!;
      const edgeRow = container.querySelector(".dash-edge-row")!;
      expect(edgeRow.previousElementSibling).toBe(container.querySelector(".dash-kpis"));
      expect(edgeRow.nextElementSibling).toBe(reveals);
      expect(reveals.nextElementSibling).toBe(container.querySelector(".dash-grid"));
      expect(edgeRow.contains(screen.getByRole("button", { name: "Hide ERP Trial" }))).toBe(true);
      expect(edgeRow.contains(screen.getByRole("button", { name: "Show sample shop information" }))).toBe(true);
      expect(row.parentElement).toBe(reveals);
      expect(row.textContent).toContain("30");
      expect(screen.getByRole("button", { name: "Hide ERP Trial" }).getAttribute("aria-expanded")).toBe("true");
      fireEvent.click(screen.getByRole("button", { name: "Show sample shop information" }));
      expect(container.querySelector("#dash-sample-row")?.parentElement).toBe(reveals);
      expect(screen.getByRole("button", { name: "Create my business" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Exit" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Hide ERP Trial" }));
      expect(container.querySelector("#dash-trial-row")).toBeNull();
      expect(container.querySelector("#dash-sample-row")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Hide sample shop information" }));
      expect(container.querySelector(".dash-reveals")).toBeNull();
    } finally { window.matchMedia = previous; }
  });

  it("keeps the sample edge available without an active trial", async () => {
    const previous = window.matchMedia;
    window.matchMedia = vi.fn((query: string) => ({ matches: query.includes("pointer: fine"), addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    try {
      signIn();
      const account = JSON.parse(localStorage.getItem("shopbook.account")!);
      localStorage.setItem("shopbook.account", JSON.stringify({ ...account, demo: true }));
      const { container } = render(<Dashboard />);
      const sample = await screen.findByRole("button", { name: "Show sample shop information" });
      expect(screen.queryByRole("button", { name: "Show ERP Trial" })).toBeNull();
      expect(container.querySelector(".dash-edge-row")?.contains(sample)).toBe(true);
      fireEvent.click(sample);
      expect(screen.getByRole("region", { name: "Sample shop" }).textContent).toContain("Nothing here is real");
      fireEvent.click(screen.getByRole("button", { name: "Hide sample shop information" }));
      expect(container.querySelector(".dash-reveals")).toBeNull();
    } finally { window.matchMedia = previous; }
  });

  it("keeps the compact payment layout without the laptop header strip", async () => {
    const width = window.screen.width, height = window.screen.height, ua = window.navigator.userAgent;
    Object.defineProperty(window.screen, "width", { configurable: true, value: 430 });
    Object.defineProperty(window.screen, "height", { configurable: true, value: 932 });
    Object.defineProperty(window.navigator, "userAgent", { configurable: true, value: "iPhone" });
    try {
      signIn();
      localStorage.setItem("shopbook.erp", "{}");
      const { container } = render(<Dashboard />);
      await waitFor(() => expect(container.querySelector(".is-compact-dashboard")).toBeTruthy());
      expect(container.querySelector(".dash-business-health")).toBeNull();
      expect(container.querySelector(".dash-pay .dash-period-pick")).toBeTruthy();
      expect(container.querySelector(".dash-pay-header-totals")).toBeNull();
      expect(container.querySelector(".dash-compact-net")).toBeTruthy();
      expect(container.querySelector(".dash-pay-totals")).toBeTruthy();
    } finally {
      Object.defineProperty(window.screen, "width", { configurable: true, value: width });
      Object.defineProperty(window.screen, "height", { configurable: true, value: height });
      Object.defineProperty(window.navigator, "userAgent", { configurable: true, value: ua });
    }
  });
});
