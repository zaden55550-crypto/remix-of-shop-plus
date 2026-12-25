// The open business's Trade features (trade-features.ts) for screens. Follows the account, the open business and settings changes.
import { useEffect, useState } from "react";
import { forOpenBusiness } from "@/lib/businesses";
import { businessTypesOf, store } from "@/lib/shopbook";
import { currentFeatures, fitToShop, type FeatureId, type Features } from "@/lib/trade-features";
import { activeShop, atBusiness, activeBusiness, load, MAIN_BUSINESS, MAIN_LOCATION, selectedShop } from "@/lib/erp";

/** The types of the business being worked in, main first. */
export function openBusinessTypes(): readonly string[] {
  const a = store.get();
  return a ? businessTypesOf(forOpenBusiness(a)) : [];
}

/** The kinds of shop being worked in (owner, 2026-12-26): the chosen shop's own type, picked when it was set up; with all shops
 *  showing, every shop's type. A shop with no type of its own counts as the business's main type. */
export function openShopTypes(): readonly string[] {
  const business = openBusinessTypes();
  try {
    const s = load(), staff = !!store.get()?.staff;
    const id = staff ? activeShop(s) : selectedShop(s);
    const open = activeBusiness(s);
    const shops = s.locations.filter((l) => l.type === "shop" && l.active !== false && atBusiness(l, open));
    const typeOf = (l: { placeType?: string | undefined } | undefined) => (l?.placeType ? [l.placeType] : business.slice(0, 1));
    if (id) return typeOf(shops.find((l) => l.id === id));
    // The first business's main shop may have no record of its own yet; it is the business's main type then.
    const main = open === MAIN_BUSINESS && !shops.some((l) => l.id === MAIN_LOCATION) ? business.slice(0, 1) : [];
    return shops.length ? [...new Set([...main, ...shops.flatMap(typeOf)])] : business;
  } catch { return business; }
}

export function useFeatures(): Features {
  // Prescriptions, gas, IMEI and breakdown also follow the shop: a hardware shop never shows them, even in a business with a pharmacy.
  const read = () => fitToShop(currentFeatures(openBusinessTypes()), openShopTypes());
  const [f, setF] = useState<Features>({ expiry: false, counters: false, vat: false, barcodes: true, weight: false, priceLevels: false, serials: false, gas: false, layby: false, quotations: false, breakdown: false, prescriptions: false });
  useEffect(() => {
    const update = () => setF(read());
    update();
    const events = ["shopbook-settings", "shopbook-prefs", "shopbook-erp", "shopbook-session", "shopbook-shop-view", "storage"];
    for (const e of events) window.addEventListener(e, update);
    return () => { for (const e of events) window.removeEventListener(e, update); };
  }, []);
  return f;
}
export const useFeature = (id: FeatureId) => useFeatures()[id];
