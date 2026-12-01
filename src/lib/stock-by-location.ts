// Stock by Location (owner, 2026-12-01; Inventory › All Products, tap a Stock badge): a read-only breakdown of one product's
// on-hand quantity at each location of the open business, worked out from the stock movements exactly as Inventory does
// (`shopStock` for shops, `heldAt` for stores and warehouses). It needs the whole business's records, so it is only offered
// on the owner's device; an employee's copy holds just their own location (see the caller). Nothing here writes anything.
import { activeBusiness, atBusiness, heldAt, isStorageLocation, MAIN_LOCATION, shopStock, type ErpState, type Location } from "@/lib/erp";
import { listLocations } from "@/lib/locations";

export type LocationStock = { id: string; name: string; code: string; type: Location["type"]; qty: number };

/** Each active location of the open business with the product's quantity there, or null when the product isn't in these records. */
export function stockByLocation(full: ErpState, productId: string): LocationStock[] | null {
  const product = full.products.find((p) => p.id === productId);
  if (!product) return null;
  const business = activeBusiness(full);
  return listLocations(full)
    .filter((l) => l.active !== false && atBusiness(l, business))
    .map((l) => ({
      id: l.id, name: l.name, code: l.code, type: l.type,
      // The main shop holds whatever no other location does; every other place holds the sum of its own movements.
      qty: isStorageLocation(l) ? heldAt(full, product.id, l.id) : shopStock(full, product, l.id),
    }))
    .sort((a, b) => Number(a.id !== MAIN_LOCATION) - Number(b.id !== MAIN_LOCATION));
}
