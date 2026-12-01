import type { CSSProperties } from "react";
import { currencyMarker } from "@/lib/money-format";
import { cn } from "@/lib/utils";

/** The small marker for a currency: "KSh" for any Kenyan shilling spelling, "$" for US dollars, else the currency's own symbol or code. */
export const currencyDisplayLabel = (currency: string) => currencyMarker(currency).text;

/** Plain text for an amount already turned into digits: "900 KSh", "$900". */
export const moneyAmountLabel = (currency: string, digits: string) => {
  const m = currencyMarker(currency), negative = digits.trim().startsWith("-"), d = negative ? digits.trim().slice(1) : digits;
  return m.before ? `${negative ? "-" : ""}${m.text}${d}` : `${negative ? "-" : ""}${d} ${m.text}`;
};

/** One look for money on every screen (owner, 2026-12-01), from All Products' price columns: the amount at its normal size with a
 *  small, slightly lowered currency marker, after the amount for KSh and codes (900 KSh), before it for symbols ($900, €900).
 *  The caller supplies the digits (whole units on screen, see money-format.ts). */
export function MoneyAmount({ currency, digits, compact, className }: {
  currency: string; digits: string; compact?: string; className?: string | undefined;
}) {
  const m = currencyMarker(currency);
  const exact = moneyAmountLabel(currency, digits);
  const marker = <small className={cn("money-marker", m.before ? "is-before" : "is-after")}>{m.text}</small>;
  if (compact !== undefined) {
    return <span className={cn("dash-money", m.before ? "is-prefix" : "is-suffix", className)} data-currency={m.text} data-fit-text="money" data-exact={exact} aria-label={exact} style={{ "--amount-chars": exact.length } as CSSProperties}>
      {m.before && marker}
      <span className="dash-money-full">{digits}</span>
      <span className="dash-money-short">{compact}</span>
      {!m.before && marker}
    </span>;
  }
  return <span className={cn("ksh-amount", m.before ? "is-prefix" : "is-suffix", className)} aria-label={exact}>{m.before && marker}{digits}{!m.before && marker}</span>;
}
