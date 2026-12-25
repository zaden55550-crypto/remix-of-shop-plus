// Drives the real Inventory screen (router mocked) and checks each workflow's effect on the saved ERP records.
import { TEXT_SIZES } from "@/lib/prefs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import * as erp from "@/lib/erp";
import { saveAttribute } from "@/lib/catalog";
import { confirmPurchase, returnPurchase } from "@/lib/finance";
import * as downloads from "@/lib/download";
import { appBadges, appsGlance } from "@/lib/apps-glance";
import { NotificationBell } from "@/components/shopbook/global-application-header";
import { saveLocation } from "@/lib/locations";
import { setMenuStyle } from "@/components/shopbook/inventory-menus";

const navigate = vi.hoisted(() => () => {});
// The URL search a Dashboard link would carry (?menu=…&sub=…&filter=…); empty for a plain visit.
const link = vi.hoisted(() => ({ search: {} as Record<string, string> }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => ({ options, useSearch: () => link.search }),
  useNavigate: () => navigate, // stable like the real hook; a new fn per render loops the account effect
  Link: ({ children }: { children: unknown }) => children,
}));
vi.mock("@/components/shopbook/business-assistant", () => ({ ShopBotLauncher: () => null }));
vi.mock("@/components/shopbook/connection-status", () => ({ ConnectionStatus: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const { Route } = await import("@/routes/inventory");
const { toast } = await import("sonner");
const Inventory = (Route as unknown as { options: { component: () => ReactElement } }).options.component;

const account = { shopName: "Test Shop", email: "t@example.com", currency: "KES", password: "x", plan: "trial", trialStart: Date.now() };
beforeEach(() => {
  link.search = {};
  localStorage.clear();
  localStorage.setItem("shopbook.account", JSON.stringify(account));
  // These tests drive the previous menus; the simpler menus (the default) are tested in "Inventory's new menus" below.
  localStorage.setItem("shopbook.inventoryMenus", "previous");
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.success).mockClear();
});

const open = async (menu: RegExp, sub?: RegExp) => {
  render(<Inventory />);
  fireEvent.click(await screen.findByRole("tab", { name: menu }));
  if (sub) fireEvent.click(screen.queryByRole("tab", { name: sub }) ?? screen.getByRole("button", { name: sub })); // Add Product opens from All Products' button
};
// Labels pass through translation, which can change their case ("Product name").
const field = (label: RegExp) => screen.getByLabelText(new RegExp(label.source, "i"), { selector: "input,select" }) as HTMLInputElement;
const pick = (name: string) => {
  fireEvent.focus(screen.getByPlaceholderText(/Select, search or scan product/));
  const dialog = screen.queryByRole("dialog");
  fireEvent.click((dialog ? within(dialog) : screen).getByRole("button", { name: new RegExp(name) }));
};
const errors = () => vi.mocked(toast.error).mock.calls.map((c) => c[0]);

describe("Inventory screen", () => {
  it("reuses a conversion without posting it", async () => {
    erp.addProduct({name:"Water carton",qty:5,buy:240,sell:360});
    erp.addProduct({name:"Water bottle",qty:0,buy:10,sell:15});
    const before=erp.load().movements;
    await open(/Products & Stock/, /^Stock Conversion$/);
    fireEvent.click(screen.getByText(/Choose the bale/));
    fireEvent.click(screen.getByText(/Water carton/));
    fireEvent.click(screen.getByText("Choose a product"));
    fireEvent.click(screen.getByText(/Water bottle/));
    fireEvent.change(screen.getByPlaceholderText("Quantity"),{target:{value:"24"}});
    fireEvent.click(screen.getByRole("button",{name:"Save for reuse"}));
    cleanup();
    await open(/Products & Stock/, /^Stock Conversion$/);
    fireEvent.change(screen.getByLabelText("Saved conversions"),{target:{value:"0"}});
    expect(screen.getByPlaceholderText("Quantity")).toHaveValue(24);
    expect(erp.load().movements).toEqual(before);
  });
  it("puts location controls in one header and restores a count draft without moving stock", async () => {
    const p=erp.addProduct({name:"Lamp",qty:6,buy:5,sell:10});
    await open(/Products & Stock/, /^Stock by Location$/);
    const head=within(document.querySelector(".pv-compact header") as HTMLElement);
    expect(head.getByRole("searchbox")).toBeTruthy();
    for (const name of ["Sent","Received","Manage transfers"]) expect(head.getByRole("button",{name})).toBeTruthy();
    const count=()=>fireEvent.click(screen.getByRole("tab",{name:"Stock Count"}));
    count();
    fireEvent.change(screen.getByLabelText(p.name),{target:{value:"2"}});
    fireEvent.click(screen.getByRole("tab",{name:"Stock by Location"}));
    count();
    expect(screen.getByLabelText(p.name)).toHaveValue(2);
    expect(erp.load().products[0]?.qty).toBe(6);
    expect(erp.load().stockAdjustments).toHaveLength(0);
    fireEvent.click(screen.getByRole("tab",{name:"Configuration"}));
    fireEvent.click(screen.getByRole("tab",{name:"Inventory Preferences"}));
    fireEvent.click(screen.getByRole("checkbox", { name: /Compact lists/ }));
    expect(document.querySelector(".inventory-app[data-inventory-compact]")).toBeTruthy();
  });
  it("keeps review and count actions in the heading above the three metrics", async () => {
    await open(/^Overview$/);
    const header = () => within(document.querySelector(".pv-compact > header") as HTMLElement);
    const checkMetrics = () => expect(document.querySelectorAll(".pv-compact .kpi-row > .dash-kpi")).toHaveLength(3);
    for (const name of ["Pending Approvals", "Alerts", "Expiring Soon"]) {
      fireEvent.click(screen.getByRole("tab", {name}));
      expect(header().getByRole("heading", {name})).toBeTruthy();
      expect(header().getByRole("button", {name:name === "Expiring Soon" ? "Stock In" : "Stock Setup"})).toBeTruthy();
      if (name === "Alerts") expect(header().getByRole("button", {name:"All"})).toBeTruthy();
      if (name === "Expiring Soon") checkMetrics();
    }
    fireEvent.click(screen.getByRole("tab", {name:"Products & Stock"}));
    fireEvent.click(screen.getByRole("tab", {name:"Stock Count"}));
    expect(header().getByRole("searchbox")).toBeTruthy();
    expect(header().getByRole("checkbox", {name:"Blind count"})).toBeTruthy();
    expect(header().getByRole("button", {name:"Scan items"})).toBeTruthy();
    expect(header().getByRole("button", {name:"Submit for approval"})).toBeTruthy();
    checkMetrics();
  });
  it("opens the trade reports and submits a blind count without changing stock", async () => {
    const p = erp.addProduct({ name: "Trade cable", qty: 5, buy: 20, sell: 30 });
    await open(/^Reports$/);
    for (const tab of ["Profitability","Slow-moving stock","Dead stock","Reservations","Stock Valuation","Stock Movement","Stock Performance","Stock Aging","Loss & Waste","Expiry Report","Reorder Report","Count Variance","Returns & Transfers"]) {
      fireEvent.click(within(screen.getByLabelText("Inventory submenu")).getByRole("tab", { name: tab }));
      expect(document.querySelector(".pv-body h2")?.textContent).toBe(tab);
    }
    fireEvent.click(screen.getByRole("tab", {name:"Products & Stock"}));
    fireEvent.click(screen.getByRole("tab", {name:"Stock Count"}));
    fireEvent.click(screen.getByLabelText("Blind count"));
    fireEvent.change(screen.getByLabelText(p.name), {target:{value:"3"}});
    fireEvent.click(screen.getByRole("button",{name:"Submit for approval"}));
    expect(erp.load().stockAdjustments[0]).toMatchObject({status:"pending",lines:[{delta:-2}]});
    expect(erp.load().products[0]?.qty).toBe(5);
    fireEvent.click(screen.getByRole("tab",{name:"Overview"}));
    fireEvent.click(screen.getByRole("tab",{name:"Pending Approvals"}));
    expect(screen.getByText(erp.load().stockAdjustments[0]!.ref)).toBeTruthy();
  });
  it("tracks holds by reason and prevents duplicate releases", () => {
    const p=erp.addProduct({name:"Box",qty:5,buy:4,sell:6});
    erp.changeStockHold(p.id,"Reserved",3,false);
    expect(erp.load().products[0]?.qty).toBe(2);
    expect(erp.stockValuation(erp.load())).toMatchObject({cost:20,retail:12,potential:4});
    expect(()=>erp.changeStockHold(p.id,"Damaged",2,true)).toThrow();
    expect(()=>erp.changeStockHold(p.id,"Reserved",4,true)).toThrow();
    expect(()=>erp.removeProduct(p.id)).toThrow(/holds/);
    erp.changeStockHold(p.id,"Reserved",3,true);
    expect(erp.heldUnits(erp.load(),p.id)).toBe(0);
    expect(erp.load().products[0]?.qty).toBe(5);
  });
  it("reviews a fractional count for the selected shop and rejects a stale review", async () => {
    const main = erp.addProduct({ name: "Coffee", buy: 10, sell: 20, qty: 8, unit: "kg" });
    const town = saveLocation({ name: "Town", type: "shop" });
    erp.selectShop(town.id);
    const coffee = erp.addProduct({ name: "Coffee", buy: 10, sell: 20, qty: 4, unit: "kg" });
    erp.selectShop(null);
    await open(/Configuration/);
    fireEvent.change(screen.getByRole("combobox", { name: "More tools" }), { target: { value: "Stock Count" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Shop" }), { target: { value: town.id } });
    fireEvent.change(screen.getByPlaceholderText("Search products"), { target: { value: "Coffee" } });
    fireEvent.click(screen.getByRole("button", { name: "Count" }));
    const counted = screen.getByRole("textbox", { name: /Counted.*Coffee/ });
    fireEvent.change(counted, { target: { value: "-2" } });
    fireEvent.click(screen.getByRole("button", { name: "Review count" }));
    expect(screen.queryByRole("dialog", { name: "Review stock count" })).toBeNull();
    fireEvent.change(counted, { target: { value: "2 1/2" } });
    const review = () => {
      fireEvent.click(screen.getByRole("button", { name: "Review count" }));
      return within(screen.getByRole("dialog", { name: "Review stock count" }));
    };
    let dialog = review();
    expect(dialog.getByRole("cell", { name: "4 kg" })).toBeInTheDocument();
    expect(dialog.getByRole("cell", { name: "2.5 kg" })).toBeInTheDocument();
    expect(dialog.getByRole("cell", { name: "-1.5 kg" })).toBeInTheDocument();
    expect(erp.load().movements.filter((m) => m.type === "ADJUSTMENT")).toHaveLength(0);
    await act(async () => erp.stockIn(coffee.id, 1, "Stock in"));
    fireEvent.click(dialog.getByRole("button", { name: "Post adjustments" }));
    expect(errors()).toContain("Stock changed after review. Check the latest expected quantities and review again.");
    expect(erp.load().movements.filter((m) => m.type === "ADJUSTMENT")).toHaveLength(0);
    dialog = review();
    expect(dialog.getByRole("cell", { name: "5 kg" })).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button", { name: "Post adjustments" }));
    const after = erp.load();
    expect(after.movements.filter((m) => m.type === "ADJUSTMENT")).toEqual([
      expect.objectContaining({ productId: coffee.id, locationId: town.id, qty: -2.5 }),
    ]);
    expect(after.products.find((p) => p.id === main.id)?.qty).toBe(8);
  });

  it("keeps app shortcuts visible and opens shop choices only on request", async () => {
    saveLocation({ name: "Town", type: "shop" });
    await open(/Overview/);
    const avatar = screen.getByRole("button", { name: "Shop Menu" });
    fireEvent.click(avatar);
    const manage = screen.getByRole("button", { name: "Manage businesses" });
    expect(manage).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Town" })).toBeNull();
    expect(screen.getByRole("group", { name: "Go to another app" })).toBeVisible();
    fireEvent.click(manage);
    expect(screen.getByRole("button", { name: "Town" })).toBeVisible();
    fireEvent.click(avatar);
    fireEvent.click(avatar);
    expect(screen.getByRole("button", { name: "Manage businesses" })).toHaveAttribute("aria-expanded", "false");
  });

  it("collapses app shortcuts and steps through saved text sizes in the avatar menu", async () => {
    await open(/Overview/);
    fireEvent.click(screen.getByRole("button", { name: "Shop Menu" }));
    const toggle = screen.getByRole("button", { name: "Go to another app" });
    const grid = document.getElementById(toggle.getAttribute("aria-controls")!);
    expect(grid).toBeVisible();
    fireEvent.click(toggle);
    expect(grid).not.toBeVisible();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(grid).toBeVisible();
    const slider = screen.getByRole("slider", { name: "Text Size" });
    expect(slider).toHaveValue("10");
    expect(slider).toHaveAttribute("max", "20");
    expect(slider.parentElement?.querySelectorAll(".size-ticks i")).toHaveLength(21);
    for (const [i, size] of TEXT_SIZES.entries()) {
      fireEvent.change(slider, {target:{value:String(i)}});
      expect(slider).toHaveValue(String(i));
      expect(localStorage.getItem("shopbook.textSize")).toBe(size);
    }
    fireEvent.change(slider, {target:{value:"10"}});
  });

  it("opens either account panel on its own and closes it independently", async () => {
    localStorage.setItem("shopbook.account", JSON.stringify({ ...account, demo: true }));
    localStorage.setItem("shopbook.session", "1");
    await open(/Products & Stock/, /All Products/);
    const trial = screen.getByRole("button", { name: "ERP trial" });
    const sample = screen.getByRole("button", { name: "Sample" });
    const handles = sample.closest(".erp-account-tabs");
    expect(handles?.previousElementSibling).toHaveAccessibleName("Inventory navigation");
    expect(handles?.nextElementSibling).toHaveAccessibleName("Inventory submenu");
    fireEvent.click(trial);
    expect(screen.getByRole("region", { name: "ERP Trial" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Sample shop" })).toBeNull();
    fireEvent.click(sample);
    fireEvent.click(trial);
    expect(screen.queryByRole("region", { name: "ERP Trial" })).toBeNull();
    expect(screen.getByRole("region", { name: "Sample shop" })).toBeInTheDocument();
  });

  it("places the only Sample control between the main menu and the overview KPIs", async () => {
    localStorage.setItem("shopbook.account", JSON.stringify({ ...account, demo: true }));
    localStorage.setItem("shopbook.session", "1");
    await open(/Overview/);
    const sample = screen.getByRole("button", { name: "Sample" });
    const handles = sample.closest(".erp-account-tabs");
    expect(handles?.previousElementSibling).toHaveAccessibleName("Inventory navigation");
    expect(handles?.nextElementSibling).toHaveAccessibleName("Inventory submenu");
    const kpis = screen.getByText("Total Products").closest(".inv-kpis");
    expect(handles?.compareDocumentPosition(kpis!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("gives Overview movements and attention their own labeled columns", async () => {
    const product = erp.addProduct({ name: "Test cable", buy: 1, sell: 2, qty: 3, unit: "pcs", minStock: 4 });
    erp.stockOut(product.id, 1, "Damaged");
    erp.stockIn(product.id, 1, "Delivery");
    erp.stockOut(product.id, 1, "Broken");
    await open(/Overview/);
    for (const name of ["Recent Stock In", "Recent Stock Out"]) {
      const table = within(screen.getByRole("table", { name }));
      expect(table.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["No.", "Product", "Date & Time", "Reference", "Quantity"]);
      const rows = table.getAllByRole("row").slice(1);
      expect(rows.map((row) => within(row).getAllByRole("cell")[0]?.textContent)).toEqual(["1", "2"]);
      expect(table.getAllByRole("cell", { name: "Test cable" })).toHaveLength(2);
    }
    const attention = within(screen.getByRole("table", { name: "Stock needs attention" }));
    expect(attention.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["No.", "Product", "Availability", "Reorder level", "Status"]);
    expect(attention.getByRole("cell", { name: "2 pcs" })).toBeInTheDocument();
  });

  it("shows the full total of the app badges in Inventory and in the launcher bell", async () => {
    const customer = erp.addCustomer("Credit customer");
    const stocked = erp.addProduct({ name: "Soap", buy: 1, sell: 2, qty: 100 });
    for (let i = 0; i < 7; i++) {
      erp.addProduct({ name: `Unavailable product ${i + 1}`, buy: 1, sell: 2, qty: 0 });
      erp.confirmSale({ cart: [{ productId: stocked.id, qty: 1 }], discount: 0, pay: { cash: 0, mpesa: 0, bank: 0, credit: 2 }, customerId: customer.id, channel: "POS" });
    }
    const s = erp.load();
    const badges = appBadges(appsGlance(s));
    expect(badges).toMatchObject({ inventory: 7, sales: 7 });
    await open(/Overview/);
    expect(screen.getByRole("button", { name: "Notifications: 14" })).toHaveTextContent("14");
    cleanup();
    render(<NotificationBell s={s} badges={badges} launcher open setOpen={() => {}} />);
    expect(screen.getByRole("button", { name: "Notifications: 14" })).toHaveTextContent("14");
    expect(screen.getByText(/7 sales not fully paid/i)).toBeInTheDocument();
  });

  it("lists every product needing attention beside what is selling fast, without a search field", async () => {
    for (let i = 1; i <= 10; i++) {
      erp.addProduct({ name: `Reorder item ${i}`, buy: 1, sell: 2, qty: 0 });
    }
    const seller = erp.addProduct({ name: "Fast soap", buy: 1, sell: 2, qty: 50 });
    erp.confirmSale({ cart: [{ productId: seller.id, qty: 30 }], discount: 0, pay: { cash: 60, mpesa: 0, bank: 0, credit: 0 }, channel: "POS" });
    await open(/Overview/);
    const attention = within(screen.getByRole("region", { name: "Stock needs attention" }));
    expect(within(attention.getByRole("table", { name: "Stock needs attention" })).getAllByRole("row")).toHaveLength(11);
    const fast = within(attention.getByRole("table", { name: "Selling fast (last 30 days)" }));
    expect(fast.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["No.", "Product", "Sold", "In stock", "Days left"]);
    const row = fast.getByRole("cell", { name: "Fast soap" }).closest("tr") as HTMLElement;
    expect(within(row).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["1", "Fast soap", "30 pcs", "20 pcs", "20"]);
    for (let i = 1; i <= 10; i++) {
      expect(attention.getByRole("cell", { name: `Reorder item ${i}` })).toBeInTheDocument();
    }
    expect(screen.queryByRole("textbox", { name: "Search products..." })).toBeNull();
  });

  it("shows stock with its unit, numbers rows and hides unused columns without changing records", async () => {
    erp.addProduct({ name: "USB-C Fast Charger 25W", buy: 1, sell: 2, qty: 27, unit: "Piece" });
    erp.addProduct({ name: "Wire Nails 3 Inch", buy: 1, sell: 2, qty: 119, unit: "Kg" });
    erp.addProduct({ name: "Beef (Steak)", buy: 1, sell: 2, qty: 115.5, unit: "kg" });
    erp.addProduct({ name: "Cable", buy: 1, sell: 2, qty: 2, unit: "pcs", pieces: 1 });
    erp.addProduct({ name: "Out of stock", buy: 1, sell: 2, qty: 0 });
    const before = localStorage.getItem("shopbook.erp");
    await open(/Products & Stock/, /All Products/);

    for (const [name, label] of [
      ["USB-C Fast Charger 25W", "27 pcs"], ["Wire Nails 3 Inch", "119 kg"],
      ["Beef (Steak)", "115.5 kg"], ["Cable", "2 pcs"], ["Out of stock", "0 pcs"],
    ] as const) {
      const row = screen.getByRole("button", { name }).closest("tr");
      expect(row?.querySelector(".pw-stock-quantity")?.textContent).toBe(label);
    }
    for (const heading of ["Category", "Brand", "SKU", "Barcode", "Unit", "Pieces"]) {
      expect(screen.queryByRole("columnheader", { name: heading })).toBeNull();
    }
    expect(Array.from(document.querySelectorAll(".pw-row-select > span"), (cell) => cell.textContent)).toEqual(["01", "02", "03", "04", "05"]);
    const charger = screen.getByRole("button", { name: "USB-C Fast Charger 25W" }).closest("tr");
    expect(Array.from(charger?.querySelectorAll(".ksh-amount") ?? [], (cell) => [
      cell.getAttribute("aria-label"), cell.querySelector("small")?.textContent,
    ])).toEqual([["1 KSh", "KSh"], ["2 KSh", "KSh"]]);
    const searchBar = screen.getByRole("textbox", { name: /Search product by name, SKU or barcode/i }).closest(".pw-search");
    expect(searchBar).toContainElement(screen.getByRole("button", { name: "Scan barcode" }));
    expect(screen.queryByRole("tab", { name: "Labels" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Configuration" }));
    expect(screen.getByRole("tab", { name: "Product Setup", selected: true })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Product Setup & Master Catalog Configuration/ })).toBeInTheDocument();
    expect(document.querySelector(".glass-overlay")).toBeNull();
    const tools = screen.getByRole("combobox", { name: "More tools" });
    for (const name of ["Stock Count", "Reorder", "Shop Prices", "Quick Add", "Labels", "Expiry"]) {
      expect(screen.queryByRole("tab", { name })).toBeNull();
      expect(within(tools).getByRole("option", { name })).toBeInTheDocument();
    }
    expect(localStorage.getItem("shopbook.erp")).toBe(before);
  });

  it.each([
    ["Pharmacy", "Prescriptions"], ["Supermarket", "Reorder"], ["Clothing & Fashion Shop", "Variant Manager"],
  ])("suggests shortcuts for %s and remembers owner preferences", async (businessType, tool) => {
    localStorage.setItem("shopbook.account", JSON.stringify({ ...account, businessType }));
    await open(/Configuration/);
    expect(await screen.findByRole("tab", { name: tool })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Shortcuts" }));
    const panel = within(screen.getByRole("dialog", { name: "Shortcuts" }));
    fireEvent.click(panel.getByRole("checkbox", { name: tool }));
    fireEvent.click(panel.getByRole("checkbox", { name: "Quick Add" }));
    fireEvent.click(panel.getByRole("button", { name: "Done" }));
    cleanup();
    await open(/Configuration/);
    expect(await screen.findByRole("tab", { name: "Quick Add" })).toBeVisible();
    expect(screen.queryByRole("tab", { name: tool })).toBeNull();
  });

  it("shows only unpinned tools and hides More tools when all are pinned", async () => {
    await open(/Configuration/);
    fireEvent.click(await screen.findByRole("button", { name: "Shortcuts" }));
    const panel = within(screen.getByRole("dialog", { name: "Shortcuts" }));
    const boxes = panel.getAllByRole("checkbox") as HTMLInputElement[];
    for (const box of boxes) if (!box.checked) fireEvent.click(box);
    fireEvent.click(panel.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("combobox", { name: "More tools" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Shortcuts" }));
    const editor = within(screen.getByRole("dialog", { name: "Shortcuts" }));
    fireEvent.click(editor.getByRole("checkbox", { name: "Quick Add" }));
    fireEvent.click(editor.getByRole("button", { name: "Done" }));
    const tools = screen.getByRole("combobox", { name: "More tools" });
    expect(within(tools).getAllByRole("option").map(o => o.textContent)).toEqual(["More tools (1)", "Quick Add"]);
  });

  it("splits an older product only after every size is counted and confirmed", async () => {
    const old = erp.addProduct({ name: "Boots", buy: 5, sell: 10, qty: 3, variants: [
      { id: "a", name: "Size 39", qty: 1 }, { id: "b", name: "Size 41", qty: 2 },
    ] });
    await open(/Products & Stock/, /All Products/);
    fireEvent.click(screen.getByRole("button", { name: "Edit Boots" }));
    fireEvent.click(screen.getByRole("button", { name: "Split stock" }));
    const split = within(screen.getByRole("dialog", { name: "Split stock" }));
    const confirm = split.getByRole("button", { name: "Confirm" });
    fireEvent.change(split.getByLabelText("Size 39"), { target: { value: "2" } });
    expect(confirm).toBeDisabled();
    fireEvent.change(split.getByLabelText("Size 41"), { target: { value: "1" } });
    expect(erp.load().products).toHaveLength(1);
    fireEvent.click(confirm);
    expect(erp.load().products.find(p => p.id === old.id)?.archived).toBe(true);
    expect(erp.load().products.find(p => p.name === "Boots · Size 39")?.qty).toBe(2);
  });

  it("generates colour and shoe size combinations in a draft without duplicates", async () => {
    saveAttribute({ name: "Colour", values: [{ name: "Blue" }, { name: "Red" }] });
    saveAttribute({ name: "Shoe size", values: [{ name: "40" }, { name: "40.5" }] });
    await open(/Products & Stock/, /Add Product/);
    fireEvent.click(screen.getByRole("button", { name: "Attributes" }));
    for (const name of ["Blue", "Red", "40", "40.5"]) fireEvent.click(screen.getByRole("button", { name }));
    const generate = screen.getByRole("button", { name: "Generate variants (4)" });
    fireEvent.click(generate);
    fireEvent.click(generate);
    for (const label of ["Blue / 40", "Blue / 40.5", "Red / 40", "Red / 40.5"]) {
      expect(screen.getByDisplayValue(label)).toBeInTheDocument();
    }
    expect(erp.load().products).toHaveLength(0);
    fireEvent.change(field(/Product Name/), { target: { value: "Trainers" } });
    fireEvent.change(field(/Opening Qty · Blue \/ 40\.5/), { target: { value: "3" } });
    fireEvent.change(field(/Opening Qty · Red \/ 40\.5/), { target: { value: "2" } });
    fireEvent.change(field(/Barcode · Red \/ 40\.5/), { target: { value: "SH405" } });
    fireEvent.change(field(/Sell Price.*Red \/ 40\.5/), { target: { value: "150" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Product/ }));
    const saved = erp.load();
    expect(saved.products).toHaveLength(4);
    expect(new Set(saved.products.map(p => p.barcode)).size).toBe(4);
    const red = erp.findByCode(saved, "SH405")!;
    expect(red).toMatchObject({ name: "Trainers · Red / 40.5", qty: 2, sell: 150 });
    expect(Object.values(red.attributes!).map(ids => ids.length)).toEqual([1, 1]);
    expect(saved.movements).toHaveLength(2);
    expect(saved.movements.find(m => m.productId === red.id)).toMatchObject({ type: "OPENING", qty: 2 });
  });

  it("Add Product saves through the engine and blocks a duplicate barcode", async () => {
    erp.addProduct({ name: "Existing", buy: 1, sell: 2, qty: 1, barcode: "111" });
    await open(/Products & Stock/, /Add Product/);
    fireEvent.change(field(/Product Name/), { target: { value: "Tea" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Barcode" }), { target: { value: "111" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Product/ }));
    expect(errors()).toContain("Barcode already used by another product");
    expect(erp.load().products).toHaveLength(1);
  });

  it("Add Product leaves unspecified category, brand, SKU and barcode blank", async () => {
    await open(/Products & Stock/, /Add Product/);
    expect(screen.queryByLabelText(/Minimum Stock/i)).toBeNull();
    expect(screen.queryByLabelText(/Reorder Level/i)).toBeNull();
    fireEvent.change(field(/Product Name/), { target: { value: "Salt" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Product/ }));
    const p = erp.load().products[0];
    expect(p?.minStock).toBeUndefined();
    expect(p?.categoryId).toBeUndefined();
    expect(p?.brandId).toBeUndefined();
    expect(p?.sku).toBeUndefined();
    expect(p?.barcode).toBeUndefined();
    expect(erp.stockStatus({ ...p!, qty: erp.DEFAULT_MIN_STOCK })).toBe("LOW");
  });

  it("Category is picked from the shop's categories, like Edit Product", async () => {
    erp.addNamed("categories", "Groceries");
    erp.addNamed("categories", "Hardware");
    await open(/Products & Stock/, /Add Product/);
    fireEvent.change(field(/Product Name/), { target: { value: "Rice" } });
    const groceries = erp.load().categories.find((c) => c.name === "Groceries")!;
    fireEvent.change(screen.getByRole("combobox", { name: "Category" }), { target: { value: groceries.id } });
    fireEvent.click(screen.getByRole("button", { name: /Save Product/ }));
    expect(erp.load().products[0]?.categoryId).toBe(groceries.id);
  });

  it("Add Product shows only the essentials; More details opens the rest, and a medicine saves Prescription needed", async () => {
    const cat = erp.addNamed("categories", "Medicines");
    await open(/Products & Stock/, /Add Product/);
    expect(screen.queryByRole("textbox", { name: /Description/ })).toBeNull();
    expect(screen.queryByLabelText(/Prescription needed/)).toBeNull();
    fireEvent.change(field(/Product Name/), { target: { value: "Amoxil 500mg" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Category" }), { target: { value: cat!.id } });
    fireEvent.change(screen.getByLabelText(/Prescription needed/), { target: { value: "prescription" } });
    fireEvent.click(screen.getByRole("button", { name: "Description" }));
    expect(screen.getByRole("textbox", { name: /Description/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Save Product/ }));
    expect(erp.load().products[0]).toMatchObject({ name: "Amoxil 500mg", categoryId: cat?.id, rx: "prescription" });
  });

  it("Next barcode fills in the shop's next own number", async () => {
    erp.addProduct({ name: "Old", buy: 1, sell: 2, qty: 0, barcode: "2000000000015" });
    await open(/Products & Stock/, /Add Product/);
    fireEvent.change(field(/Product Name/), { target: { value: "New" } });
    fireEvent.click(screen.getByRole("button", { name: "Next barcode" }));
    expect((screen.getByRole("textbox", { name: "Barcode" }) as HTMLInputElement).value).toBe("2000000000022");
    fireEvent.click(screen.getByRole("button", { name: /Save Product/ }));
    expect(erp.load().products.find((p) => p.name === "New")?.barcode).toBe("2000000000022");
  });

  it("Shop price opens from More details on Add Product and is saved", async () => {
    await open(/Products & Stock/, /Add Product/);
    expect(screen.queryByLabelText(/Shop price/)).toBeNull();
    fireEvent.change(field(/Product Name/), { target: { value: "Soap" } });
    fireEvent.change(field(/Selling Price/), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "Shop price" }));
    fireEvent.change(screen.getByLabelText(/Shop price/), { target: { value: "90" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Product/ }));
    expect(erp.load().products[0]?.tradePrices).toEqual({ minimum: 90 });
  });

  it("Add Product offers serial / IMEI tracking and a warranty for electronics", async () => {
    const phones = erp.addNamed("categories", "Mobile Phones");
    await open(/Products & Stock/, /Add Product/);
    expect(screen.queryByLabelText(/Warranty/)).toBeNull();
    fireEvent.change(field(/Product Name/), { target: { value: "Tecno Spark 20" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Category" }), { target: { value: phones!.id } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Track serial/ }));
    fireEvent.change(screen.getByLabelText(/Warranty/), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Product/ }));
    expect(erp.load().products[0]).toMatchObject({ serialTracked: true, warrantyMonths: 12 });
  });

  it("Add Product saves every field, and Save & Add Another leaves a clean form for the next one", async () => {
    await open(/Products & Stock/, /Add Product/);
    fireEvent.change(field(/Product Name/), { target: { value: "Tea" } });
    fireEvent.change(field(/Pieces/), { target: { value: "24" } });
    fireEvent.change(field(/Opening Stock/), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "Description" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Description/ }), { target: { value: "Green tea" } });
    fireEvent.click(screen.getByRole("button", { name: /Save & Add Another/ }));
    expect(erp.load().products[0]).toMatchObject({ name: "Tea", pieces: 24, qty: 6, description: "Green tea" });
    expect(erp.load().products[0]?.image).toBeUndefined(); // no picture is ever made up
    expect((field(/Product Name/) as HTMLInputElement).value).toBe("");
    // The form is empty, so clicking again can't create a second product
    fireEvent.click(screen.getByRole("button", { name: /Save Product/ }));
    expect(erp.load().products).toHaveLength(1);
  });

  it("Stock In and Stock Out open as lists in the main content area, with status filters and no KPI cards", async () => {
    await open(/Products & Stock/, /Stock In/);
    const view = document.querySelector(".inventory-content .inventory-stock-view") as HTMLElement;
    expect(view).not.toBeNull();
    expect(within(view).getByRole("heading", { name: "Stock In" })).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Receipt status" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["All Receipts", "Received", "Pending", "Cancelled"]);
    expect(view.querySelector(".dash-kpi, .kpi-row")).toBeNull();
    // The form floats over the page and closes with nothing typed.
    fireEvent.click(screen.getAllByRole("button", { name: /Receive Stock/ })[0]!);
    expect(document.querySelector(".glass-page")).not.toBeNull();
    fireEvent.click(within(document.querySelector(".glass-page") as HTMLElement).getAllByRole("button", { name: "Close" })[0]!);
    expect(document.querySelector(".glass-page")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Stock Out/ }));
    expect(within(screen.getByRole("group", { name: "Stock out status" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["All", "Pending", "Approved", "Rejected"]);
    const toolbar = screen.getByText("Record and manage outgoing stock.").closest("header")!.nextElementSibling as HTMLElement;
    expect(toolbar).toHaveClass("sd-toolbar", "is-one-row");
    expect(within(toolbar).getByPlaceholderText(/Search product, reference or reason/)).toBeTruthy();
    expect(within(toolbar).getByRole("group", { name: "Stock out status" })).toBeTruthy();
    expect(within(toolbar).getByRole("button", { name: /Record Stock Out/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Stock Out Records" })).toBeTruthy();
    expect(document.querySelector(".inventory-stock-view .dash-kpi, .inventory-stock-view .kpi-row")).toBeNull();
  });

  const addLine = (name: string) => {
    const page = within(document.querySelector(".glass-page") as HTMLElement);
    fireEvent.change(page.getByPlaceholderText("Search or scan a product to add..."), { target: { value: name } });
    fireEvent.click(page.getByRole("option", { name: new RegExp(name) }).querySelector("button") ?? page.getByRole("option", { name: new RegExp(name) }));
    return page;
  };

  it("Stock In: a pending receipt changes nothing; confirming adds the stock once with its batch", async () => {
    const p = erp.addProduct({ name: "Rice", buy: 100, sell: 150, qty: 2, unit: "Kg" });
    await open(/Products & Stock/, /Stock In/);
    fireEvent.click(screen.getAllByRole("button", { name: /Receive Stock/ })[0]!);
    const page = addLine("Rice");
    fireEvent.change(page.getByLabelText("Received", { selector: "input" }), { target: { value: "3" } });
    fireEvent.change(page.getByLabelText("Cost / Unit", { selector: "input" }), { target: { value: "110" } });
    fireEvent.change(page.getByLabelText("Batch No.", { selector: "input" }), { target: { value: "LOT-7" } });
    fireEvent.click(page.getByRole("button", { name: "Save as Pending" }));
    expect(errors()).toEqual([]);
    const saved = erp.load().stockReceipts[0]!;
    expect(saved).toMatchObject({ status: "pending", totalQty: 3, total: 330 });
    expect(erp.load().products.find((x) => x.id === p.id)?.qty).toBe(2);
    // The details open after saving; Confirm asks first.
    const details = within(document.querySelector(".glass-page") as HTMLElement);
    fireEvent.click(details.getByRole("button", { name: /Confirm Receipt/ }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Confirm Receipt" }));
    expect(erp.load().products.find((x) => x.id === p.id)).toMatchObject({ qty: 5, buy: 110 });
    const move = erp.load().movements.find((m) => m.productId === p.id && m.type === "STOCK IN");
    expect(move).toMatchObject({ source: saved.ref, batch: "LOT-7" });
    expect(erp.load().stockReceipts[0]?.status).toBe("received");
    expect(screen.queryByRole("button", { name: /Confirm Receipt/ })).toBeNull();
  });

  it("Warehouse Stock lists what a warehouse holds and offers no way to change it; Stock In can receive into it", async () => {
    const depot = saveLocation({ name: "Depot", type: "warehouse" });
    const p = erp.addProduct({ name: "Rice", buy: 100, sell: 150, qty: 2, unit: "Kg" });
    saveLocation({ name: "Town", type: "shop", connected: [depot.id] });
    erp.stockIn(p.id, 7, "Bulk", undefined, depot.id);
    const before = JSON.stringify(erp.load());
    await open(/Products & Stock/, /Warehouse Stock/);
    const text = document.body.textContent ?? "";
    for (const shown of ["Depot", "Rice", "7 Kg", "Town"]) expect(text).toContain(shown);
    expect(JSON.stringify(erp.load())).toBe(before);
    fireEvent.click(screen.getByRole("button",{name:"Shelf & bin"}));
    const dialog=within(screen.getByRole("dialog",{name:"Shelf & bin"}));
    fireEvent.change(dialog.getByLabelText("Shelf"),{target:{value:"A2"}});
    fireEvent.change(dialog.getByLabelText("Bin"),{target:{value:"B3"}});
    fireEvent.click(dialog.getByRole("button",{name:"Save"}));
    expect(screen.getByText("A2")).toBeTruthy();
    expect(screen.getByText("B3")).toBeTruthy();
    expect(erp.heldAt(erp.load(),p.id,depot.id)).toBe(7);
    cleanup();
    await open(/Products & Stock/, /Stock In/);
    fireEvent.click(screen.getAllByRole("button", { name: /Receive Stock/ })[0]!);
    const page = addLine("Rice");
    fireEvent.change(page.getByLabelText("Received", { selector: "input" }), { target: { value: "3" } });
    fireEvent.change(page.getByLabelText(/Warehouse \/ Storage Location/, { selector: "select" }), { target: { value: depot.id } });
    fireEvent.click(page.getByRole("button", { name: /Confirm Receipt/ }));
    expect(errors()).toEqual([]);
    expect(erp.heldAt(erp.load(), p.id, depot.id)).toBe(10);
  });

  it("Stock Out: submitted for approval changes nothing; approving removes the stock; the card shows reference, product, quantity and reason", async () => {
    const p = erp.addProduct({ name: "Cooking Oil 1L", buy: 200, sell: 260, qty: 10, unit: "pcs" });
    await open(/Products & Stock/, /Stock Out/);
    fireEvent.click(screen.getByRole("button", { name: /Record Stock Out/ }));
    const page = addLine("Cooking Oil");
    fireEvent.change(page.getByLabelText(/^Reason/, { selector: "select" }), { target: { value: "Damaged Goods" } });
    fireEvent.change(page.getByLabelText("Quantity to Remove", { selector: "input" }), { target: { value: "11" } });
    expect(page.getByText("More than available")).toBeTruthy();
    fireEvent.change(page.getByLabelText("Quantity to Remove", { selector: "input" }), { target: { value: "5" } });
    fireEvent.click(page.getByRole("button", { name: "Submit for Approval" }));
    expect(errors()).toEqual([]);
    expect(erp.load().products.find((x) => x.id === p.id)?.qty).toBe(10);
    fireEvent.click(within(document.querySelector(".glass-page") as HTMLElement).getByRole("button", { name: /Approve/ }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Approve" }));
    expect(erp.load().products.find((x) => x.id === p.id)?.qty).toBe(5);
    fireEvent.keyDown(window, { key: "Escape" });
    const card = document.querySelector(".sd-record") as HTMLElement;
    const ref = erp.load().stockOuts[0]!.ref;
    for (const shown of [ref, "Approved", "Cooking Oil 1L", "5 pcs", "Damaged Goods", "View Details"]) expect(card.textContent).toContain(shown);
    fireEvent.click(within(screen.getByRole("group", { name: "Stock out status" })).getByRole("button", { name: "Rejected" }));
    expect(document.querySelector(".sd-record")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Search product, reference or reason…"), { target: { value: "oil" } });
    fireEvent.click(within(screen.getByRole("group", { name: "Stock out status" })).getByRole("button", { name: "All" }));
    expect(document.querySelectorAll(".sd-record")).toHaveLength(1);
  });

  it("Stock History lists each movement as a compact record, read-only, with the real movement types", async () => {
    const p = erp.addProduct({ name: "Pen", buy: 1, sell: 2, qty: 5 });
    erp.stockIn(p.id, 2, "Restock");
    erp.stockOut(p.id, 1, "Damaged");
    erp.adjustStock(p.id, 5, "Count");
    const transfer = erp.createTransfer(p.id, 1, "Town", "Main");
    erp.sendTransfer(transfer.id);
    const before = erp.load().movements;
    await open(/Products & Stock/, /Stock History/);
    expect(screen.getByRole("heading", { name: "Stock History" })).toBeTruthy();
    expect(screen.getByText("Track every inventory movement.")).toBeTruthy();
    expect(screen.getByPlaceholderText("Search product, reference, SKU or user…")).toBeTruthy();
    expect(document.querySelector(".dash-kpi")).toBeNull();
    const list = screen.getByRole("list", { name: "Stock Movements" });
    const adjust = within(list).getByText("Adjustment").closest("li")!;
    expect(adjust.textContent).toMatch(/MOV-[A-Z0-9]{6}/);
    expect(adjust.textContent).toContain("Pen");
    expect(adjust.textContent).toContain("-1 pcs");
    expect(adjust.textContent).toMatch(/6( pcs)? → 5( pcs)?/);
    const count = () => /(\d+)\s*entries/i.exec(document.body.textContent ?? "")?.[1];
    expect(count()).toBe("5");
    const type = screen.getByRole("combobox", { name: "Movement type" });
    for (const [chip, n] of [["Stock In", 2], ["Stock Out", 1], ["Adjustments", 1], ["Sales", 0], ["Transfers", 1], ["All Movements", 5]] as const) {
      fireEvent.change(type, { target: { value: chip } });
      expect(count()).toBe(String(n));
    }
    const again = within(screen.getByRole("list", { name: "Stock Movements" })).getByText("Adjustment").closest("li")!;
    fireEvent.click(within(again).getByRole("button", { name: /View Details/ }));
    const details = screen.getByRole("dialog");
    for (const shown of ["Movement Reference", "Previous Stock", "New Stock", "User Responsible", "Admin", "Count"]) expect(details.textContent).toContain(shown);
    expect(within(details).queryByRole("textbox")).toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(erp.load().movements).toEqual(before);
  });

  it("opens sale, purchase and both return records without changing stock", async () => {
    const p = erp.addProduct({ name: "Paper", buy: 10, sell: 20, qty: 5 });
    const lines = [{ productId: p.id, qty: 1 }];
    const pay = { cash: 20, mpesa: 0, bank: 0, credit: 0 };
    const sale = erp.confirmSale({ cart: lines, discount: 0, pay, channel: "POS" });
    const purchase = confirmPurchase({ lines: [{ productId: p.id, qty: 2, cost: 10 }], pay, updateCost: false });
    returnPurchase(purchase.id, [{ productId: p.id, qty: 2 }], "cash");
    erp.returnSale(sale.id, lines, "cash");
    const snapshot = erp.load();
    await open(/Products & Stock/, /Stock History/);
    const type = screen.getByRole("combobox", { name: "Movement type" });
    for (const [filter, ref] of [["Purchases", purchase.ref], ["Sales", sale.ref],
      ["Returns", snapshot.returns[0]!.ref], ["Returns", snapshot.purchaseReturns[0]!.ref]] as const) {
      fireEvent.change(type, { target: { value: filter } });
      const records = within(screen.getByRole("list", { name: "Stock Movements" }));
      expect(records.getAllByRole("listitem")).toHaveLength(filter === "Returns" ? 2 : 1);
      const record = records.getAllByRole("listitem").find((li) => li.textContent?.includes(ref))!;
      fireEvent.click(within(record).getByRole("button", { name: /View Details/ }));
      fireEvent.click(within(screen.getByRole("dialog")).getAllByRole("button", { name: new RegExp(ref) })[0]!);
      expect(screen.getByRole("dialog").getAttribute("aria-label")).toContain(ref);
      fireEvent.keyDown(window, { key: "Escape" });
    }
    expect(erp.load().movements).toEqual(snapshot.movements);
  });

  it("limits the records, print, CSV and PDF to the selected product", async () => {
    const p = erp.addProduct({ name: "Blue pen", buy: 1, sell: 2, qty: 5 });
    erp.addProduct({ name: "Blue pen pack", buy: 10, sell: 20, qty: 3 });
    erp.stockOut(p.id, 1, "Damaged");
    await open(/Products & Stock/, /Stock History/);
    const records = () => within(screen.getByRole("list", { name: "Stock Movements" })).getAllByRole("listitem");
    expect(records()).toHaveLength(3);
    fireEvent.click(within(records()[0]!).getByRole("button", { name: "Blue pen" }));
    expect(records()).toHaveLength(2);
    const csv = vi.spyOn(downloads, "download").mockImplementation(() => {});
    const pdf = vi.spyOn(downloads, "downloadBlob").mockImplementation(() => {});
    try {
      fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
      expect(csv.mock.calls[0]![1]).toContain("Damaged");
      expect(csv.mock.calls[0]![1]).not.toContain("Blue pen pack");
      fireEvent.click(screen.getByRole("button", { name: "PDF" }));
      expect(pdf.mock.calls[0]![0].type).toBe("application/pdf");
      fireEvent.click(screen.getByRole("button", { name: "Print" }));
      const preview = screen.getByRole("dialog", { name: "Stock History" });
      expect(preview).toHaveTextContent("Damaged");
      expect(preview).not.toHaveTextContent("Blue pen pack");
      fireEvent.click(within(preview).getAllByRole("button", { name: "Exit" })[0]!);
      fireEvent.click(screen.getByRole("button", { name: "All Products" }));
      expect(records()).toHaveLength(3);
    } finally {
      csv.mockRestore();
      pdf.mockRestore();
    }
  });

  it("Stock Adjustment: a count saved for approval changes nothing until approved, then shows in Stock History", async () => {
    const p = erp.addProduct({ name: "Cooking Oil 1L", buy: 200, sell: 260, qty: 70 });
    await open(/Products & Stock/, /Stock Adjustment/);
    expect(screen.getByText("Correct and reconcile inventory quantities.")).toBeTruthy();
    expect(document.querySelector(".dash-kpi")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: /New Adjustment/ })[0]!);
    const form = document.querySelector(".glass-page") as HTMLElement;
    fireEvent.change(within(form).getByPlaceholderText("Search or scan a product to add..."), { target: { value: "oil" } });
    fireEvent.click(within(form).getAllByRole("option").find((o) => o.textContent?.includes("Cooking Oil"))!.querySelector("button")!);
    fireEvent.change(within(form).getByLabelText("Physical Count"), { target: { value: "65" } });
    expect(form.textContent).toContain("-5");
    fireEvent.change(within(form).getAllByRole("combobox").find((el) => (el as HTMLSelectElement).options[0]?.text === "Choose a reason")!, { target: { value: "Physical Stock Count" } });
    fireEvent.change(within(form).getByPlaceholderText("What happened?"), { target: { value: "Monthly count" } });
    fireEvent.click(within(form).getByRole("button", { name: "Submit for Approval" }));
    expect(erp.load().products.find((x) => x.id === p.id)?.qty).toBe(70);
    const view = document.querySelector(".glass-page") as HTMLElement;
    fireEvent.click(within(view).getByRole("button", { name: "Approve" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Approve" }));
    expect(erp.load().products.find((x) => x.id === p.id)?.qty).toBe(65);
    fireEvent.keyDown(window, { key: "Escape" });
    const card = document.querySelector(".sd-record") as HTMLElement;
    for (const shown of [erp.load().stockAdjustments[0]!.ref, "Approved", "Cooking Oil 1L", "-5", "Physical Stock Count", "70 → 65", "View Details"]) expect(card.textContent).toContain(shown);
    fireEvent.change(screen.getByRole("combobox", { name: "Adjustment status" }), { target: { value: "pending" } });
    expect(document.querySelector(".sd-record")).toBeNull();
    expect(erp.load().movements.filter((m) => m.source === erp.load().stockAdjustments[0]!.ref)).toEqual([expect.objectContaining({ type: "ADJUSTMENT", qty: -5 })]);
  });

  it("shows six linked views with read-only examples on a fresh shop", async () => {
    await open(/Returns & Transfers/);
    const nav=within(screen.getByRole("tablist",{name:"Inventory submenu"}));
    expect(nav.getAllByRole("tab").map(b=>b.textContent)).toEqual(["All","Customer Returns","Supplier Returns","Transfers","Sent","Received"]);
    for(const name of ["All","Transfers","Sent","Received"]){
      fireEvent.click(nav.getByRole("tab",{name}));
      expect(screen.getByText("TR-028")).toBeTruthy();
    }
    expect(erp.load().transfers).toHaveLength(0);
  });

  it("keeps transfer requests together, dispatches after approval and receives in parts", async () => {
    const p = erp.addProduct({ name: "Chair", buy: 1, sell: 2, qty: 5 });
    const east = saveLocation({ name: "East Branch", type: "shop" });
    await open(/Returns & Transfers/);
    const click = (name:string) => fireEvent.click(screen.getByRole("button",{name}));
    const tab = (name:string) => fireEvent.click(screen.getByRole("tab",{name}));
    const change = (label:RegExp,value:string) => fireEvent.change(field(label),{target:{value}});
    expect(screen.getByRole("tab",{name:"All",selected:true})).toBeTruthy();
    tab("Transfers");
    click("New Transfer");
    change(/To Location/,east.id);
    change(/^Product$/,p.id);
    change(/^Quantity$/,"3");
    change(/Transfer Reason/,"Restock");
    click("Save Draft");
    const ref = erp.load().transfers[0]!.ref;
    click(ref);click("Edit Draft");
    expect(field(/^Quantity$/).value).toBe("3");
    change(/Transfer Reason/,"Restock for Monday");
    click("Save Draft");
    expect(erp.load().transfers).toHaveLength(1);
    for(const action of ["Submit Transfer","Approve","Dispatch"]){
      expect(erp.load().products[0]!.qty).toBe(5);
      click(ref);click(action);
    }
    expect(erp.load().products[0]!.qty).toBe(2);
    tab("Sent"); click("In Transit");click(ref);
    change(/Received.*Chair/,"1");click("Receive");
    tab("Received"); click("Partial");click(ref);
    change(/Received.*Chair/,"1");change(/Damaged.*Chair/,"1");click("Receive");
    click("Discrepancy");click(ref);click("Complete");
    expect(erp.load().transfers[0]?.status).toBe("COMPLETED");
    expect(erp.heldAt(erp.load(),p.id,east.id)).toBe(2);
    tab("All");click("Transfers");
    fireEvent.change(screen.getByRole("searchbox"),{target:{value:"no match"}});
    expect(screen.queryByText(ref)).toBeNull();
  });

  it("refunds approved customer returns and leaves rejected ones unchanged", async () => {
    const p = erp.addProduct({ name: "Kettle", buy: 500, sell: 1000, qty: 5 });
    const sale = erp.confirmSale({ cart: [{ productId: p.id, qty: 2 }], discount: 0, pay: { cash: 2000, mpesa: 0, bank: 0, credit: 0 }, channel: "POS" });
    await open(/Returns & Transfers/, /Customer Returns/);
    const click = (name:string) => fireEvent.click(screen.getByRole("button",{name}));
    for(const reject of [false,true]){
      click("New Customer Return");
      fireEvent.change(field(/Original sale/),{target:{value:sale.id}});
      fireEvent.change(field(/^Product/),{target:{value:p.id}});
      fireEvent.change(field(/Quantity Returned/),{target:{value:"1"}});
      fireEvent.change(field(/Reason for Return/),{target:{value:"Wrong size"}});
      click("Submit Return");
      const ref=erp.load().sales[0]!.cases![0]!.ref;
      click(ref);click(reject?"Reject":"Approve");
      if(!reject){click(ref);click("Complete")}
      expect(erp.load().products[0]?.qty).toBe(4);
    }
    expect(erp.load().sales[0]?.items[0]?.returned).toBe(1);
    expect(erp.load().payments.find((x) => x.kind === "REFUND")?.amount).toBe(-1000);
    expect(erp.load().audit[0]?.action).toBe("RETURN REJECTED");
  });

  it("the product name opens read-only details; the pen opens the edit page", async () => {
    erp.addProduct({ name: "Lamp", buy: 300, sell: 600, qty: 2, sku: "LAMP-1", description: "Desk lamp" });
    await open(/Products & Stock/, /All Products/);
    fireEvent.click(screen.getByRole("button", { name: "Lamp" }));
    expect(screen.getByRole("heading", { name: /Product Details/ })).toBeTruthy();
    expect(screen.getByText("Desk lamp")).toBeTruthy();
    expect(document.querySelectorAll(".pw-page input, .pw-page select, .pw-page textarea")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    fireEvent.click(screen.getByRole("button", { name: "Edit Lamp" }));
    expect(screen.getByRole("heading", { name: "Edit Product" })).toBeTruthy();
    // The list stays behind the panel, so look inside the panel.
    const panel = within(screen.getByRole("dialog"));
    expect((panel.getByLabelText(/SKU/) as HTMLInputElement).value).toBe("LAMP-1");
    fireEvent.change(panel.getByLabelText(/Selling Price/i), { target: { value: "650" } });
    fireEvent.change(panel.getByLabelText(/Pieces/i), { target: { value: "12" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save Changes" })));
    expect(erp.load().products[0]).toMatchObject({ sell: 650, pieces: 12, qty: 2 });
    expect(screen.getByRole("button", { name: "Edit Lamp" })).toBeTruthy(); // back on the list
  });

  it("delete warns once and needs nothing typed; stock is written off, history is kept, and it is audited", async () => {
    erp.addProduct({ name: "Stocked", buy: 10, sell: 20, qty: 2 });
    const used = erp.addProduct({ name: "Used", buy: 1, sell: 2, qty: 1 });
    erp.stockOut(used.id, 1, "Damaged");
    erp.addProduct({ name: "Clean", buy: 1, sell: 2, qty: 0 });
    await open(/Products & Stock/, /All Products/);
    const confirmDelete = async (name: string) => {
      if (name === "Stocked") {
        fireEvent.click(screen.getByRole("button", { name: `Delete ${name}` }));
        const warning = await screen.findByRole("alertdialog");
        fireEvent.click(within(warning).getByRole("button", { name: "Cancel" }));
        expect(erp.load().products.find((p) => p.name === name)?.qty).toBe(2);
        fireEvent.click(screen.getByRole("button", { name: `Delete ${name}` }));
      } else {
        fireEvent.click(screen.getByRole("button", { name: `Edit ${name}` }));
        fireEvent.click(screen.getByRole("button", { name: /Delete Product/ }));
      }
      const box = await screen.findByRole("alertdialog");
      expect(box.textContent).toMatch(/You are about to delete a product/);
      expect(box.querySelector("select, textarea, input")).toBeNull();
      expect(erp.load().products.some((p) => p.name === name && !p.archived)).toBe(true); // the first click only warns
      await act(async () => fireEvent.click(within(box).getByRole("button", { name: "Delete" })));
    };

    await confirmDelete("Stocked");
    const stocked = erp.load().products.find((p) => p.name === "Stocked");
    expect(stocked).toMatchObject({ archived: true, qty: 0 });
    expect(erp.load().movements.find((m) => m.productId === stocked?.id && m.type === "STOCK OUT")).toMatchObject({ qty: -2, reason: "Product deleted" });

    await confirmDelete("Used");
    expect(erp.load().products.find((p) => p.name === "Used")?.archived).toBe(true);
    expect(erp.load().audit.find((x) => x.action === "PRODUCT ARCHIVED")?.detail).toContain("Used");
    expect(screen.queryByRole("button", { name: "Used" })).toBeNull();

    await confirmDelete("Clean");
    expect(erp.load().products.some((p) => p.name === "Clean")).toBe(false);
    expect(erp.load().audit.find((x) => x.action === "PRODUCT DELETED")?.detail).toContain("Clean");
  });

  it("only an admin sees Delete, and the engine refuses anyone else", async () => {
    const p = erp.addProduct({ name: "Tea", buy: 1, sell: 2, qty: 0 });
    localStorage.setItem("shopbook.account", JSON.stringify({ ...account, role: "staff" }));
    await open(/Products & Stock/, /All Products/);
    expect(screen.queryByRole("button", { name: "Delete Tea" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit Tea" }));
    expect(screen.queryByRole("button", { name: /Delete Product/ })).toBeNull();
    expect(screen.getByText(/Only an admin can delete products/)).toBeTruthy();
    expect(() => erp.removeProduct(p.id)).toThrow(/Only an admin/);
    expect(erp.load().products).toHaveLength(1);
  });

  it("shows every product in one scrollable list without status or pagination, while search still works", async () => {
    for (let i = 1; i <= 18; i++) erp.addProduct({ name: `Item ${String(i).padStart(2, "0")}`, buy: i, sell: i * 2, qty: 10, sku: `SK-${i}`, barcode: `99${i}` });
    await open(/Products & Stock/, /All Products/);
    expect(screen.getByText(/^18 products$/)).toBeTruthy();
    // One row: search and scan · count · All / Low / Out of Stock · Add Product, Quick Add, Import, Share.
    const toolbarButtons = Array.from(document.querySelectorAll(".pw-toolbar button")).map((button) => button.getAttribute("aria-label") ?? button.textContent);
    expect(toolbarButtons).toEqual(["Scan barcode", "All Stock", "Low Stock", "Out of Stock", "Add Product", "Quick Add", "Import", "Share"]);
    expect(document.querySelector(".pw-toolbar .pw-count")?.textContent).toBe("18 products");
    expect(screen.getByText("Barcode: 991")).toBeTruthy();
    expect(document.querySelectorAll(".pw-table-scroll .pw-table tbody tr")).toHaveLength(18);
    expect(document.querySelectorAll(".pw-c-action .pw-row-actions")).toHaveLength(18);
    expect(document.querySelectorAll(".pw-table .pw-c-status, .pw-table .pw-status")).toHaveLength(0);
    expect(screen.queryByRole("columnheader", { name: /Status/i })).toBeNull();
    // The one status control is the Stock Status filter beside the count (All Stock, Low Stock, Out of Stock); rows carry no status column.
    expect(Array.from(screen.getByRole("group", { name: "Stock Status" }).querySelectorAll("button"), (o) => o.textContent)).toEqual(["All Stock", "Low Stock", "Out of Stock"]);
    const headings = Array.from(document.querySelectorAll(".pw-table thead th")).map((cell) => cell.textContent?.trim() ?? "");
    expect(headings.indexOf("Category")).toBe(headings.indexOf("Brand") - 1);
    expect(screen.queryByRole("combobox", { name: "Category" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Next page|Previous page/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    const shareDialog = screen.getByRole("dialog", { name: "Share Products" });
    expect(within(shareDialog).getByRole("radio", { name: "PDF" })).toBeTruthy();
    fireEvent.click(within(shareDialog).getByRole("button", { name: "Cancel" }));
    fireEvent.change(screen.getByPlaceholderText(/Search product by name/), { target: { value: "SK-7" } });
    expect(screen.getByText(/^1 products$/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Item 07" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    fireEvent.change(screen.getByPlaceholderText(/Search product by name/), { target: { value: "9912" } });
    expect(screen.getByRole("button", { name: "Item 12" })).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/Search product by name/), { target: { value: "nothing here" } });
    expect(screen.getByText(/No product matches/)).toBeTruthy();
  });

  it("the Dashboard's Low Stock link opens All Products showing only low and out-of-stock items", async () => {
    erp.addProduct({ name: "Plenty", buy: 1, sell: 2, qty: 50 });
    erp.addProduct({ name: "Few", buy: 1, sell: 2, qty: 2 });
    erp.addProduct({ name: "None", buy: 1, sell: 2, qty: 0 });
    link.search = { menu: "products & stock", sub: "All Products", filter: "ATTENTION" };
    render(<Inventory />);
    expect(await screen.findByText("Few")).toBeTruthy();
    expect(screen.getByText("None")).toBeTruthy();
    expect(screen.queryByText("Plenty")).toBeNull();
    expect(screen.getByRole("tab", { name: /All Products/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("keeps the overview action-light and uses the Dashboard shop picker", async () => {
    await open(/Overview/);
    const overview = document.querySelector(".app-overview");
    expect(overview).not.toBeNull();
    const overviewUi = within(overview as HTMLElement);
    for (const name of [/^Stock In$/i, /^Stock Out$/i, /^Replenishment$/i, /^Restock$/i]) {
      expect(overviewUi.queryByRole("button", { name })).toBeNull();
    }

    const title = document.querySelector(".inventory-screen .dash-header-title");
    expect(title?.querySelector(".dash-biz-pill h1")?.textContent).toBe("Test Shop");
    expect(title?.querySelector(".app-header-module")).toBeNull();
    expect(document.querySelector(".inventory-screen .dash-period-pill")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: /Products & Stock/i }));
    expect(await screen.findByRole("tab", { name: /All Products/i })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: /Add Product/i })).toBeNull();
    expect(screen.getByRole("tab", { name: /Stock In/i })).toBeTruthy();
  });

  it("an unknown link target falls back to the usual Overview", async () => {
    link.search = { menu: "nonsense", sub: "x", filter: "DROP" };
    render(<Inventory />);
    expect((await screen.findByRole("tab", { name: /Overview/ })).getAttribute("aria-selected")).toBe("true");
  });
});

describe("Inventory's new menus (preview 2)", () => {
  beforeEach(() => localStorage.removeItem("shopbook.inventoryMenus"));
  const tabs = (label: string) => within(screen.getAllByRole("tablist", { name: label }).at(-1)!).getAllByRole("tab").map((t) => t.textContent);
  const lit = () => screen.getAllByRole("tab").filter((t) => t.getAttribute("aria-selected") === "true").map((t) => t.textContent);

  it("shows Overview, Products, Stock, Reports and Settings, each opening the screens that already exist", async () => {
    erp.addProduct({ name: "Soap", qty: 4, buy: 50, sell: 80 });
    render(<Inventory />);
    fireEvent.click(await screen.findByRole("tab", { name: /^Products$/ }));
    expect(tabs("Inventory navigation")).toEqual(["Overview", "Products", "Stock", "Reports", "⚙ Settings"]);
    expect(tabs("Inventory submenu")).toEqual(["All Products", "Prices", "Warehouse Stock", "Labels & Barcodes"]);
    expect(screen.getByRole("button", { name: /Go to sell/ })).toBeTruthy();
    expect(screen.getByText("Soap")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /^Stock$/ }));
    expect(tabs("Inventory submenu")).toEqual(["Stock In", "Stock Out", "Count & Adjust", "Returns", "Transfers", "History"]);
    fireEvent.click(screen.getByRole("tab", { name: /^Returns$/ }));
    expect(lit()).toEqual(["Stock", "Returns", "From customers"]);
    fireEvent.click(screen.getByRole("tab", { name: /To suppliers/ }));
    expect(lit()).toEqual(["Stock", "Returns", "To suppliers"]);
    fireEvent.click(screen.getByRole("tab", { name: /^Count & Adjust$/ }));
    expect(await screen.findByRole("heading", { name: /Stock Adjustment/ })).toBeTruthy();
  });

  it("lists reports as tiles, opens one and goes back to all reports", async () => {
    render(<Inventory />);
    fireEvent.click(await screen.findByRole("tab", { name: /^Reports$/ }));
    const tile = screen.getByRole("button", { name: /Stock Valuation.*What your stock is worth/ });
    expect(screen.getAllByRole("button", { name: /Count Variance|Dead stock|Reorder Report/ })).toHaveLength(3);
    fireEvent.click(tile);
    expect(screen.queryByRole("button", { name: /What your stock is worth/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /All reports/ }));
    expect(screen.getByRole("button", { name: /What your stock is worth/ })).toBeTruthy();
  });

  it("opens a Dashboard link in its new place; the previous menus are no longer offered, and a device on them can come back", async () => {
    link.search = { menu: "products & stock", sub: "Stock Out" };
    render(<Inventory />);
    await screen.findByRole("tab", { name: /^Stock$/ });
    expect(lit()).toEqual(["Stock", "Stock Out"]);

    fireEvent.click(screen.getByRole("tab", { name: /Settings/ }));
    expect(screen.queryByRole("button", { name: /Use previous menus/ })).toBeNull();
    expect(screen.queryByRole("tab", { name: /Inventory Preferences/ })).toBeNull();
    expect(await screen.findByText("Product options")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: /Shop Prices/ })).toBeTruthy();
    act(() => setMenuStyle("previous"));
    expect(await screen.findByRole("tab", { name: /Products & Stock/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Use new menus/ }));
    expect(await screen.findByRole("tab", { name: /^Stock$/ })).toBeTruthy();
    expect(localStorage.getItem("shopbook.inventoryMenus")).toBeNull();
  });

  it("keeps the Stock bar to its six jobs and puts each special tool in its home page", async () => {
    // Owner, 2026-12-26: Stock Count inside Count & Adjust, Breakdown inside Stock Out, Prescriptions and Gas Cylinders under Products.
    localStorage.setItem("shopbook.account", JSON.stringify({ ...account, businessTypes: ["Pharmacy"] }));
    render(<Inventory />);
    fireEvent.click(await screen.findByRole("tab", { name: /^Stock$/ }));
    await waitFor(() => expect(tabs("Inventory submenu")).toEqual(["Stock In", "Stock Out", "Count & Adjust", "Returns", "Transfers", "History"]));
    fireEvent.click(screen.getByRole("tab", { name: /^Count & Adjust$/ }));
    expect(await screen.findByRole("tab", { name: /^Scan count$/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /^Products$/ }));
    expect(await screen.findByRole("tab", { name: /^Prescriptions$/ })).toBeTruthy();
    expect(tabs("Inventory submenu")).not.toContain("Gas Cylinders");
    cleanup();
    localStorage.setItem("shopbook.account", JSON.stringify(account));
    render(<Inventory />);
    fireEvent.click(await screen.findByRole("tab", { name: /^Products$/ }));
    await screen.findByRole("tab", { name: /^All Products$/ });
    expect(tabs("Inventory submenu")).not.toContain("Prescriptions");
  });
});
