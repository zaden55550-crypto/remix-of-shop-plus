import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const navigate = vi.hoisted(() => () => {});
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  createFileRoute: () => (options: object) => options,
  Link: ({ children, className, to, ...rest }: { children: React.ReactNode; className?: string; to?: string }) => <a className={className} href={to} {...rest}>{children}</a>,
  useNavigate: () => navigate,
}));
vi.mock("@/components/shopbook/global-application-header", () => ({ GlobalApplicationHeader: () => null }));
vi.mock("@/components/shopbook/setup-checklist", () => ({ SetupChecklist: () => null }));
vi.mock("@/components/shopbook/trial-banner", () => ({ TrialBanner: () => null }));
vi.mock("@/lib/compact-dashboard", () => ({ useCompactDashboard: () => true }));
vi.mock("recharts", () => ({ ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, PieChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, Pie: () => null, Cell: () => null, Tooltip: () => null }));
import Dashboard from "@/routes/dashboard";
import { addProduct, confirmSale, empty } from "@/lib/erp";

const previous = window.matchMedia;
const screenWidth = window.screen.width, screenHeight = window.screen.height, userAgent = navigator.userAgent, touchPoints = navigator.maxTouchPoints;
afterEach(() => {
  cleanup(); localStorage.clear(); window.matchMedia = previous;
  Object.defineProperty(window.screen, "width", { configurable: true, value: screenWidth });
  Object.defineProperty(window.screen, "height", { configurable: true, value: screenHeight });
  Object.defineProperty(navigator, "userAgent", { configurable: true, value: userAgent });
  Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: touchPoints });
});
const setup = (phone: boolean) => {
  window.matchMedia = vi.fn((query: string) => ({ matches: phone && query.includes("max-width: 599px"), addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
  localStorage.setItem("shopbook.account", JSON.stringify({ shopName: "Test", email: "t@e.com", currency: "KSh", password: "", plan: "business" }));
  localStorage.setItem("shopbook.session", "1");
  localStorage.removeItem("shopbook.erp");
};
describe("phone dashboard", () => {
  it("renders live balances, payment shares, totals and shortcuts on phones", async () => {
    setup(true);
    const product = addProduct({ name: "Cable", buy: 100, sell: 200, qty: 10 });
    confirmSale({ cart: [{ productId: product.id, qty: 3 }], discount: 0, pay: { cash: 400, mpesa: 200, bank: 0, credit: 0 }, channel: "POS" });
    const { container } = render(<Dashboard />);
    await waitFor(() => expect(container.querySelector(".dash-phone-layout")).toBeTruthy());
    expect(container.querySelector(".is-laptop-reference")).toBeNull();
    const phone = container.querySelector(".dash-phone-layout") as HTMLElement;
    expect(within(phone).getByText("Money you have")).toBeTruthy();
    expect(within(phone).getByText("Customers owe you")).toBeTruthy();
    expect(within(phone).getByText("You owe suppliers")).toBeTruthy();
    expect(within(phone).getByText("Net Balance")).toBeTruthy();
    expect([...phone.querySelectorAll(".dash-phone-totals .dash-money")].map((e) => e.getAttribute("aria-label"))).toEqual(["600 KSh", "0 KSh", "600 KSh"]);
    expect(phone.querySelector(".dash-phone-pay-list")?.textContent).toContain("66.7%");
    expect(phone.querySelector(".dash-phone-pay-list")?.textContent).toContain("33.3%");
    expect(within(phone).getByRole("button", { name: /Reconciliations/ })).toBeTruthy();
    expect(within(phone).getByText("To review")).toBeTruthy();
    expect(within(phone).queryByText("Business Health")).toBeNull();
    expect(container.querySelectorAll(".dash-kpis .dash-kpi")).toHaveLength(6);
  });
  it("uses the laptop composition on iPad and hides sample/trial tabs even with a pointer", async () => {
    setup(false);
    Object.defineProperty(window.screen, "width", { configurable: true, value: 820 });
    Object.defineProperty(window.screen, "height", { configurable: true, value: 1180 });
    Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Mozilla/5.0 (Macintosh)" });
    Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 5 });
    // The iPad viewport uses the 1280px canvas, not the phone-width media query.
    window.matchMedia = vi.fn((q: string) => ({ matches: !q.includes("max-width: 599px"), addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    localStorage.setItem("shopbook.account", JSON.stringify({ shopName: "Test", email: "t@e.com", currency: "KSh", password: "", plan: "trial", trialStart: Date.now(), demo: true }));
    const { container } = render(<Dashboard />);
    await waitFor(() => expect(container.querySelector(".dash-grid")).toBeTruthy());
    expect(container.querySelector(".dash-phone-layout")).toBeNull();
    expect(container.querySelector(".is-laptop-reference")).toBeNull();
    expect(container.querySelector(".dash-pay-table td .dash-money")).toBeNull();
    expect(container.querySelector(".dash-locations")).toBeTruthy();
    expect(container.querySelector(".dash-main > .dash-laptop-news")).toBeTruthy();
    expect(container.querySelector(".dash-edge-row")).toBeNull();
  });
  it("renders all 24 test accounts in the laptop balance scroller without Show More", async () => {
    setup(false);
    Object.defineProperty(window.screen, "width", { configurable: true, value: 1280 });
    Object.defineProperty(window.screen, "height", { configurable: true, value: 720 });
    Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" });
    Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 0 });
    window.matchMedia = vi.fn((q: string) => ({ matches: q.includes("min-width: 1100px"), addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    const state = empty();
    state.moneyAccounts = Array.from({ length: 24 }, (_, i) => ({ id: `acct-test-${i}`, name: `Test method ${i + 1}`, active: true, createdAt: i }));
    state.locations = Array.from({ length: 12 }, (_, i) => ({ id: `shop-test-${i}`, name: `Test shop ${i + 1}`, code: `T${i}`, type: "shop" as const, active: true, createdAt: i }));
    localStorage.setItem("shopbook.erp", JSON.stringify(state));
    const { container } = render(<Dashboard />);
    await waitFor(() => expect(container.querySelector(".dash-wb-scroll")?.textContent).toContain("Test method 24"));
    expect(container.querySelectorAll(".dash-wb-scroll .dash-wb-tile").length).toBeGreaterThanOrEqual(24);
    expect(container.querySelector(".dash-pay-list")?.textContent).toContain("Test method 24");
    expect(container.querySelectorAll(".dash-pay-list tbody tr").length).toBeGreaterThanOrEqual(24);
    expect(container.querySelector(".dash-working > .dash-more")).toBeNull();
    expect(container.querySelector(".dash-wb-scroll")?.getAttribute("tabindex")).toBe("0");
    const toggle = within(container).getByRole("button", { name: "Payment Balances" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    const menu = within(container).getByRole("region", { name: "All payment balances" });
    expect(menu.textContent).toContain("Test method 24");
    expect(menu.querySelectorAll(".dash-wb-tile").length).toBeGreaterThanOrEqual(24);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(within(container).queryByRole("region", { name: "All payment balances" })).toBeNull();
    expect([...container.querySelectorAll(".dash-wb-shortcut img")].map((icon) => icon.getAttribute("src")?.split("/").at(-1))).toEqual([
      "reconciliation.png",
      "cash-closing.png",
      "transfers.png",
    ]);
    expect(container.querySelectorAll(".dash-loc-table tbody tr")).toHaveLength(12);
    expect(container.querySelector(".dash-loc-table")?.textContent).toContain("Test shop 12");
    expect(container.querySelector(".dash-loc-table")?.getAttribute("tabindex")).toBe("0");
  });
  it("scopes the KSh reference styling and payment amounts to laptops", async () => {
    setup(false);
    Object.defineProperty(window.screen, "width", { configurable: true, value: 1280 });
    Object.defineProperty(window.screen, "height", { configurable: true, value: 720 });
    Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" });
    Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 0 });
    const { container } = render(<Dashboard />);
    await waitFor(() => expect(container.querySelector(".is-laptop-reference")).toBeTruthy());
    expect(container.querySelector('.dash-kpi .dash-money[data-currency="KSh"]')?.getAttribute("aria-label")).toMatch(/^[\d,.]+ KSh$/);
    expect(container.querySelector('.dash-pay-table td .dash-money[data-currency="KSh"]')).toBeTruthy();
    expect(container.querySelector(".dash-locations")?.textContent).toContain("Shop Locations & Workings");
  });
});
