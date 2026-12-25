import { describe, it, expect, beforeEach } from "vitest";
import { takePhoto, resetPhotoCounts, PHOTO_LIMITS } from "@/lib/ai/photo-limit";

describe("photo identification allowance", () => {
  beforeEach(() => resetPhotoCounts());
  it("lets a caller without sign-in use photos up to the daily limit, then refuses", () => {
    for (let i = 0; i < PHOTO_LIMITS.perConnection; i++) expect(takePhoto("ip:1.2.3.4", PHOTO_LIMITS.perConnection, 1000)).toBe(true);
    expect(takePhoto("ip:1.2.3.4", PHOTO_LIMITS.perConnection, 1000)).toBe(false);
    expect(takePhoto("ip:5.6.7.8", PHOTO_LIMITS.perConnection, 1000)).toBe(true);
  });
  it("starts a new day after 24 hours", () => {
    for (let i = 0; i <= PHOTO_LIMITS.perConnection; i++) takePhoto("ip:a", PHOTO_LIMITS.perConnection, 0);
    expect(takePhoto("ip:a", PHOTO_LIMITS.perConnection, 24 * 60 * 60 * 1000)).toBe(true);
  });
});
