import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CartCheckout, lineForAmount } from "@/components/shopbook/cart-sheet";
import { parseQty } from "@/lib/qty-parse";
import * as erp from "@/lib/erp";

afterEach(cleanup);
const shop = () => {
  const s = erp.empty();
  s.products.push({ id: "meat", name: "Beef", buy: 500, sell: 800, qty: 10, unit: "kg", createdAt: 1 });
  s.products.push({ id: "soap", name: "Soap", buy: 50, sell: 100, qty: 5, unit: "pcs", createdAt: 1 });
  return s;
};
function setup(line: erp.CartLine) {
  const setLine = vi.fn();
  render(<CartCheckout s={shop()} cart={[line]} money={(n: number) => `KSh ${n}`} tr={(x: string) => x} channel="Sales" setLine={setLine} remove={vi.fn()} clear={vi.fn()} back={vi.fn()} saveDraft={vi.fn()} onDone={vi.fn()} />);
  return setLine;
}

describe("typed quantities", () => {
  it("reads decimals, fractions and mixed fractions", () => {
    expect(parseQty("0.5")).toBe(0.5);
    expect(parseQty("1/2")).toBe(0.5);
    expect(parseQty("1 3/4")).toBe(1.75);
    expect(parseQty("1 and 3/4 yards")).toBe(1.75);
    expect(parseQty("2.25 yard")).toBe(2.25);
    expect(parseQty("¼")).toBe(0.25);
    expect(parseQty("abc")).toBeNull();
  });
  it("sets half a kg from the quantity box", () => {
    const setLine = setup({ productId: "meat", qty: 1 });
    fireEvent.change(screen.getByRole("textbox", { name: "Quantity Beef" }), { target: { value: "1/2" } });
    expect(setLine).toHaveBeenCalledWith({ productId: "meat", qty: 0.5 });
  });
  it("blocks more than the stock on hand", () => {
    const setLine = setup({ productId: "meat", qty: 1 });
    fireEvent.change(screen.getByRole("textbox", { name: "Quantity Beef" }), { target: { value: "11" } });
    expect(setLine).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Complete Sale/ })).toBeDisabled();
  });
  it("blocks half a piece", () => {
    const setLine = setup({ productId: "soap", qty: 1 });
    fireEvent.change(screen.getByRole("textbox", { name: "Quantity Soap" }), { target: { value: "0.5" } });
    expect(setLine).not.toHaveBeenCalled();
  });
});

describe("typed amounts", () => {
  it("KSh 100 of 800/kg meat is 0.125 kg at the normal price", () => {
    const setLine = setup({ productId: "meat", qty: 1 });
    fireEvent.change(screen.getByRole("textbox", { name: "Amount Beef" }), { target: { value: "100" } });
    expect(setLine).toHaveBeenCalledWith({ productId: "meat", qty: 0.125 });
  });
  it("an amount that does not divide evenly keeps the exact money with a recorded price override", () => {
    const l = lineForAmount(shop(), { productId: "meat", qty: 1 }, 333)!;
    expect(l.qty).toBe(0.416);
    expect(Math.round(l.qty * l.price! * 100) / 100).toBe(333);
    expect(l.priceReason).toBe("Manual amount");
  });
});

describe("shop price approval", () => {
  // The owner's shop price for the suit is 6,000: the cashier may type a lower price only with the owner's or an admin's approval.
  const suitShop = async () => {
    const { hashPassword } = await import("@/lib/device-password");
    const s = erp.empty();
    s.products.push({ id: "suit", name: "Men's Suit", buy: 5500, sell: 7000, qty: 4, unit: "pcs", createdAt: 1, tradePrices: { minimum: 6000 } });
    s.employees.push({ id: "a1", name: "Halima", role: "admin", active: true, pin: await hashPassword("1111") } as erp.Employee);
    return s;
  };
  const renderCart = (s: erp.ErpState, line: erp.CartLine) => render(<CartCheckout s={s} cart={[line]} money={(n: number) => `KSh ${n}`} tr={(x: string) => x} channel="POS" setLine={vi.fn()} remove={vi.fn()} clear={vi.fn()} back={vi.fn()} saveDraft={vi.fn()} onDone={vi.fn()} />);
  afterEach(() => localStorage.clear());

  it("asks a cashier for the owner's or an admin's approval and shows who approved", async () => {
    localStorage.setItem("shopbook.account", JSON.stringify({ shopName: "Kifaru", currency: "KES", plan: "business" }));
    localStorage.setItem("shopbook.tillCashier", JSON.stringify({ id: "c1", name: "Amina", role: "shopkeeper" }));
    renderCart(await suitShop(), { productId: "suit", qty: 1, price: 5900, priceReason: "Manual price" });
    expect(screen.getByText(/Below the shop price/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ask for approval" }));
    const box = await screen.findByLabelText("Owner password or admin PIN");
    fireEvent.change(box, { target: { value: "2222" } });
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Approve" })).not.toBeDisabled(), { timeout: 5000 });
    expect(screen.queryByText(/approved by/)).toBeNull(); // a manager's or wrong PIN approves nothing
    fireEvent.change(box, { target: { value: "1111" } });
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(await screen.findByText(/approved by Halima/, {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it("needs no PIN when the owner sells on their own device", async () => {
    localStorage.setItem("shopbook.account", JSON.stringify({ shopName: "Kifaru", currency: "KES", plan: "business" }));
    renderCart(await suitShop(), { productId: "suit", qty: 1, price: 5900, priceReason: "Manual price" });
    fireEvent.click(screen.getByRole("button", { name: "Ask for approval" }));
    expect(await screen.findByText(/approved by Owner/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Owner password or admin PIN")).toBeNull();
  });
});

describe("controlled drugs (owner, 2026-12-26)", () => {
  it("a shop without Prescriptions can't sell a controlled drug", () => {
    const s = shop();
    s.products.push({ id: "mor", name: "Morphine", buy: 50, sell: 100, qty: 5, unit: "pcs", createdAt: 1, rx: "controlled" } as erp.Product);
    render(<CartCheckout s={s} cart={[{ productId: "mor", qty: 1 }]} money={(n: number) => `KSh ${n}`} tr={(x: string) => x} channel="Sales" setLine={vi.fn()} remove={vi.fn()} clear={vi.fn()} back={vi.fn()} saveDraft={vi.fn()} onDone={vi.fn()} />);
    expect(screen.getByRole("alert").textContent).toMatch(/controlled drug can only be sold/);
    expect(screen.getByRole("button", { name: /Complete Sale/ })).toBeDisabled();
  });
});
