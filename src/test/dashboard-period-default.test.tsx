import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { usePeriod } from "@/lib/period";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("laptop dashboard period", () => {
  it("defaults afresh to This Month and permits a current-view choice", () => {
    const source = readFileSync(resolve(process.cwd(), "src/routes/dashboard.tsx"), "utf8");
    expect(source).toContain('const per = usePeriod("This Month", false)');
    expect(source).toContain("businessMonthStart(per.range.to, readSettings().timezone)");
    const hook = renderHook(() => usePeriod("This Month", false));
    expect(hook.result.current.period).toBe("This Month");
    act(() => hook.result.current.setPeriod("This Week"));
    expect(hook.result.current.period).toBe("This Week");
    hook.unmount();
    expect(renderHook(() => usePeriod("This Month", false)).result.current.period).toBe("This Month");
  });
});
