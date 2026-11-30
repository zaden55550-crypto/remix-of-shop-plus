import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { empty } from "@/lib/erp";
import { compactDashboardWanted } from "@/lib/compact-dashboard";
import { RecentTransactions } from "@/components/shopbook/dash-extras";
import { ConnectionStatus } from "@/components/shopbook/connection-status";

const state = vi.hoisted(() => ({ connection: { internet: true, backend: "up", checking: false, lastOk: 0, retry: vi.fn() } as { internet: boolean; backend: "unknown" | "up" | "down"; checking: boolean; lastOk: number; retry: () => void } }));
vi.mock("@tanstack/react-router", () => ({ Link: ({ children, to, ...props }: { children: React.ReactNode; to: string }) => <a href={to} {...props}>{children}</a> }));
vi.mock("@/hooks/use-language", () => ({ useLanguage: () => ({ tr: (x: string) => x }) }));
vi.mock("@/lib/connectivity", async (original) => ({ ...(await original<typeof import("@/lib/connectivity")>()), useConnectivity: () => state.connection }));
vi.mock("@/lib/shop-sync", () => ({ useSyncStatus: () => ({ phase: "live", pending: 0 }) }));
vi.mock("@/lib/cloud-backup", () => ({ useBackupStatus: () => ({ phase: "idle" }) }));

const originalMatch = window.matchMedia;
const originalWidth = window.screen.width, originalHeight = window.screen.height;
const originalUserAgent = window.navigator.userAgent, originalTouchPoints = window.navigator.maxTouchPoints;
afterEach(() => {
  Object.defineProperty(window.screen, "width", { configurable: true, value: originalWidth });
  Object.defineProperty(window.screen, "height", { configurable: true, value: originalHeight });
  window.matchMedia = originalMatch;
  Object.defineProperty(window.navigator, "userAgent", { configurable: true, value: originalUserAgent });
  Object.defineProperty(window.navigator, "maxTouchPoints", { configurable: true, value: originalTouchPoints });
});

describe("compact dashboard device boundary", () => {
  it("selects phones and tablets without changing a fine-pointer laptop", () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    Object.defineProperty(window.navigator, "userAgent", { configurable: true, value: "iPad" });
    for (const [width, height] of [[430, 932], [375, 812], [820, 1180], [1180, 820]]) {
      Object.defineProperty(window.screen, "width", { configurable: true, value: width });
      Object.defineProperty(window.screen, "height", { configurable: true, value: height });
      expect(compactDashboardWanted()).toBe(true);
    }
    window.matchMedia = vi.fn().mockReturnValue({ matches: false });
    Object.defineProperty(window.screen, "width", { configurable: true, value: 1280 });
    Object.defineProperty(window.screen, "height", { configurable: true, value: 720 });
    Object.defineProperty(window.navigator, "userAgent", { configurable: true, value: "Windows NT 10.0" });
    expect(compactDashboardWanted()).toBe(false);
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    expect(compactDashboardWanted()).toBe(false);
    Object.defineProperty(window.navigator, "userAgent", { configurable: true, value: "Macintosh" });
    Object.defineProperty(window.navigator, "maxTouchPoints", { configurable: true, value: 5 });
    expect(compactDashboardWanted()).toBe(true);
  });
});

describe("connection icon", () => {
  it.each([
    [{ internet: true, backend: "up" as const }, "lucide-wifi", "text-success", false],
    [{ internet: false, backend: "down" as const }, "lucide-wifi-off", "text-destructive", false],
    [{ internet: true, backend: "unknown" as const }, "lucide-refresh-cw", "text-muted-foreground", true],
  ])("renders the correct icon for each connectivity state", (value, icon, color, spins) => {
    state.connection = { ...state.connection, ...value };
    const { unmount } = render(<ConnectionStatus />);
    const button = screen.getByRole("button", { name: "Connection status" });
    expect(button.className).toContain(color);
    expect(button.querySelector("svg")?.classList.contains(icon)).toBe(true);
    expect(button.lastElementChild).toBe(button.querySelector("svg"));
    expect(button.querySelector("svg")?.classList.contains("motion-safe:animate-spin")).toBe(spins);
    unmount();
  });
});

describe("compact transactions", () => {
  it("starts with five newest real rows and expands in place", () => {
    const moves = Array.from({ length: 9 }, (_, i) => ({ id: String(i), ref: `REF-${i}`, at: i + 1, kind: "DEPOSIT", amount: i + 1, method: "cash" }));
    render(<RecentTransactions s={empty()} moves={moves} cur="KSh" tr={(x) => x} shop="Shop" staff={false} summary={() => ""} onSale={() => {}} compact />);
    const table = screen.getByRole("table", { name: "Recent Transactions" });
    expect(within(table).getAllByRole("row")).toHaveLength(6);
    expect(within(table).getAllByRole("row")[1]?.getAttribute("aria-label")).toContain("REF-8");
    fireEvent.click(screen.getByRole("button", { name: "Show More" }));
    expect(within(table).getAllByRole("row")).toHaveLength(10);
    expect(table.closest(".dash-tx")?.getAttribute("data-more-open")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Show Less" }));
    expect(within(table).getAllByRole("row")).toHaveLength(6);
    expect(table.closest(".dash-tx")?.hasAttribute("data-more-open")).toBe(false);
  });
});
