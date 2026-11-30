// Sample company with seven shops (owner, 2026-11-30): Baraka Group, one business running a supermarket, butchery, agrovet,
// pharmacy, hardware, wines & spirits and phone shop, paid through 15 ways to pay. Built like TechPoint (demo.ts): only the real
// ERP actions, one shop at a time (`selectShop`), so every product, sale, stock movement and payment belongs to its own shop and
// the shop menu, Compare shops and every report work on it like on a real business.
import { addCustomer, addEmployee, addNamed, addProduct, adjustStock, cashSession, cashUp, commit, confirmPayroll, confirmSale, load, payPayroll, MAIN_LOCATION, receiveDebt, returnSale, selectShop, type Method, type PaymentCategory, type PayRecord } from "@/lib/erp";
import { addExpense, addExpenseCategory, addMoneyAccount, addSupplier, confirmPurchase, expenseCategories, floatDeposit, floatTransfer, paySupplier } from "@/lib/finance";
import { saveLocation } from "@/lib/locations";

export const GROUP_NAME = "Baraka Group";
export const GROUP_TYPES = ["Supermarket", "Butchery", "Agrovet", "Pharmacy", "Hardware Shop", "Wines & Spirits", "Mobile Phones & Accessories"];

// Shop name, type (as chosen in Business Type), counters, phone, address
const SHOPS: [string, string, number, string, string][] = [
  ["Baraka Supermarket", "Supermarket", 3, "0712 100 001", "Moi Avenue, Nairobi"],
  ["Baraka Butchery", "Butchery", 1, "0712 100 002", "Kenyatta Market, Nairobi"],
  ["Baraka Agrovet", "Agrovet", 1, "0712 100 003", "Thika Road, Kiambu"],
  ["Baraka Pharmacy", "Pharmacy", 2, "0712 100 004", "Ngong Road, Nairobi"],
  ["Baraka Hardware", "Hardware Shop", 1, "0712 100 005", "Industrial Area, Nairobi"],
  ["Baraka Wines & Spirits", "Wines & Spirits", 1, "0712 100 006", "Westlands, Nairobi"],
  ["Baraka Phones & Accessories", "Mobile Phones & Accessories", 1, "0712 100 007", "Luthuli Avenue, Nairobi"],
];

// Ways to pay besides Cash, M-Pesa and Bank: name, kind, opening balance, account/till number
const METHODS: [string, PaymentCategory, number, string][] = [
  ["Airtel Money", "mobile", 18000, "0733 100 200"],
  ["T-Kash", "mobile", 6500, ""],
  ["Equity Bank", "bank", 240000, "0170 2934 5512"],
  ["KCB Bank", "bank", 185000, "1189 4407 21"],
  ["Co-op Bank", "bank", 92000, "0112 0845 3300"],
  ["PesaLink", "bank", 0, ""],
  ["Visa / Mastercard", "card", 0, ""],
  ["Cheque", "cheque", 0, ""],
  ["SasaPay", "wallet", 4200, ""],
  ["Gift Voucher", "other", 0, ""],
  ["Petty Cash", "cash", 15000, ""],
  ["Loyalty Points", "other", 0, ""],
];

// SKU, name, category, buy, sell, opening qty, reorder level, unit
type Item = [string, string, string, number, number, number, number, string];
const STOCK: Record<string, Item[]> = {
  Supermarket: [
    ["SUP-001", "Unga Jogoo Maize Flour 2kg", "Flour", 145, 180, 120, 30, "pcs"],
    ["SUP-002", "Mumias Sugar 1kg", "Sugar", 150, 185, 90, 25, "pcs"],
    ["SUP-003", "Fresh Fri Cooking Oil 1L", "Cooking Oil", 260, 320, 60, 20, "pcs"],
    ["SUP-004", "Brookside Milk 500ml", "Dairy", 50, 65, 150, 40, "pcs"],
    ["SUP-005", "Ketepa Tea Leaves 250g", "Beverages", 140, 180, 45, 15, "pcs"],
    ["SUP-006", "Pishori Rice 2kg", "Rice", 330, 420, 40, 15, "pcs"],
    ["SUP-007", "Omo Washing Powder 1kg", "Detergents", 260, 330, 12, 15, "pcs"],
    ["SUP-008", "Supaloaf Bread 400g", "Bakery", 55, 65, 30, 20, "pcs"],
  ],
  Butchery: [
    ["BUT-001", "Beef (Steak)", "Beef", 600, 750, 80, 20, "kg"],
    ["BUT-002", "Beef (With Bones)", "Beef", 520, 650, 60, 20, "kg"],
    ["BUT-003", "Goat Meat", "Goat", 700, 850, 40, 10, "kg"],
    ["BUT-004", "Whole Chicken (Kienyeji)", "Chicken", 750, 950, 20, 5, "pcs"],
    ["BUT-005", "Beef Sausages 500g", "Processed", 230, 300, 4, 10, "pcs"],
    ["BUT-006", "Mutura", "Processed", 120, 180, 15, 5, "pcs"],
  ],
  Agrovet: [
    ["AGR-001", "DAP Fertilizer 50kg", "Fertilizers", 3300, 3800, 25, 8, "pcs"],
    ["AGR-002", "CAN Fertilizer 50kg", "Fertilizers", 2900, 3400, 20, 8, "pcs"],
    ["AGR-003", "H614 Maize Seed 2kg", "Seeds", 520, 650, 60, 15, "pcs"],
    ["AGR-004", "Dairy Meal 70kg", "Animal Feeds", 2800, 3300, 18, 6, "pcs"],
    ["AGR-005", "Layers Mash 70kg", "Animal Feeds", 3100, 3600, 3, 6, "pcs"],
    ["AGR-006", "Duduthrin Pesticide 1L", "Chemicals", 900, 1200, 14, 4, "pcs"],
    ["AGR-007", "Knapsack Sprayer 16L", "Equipment", 2400, 3200, 6, 2, "pcs"],
  ],
  Pharmacy: [
    ["PHA-001", "Panadol Extra (Pack of 10)", "Pain Relief", 70, 100, 200, 40, "pcs"],
    ["PHA-002", "Amoxicillin 500mg (Pack of 21)", "Antibiotics", 180, 280, 60, 20, "pcs"],
    ["PHA-003", "ORS Sachet", "Rehydration", 15, 30, 150, 40, "pcs"],
    ["PHA-004", "Cetirizine 10mg (Pack of 10)", "Allergy", 40, 80, 80, 20, "pcs"],
    ["PHA-005", "Multivitamin Syrup 200ml", "Vitamins", 280, 400, 25, 8, "pcs"],
    ["PHA-006", "Surgical Face Masks (Box of 50)", "Supplies", 250, 400, 2, 5, "pcs"],
  ],
  "Hardware Shop": [
    ["HAR-001", "Bamburi Cement 50kg", "Cement", 720, 850, 150, 40, "pcs"],
    ["HAR-002", "Iron Sheet Gauge 30 (3m)", "Roofing", 780, 950, 80, 20, "pcs"],
    ["HAR-003", "Crown Paint 4L White", "Paint", 1900, 2400, 20, 6, "pcs"],
    ["HAR-004", "Wire Nails 3 inch", "Nails", 160, 220, 120, 30, "kg"],
    ["HAR-005", "Y12 Steel Bar 12m", "Steel", 1050, 1300, 60, 20, "pcs"],
    ["HAR-006", "PVC Pipe 1/2 inch (6m)", "Plumbing", 320, 450, 5, 10, "pcs"],
  ],
  "Wines & Spirits": [
    ["WIN-001", "Tusker Lager 500ml", "Beer", 180, 250, 240, 48, "pcs"],
    ["WIN-002", "Smirnoff Vodka 750ml", "Spirits", 1250, 1600, 24, 6, "pcs"],
    ["WIN-003", "Johnnie Walker Black 1L", "Whisky", 3900, 4800, 10, 3, "pcs"],
    ["WIN-004", "Four Cousins Red 750ml", "Wine", 780, 1050, 30, 8, "pcs"],
    ["WIN-005", "Coca-Cola 500ml", "Soft Drinks", 55, 80, 180, 48, "pcs"],
    ["WIN-006", "Keringet Water 1L", "Water", 60, 100, 6, 24, "pcs"],
  ],
  "Mobile Phones & Accessories": [
    ["MOB-001", "Samsung Galaxy A16 128GB", "Smartphones", 18500, 22500, 10, 4, "pcs"],
    ["MOB-002", "Tecno Spark 30", "Smartphones", 13500, 17000, 12, 4, "pcs"],
    ["MOB-003", "Infinix Hot 50", "Smartphones", 15000, 18500, 8, 3, "pcs"],
    ["MOB-004", "Oraimo FreePods", "Audio", 2200, 3500, 15, 5, "pcs"],
    ["MOB-005", "USB-C Fast Charger 25W", "Chargers", 900, 1500, 30, 10, "pcs"],
    ["MOB-006", "Tempered Glass Protector", "Accessories", 80, 300, 2, 20, "pcs"],
  ],
};

const P = (cash = 0, mpesa = 0, bank = 0, credit = 0): PayRecord => ({ cash, mpesa, bank, credit });

export function seedGroup() {
  commit((s) => {
    if (!s.businesses.some((b) => b.id === "biz-main")) s.businesses.unshift({ id: "biz-main", name: GROUP_NAME, currency: "KES", businessType: GROUP_TYPES[0]!, businessTypes: [...GROUP_TYPES], industryFamilyId: "trade", createdAt: Date.now(), active: true });
  });

  // Ways to pay: Cash, M-Pesa, Bank, plus twelve more, each with its own balance.
  floatDeposit("cash", 150000, "DEPOSIT", "Opening balance");
  floatDeposit("mpesa", 210000, "DEPOSIT", "Opening balance");
  floatDeposit("bank", 400000, "DEPOSIT", "Opening balance");
  const acct: Record<string, string> = {};
  for (const [name, cat, opening, number] of METHODS) {
    const a = addMoneyAccount(name, cat, number || undefined);
    acct[name] = a.id;
    if (opening) floatDeposit(a.id, opening, "DEPOSIT", "Opening balance");
  }
  const by = (name: string, amount: number): PayRecord => ({ ...P(), [acct[name]!]: amount });

  // Seven shops. The first is the built-in main shop, renamed.
  const shopIds: string[] = [];
  SHOPS.forEach(([name, type, counters, phone, address], i) => {
    const loc = saveLocation({ ...(i === 0 ? { id: MAIN_LOCATION } : {}), name, type: "shop", placeType: type, counters, phone, address, hours: "Mon-Sat 7:00-21:00, Sun 9:00-18:00" });
    shopIds.push(loc.id);
  });

  // Business-wide setup: categories, suppliers, expense categories, staff.
  const cats = [...new Set(Object.values(STOCK).flat().map((p) => p[2]))];
  cats.forEach((n) => addNamed("categories", n));
  const have = expenseCategories(load());
  ["Utilities", "Maintenance", "Marketing", "Security", "Licences"].forEach((n) => { if (!have.includes(n)) addExpenseCategory(n); });
  const sup = {
    Supermarket: addSupplier("Bidco & Unga Distributors", "0700 210 001"),
    Butchery: addSupplier("Kenya Meat Commission", "0700 210 002"),
    Agrovet: addSupplier("Twiga Chemicals Ltd", "0700 210 003"),
    Pharmacy: addSupplier("Dawa Pharmaceuticals", "0700 210 004"),
    "Hardware Shop": addSupplier("Bamburi Cement Dealers", "0700 210 005"),
    "Wines & Spirits": addSupplier("KWAL Distributors", "0700 210 006"),
    "Mobile Phones & Accessories": addSupplier("Nairobi Mobile Distributors", "0700 210 007"),
  } as Record<string, { id: string }>;
  const manager = addEmployee({ name: "Fatuma Abdi", role: "Admin", comp: "salary", salary: 95000, rule: { kind: "none", value: 0, paidOnly: false } });
  const sellers = ["Joseph Njoroge", "Halima Yusuf", "Samuel Kiprono", "Esther Achieng", "Daniel Mutua", "Faith Chebet", "Ali Mohamed"]
    .map((n) => addEmployee({ name: n, role: "Seller", comp: "salary+commission", salary: 25000, rule: { kind: "percent", value: 2, paidOnly: false } }));
  void manager;

  // Each shop: its products, customers, sales (through many ways to pay), a purchase and its running costs.
  SHOPS.forEach(([shopName, type], i) => {
    selectShop(shopIds[i]!);
    // Every shop keeps its own money; the main shop already has the group's opening balances.
    if (i > 0) { floatDeposit("cash", 30000, "DEPOSIT", "Opening balance"); floatDeposit("mpesa", 40000, "DEPOSIT", "Opening balance"); floatDeposit("bank", 250000, "DEPOSIT", "Opening balance"); }
    const st = load(), id: Record<string, string> = {}, price: Record<string, number> = {};
    STOCK[type]!.forEach(([sku, name, cat, buy, sell, qty, min, unit], n) => {
      const p = addProduct({ sku, name, buy, sell, qty, minStock: min, unit, barcode: `6161${String(i + 1).padStart(2, "0")}${String(n + 1).padStart(6, "0")}`, categoryId: st.categories.find((c) => c.name === cat)?.id });
      id[sku] = p.id; price[sku] = sell;
    });
    const line = (sku: string, qty = 1) => ({ productId: id[sku]!, qty });
    const cost = (sku: string, qty = 1) => Math.round(price[sku]! * qty);
    const seller = sellers[i]!.id;
    const cust1 = addCustomer(["Wanjiru Kamau", "Otieno Ouma", "Mwangi Farm Supplies", "Amina Said", "Kamau Builders", "Club Kilele", "Brian Mutiso"][i]!, `0722 ${300 + i}00 1${i}1`);
    const cust2 = addCustomer(["Grace Njeri", "Hotel Savannah", "Chebet Dairy Farm", "Lucy Wairimu", "Peter Contractors", "Moses Langat", "Zainab Hussein"][i]!, `0733 ${400 + i}00 2${i}2`);
    const [a, b, c, d, e] = STOCK[type]!.map((x) => x[0]);
    const weight = STOCK[type]![0]![7] === "kg";
    const qa = weight ? 2.5 : 3;

    // Sales spread across every way to pay.
    confirmSale({ cart: [line(a!, qa)], discount: 0, pay: P(cost(a!, qa)), channel: "POS", sellerId: seller });
    confirmSale({ cart: [line(b!, 2)], discount: 0, pay: P(0, cost(b!, 2)), customerId: cust1.id, channel: "POS", sellerId: seller });
    confirmSale({ cart: [line(c!)], discount: 0, pay: P(0, 0, cost(c!)), channel: "Sales" });
    const methodsHere = [["Airtel Money", "Equity Bank"], ["T-Kash", "Visa / Mastercard"], ["KCB Bank", "Cheque"], ["SasaPay", "Visa / Mastercard"], ["Co-op Bank", "PesaLink"], ["Visa / Mastercard", "Gift Voucher"], ["Loyalty Points", "Airtel Money"]][i]!;
    confirmSale({ cart: [line(d!)], discount: 0, pay: by(methodsHere[0]!, cost(d!)), channel: "POS" });
    confirmSale({ cart: [line(e!, 2)], discount: 0, pay: by(methodsHere[1]!, cost(e!, 2)), customerId: cust2.id, channel: "Sales", sellerId: seller });
    // Split payment: part M-Pesa, part another method.
    const split = cost(a!, 2), half = Math.round(split / 2);
    confirmSale({ cart: [line(a!, 2)], discount: 0, pay: { ...P(0, half), [acct[methodsHere[0]!]!]: split - half }, channel: "POS" });
    // On credit, then part paid.
    const owed = cost(b!, 3);
    confirmSale({ cart: [line(b!, 3)], discount: 0, pay: P(Math.round(owed * 0.4), 0, 0, owed - Math.round(owed * 0.4)), customerId: cust2.id, channel: "Sales" });
    receiveDebt(cust2.id, Math.round(owed * 0.3), "mpesa");
    // A return at the supermarket and the phone shop.
    if (i === 0 || i === 6) { const s = confirmSale({ cart: [line(c!)], discount: 0, pay: P(cost(c!)), channel: "POS" }); returnSale(s.id, [line(c!)], "cash"); }

    // Restock from the shop's supplier: half paid now by bank, the rest owed.
    const [, , , buy] = STOCK[type]!.find((x) => x[0] === a)!;
    const restock = weight ? 40 : 20, total = buy * restock;
    confirmPurchase({ lines: [{ productId: id[a!]!, qty: restock, cost: buy }], pay: P(0, 0, Math.round(total / 2), total - Math.round(total / 2)), supplierId: sup[type]!.id, updateCost: false });

    // Running costs.
    ([["Rent", [60000, 25000, 30000, 40000, 35000, 45000, 30000][i]!, "bank", `${shopName} rent`], ["Utilities", 4000 + i * 900, "mpesa", "Electricity & water"],
      ["Transport", 1500 + i * 300, "cash", "Deliveries"]] as [string, number, Method, string][])
      .forEach(([category, amount, method, note]) => addExpense({ category, amount, method, note }));

    // A stock count that found one missing at the hardware and phone shops.
    if (i === 4 || i === 6) adjustStock(id[e!]!, load().products.find((p) => p.id === id[e!])!.qty - 1, "Stock count: 1 missing");
    // Banking the supermarket's cash before closing.
    if (i === 0) floatTransfer("cash", "bank", 50000);
    // End of day: the drawer is counted at every till (the agrovet is KSh 500 short).
    cashUp(cashSession(load()).expected - (i === 2 ? 500 : 0), "End of day");
  });

  // Back to the group view, with money moves and a supplier payment.
  selectShop(null);
  paySupplier(sup["Agrovet"]!.id, 20000, "bank");
  floatTransfer(acct["Equity Bank"]! as Method, "mpesa", 30000);
  floatDeposit("bank", 500000, "DEPOSIT", "Capital in: group expansion");
  floatDeposit("bank", 40000, "WITHDRAWAL", "Owner personal withdrawal");

  // Last month's payroll, paid from the bank (salaries plus the sellers' commission).
  const now = new Date(), from = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime(), to = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59).getTime();
  load().employees.forEach((e) => { const run = confirmPayroll(e.id, from, to, 0); if (run.net > 0) payPayroll(run.id, "bank", run.net); });
  commit((_s, c) => c.audit("DEMO DATA LOADED", `${GROUP_NAME} sample dataset (7 shops)`));
}
