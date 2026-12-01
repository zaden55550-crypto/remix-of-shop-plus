// One way to show money on screen (owner, 2026-12-01), modelled on All Products' Buying/Selling Price columns:
// - Kenya shillings: the amount, then a small slightly lowered "KSh" (900 KSh). "KES", "kes" and "KSh" all show as KSh.
// - US dollars: a small "$" right before the amount ($900).
// - Any other currency: its standard symbol where it is unambiguous and goes first (€900, £900, ₦900), otherwise its code after
//   the amount like KSh (900 TZS). Nothing is converted or relabelled.
// Read-only prices and totals are rounded to whole units with thousands separators AT DISPLAY ONLY; entry, storage, calculations,
// payments, receipts and accounting keep full precision (`formatMoneyExact` keeps up to two decimals for receipts).

export type CurrencyMarker = { text: string; before: boolean };

const KES = /^(kes|ksh|ksh\.|kshs)$/i;
const USD = /^(usd|\$|us\$)$/i;
const cache = new Map<string, CurrencyMarker>();

/** The small marker for a currency and which side of the amount it sits on. */
export function currencyMarker(currency: string | undefined | null): CurrencyMarker {
  const cur = (currency ?? "").trim() || "KSh";
  const hit = cache.get(cur);
  if (hit) return hit;
  let marker: CurrencyMarker;
  if (KES.test(cur)) marker = { text: "KSh", before: false };
  else if (USD.test(cur)) marker = { text: "$", before: true };
  else if (/^[a-z]{3}$/i.test(cur)) {
    const code = cur.toUpperCase();
    let symbol = code;
    try {
      symbol = new Intl.NumberFormat("en", { style: "currency", currency: code, currencyDisplay: "symbol" })
        .formatToParts(0).find((p) => p.type === "currency")?.value ?? code;
    } catch { symbol = code; }
    // A one-character symbol (€, £, ₦, ₹, ¥…) is unambiguous and goes first; anything else (TZS, CA$, A$…) is shown as its code, after.
    marker = [...symbol].length === 1 && !/[a-z]/i.test(symbol) ? { text: symbol, before: true } : { text: code, before: false };
  } else {
    // A label the business typed itself: keep it as written, after the amount.
    marker = { text: cur, before: false };
  }
  cache.set(cur, marker);
  return marker;
}

/** Whole units with thousands separators: 900.00 → "900", 80.75 → "81", 1690650 → "1,690,650". Never "-0". */
export function wholeAmount(n: number): string {
  const r = Math.round(Number.isFinite(n) ? n : 0);
  return (r === 0 ? 0 : r).toLocaleString("en-KE");
}

/** Up to two decimals, for receipts and anything that must show the exact amount. */
export function exactAmount(n: number): string {
  const r = Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
  return (r === 0 ? 0 : r).toLocaleString("en-KE", { maximumFractionDigits: 2 });
}

const place = (digits: string, negative: boolean, currency: string | undefined | null) => {
  const m = currencyMarker(currency);
  const sign = negative ? "-" : "";
  return m.before ? `${sign}${m.text}${digits}` : `${sign}${digits} ${m.text}`;
};

/** Plain text for digits already formatted elsewhere (card figures such as 1.2M): "1.2M KSh", "$1.2M". */
export function moneyAmountText(currency: string | undefined | null, digits: string): string {
  const d = digits.trim(), negative = d.startsWith("-");
  return place(negative ? d.slice(1) : d, negative, currency);
}

/** Plain-text money for screens: "900 KSh", "$900", "€1,250", "-$40". Whole units. */
export function formatMoney(n: number, currency: string | undefined | null): string {
  const whole = Math.round(Number.isFinite(n) ? n : 0);
  return place(wholeAmount(Math.abs(whole)), whole < 0, currency);
}

/** The same layout keeping up to two decimals: receipts and other records that must show the exact amount. */
export function formatMoneyExact(n: number, currency: string | undefined | null): string {
  const r = Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
  return place(exactAmount(Math.abs(r)), r < 0, currency);
}

/** A formatter for screens, carrying its exact twin for receipts (`money.exact`). */
export type MoneyFormatter = ((n: number) => string) & { exact: (n: number) => string; currency: string };
export function moneyFormatter(currency: string | undefined | null): MoneyFormatter {
  const cur = (currency ?? "").trim() || "KSh";
  return Object.assign((n: number) => formatMoney(n, cur), { exact: (n: number) => formatMoneyExact(n, cur), currency: cur });
}
