import { render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useFitBalanceTiles } from "@/lib/fit-balance-tiles";

function Example({ compact = false }: { compact?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  useFitBalanceTiles(root, "KSh:58500");
  return <div ref={root} className={`dashboard-screen ${compact ? "is-compact-dashboard" : ""}`}><div className="dash-wb-foot"><div className="dash-wb-footer-link" style={{ fontSize: "10px", paddingLeft: "2px", paddingRight: "2px" }}><span className="dash-wb-tile-text">Receivables</span><span className="dash-money">KSh 58,500</span></div></div></div>;
}
const oldMatch = window.matchMedia;
afterEach(() => { window.matchMedia = oldMatch; vi.restoreAllMocks(); });
describe("laptop balance label fitting", () => {
  it("shrinks only enough to fit both full inline pieces", () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) { return this.classList.contains("dash-wb-footer-link") ? 140 : 0; });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const size = parseFloat(this.parentElement?.style.getPropertyValue("--wb-total-size") || "10.8");
      const width = (this.classList.contains("dash-wb-tile-text") ? 85 : 75) * size / 10.8;
      return { x: 0, y: 0, width, height: 12, top: 0, right: width, bottom: 12, left: 0, toJSON: () => ({}) } as DOMRect;
    });
    const { container } = render(<Example />);
    const tile = container.querySelector<HTMLElement>(".dash-wb-footer-link")!;
    expect(Number.parseFloat(tile.style.getPropertyValue("--wb-total-size"))).toBeCloseTo(9.00, 1);
    expect(tile.textContent).toBe("ReceivablesKSh 58,500");
  });
  it("uses one shared size for all three labels and amounts", () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(140);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const size = parseFloat(this.parentElement?.style.getPropertyValue("--wb-total-size") || "10.8");
      const label = this.classList.contains("dash-wb-tile-text");
      const long = this.textContent?.includes("Receivables") || this.textContent?.includes("-96,500");
      const width = (long ? 85 : label ? 55 : 65) * size / 10.8;
      return { x: 0, y: 0, width, height: 12, top: 0, right: width, bottom: 12, left: 0, toJSON: () => ({}) } as DOMRect;
    });
    function Three() { const root = useRef<HTMLDivElement>(null); useFitBalanceTiles(root, "all"); return <div ref={root} className="dashboard-screen"><div className="dash-wb-foot">{["Receivables", "Payables", "Net Balance"].map((name, i) => <div key={name} className={i === 2 ? "dash-wb-net" : "dash-wb-footer-link"} style={{fontSize:"10px", paddingLeft:"2px", paddingRight:"2px"}}><span className="dash-wb-tile-text">{name}</span><span className="dash-money">{i === 2 ? "KSh -96,500" : "KSh 58,500"}</span></div>)}</div></div>; }
    const { container } = render(<Three />);
    const tiles = [...container.querySelectorAll<HTMLElement>(".dash-wb-foot > div")];
    expect(new Set(tiles.map(t => t.style.getPropertyValue("--wb-total-size"))).size).toBe(1);
    expect(parseFloat(tiles[0]!.style.getPropertyValue("--wb-total-size"))).toBeLessThan(10.8);
  });
  it("does not alter compact devices", () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    const { container } = render(<Example compact />);
    expect(container.querySelector<HTMLElement>(".dash-wb-footer-link")!.style.getPropertyValue("--wb-total-size")).toBe("");
  });
});
