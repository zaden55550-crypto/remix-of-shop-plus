// First instant of the current calendar month in the business's IANA time zone.
// Searching local dates handles daylight-saving changes at the month boundary.
export function businessMonthStart(now: number, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const dateNumber = (at: number) => {
    const parts = formatter.formatToParts(at);
    const field = (name: string) => Number(parts.find((p) => p.type === name)?.value);
    return field("year") * 10000 + field("month") * 100 + field("day");
  };
  const current = dateNumber(now), year = Math.floor(current / 10000), month = Math.floor(current / 100) % 100;
  const target = year * 10000 + month * 100 + 1, approx = Date.UTC(year, month - 1, 1);
  let lo = approx - 48 * 3600000, hi = approx + 48 * 3600000;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (dateNumber(mid) >= target) hi = mid; else lo = mid + 1;
  }
  return lo;
}
