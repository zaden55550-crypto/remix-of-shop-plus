// Prescriptions only for shops that may sell medicines (owner, 2026-12-26): a pharmacy has them from the start, a supermarket or
// a general retail shop may switch them on, and every other kind of shop (hardware, wines & spirits…) never sees them.
import { beforeEach, describe, expect, it } from "vitest";
import { businessTypesForFamily } from "@/lib/industry-config";
import { RX_ALLOWED_TYPES, SHOP_FIT, currentFeatures, featureAllowed, defaultFeatures, prescriptionsAllowed, relevantFeatures, saveFeatures } from "@/lib/trade-features";

describe("prescriptions follow the kind of shop", () => {
  beforeEach(() => localStorage.clear());

  it("only lists real Trade types", () => {
    const trade = businessTypesForFamily("trade").map((t) => t.name);
    for (const t of RX_ALLOWED_TYPES) expect(trade).toContain(t);
  });

  it("allows pharmacies, supermarkets and general retail shops, and nothing else", () => {
    for (const t of ["Pharmacy", "Supermarket", "Retail Shop", "Mini-mart / Kiosk"]) expect(prescriptionsAllowed([t]), t).toBe(true);
    for (const t of ["Hardware Shop", "Wines & Spirits", "Butchery", "Shoe Shop", "Gas / LPG Dealer"]) expect(prescriptionsAllowed([t]), t).toBe(false);
    expect(prescriptionsAllowed(["Hardware Shop", "Pharmacy"])).toBe(true);
    expect(prescriptionsAllowed([])).toBe(true);
  });

  it("starts switched on only for a pharmacy", () => {
    expect(defaultFeatures(["Pharmacy"]).prescriptions).toBe(true);
    expect(defaultFeatures(["Supermarket"]).prescriptions).toBe(false);
  });

  it("stays off for a shop that can't sell medicines, even if it was switched on before", () => {
    saveFeatures({ prescriptions: true });
    expect(currentFeatures(["Supermarket"]).prescriptions).toBe(true);
    expect(currentFeatures(["Wines & Spirits"]).prescriptions).toBe(false);
    expect(currentFeatures(["Hardware Shop"]).prescriptions).toBe(false);
  });

  it("is not offered as a switch to a hardware shop", () => {
    expect(relevantFeatures(["Hardware Shop"], { prescriptions: true })).not.toContain("prescriptions");
    expect(relevantFeatures(["Pharmacy"], {})).toContain("prescriptions");
  });
});

describe("gas, IMEI and breakdown follow the kind of shop too", () => {
  beforeEach(() => localStorage.clear());

  it("only lists real Trade types", () => {
    const trade = businessTypesForFamily("trade").map((t) => t.name);
    for (const set of Object.values(SHOP_FIT)) for (const t of set) expect(trade).toContain(t);
  });

  it("keeps each tool to the shops that use it", () => {
    expect(featureAllowed("gas", ["Gas / LPG Dealer"])).toBe(true);
    expect(featureAllowed("gas", ["Hardware Shop"])).toBe(false);
    expect(featureAllowed("serials", ["Mobile Phones & Accessories"])).toBe(true);
    expect(featureAllowed("serials", ["Butchery"])).toBe(false);
    expect(featureAllowed("breakdown", ["Butchery"])).toBe(true);
    expect(featureAllowed("breakdown", ["Wines & Spirits"])).toBe(false);
    expect(featureAllowed("counters", ["Hardware Shop"])).toBe(true);
  });

  it("stays off for the wrong kind of shop even if it was switched on", () => {
    saveFeatures({ gas: true, serials: true, breakdown: true });
    const hw = currentFeatures(["Hardware Shop"]);
    expect([hw.gas, hw.serials, hw.breakdown]).toEqual([false, false, false]);
    expect(currentFeatures(["General Trade"]).gas).toBe(true);
  });
});
