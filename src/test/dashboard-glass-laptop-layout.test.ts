import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/routes/dashboard-glass-laptop.css", "utf8");
const reference = readFileSync("src/routes/dashboard-laptop-reference.css", "utf8");

describe("laptop glass dashboard layout", () => {
  it("places balances and totals before the action shortcuts", () => {
    expect(css).toContain("'head head total' 'recon cash transfer' 'list list list' 'more more more' 'recv payable net'");
  });
  it("overlays the handles without a closed edge grid row", () => {
    expect(css).toContain("grid-template-areas:'kpis kpis kpis' 'middle middle alerts' 'locations transactions transactions'");
    expect(css).toContain(".dash-edge-row { grid-area:kpis");
    expect(css).not.toContain("'edges edges'");
    expect(css).toContain(".dash-main:has(.dash-reveals)");
  });
  it("shows compact arrow controls on opposite sides and keeps totals on one line", () => {
    expect(css).toContain(".dash-trial-edge { display:block; position:static; transform:none; margin-left:0;");
    expect(css).toContain(".dash-sample-edge { order:0; margin-inline-start:auto;");
    expect(css).toContain(".dash-edge-arrow { display:inline-block;");
    const dashboard = readFileSync("src/routes/dashboard.tsx", "utf8");
    expect(dashboard).toContain('className="dash-edge-label">{tr("ERP trial")}');
    expect(readFileSync("src/components/shopbook/global-application-header.tsx", "utf8")).toContain("<SampleHeaderBadge />");
    expect(css).not.toContain('content:"Sample Shop"');
    expect(css).toContain('margin-left:-.5em !important');
    expect(css).toContain("flex-direction:row !important; justify-content:space-between !important");
    expect(css).toContain(".dash-wb-foot > .dash-wb-shortcut { min-height:3.1em !important");
  });
  it("matches all six tile heights and targets only the requested stock alert", () => {
    expect(css).toContain("height:calc(var(--d-fs) * 3.6) !important");
    expect(css).toContain(".dash-stock-rows a:nth-child(-n+2) > span:not(.dash-money)");
    expect(css).toContain('.dash-glass-alert[href*="ATTENTION"] > span:nth-child(2) { font-size:1.1em; font-weight:800; }');
  });
  it("uses orange edge handles and reserves space for either reveal", () => {
    expect(css).toContain("background:var(--account-edge-orange) !important;");
    expect(reference).toContain(":has(> .dash-edge-row):has(> .dash-reveals) {");
    expect(reference).toContain("background: var(--account-reveal-fill) !important;");
    expect(reference).toContain(".dash-sample-row:where(.laptop-layout, .laptop-layout *) { grid-column:2; }");
  });
  it("keeps the laptop payment total outside the scrolling rows", () => {
    const dashboard = readFileSync("src/routes/dashboard.tsx", "utf8");
    expect(dashboard).toMatch(/<\/table>\s*<\/div>\s*\{laptopDefault && <footer className="dash-pay-list-total dash-pay-footer">/);
    expect(reference).toContain("grid-template-columns: 46% 34% 20%");
    expect(reference).not.toContain("max-height: calc(11 * var(--dash-pay-row-height))");
  });
  it("uses theme-aware blue glass and bold inline balance totals without changing tile sizing", () => {
    expect(css).toContain("linear-gradient(180deg,#2a668c,#18496b 48%,#0a2b48)");
    expect(css).toContain("linear-gradient(180deg,#f1fbff,#c8e9f9 55%,#a8d4ec)");
    expect(css).toContain("color:#ffd5d5 !important");
    expect(css).toContain("color:#fff3b0 !important");
    expect(css).toContain("font-size:var(--wb-total-size,1.08em) !important; font-weight:900 !important; white-space:nowrap !important");
    expect(css).toContain(":is(.dash-wb-tile-text,.dash-money) > * { font-weight:900 !important; }");
    expect(css).toContain("> .dash-money > :is(small,.dash-money-full) { font-size:inherit !important; font-weight:inherit !important; }");
  });
  it("keeps the news tabs on one line and reserves the ShopBot lane", () => {
    expect(css).toContain(".dash-laptop-news > button strong { white-space:nowrap; }");
    expect(css).toContain("padding-right:max(6.5em,75px)");
    expect(css).toContain("bottom:calc(50px + var(--safe-bottom,0px))");
    expect(css).toContain("grid-row:3; min-height:0; max-height:100%; width:calc(100% - max(6.5em,75px)); overflow-y:auto");
  });
});
