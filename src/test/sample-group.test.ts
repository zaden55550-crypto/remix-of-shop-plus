import { beforeEach, describe, expect, it } from "vitest";
import { leaveSampleShop, startSampleShop } from "@/lib/sample-shop";
import { atShop, load, paymentMethods, shopStock } from "@/lib/erp";
import { listLocations } from "@/lib/locations";
import { store } from "@/lib/shopbook";

describe("Baraka Group sample (seven shops)", () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

  it("opens with seven shops of different kinds, 15 ways to pay and sales at every shop", () => {
    startSampleShop("group");
    expect(store.get()?.shopName).toBe("Baraka Group (sample)");
    const s = load();
    const shops = listLocations(s).filter((l) => l.type === "shop");
    expect(shops.map((l) => l.placeType)).toEqual(["Supermarket", "Butchery", "Agrovet", "Pharmacy", "Hardware Shop", "Wines & Spirits", "Mobile Phones & Accessories"]);
    expect(paymentMethods(s).filter((m) => m.active).length).toBeGreaterThanOrEqual(15);
    for (const shop of shops) {
      expect(s.sales.filter((x) => atShop(x, shop.id)).length).toBeGreaterThanOrEqual(7);
      expect(s.products.filter((p) => atShop(p, shop.id)).length).toBeGreaterThanOrEqual(6);
    }
    // Sales were paid through the added methods, not only Cash/M-Pesa/Bank.
    const used = new Set(s.sales.flatMap((x) => Object.entries(x.pay).filter(([, v]) => v > 0).map(([k]) => k)));
    expect([...used].filter((k) => k.startsWith("acct-")).length).toBeGreaterThanOrEqual(10);
    // Stock belongs to its shop: beef is at the butchery, not the supermarket.
    const beef = s.products.find((p) => p.name === "Beef (Steak)")!;
    expect(shopStock(s, beef, shops[1]!.id)).toBeGreaterThan(0);
    expect(shopStock(s, beef, shops[0]!.id)).toBe(0);
    // The rest of a working business: purchases, expenses, returns, cash-ups at every shop, payroll and money moves.
    expect(s.purchases.length).toBeGreaterThanOrEqual(7);
    expect(s.expenses.length).toBeGreaterThanOrEqual(21);
    expect(s.returns.length).toBeGreaterThanOrEqual(2);
    expect(s.cash.filter((c) => c.type === "CASH UP").length).toBe(7);
    expect(s.payrolls.length).toBe(8);
    leaveSampleShop();
    expect(store.get()).toBeNull();
  });

  it("still opens TechPoint by default", () => {
    startSampleShop();
    expect(store.get()?.shopName).toBe("TechPoint Electronics (sample)");
  });
});
