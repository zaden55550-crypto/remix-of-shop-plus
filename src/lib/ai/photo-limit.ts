// Photo identification for every business (owner, 2026-12-26): a trial or sample business that has not signed in online may
// still identify products from photos. Signed-in owners are counted by their account, everyone else by their connection
// (IP address), so nobody on the internet can run up the AI bill. The counts live in this server's memory: best effort, reset
// when the server restarts, which is fine for a cost guard. The photo itself is never stored.
import { createMiddleware } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";

/** Photos a day: a signed-in owner, one connection without sign-in, and every caller without sign-in together. */
export const PHOTO_LIMITS = { signedIn: 200, perConnection: 30, anonymousTotal: 2000 } as const;
const DAY = 24 * 60 * 60 * 1000;

type Count = { n: number; since: number };
const counts = new Map<string, Count>();

/** Adds one use under `key` and says whether it is still within `max` for the current day. */
export function takePhoto(key: string, max: number, now = Date.now()): boolean {
  const c = counts.get(key);
  if (!c || now - c.since >= DAY) { counts.set(key, { n: 1, since: now }); return true; }
  if (c.n >= max) return false;
  c.n += 1;
  return true;
}

/** Test helper. */
export function resetPhotoCounts() { counts.clear(); }

async function signedInUser(auth: string | null): Promise<string | null> {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  const token = auth?.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!url || !key || token.split(".").length !== 3) return null;
  try {
    const sb = createClient(url, key, { auth: { storage: undefined, persistSession: false, autoRefreshToken: false } });
    const { data, error } = await sb.auth.getClaims(token);
    return !error && data?.claims?.sub ? String(data.claims.sub) : null;
  } catch { return null; }
}

/** Lets signed-in owners and anyone else through, within the daily photo limits. */
export const photoAllowance = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const req = getRequest();
  const user = await signedInUser(req?.headers.get("authorization") ?? null);
  if (user) {
    if (!takePhoto(`u:${user}`, PHOTO_LIMITS.signedIn)) throw new Error("Photo limit reached for today");
  } else {
    const ip = (req?.headers.get("cf-connecting-ip") ?? req?.headers.get("x-forwarded-for")?.split(",")[0] ?? "").trim() || "unknown";
    if (!takePhoto(`ip:${ip}`, PHOTO_LIMITS.perConnection) || !takePhoto("anon", PHOTO_LIMITS.anonymousTotal)) {
      throw new Error("Photo limit reached for today");
    }
  }
  return next({ context: { userId: user } });
});
