import { describe, expect, it } from "vitest";
import { empty } from "@/lib/erp";
import { tillClosedToday } from "@/lib/dashboard-desk";

describe("today's till", () => {
  it("is open until this counter has a cash-up today", () => {
    const s = empty();
    expect(tillClosedToday(s, Date.parse("2026-11-29T10:00:00"))).toBe(false);
    s.cash.unshift({ id: "c1", at: Date.parse("2026-11-28T20:00:00"), type: "CASH UP", amount: 0, user: "Ada" });
    expect(tillClosedToday(s, Date.parse("2026-11-29T10:00:00"))).toBe(false);
    s.cash.unshift({ id: "c2", at: Date.parse("2026-11-29T09:00:00"), type: "CASH UP", amount: 0, user: "Ada" });
    expect(tillClosedToday(s, Date.parse("2026-11-29T10:00:00"))).toBe(true);
  });
});
