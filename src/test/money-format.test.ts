import { describe, expect, it } from "vitest";
import { currencyMarker, formatMoney, formatMoneyExact, moneyAmountText, moneyFormatter, wholeAmount } from "@/lib/money-format";

describe("one money look", () => {
  it("puts a small KSh after the amount for every Kenyan shilling spelling", () => {
    for (const c of ["KES", "kes", "KSh", "ksh"]) expect(currencyMarker(c)).toEqual({ text: "KSh", before: false });
    expect(formatMoney(900, "KES")).toBe("900 KSh");
    expect(formatMoney(1690650, "KSh")).toBe("1,690,650 KSh");
  });
  it("puts a small $ right before US dollars", () => {
    expect(formatMoney(900, "USD")).toBe("$900");
    expect(formatMoney(-40, "USD")).toBe("-$40");
  });
  it("uses another currency's own symbol or code without converting", () => {
    expect(formatMoney(1250, "EUR")).toBe("€1,250");
    expect(formatMoney(5000, "TZS")).toBe("5,000 TZS");
    expect(currencyMarker("CAD")).toEqual({ text: "CAD", before: false });
  });
  it("rounds only at display: whole units with separators, never -0", () => {
    expect(wholeAmount(900)).toBe("900");
    expect(wholeAmount(80.75)).toBe("81");
    expect(wholeAmount(-0.2)).toBe("0");
    expect(formatMoney(80.75, "KES")).toBe("81 KSh");
  });
  it("keeps decimals where the exact amount matters (receipts, cash counts)", () => {
    expect(formatMoneyExact(80.75, "KES")).toBe("80.75 KSh");
    const money = moneyFormatter("KES");
    expect(money(80.75)).toBe("81 KSh");
    expect(money.exact(80.75)).toBe("80.75 KSh");
  });
  it("places already-formatted card figures the same way", () => {
    expect(moneyAmountText("KES", "1.2M")).toBe("1.2M KSh");
    expect(moneyAmountText("USD", "1.2M")).toBe("$1.2M");
  });
});
