import type { CSSProperties } from "react";

type SliceColor = { color?: string; fill?: string };

export function donutLabelStyle({ color, fill }: SliceColor): CSSProperties {
  const hex = /^#[0-9a-f]{6}$/i.test(color ?? "") ? color : fill;
  const rgb = /^#[0-9a-f]{6}$/i.test(hex ?? "") ? hex!.slice(1).match(/../g) : null;
  const [r, g, b] = (rgb ?? ["00", "00", "00"]).map((part) => {
    const channel = parseInt(part, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  const ink = (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? "#000" : "#fff";
  return { "--dash-slice-ink": ink } as CSSProperties;
}

/** Keep labels readable on short arcs; small slices use keyed callouts instead. */
export function fitsDonutArc(name: string, pct: number) {
  return pct >= Math.max(12, (name.length + 7) * 1.2);
}

export function CurvedSliceLabel(p: SliceColor & { cx?: number; cy?: number; startAngle?: number; endAngle?: number; innerRadius?: number; outerRadius?: number; percent?: number; name?: string; index?: number }) {
  const { cx = 0, cy = 0, startAngle = 0, endAngle = 0, innerRadius = 0, outerRadius = 0, percent = 0, name = "", index = 0 } = p;
  const label = name.split(" (")[0] ?? name;
  if (!fitsDonutArc(label, percent * 100) || !outerRadius) return <g />;
  const r = (innerRadius + outerRadius) / 2;
  const middle = (startAngle + endAngle) / 2;
  const bottom = Math.sin(-middle * Math.PI / 180) > 0;
  const point = (a: number) => [cx + r * Math.cos(-a * Math.PI / 180), cy + r * Math.sin(-a * Math.PI / 180)];
  const pad = Math.min(3, Math.abs(startAngle - endAngle) / 8);
  const a = bottom ? endAngle + pad : startAngle - pad;
  const b = bottom ? startAngle - pad : endAngle + pad;
  const [x1, y1] = point(a), [x2, y2] = point(b);
  const large = Math.abs(a - b) > 180 ? 1 : 0;
  const id = `dash-donut-arc-${index}`;
  return <g className="dash-curved-label"><defs><path id={id} d={`M ${x1} ${y1} A ${r} ${r} 0 ${large} ${bottom ? 0 : 1} ${x2} ${y2}`} /></defs>
    <text className="dash-pie-label" style={donutLabelStyle(p)} textAnchor="middle" dominantBaseline="central"><textPath href={`#${id}`} startOffset="50%">{`${label} ${(percent * 100).toFixed(1)}%`}</textPath></text>
  </g>;
}
