// Build-time selector rewrite for faster style recalculation (2026-12-21).
//
// Browsers file every CSS rule under the class, id or tag of its LAST compound, and only test a rule
// against elements that carry that key. A rule whose last compound is a grouped list, such as
// `:root .shop-app :is(.pos-row, .pur-row)`, has no single key, so the browser tests it against EVERY
// element on every restyle. Hundreds of such rules in styles.css made each restyle slow.
//
// This Lightning CSS visitor splits that last `:is(A, B, C)` into separate selectors in the same rule
// (`… A, … B, … C`), so each one is filed under its own class again. Nothing about what matches changes:
// - only list items that are one plain compound (classes, ids, tags, attributes, standard
//   pseudo-classes) are split out; anything else stays inside `:is()`, which keeps its forgiving parsing;
// - each split selector keeps the exact specificity of the original `:is()` (the highest of its list) by
//   adding `:not(dq-nx#dq-nx.dq-nx)`-style padding that never matches any element, so the cascade is the
//   same;
// - `:where(A, B)` becomes `:where(A), :where(B)` (specificity stays 0).
// The source CSS is never edited; this runs inside Vite's Lightning CSS step, in dev and in the build.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Component = any;
type Selector = Component[];
type Spec = [number, number, number];

const PAD = "dq-nx";

/** Pseudo-classes that are safe to repeat outside `:is()` (every browser we support parses them). */
const SAFE_PSEUDO = new Set([
  "hover", "focus", "focus-visible", "focus-within", "active", "visited", "link", "any-link", "checked",
  "disabled", "enabled", "required", "optional", "read-only", "read-write", "placeholder-shown",
  "first-child", "last-child", "only-child", "first-of-type", "last-of-type", "only-of-type", "empty",
  "root", "target", "indeterminate", "default", "invalid", "valid", "open",
  "nth-child", "nth-last-child", "nth-of-type", "nth-last-of-type", "not", "is", "where",
]);

const add = (a: Spec, b: Spec): Spec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const cmp = (a: Spec, b: Spec) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const maxOf = (list: Selector[]): Spec => list.map(spec).reduce((m, s) => (cmp(s, m) > 0 ? s : m), [0, 0, 0] as Spec);

/** Specificity of a complex selector, or null when it holds something this file does not know. */
export function spec(sel: Selector): Spec {
  let s: Spec = [0, 0, 0];
  for (const c of sel) {
    switch (c.type) {
      case "id": s = add(s, [1, 0, 0]); break;
      case "class": case "attribute": s = add(s, [0, 1, 0]); break;
      case "type": s = add(s, [0, 0, 1]); break;
      case "pseudo-element": s = add(s, [0, 0, 1]); if (c.selector) s = add(s, spec(c.selector)); break;
      case "pseudo-class":
        if (c.kind === "where") break;
        if (c.kind === "is" || c.kind === "not" || c.kind === "has" || c.kind === "any") { s = add(s, maxOf(c.selectors || [])); break; }
        s = add(s, [0, 1, 0]);
        if (c.of) s = add(s, maxOf(c.of));
        break;
      default: break; // universal, combinator, nesting: no specificity
    }
  }
  return s;
}

/** A list item that can stand on its own: one compound, made only of parts every browser parses. */
function plain(sel: Selector, top = true): boolean {
  let keyed = false;
  for (const c of sel) {
    if (c.type === "combinator") { if (top) return false; continue; }
    if (c.type === "id" || c.type === "class" || c.type === "type" || c.type === "attribute") { keyed = true; continue; }
    if (c.type === "universal") continue;
    if (c.type === "pseudo-class" && SAFE_PSEUDO.has(c.kind) && !c.vendorPrefix?.length) {
      for (const inner of [...(c.selectors || []), ...(c.of || [])]) if (!plain(inner, false)) return false;
      continue;
    }
    return false;
  }
  return !top || keyed;
}

function padding(d: Spec): Component[] {
  if (!d[0] && !d[1] && !d[2]) return [];
  const inner: Component[] = [];
  if (d[2]) inner.push({ type: "type", name: PAD });
  for (let i = 1; i < d[2]; i++) inner.push({ type: "pseudo-class", kind: "not", selectors: [[{ type: "type", name: PAD }]] });
  for (let i = 0; i < d[0]; i++) inner.push({ type: "id", name: PAD });
  for (let i = 0; i < d[1]; i++) inner.push({ type: "class", name: PAD });
  return [{ type: "pseudo-class", kind: "not", selectors: [inner] }];
}

/** `rest` with `extra` placed before its first pseudo-element (nothing but user-action pseudo-classes may follow one). */
function withExtra(rest: Component[], extra: Component[]): Component[] {
  const at = rest.findIndex((c) => c.type === "pseudo-element");
  return at < 0 ? [...rest, ...extra] : [...rest.slice(0, at), ...extra, ...rest.slice(at)];
}

/** Split one complex selector; returns it unchanged when it is already keyed or can't be split safely. */
export function splitSelector(sel: Selector): Selector[] {
  let start = 0;
  sel.forEach((c, i) => { if (c.type === "combinator") start = i + 1; });
  const head = sel.slice(0, start), compound = sel.slice(start);
  if (compound.some((c) => c.type === "nesting" || c.type === "id" || c.type === "class" || c.type === "type" || c.type === "attribute")) return [sel];
  let at = compound.findIndex((c) => c.type === "pseudo-class" && c.kind === "is");
  const where = at < 0;
  if (where) at = compound.findIndex((c) => c.type === "pseudo-class" && c.kind === "where");
  if (at < 0) return [sel];
  const group: Selector[] = compound[at].selectors || [];
  if (group.length < 2) return [sel];
  const rest = compound.filter((c, i) => i !== at && c.type !== "universal");
  const target: Spec = where ? [0, 0, 0] : maxOf(group);
  const diff = (s: Spec): Spec => [target[0] - s[0], target[1] - s[1], target[2] - s[2]];
  const out: Selector[] = [], left: Selector[] = [];
  for (const arg of group) {
    if (!plain(arg)) { left.push(arg); continue; }
    if (where) { out.push([...head, { type: "pseudo-class", kind: "where", selectors: [arg] }, ...rest]); continue; }
    const d = diff(spec(arg));
    if (d.some((n) => n < 0)) { left.push(arg); continue; }
    // A tag must open the compound: the item goes first, the rest of the compound after it.
    out.push([...head, ...withExtra([...arg, ...rest], padding(d))]);
  }
  if (left.length && !where && diff(maxOf(left)).some((n) => n < 0)) {
    // What stays grouped can't be padded up to the original specificity: keep the item that sets it
    // grouped with them, so the group's specificity is exactly the original's.
    const top = group.find((a) => cmp(spec(a), target) === 0)!;
    const i = out.findIndex((s) => s.length === head.length + top.length + rest.length && top.every((c, k) => s[head.length + k] === c));
    if (i >= 0) out.splice(i, 1);
    left.push(top);
  }
  if (!out.length) return [sel];
  if (left.length) {
    const kind = where ? "where" : "is";
    const d = where ? ([0, 0, 0] as Spec) : diff(maxOf(left));
    if (d.some((n) => n < 0)) return [sel];
    out.push([...head, ...withExtra([{ type: "pseudo-class", kind, selectors: left }, ...rest], padding(d))]);
  }
  return out;
}

// ---- Text rewrite: only selector text changes; declarations are never parsed or reprinted. ----

let lightning: typeof import("lightningcss") | null = null;
async function lc() {
  return (lightning ??= await import("lightningcss"));
}

const memo = new Map<string, string | null>();

/** Rewrites one selector list, or returns null to keep it as written (remembered, so dev re-saves are quick). */
function rewriteList(text: string, css: typeof import("lightningcss")): string | null {
  if (memo.has(text)) return memo.get(text)!;
  const out = rewriteListNow(text, css);
  if (memo.size > 20000) memo.clear();
  memo.set(text, out);
  return out;
}

function rewriteListNow(text: string, css: typeof import("lightningcss")): string | null {
  let parsed: Selector[] | null = null;
  try {
    css.transform({
      filename: "s.css",
      code: Buffer.from(`${text}{}`),
      visitor: { Rule: { style(r: any) { parsed ??= r.value.selectors; return undefined; } } } as any,
    });
  } catch { return null; }
  if (!parsed) return null;
  const list: Selector[] = parsed;
  const next = list.flatMap(splitSelector);
  if (next.length === list.length && next.every((s, i) => s === list[i])) return null;
  try {
    const out = css.transform({
      filename: "s.css",
      code: Buffer.from("a{color:red}"),
      visitor: { Rule: { style(r: any) { return { ...r, value: { ...r.value, selectors: next } }; } } } as any,
    }).code.toString();
    return out.slice(0, out.lastIndexOf("{")).trim();
  } catch { return null; }
}

/** Every top-level style rule (also inside @media, @supports, @layer, @container) whose last compound is a grouped list is split. */
export function rewriteCssWith(code: string, css: typeof import("lightningcss")): string {
  const stack: ("style" | "at" | "skip")[] = [];
  const edits: [number, number, string][] = [];
  let start = 0;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === "/" && code[i + 1] === "*") { const e = code.indexOf("*/", i + 2); i = e < 0 ? code.length : e + 1; continue; }
    if (c === '"' || c === "'") { for (i++; i < code.length && code[i] !== c; i++) if (code[i] === "\\") i++; continue; }
    if (c === "\\") { i++; continue; }
    if (c === ";") { start = i + 1; continue; }
    if (c === "}") { stack.pop(); start = i + 1; continue; }
    if (c !== "{") continue;
    let prelude = code.slice(start, i);
    const k = prelude.lastIndexOf("*/");
    const from = start + (k >= 0 ? k + 2 : 0);
    prelude = code.slice(from, i);
    const t = prelude.trim();
    const inside = stack.every((s) => s === "at");
    if (t.startsWith("@")) {
      stack.push(inside && /^@(media|supports|layer|container|scope)\b/.test(t) ? "at" : "skip");
    } else {
      stack.push("style");
      if (inside && !t.includes("&") && /:(is|where)\(/.test(t)) {
        const out = rewriteList(t, css);
        if (out) { const lead = prelude.length - prelude.trimStart().length; edits.push([from + lead, from + lead + t.length, out]); }
      }
    }
    start = i + 1;
  }
  let result = code;
  for (const [a, b, s] of edits.reverse()) result = result.slice(0, a) + s + result.slice(b);
  return result;
}

export async function rewriteCss(code: string) {
  return rewriteCssWith(code, await lc());
}

/** Vite plugin: runs on the app's own stylesheets before Vite's Lightning CSS step, in dev and build. */
export function selectorBuckets() {
  return {
    name: "dq-selector-buckets",
    enforce: "pre" as const,
    async transform(code: string, id: string) {
      if (process.env["DQ_SELECTOR_BUCKETS"] === "0") return null; // switch off to compare
      if (!/\.css(\?|$)/.test(id) || id.includes("node_modules") || /[?&](raw|url|inline)\b/.test(id)) return null;
      const out = await rewriteCss(code);
      return out === code ? null : { code: out, map: null };
    },
  };
}
