import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CurvedSliceLabel, donutLabelStyle, fitsDonutArc } from "@/components/shopbook/dashboard-donut-label";

describe("laptop donut labels", () => {
  it("curves actual shares, keeping credit's short label", () => {
    const data = [
      { name: "Cash", percent: .262, startAngle: 90, endAngle: -4.32 },
      { name: "M-Pesa", percent: .461, startAngle: -4.32, endAngle: -170.28 },
      { name: "Credit (Unpaid)", percent: .218, startAngle: -281.52, endAngle: -360 },
    ];
    const html = data.map((d, index) => renderToStaticMarkup(<svg><CurvedSliceLabel {...d} index={index} cx={100} cy={100} innerRadius={60} outerRadius={100}/></svg>));
    expect(html[0]).toContain("Cash 26.2%");
    expect(html[1]).toContain("M-Pesa 46.1%");
    expect(html[2]).toContain("Credit 21.8%");
    expect(html.every((s) => s.includes("<textPath") && s.includes(" A 80 80 "))).toBe(true);
    expect(html[1]).toContain(" 0 0 0 "); // lower-half text runs upright
  });
  it("uses dark ink on light slices and white ink on dark slices", () => {
    expect(donutLabelStyle({ color: "#facc15" })).toEqual({ "--dash-slice-ink": "#000" });
    expect(donutLabelStyle({ fill: "#22c55e" })).toEqual({ "--dash-slice-ink": "#000" });
    expect(donutLabelStyle({ color: "#2563eb" })).toEqual({ "--dash-slice-ink": "#fff" });
  });
  it("leaves small wedges for their callouts and never labels a zero share", () => {
    expect(fitsDonutArc("Salaam Bank", 1.7)).toBe(false);
    expect(fitsDonutArc("Cash", 0)).toBe(false);
    const html = renderToStaticMarkup(<svg><CurvedSliceLabel name="Salaam Bank" percent={.017} outerRadius={100}/></svg>);
    expect(html).not.toContain("textPath");
  });
});
