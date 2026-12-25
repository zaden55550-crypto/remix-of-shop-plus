import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AccountTransfer, CashClosing, LaptopNews, Reconciliation, reconciliationDifference } from "@/components/shopbook/dashboard-laptop-panels";
vi.mock("@/components/shopbook/glass-page", () => ({ GlassPage: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@tanstack/react-router", () => ({ Link: ({ children, to, className }: { children: React.ReactNode; to: string; className?: string }) => <a href={to} className={className}>{children}</a> }));
vi.mock("@/lib/announcements", () => ({ cachedAnnouncements: () => ({list: [], at: 0}), dismissedIds: () => [], visibleAnnouncements: (list: unknown[]) => list, refreshAnnouncements: async () => ({list: [], at: 0, fresh: false}) }));

describe("read-only reconciliation", () => {
  it("calculates actual minus recorded, including shortages and cents", () => {
    expect(reconciliationDifference(315000, 316000)).toBe(1000);
    expect(reconciliationDifference(315000, 314000)).toBe(-1000);
    expect(reconciliationDifference(10.15, 10.2)).toBe(0.05);
  });
  it("compares the chosen account without posting or saving", () => {
    const close = vi.fn();
    render(<Reconciliation accounts={[{method:"cash",name:"Cash",amount:315000},{method:"bank",name:"Bank",amount:100}]} currency="KSh" tr={(x) => x} onClose={close} />);
    fireEvent.change(screen.getByLabelText("Verified actual balance"), {target:{value:"316000"}});
    expect(screen.getByRole("status").textContent).toContain("1,000 KSh");
    expect(screen.getByRole("status").textContent).toContain("Extra");
    expect(screen.getByText("Comparison only. No adjustment is posted.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Account"), {target:{value:"bank"}});
    expect((screen.getByLabelText("Verified actual balance") as HTMLInputElement).value).toBe("");
    fireEvent.change(screen.getByLabelText("Verified actual balance"), {target:{value:"75"}});
    expect(screen.getByRole("status").textContent).toContain("-25 KSh · Short");
    fireEvent.click(screen.getByRole("button", {name:"Reconcile Account"}));
    expect(screen.getByText("Comparison complete")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", {name:"Close"}));
    expect(close).toHaveBeenCalledOnce();
  });
});

describe("dashboard money pages", () => {
  it("counts the drawer and moves money without leaving the page", () => {
    const close = vi.fn(), saveCash = vi.fn(), saveMove = vi.fn();
    const accounts = [{ method: "cash", name: "Cash", amount: 1000 }, { method: "bank", name: "Bank", amount: 500 }];
    const { rerender } = render(<CashClosing expected={1000} closed={false} currency="KSh" tr={(x) => x} onClose={close} onSave={saveCash} />);
    fireEvent.change(screen.getByLabelText("Actual cash"), { target: { value: "900" } });
    expect(screen.getByRole("status").textContent).toContain("-100 KSh");
    expect((screen.getByRole("button", { name: "Confirm Cash Closing" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Short" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm Cash Closing" }));
    expect(saveCash).toHaveBeenCalledWith(900, "Short");
    rerender(<AccountTransfer accounts={accounts} currency="KSh" tr={(x) => x} onClose={close} onSave={saveMove} />);
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "200" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm Transfer" }));
    expect(saveMove).toHaveBeenCalledWith("cash", "bank", 200, "");
  });
});

describe("compact laptop closing and reconciliation", () => {
  it("keeps shop selection, live expected cash and mismatch validation", () => {
    const save = vi.fn(), pick = vi.fn();
    render(<CashClosing compact expected={200} initialShop="b" closed={false} currency="KSh" tr={x => x} onClose={() => {}} onSave={save} onPickShop={pick} shops={[{id:"a",name:"Shop A",opening:40,expected:100},{id:"b",name:"Shop B",opening:60,expected:200,closed:true}]} />);
    expect(screen.getByLabelText("Shop")).toHaveValue("b");
    expect(screen.getByText("Day closed")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Shop"), {target:{value:"a"}});
    expect(screen.queryByText("Day closed")).toBeNull();
    expect(screen.getByText(/System cash/).textContent).toContain("100");
    expect(screen.queryByText(/Opening balance/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Shop"), {target:{value:"b"}});
    expect(screen.getByText(/System cash/).textContent).toContain("200");
    fireEvent.change(screen.getByLabelText("Actual cash"), {target:{value:"180"}});
    expect(screen.getByRole("button", {name:"Confirm Cash Closing"})).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Reason"), {target:{value:"Count difference"}});
    fireEvent.click(screen.getByRole("button", {name:"Confirm Cash Closing"}));
    expect(pick).toHaveBeenCalledWith("b");
    expect(save).toHaveBeenCalledWith(180,"Count difference");
  });
  it("keeps the selected account and comparison-only behavior", () => {
    render(<Reconciliation compact shop="Shop A" accounts={[{method:"cash",name:"Cash",amount:100},{method:"bank",name:"Bank",amount:300}]} currency="KSh" tr={x => x} onClose={() => {}} />);
    expect(screen.getByText(/Shop:/).textContent).toContain("Shop A");
    fireEvent.change(screen.getByLabelText("Account"), {target:{value:"bank"}});
    expect(screen.getByText(/System balance/).textContent).toContain("300");
    fireEvent.change(screen.getByLabelText("Verified actual balance"), {target:{value:"250"}});
    expect(screen.getByText(/Difference/).textContent).toContain("Short");
    expect(screen.getByText(/No adjustment is posted/)).toBeTruthy();
    expect(screen.queryByLabelText("Date")).toBeNull();
  });
});

describe("owner withdrawal destination", () => {
  it("uses the withdrawal callback instead of a transfer, preserving reference and notes", () => {
    const transfer = vi.fn(), withdrawal = vi.fn();
    const accounts = [{ method: "cash", name: "Cash", amount: 1000 }, { method: "bank", name: "Bank", amount: 500 }];
    const view = render(<AccountTransfer accounts={accounts} currency="KSh" tr={(x) => x} onClose={() => {}} onSave={transfer} onWithdraw={withdrawal} />);
    fireEvent.change(screen.getByLabelText("To account"), { target: { value: "__owner_withdrawal__" } });
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "200" } });
    fireEvent.change(screen.getByLabelText("Reference"), { target: { value: "REF-1" } });
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Personal" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm withdrawal" }));
    expect(withdrawal).toHaveBeenCalledWith("cash", 200, "Owner withdrawal • Reference REF-1 • Personal");
    expect(transfer).not.toHaveBeenCalled();
    view.unmount();
  });
  it("does not offer the destination when the laptop action is unavailable", () => {
    render(<AccountTransfer accounts={[]} currency="KSh" tr={(x) => x} onClose={() => {}} onSave={() => {}} />);
    expect(screen.queryByRole("option", { name: "Owner withdrawal" })).toBeNull();
  });
});

describe("laptop news panels", () => {
  it("shows every alert in the box under the buttons, never in a floating panel", () => {
    const alerts = Array.from({ length: 12 }, (_, i) => ({ id: `a${i}`, title: `Fixture alert ${i + 1}`, tone: "warn", go: { to: "/inventory", search: {} } })) as unknown as Parameters<typeof LaptopNews>[0]["alerts"];
    const view = render(<LaptopNews alerts={alerts} tr={(s) => s} floating />);
    const list = view.container.querySelector(".dash-glass-alert-list")!;
    expect(list.querySelectorAll("a")).toHaveLength(12);
    fireEvent.click(screen.getByRole("button", { name: /Actionable Alerts/ }));
    expect(view.container.querySelector(".dash-glass-alert-list")).toBe(list);
    expect(view.container.querySelector(".dash-laptop-news-panel")).toBeNull();
    expect(screen.getByRole("link", { name: /Fixture alert 12/ }).getAttribute("href")).toBe("/inventory");
    view.unmount();
  });
  it("switches the same box between alerts, approvals and announcements, and comes back to alerts", () => {
    const alerts = [{id: "lowstock", title: "Low stock", tone: "warn", go: {to: "/inventory", search: {}}}] as unknown as Parameters<typeof LaptopNews>[0]["alerts"];
    const view = render(<LaptopNews alerts={alerts} reviews={[{ id: "r1", text: "RET-1: return of 50" }]} tr={(x) => x} />);
    const list = view.container.querySelector(".dash-glass-alert-list")!;
    const alertButton = screen.getByRole("button", {name: /Actionable Alerts/});
    expect(alertButton.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("link", {name: /Low stock/}).getAttribute("href")).toBe("/inventory");
    const approvals = screen.getByRole("button", {name: /Approvals/});
    fireEvent.click(approvals);
    expect(approvals.getAttribute("aria-pressed")).toBe("true");
    expect(view.container.querySelector(".dash-glass-alert-list")).toBe(list);
    expect(screen.queryByRole("link", {name: /Low stock/})).toBeNull();
    expect(screen.getByRole("link", {name: /RET-1/}).getAttribute("href")).toBe("/sales");
    fireEvent.pointerDown(document.body);
    expect(screen.getByRole("link", {name: /Low stock/})).toBeTruthy();
    const announcements = screen.getByRole("button", {name: "Announcements"});
    fireEvent.click(announcements);
    expect(screen.getByText("No announcements right now")).toBeTruthy();
    fireEvent.click(announcements);
    expect(alertButton.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(approvals);
    fireEvent.keyDown(document, {key: "Escape"});
    expect(alertButton.getAttribute("aria-pressed")).toBe("true");
  });
});

it("opens the saved shop report only after cash closing succeeds", () => {
  const report = vi.fn(), save = vi.fn();
  render(<CashClosing expected={10} shops={[{id:"shop2",name:"West",expected:10,opening:0}]} closed={false} currency="KSh" tr={x=>x} onClose={()=>{}} onSave={save} onReport={report} />);
  expect(screen.queryByText("Daily summary")).toBeNull();
  fireEvent.change(screen.getByLabelText("Actual cash"),{target:{value:"10"}});
  fireEvent.click(screen.getByText("Confirm Cash Closing"));
  fireEvent.click(screen.getByText("Daily summary"));
  expect(save).toHaveBeenCalledTimes(1);
  expect(report).toHaveBeenCalledWith("shop2");
});
