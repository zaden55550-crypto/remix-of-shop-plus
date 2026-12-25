import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMemo } from "react";

// One navigate function for every render, like the real router. A new function per render re-runs
// useAccount's [nav] effect, which sets a fresh account and renders again: an endless loop inside render().
const navigate = vi.hoisted(() => () => {});
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  createFileRoute: () => (options: object) => options,
  Link: ({ children, className }: { children: React.ReactNode; className?: string }) => <a className={className}>{children}</a>,
  useNavigate: () => navigate,
}));
vi.mock("@/components/shopbook/global-application-header", () => ({ GlobalApplicationHeader: () => null }));
vi.mock("@/components/shopbook/setup-checklist", () => ({ SetupChecklist: () => null }));
vi.mock("@/components/shopbook/trial-banner", () => ({ TrialBanner: () => null }));
const chart = vi.hoisted(() => ({ fail: false }));
vi.mock("recharts", async (original) => {
  const real = await original<typeof import("recharts")>();
  return {
    ...real,
    PieChart: (props: object) => {
      useMemo(() => { if (chart.fail) throw new Error("bad data"); }, []);
      return <real.PieChart {...props} />;
    },
  };
});

import Dashboard from "@/routes/dashboard";
import { load, selectShop } from "@/lib/erp";
import { startSampleShop } from "@/lib/sample-shop";

globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const account = (extra: object = {}) => {
  localStorage.setItem("shopbook.account", JSON.stringify({ shopName: "Test", email: "t@e.com", phone: "", currency: "KSh", password: "", plan: "business", ...extra }));
  localStorage.setItem("shopbook.session", "1");
};

describe("Dashboard states", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    chart.fail = false;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("renders the Baraka sample and updates when a shop is selected", async () => {
    startSampleShop("group");
    const shops = load().locations.filter((location) => location.type === "shop");
    expect(shops).toHaveLength(7);
    const { container } = render(<Dashboard />);
    const locationRows = () => Array.from(container.querySelectorAll(".dash-loc-table tbody tr"), (row) => row.textContent);
    await waitFor(() => expect(locationRows()).toHaveLength(7));
    const allLocations = locationRows();
    const salesFigure = () => container.querySelector(".dash-kpi-value")?.getAttribute("aria-label");
    const allShopsSales = salesFigure();
    expect(allShopsSales).toBeTruthy();
    const shop = shops.find((location) => location.placeType === "Butchery")!;
    act(() => selectShop(shop.id));
    expect(salesFigure()).not.toBe(allShopsSales);
    expect(locationRows()).toEqual(allLocations);
    act(() => selectShop(null));
    expect(salesFigure()).toBe(allShopsSales);
  });

  it("an empty shop says there is no activity, without the removed trend charts", async () => {
    account();
    localStorage.setItem("shopbook.erp", "{}");
    render(<Dashboard />);
    await waitFor(() => expect(screen.getByText("No transactions yet", { exact: false })).toBeTruthy());
    expect(screen.queryByText("Sales vs Purchases")).toBeNull();
    expect(screen.queryByText("Money In vs Out")).toBeNull();
    expect(screen.queryByText("Loading records…")).toBeNull();
  });

  it("shows the four attention cards in order, inside the row", async () => {
    account();
    localStorage.setItem("shopbook.erp", "{}");
    const { container } = render(<Dashboard />);
    await waitFor(() => expect(container.querySelector(".dashboard-screen[data-fitted]")).toBeTruthy());
    await waitFor(() => expect(container.querySelector(".dash-needs-row .dash-attention")).toBeTruthy());
    const labels = [...container.querySelectorAll(".dash-att-text > span")].map((x) => x.textContent);
    expect(labels).toEqual(["Low Stock", "You owe suppliers", "Customers owe you", "Approvals"]);
  });

  it("an employee waiting for their first copy sees loading, not zero activity", async () => {
    account({ staff: { memberId: "m", fullName: "Sam", role: "cashier", permissions: [], businesses: [], locations: [] } });
    render(<Dashboard />);
    // Other status messages (connection, sync) can be on the page too.
    await waitFor(() => expect(screen.getAllByRole("status").some((x) => x.textContent === "Loading records…")).toBe(true));
  });

  // The trend charts left the Dashboard (owner, 2026-11); a broken chart library must still not stop the page.
  it("a chart library that fails doesn't stop the page", async () => {
    account();
    localStorage.setItem("shopbook.erp", "{}");
    chart.fail = true;
    render(<Dashboard />);
    await waitFor(() => expect(screen.getByText("No transactions yet", { exact: false })).toBeTruthy());
  });

  it("keeps receivables apart from the working balance, labelled", async () => {
    account();
    localStorage.setItem("shopbook.erp", "{}");
    render(<Dashboard />);
    await waitFor(() => expect(screen.getByText("Owed by customers, not included")).toBeTruthy());
    expect(screen.queryByText("Credit", { selector: ".dash-wb-row span" })).toBeNull();
    // The reference design shows the plain names; what each figure means is in its card tooltip.
    expect(document.querySelector('.dash-kpi-label[data-exact*="buying price"]')).toBeTruthy();
    expect(document.querySelector('.dash-kpi-label[data-exact*="cost of goods sold and expenses"]')).toBeTruthy();
  });
});
