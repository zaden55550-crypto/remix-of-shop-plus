import { beforeEach, describe, expect, it } from "vitest";
import * as erp from "@/lib/erp";
import { store } from "@/lib/shopbook";
import { hashPassword } from "@/lib/device-password";
import { approvePrice, approvesPricesDirectly, setOwnerPin, setStaffPin, switchCashier } from "@/lib/ready-setup";

// The shop price (owner, 2026-12-25): the till fills in the selling price and the cashier may change it, but below the shop price
// the owner or an admin must approve, and the sale records who did.
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("shopbook.account", JSON.stringify({ shopName: "Kifaru", email: "k@example.com", currency: "KES", password: "x", plan: "business", trialStart: Date.now(), businessId: "biz-1" }));
  localStorage.setItem("shopbook.session", "1");
});

const suit = () => {
  const p = erp.addProduct({ name: "Men's Suit", buy: 5500, sell: 7000, qty: 10 } as erp.NewProduct);
  erp.updateProduct(p.id, { tradePrices: { minimum: 6000 } });
  return p;
};
const sell = (productId: string, price: number, extra: Partial<erp.CartLine> = {}) =>
  erp.confirmSale({ cart: [{ productId, qty: 1, price, priceReason: "Manual price", ...extra }], discount: 0, pay: { cash: price, mpesa: 0, bank: 0, credit: 0 }, channel: "POS" });

describe("shop price", () => {
  it("sells at the filled-in price or any price down to the shop price without asking", () => {
    const p = suit();
    expect(erp.shopFloor(erp.load().products[0]!)).toBe(6000);
    erp.confirmSale({ cart: [{ productId: p.id, qty: 1 }], discount: 0, pay: { cash: 7000, mpesa: 0, bank: 0, credit: 0 }, channel: "POS" });
    expect(sell(p.id, 6000).total).toBe(6000);
    expect(erp.load().audit.some((a) => a.action === "SOLD BELOW SHOP PRICE")).toBe(false);
  });

  it("refuses a price below the shop price without approval, and records who approved one", () => {
    const p = suit();
    expect(() => sell(p.id, 5900)).toThrow("needs the owner's or an admin's approval");
    expect(erp.load().sales).toHaveLength(0);
    expect(erp.load().products[0]!.qty).toBe(10);
    const sale = sell(p.id, 5900, { approvedBy: "Owner" });
    expect(sale.items[0]!.price).toBe(5900);
    expect(erp.load().audit.find((a) => a.action === "SOLD BELOW SHOP PRICE")?.detail).toContain("approved by Owner");
  });

  it("does not hold the owner's wholesale price to the shop price", () => {
    const p = suit();
    expect(sell(p.id, 5800, { priceReason: "Wholesale price" }).total).toBe(5800);
  });

  it("leaves products without a shop price as before", () => {
    const p = erp.addProduct({ name: "Soap", buy: 50, sell: 100, qty: 5 } as erp.NewProduct);
    expect(sell(p.id, 60).total).toBe(60);
  });

  it("lets only the owner's password, the owner's PIN or an admin's PIN approve", async () => {
    store.update({ password: await hashPassword("owner-secret") });
    await setOwnerPin("4321");
    erp.commit((st) => { st.employees = [{ id: "a1", name: "Halima", role: "admin", active: true } as erp.Employee, { id: "m1", name: "Baraka", role: "manager", active: true } as erp.Employee, { id: "c1", name: "Amina", role: "shopkeeper", active: true } as erp.Employee]; });
    await setStaffPin("a1", "1111"); await setStaffPin("m1", "2222"); await setStaffPin("c1", "3333");
    expect(await approvePrice(erp.load(), "owner-secret")).toBe("Owner");
    expect(await approvePrice(erp.load(), "4321")).toBe("Owner");
    expect(await approvePrice(erp.load(), "1111")).toBe("Halima");
    await expect(approvePrice(erp.load(), "2222")).rejects.toThrow("Only the owner or an admin");
    await expect(approvePrice(erp.load(), "3333")).rejects.toThrow("Only the owner or an admin");
    await expect(approvePrice(erp.load(), "")).rejects.toThrow("Only the owner or an admin");
  });

  it("approves by selling on the owner's own device, but not while a cashier is switched in", async () => {
    expect(approvesPricesDirectly()).toBe("Owner");
    erp.commit((st) => { st.employees = [{ id: "c1", name: "Amina", role: "shopkeeper", active: true } as erp.Employee, { id: "a1", name: "Halima", role: "admin", active: true } as erp.Employee]; });
    await setStaffPin("c1", "1111"); await setStaffPin("a1", "2222");
    await switchCashier(erp.load(), "1111");
    expect(approvesPricesDirectly()).toBe("");
    await switchCashier(erp.load(), "2222");
    expect(approvesPricesDirectly()).toBe("Halima");
  });
});
