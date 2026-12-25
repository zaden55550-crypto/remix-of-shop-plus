// Fill from photo (owner, 2026-12-25): the AI's answer fills Add Product for the owner to check; nothing is saved until Save Product,
// a price found online is used only when tapped, and a category the shop lacks is only offered.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import * as erp from "@/lib/erp";

const navigate = vi.hoisted(() => () => {});
const search = vi.hoisted(() => ({}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => ({ options, useSearch: () => search }),
  useNavigate: () => navigate, // stable like the real hook
  Link: ({ children }: { children: unknown }) => children,
}));
vi.mock("@/components/shopbook/business-assistant", () => ({ ShopBotLauncher: () => null }));
vi.mock("@/components/shopbook/connection-status", () => ({ ConnectionStatus: () => null }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("@/lib/photo-shrink", () => ({ shrinkPhoto: vi.fn(async () => "data:image/jpeg;base64,AAAA") }));
const identify = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ai/product-photo.functions", () => ({ identifyProductPhoto: identify }));

const { Route } = await import("@/routes/inventory");
const Inventory = (Route as unknown as { options: { component: () => ReactElement } }).options.component;

const guess = {
  found: true, name: "Samsung 25W USB-C Charger", brand: "Samsung", category: "Chargers", unit: "Piece", size: null,
  description: "Fast wall charger with USB-C port.", barcode: "8806090000014", priceLow: 2000, priceHigh: 3000,
  confidence: "high" as const, sources: [{ title: "Example shop", url: "https://example.com/charger" }], checkedOnline: true,
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("shopbook.account", JSON.stringify({ shopName: "Test Shop", email: "t@example.com", currency: "KES", country: "KEN", password: "x", plan: "trial", trialStart: Date.now() }));
  localStorage.setItem("shopbook.inventoryMenus", "previous");
  identify.mockReset();
});

const openAdd = async () => {
  render(<Inventory />);
  fireEvent.click(await screen.findByRole("tab", { name: /Products & Stock/ }));
  fireEvent.click(screen.queryByRole("tab", { name: /Add Product/ }) ?? screen.getByRole("button", { name: /Add Product/ }));
};
const photo = async (which: "camera" | "gallery" = "camera") => {
  const input = document.querySelectorAll<HTMLInputElement>(".pp-bar input[type=file]")[which === "camera" ? 0 : 1]!;
  await act(async () => { fireEvent.change(input, { target: { files: [new File(["x"], "p.jpg", { type: "image/jpeg" })] } }); });
};

describe("Fill from photo", () => {
  it("fills the form from the photo, sends the shop's lists and country, and saves nothing by itself", async () => {
    identify.mockResolvedValue(guess);
    await openAdd();
    const before = erp.load().products.length;
    await photo();
    const call = identify.mock.calls[0]![0].data;
    expect(call).toMatchObject({ country: "KEN", currency: "KES", image: "data:image/jpeg;base64,AAAA" });
    expect(call.units).toContain("Piece");
    const panel = within(screen.getByRole("dialog"));
    expect((panel.getByPlaceholderText(/Cotton T-Shirt/) as HTMLInputElement).value).toBe("Samsung 25W USB-C Charger");
    expect(screen.getByText(/Checked online/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Example shop/ }).getAttribute("href")).toBe("https://example.com/charger");
    // The shop has no "Chargers" category: it is offered, not created.
    expect(screen.getByRole("button", { name: /New category: Chargers/ })).toBeTruthy();
    expect(erp.load().categories.some((c) => c.name === "Chargers")).toBe(false);
    // The online price is used only when tapped; the buying price is never touched.
    const sell = panel.getAllByRole("spinbutton").find((i) => i.closest("label,div")?.textContent?.includes("Selling Price")) as HTMLInputElement;
    expect(sell.value).toBe("0");
    fireEvent.click(screen.getByRole("button", { name: /Use as selling price/ }));
    expect(sell.value).toBe("2500");
    expect(erp.load().products.length).toBe(before);
  });

  it("says plainly when the product can't be told and leaves the form as it was", async () => {
    identify.mockResolvedValue({ ...guess, found: false, name: "", brand: null, category: null, barcode: null, priceLow: null, priceHigh: null, sources: [], checkedOnline: false });
    await openAdd();
    await photo();
    expect(screen.getAllByText(/Couldn't tell what this product is/).length).toBeGreaterThan(0);
    expect((within(screen.getByRole("dialog")).getByPlaceholderText(/Cotton T-Shirt/) as HTMLInputElement).value).toBe("");
  });

  it("warns when the product is already in the shop", async () => {
    erp.addProduct({ name: "Samsung 25W USB-C Charger", buy: 1500, sell: 2500, qty: 3 });
    identify.mockResolvedValue(guess);
    await openAdd();
    await photo();
    expect(screen.getByText(/Already in your products/)).toBeTruthy();
  });

  it("names a picture chosen from the device at once, with no extra step", async () => {
    identify.mockResolvedValue(guess);
    await openAdd();
    const [camera, gallery] = document.querySelectorAll<HTMLInputElement>(".pp-bar input[type=file]");
    expect(camera!.getAttribute("capture")).toBe("environment");
    expect(gallery!.hasAttribute("capture")).toBe(false);
    await photo("gallery");
    expect(identify).toHaveBeenCalledTimes(1);
    expect((within(screen.getByRole("dialog", { name: /Register New Product/ })).getByPlaceholderText(/Cotton T-Shirt/) as HTMLInputElement).value).toBe("Samsung 25W USB-C Charger");
  });

  it("on a laptop, Take photo opens the webcam in a window and Cancel closes it with the camera off", async () => {
    const stop = vi.fn();
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop }] })) } });
    Object.defineProperty(HTMLMediaElement.prototype, "play", { configurable: true, value: vi.fn(async () => {}) });
    await openAdd();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Take photo/ })); });
    const cam = screen.getByRole("dialog", { name: "Take photo" });
    expect(within(cam).getByRole("button", { name: /Capture/ })).toBeTruthy();
    await act(async () => { fireEvent.click(within(cam).getByRole("button", { name: "Cancel" })); });
    expect(screen.queryByRole("dialog", { name: "Take photo" })).toBeNull();
    expect(stop).toHaveBeenCalled();
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
  });

  it("a picture pasted with Ctrl+V is named too", async () => {
    identify.mockResolvedValue(guess);
    await openAdd();
    const paste = new Event("paste", { bubbles: true }) as Event & { clipboardData: unknown };
    paste.clipboardData = { files: [new File(["x"], "p.png", { type: "image/png" })] };
    await act(async () => { window.dispatchEvent(paste); });
    expect(identify).toHaveBeenCalledTimes(1);
  });
});
