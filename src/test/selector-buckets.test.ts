import { describe, expect, it } from "vitest";
import * as lightning from "lightningcss";
import fs from "node:fs";
import path from "node:path";
import { rewriteCssWith, spec } from "../../build/selector-buckets";

const run = (css: string) => rewriteCssWith(css, lightning);

/** Selector list and declarations of every style rule, in order. */
function rules(css: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: { selectors: any[][]; decls: string }[] = [];
  lightning.transform({
    filename: "r.css",
    code: Buffer.from(css),
    errorRecovery: true,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    visitor: { Rule: { style(r: any) { out.push({ selectors: r.value.selectors, decls: JSON.stringify(r.value.declarations) }); return undefined; } } } as any,
  });
  return out;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function printList(sels: any[][]) {
  const css = lightning.transform({
    filename: "p.css",
    code: Buffer.from("a{color:red}"),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    visitor: { Rule: { style(r: any) { return { ...r, value: { ...r.value, selectors: sels } }; } } } as any,
  }).code.toString();
  return css.slice(0, css.lastIndexOf("{")).trim();
}

describe("selector buckets", () => {
  it("splits a trailing :is() into keyed selectors with the same specificity", () => {
    const out = run(":root .app :is(.a, .b, .c.d) { color: red }");
    expect(out).toContain(":root .app .a:not(.dq-nx)");
    expect(out).toContain(":root .app .b:not(.dq-nx)");
    expect(out).toContain(":root .app .c.d");
    // An id can't be reached from a class without removing one: that list stays as written.
    expect(run(".x :is(.a, #c) { color: red }")).toBe(".x :is(.a, #c) { color: red }");
    expect(out).toContain("{ color: red }");
  });

  it("keeps the highest item grouped when another item can't be padded to it", () => {
    const out = run(".x :is(.a, button.b, .c.d) { color: red }");
    expect(out).toContain(".x .a:not(.dq-nx)");
    expect(out).toMatch(/\.x :is\(button\.b, ?\.c\.d\)/);
  });

  it("keeps items that are not one plain compound inside :is()", () => {
    const out = run(".x :is(.a .b, .c, :hover) { color: red }");
    expect(out).toContain(".x .c:not(.dq-nx)");
    expect(out).toMatch(/\.x :is\(\.a \.b, ?:hover\)/);
  });

  it("keeps the rest of the compound, pseudo-elements last", () => {
    const out = run(".x :is(.a, .b):hover::before { color: red }");
    expect(out).toMatch(/\.x \.a:hover::?before/);
    expect(out).toMatch(/\.x \.b:hover::?before/);
  });

  it("leaves keyed compounds, single items, nesting, keyframes and declarations alone", () => {
    for (const css of [
      ".x .k:is(.a, .b) { color: red }",
      ".x :not(.a) { color: red }",
      ".x :is(.a) { color: red }",
      ".x * { color: red }",
      ".p { & :is(.a, .b) { color: red } }",
      "@keyframes k { from { color: red } }",
      ".x { background: url('a{b}.png'); --v: var(--w, 1px) }",
    ]) expect(run(css)).toBe(css);
  });

  it("splits :where() into single :where() items (specificity 0)", () => {
    const out = run("@media (min-width: 1px) { .x :where(.a, .b) { color: red } }");
    expect(out).toContain(".x :where(.a), .x :where(.b)");
    expect(out.startsWith("@media (min-width: 1px) {")).toBe(true);
  });

  it("is idempotent", () => {
    const once = run(".x :is(.a, b, .c:hover) { color: red }");
    expect(run(once)).toBe(once);
  });

  // The real stylesheets: same rules, same declarations; every changed rule's new selectors keep the
  // original specificities and match exactly the same elements on a page built from the stylesheet's names.
  const files = ["src/styles.css", ...fs.readdirSync("src/routes").filter((f) => f.endsWith(".css")).map((f) => `src/routes/${f}`)];
  for (const file of files) {
    it(`keeps ${path.basename(file)} matching the same elements`, () => {
      const src = fs.readFileSync(file, "utf8");
      const before = rules(src), after = rules(run(src));
      expect(after.length).toBe(before.length);

      const cls = [...new Set([...src.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1] ?? ""))];
      const tags = ["div", "span", "button", "section", "main", "table", "td", "th", "tr", "tbody", "input", "svg", "p", "b", "h2", "h3", "a", "select", "label", "small", "header"];
      let seed = 7;
      const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n);
      document.documentElement.className = "dark laptop-layout";
      document.body.innerHTML = "";
      const grow = (parent: Element, depth: number) => {
        for (let i = 0; i < (depth > 3 ? 0 : 3); i++) {
          const el = document.createElement(tags[rnd(tags.length)] ?? "div");
          el.className = Array.from({ length: 1 + rnd(4) }, () => cls[rnd(cls.length)]).join(" ");
          parent.appendChild(el);
          grow(el, depth + 1);
        }
      };
      for (let k = 0; k < 6; k++) grow(document.body, 0);
      const all = [...document.querySelectorAll("*")];

      let changed = 0;
      before.forEach((rule, i) => {
        const next = after[i]!;
        expect(next.decls).toBe(rule.decls);
        if (JSON.stringify(next.selectors) === JSON.stringify(rule.selectors)) return;
        changed++;
        const want = new Set(rule.selectors.map((s) => spec(s).join(",")));
        for (const s of next.selectors) expect(want.has(spec(s).join(",")), printList([s])).toBe(true);
        const a = printList(rule.selectors), b = printList(next.selectors);
        for (const el of all) {
          let x: boolean;
          try { x = el.matches(a); } catch { return; } // jsdom can't evaluate this selector
          expect(el.matches(b), `${a}\n→ ${b}`).toBe(x);
        }
      });
      if (file.endsWith("styles.css")) expect(changed).toBeGreaterThan(100);
    }, 240000);
  }
});
