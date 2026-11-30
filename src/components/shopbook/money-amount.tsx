import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

/** Normalize Kenyan shilling aliases while preserving the supplied label for other currencies. */
export const currencyDisplayLabel = (currency: string) => /^(kes|ksh)$/i.test(currency.trim()) ? "KSh" : currency;

export const moneyAmountLabel = (currency: string, digits: string) => `${currencyDisplayLabel(currency)} ${digits}`;

/** The caller supplies the digits so each screen keeps its precision and rounding. */
export function MoneyAmount({ currency, digits, compact, className }: {
  currency: string; digits: string; compact?: string; className?: string;
}) {
  const label = currencyDisplayLabel(currency);
  const exact = moneyAmountLabel(currency, digits);
  if (compact !== undefined) {
    return <span className={cn("dash-money", className)} data-currency={label} data-fit-text="money" data-exact={exact} aria-label={exact} style={{ "--amount-chars": exact.length } as CSSProperties}>
      <small>{label}</small>
      <span className="dash-money-full">{digits}</span>
      <span className="dash-money-short">{compact}</span>
    </span>;
  }
  if (label !== "KSh") return <span className={className}>{exact}</span>;
  return <span className={cn("ksh-amount", className)} aria-label={exact}>{digits}<small>KSh</small></span>;
}
