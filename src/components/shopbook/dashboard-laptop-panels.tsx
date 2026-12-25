import { useEffect, useRef, useState } from "react";
import { formatMoneyExact } from "@/lib/money-format";
import { Link } from "@tanstack/react-router";
import { Bell, CheckSquare, ChevronDown, Megaphone } from "lucide-react";
import { cachedAnnouncements, dismissedIds, refreshAnnouncements, visibleAnnouncements, type Announcement } from "@/lib/announcements";
import { GlassPage } from "@/components/shopbook/glass-page";
import type { businessAlerts } from "@/lib/dashboard";

import type { Review } from "@/lib/account-checks";
type ReviewItem = Pick<Review,"id"|"text"|"inventory">;
type Tr = (text: string) => string;
type Alert = ReturnType<typeof businessAlerts>[number];
type Panel = "announcements" | "alerts" | "approvals";

/** Pure, temporary comparison: no changes are posted to the ledger. */
export function reconciliationDifference(recorded: number, actual: number) {
  return Math.round((actual - recorded) * 100) / 100;
}

export function Reconciliation({ accounts, currency, tr, onClose, compact = false, shop = "" }: { accounts: { method: string; name: string; amount: number }[]; currency: string; tr: Tr; onClose: () => void; compact?: boolean; shop?: string }) {
  const today = new Date().toISOString().slice(0, 10);
  const [selected, setSelected] = useState(accounts[0]?.method ?? "");
  const [actual, setActual] = useState("");
  const [when, setWhen] = useState(today);
  const [notes, setNotes] = useState("");
  const [done, setDone] = useState(false);
  const account = accounts.find((a) => a.method === selected);
  const numeric = actual.trim() !== "" && Number.isFinite(Number(actual)) ? Number(actual) : null;
  const difference = numeric !== null && account ? reconciliationDifference(account.amount, numeric) : null;
  const format = (n: number) => formatMoneyExact(n, currency);
  return <GlassPage label={tr("Reconciliations")} onClose={onClose} narrow><div className={compact ? "dash-reconcile dash-compact-closing" : "dash-reconcile"}>
    <h2>{tr("Reconciliations")}</h2>
    {!compact && <p>{tr("Compare the recorded balance with a verified statement or counted balance.")}</p>}
    {compact && shop && <p>{tr("Shop")}: <strong>{shop}</strong></p>}
    {!compact && <label>{tr("Date")}<input type="date" value={when} max={today} onChange={(e) => setWhen(e.target.value)} aria-label={tr("Date")} /></label>}
    {account ? <p>{tr("System balance")}: <strong>{format(account.amount)}</strong></p> : <p>{tr("No configured accounts available")}</p>}
    <div className="dash-reconcile-field-row">
      <label>{tr("Account to reconcile")}<select value={selected} onChange={(e) => { setSelected(e.target.value); setActual(""); setDone(false); }} aria-label={tr("Account")}>
        {accounts.map((a) => <option key={a.method} value={a.method}>{a.name}</option>)}
      </select></label>
      {account && <label>{tr(compact ? "Actual balance counted" : "Statement balance")}<input type="number" step="0.01" value={actual} onChange={(e) => { setActual(e.target.value); setDone(false); }} aria-label={tr("Verified actual balance")} /></label>}
    </div>
    <label>{tr("Notes")}<input value={notes} maxLength={120} onChange={(e) => setNotes(e.target.value)} aria-label={tr("Notes")} /></label>
    {difference !== null && <p role="status"><strong>{tr("Difference")}: {format(difference)} · {tr(difference > 0 ? "Extra" : difference < 0 ? "Short" : "Balanced")}</strong></p>}
    <p>{tr("Comparison only. No adjustment is posted.")}</p>
    {done && <p role="status">{tr("Comparison complete")}</p>}
    <div className="dash-reconcile-actions">
      <button type="button" onClick={onClose}>{tr("Cancel")}</button>
      <button type="button" disabled={difference === null} onClick={() => setDone(true)}>{tr("Reconcile Account")}</button>
      {!compact && <button type="button" onClick={onClose}>{tr("Close")}</button>}
    </div>
  </div></GlassPage>;
}

/** Cash-up for the open till, saved through the same cash-up as Float. */
export function CashClosing({ expected, opening = 0, shop = "", shops = [], initialShop, closed, currency, tr, onClose, onSave, onPickShop, onReport, compact = false }: {
  expected: number; opening?: number; shop?: string; shops?: { id: string; name: string; opening: number; expected: number; closed?: boolean }[]; initialShop?: string; closed: boolean; currency: string; tr: Tr; onClose: () => void; compact?: boolean;
  onSave: (counted: number, note: string) => void; onPickShop?: (id: string) => void; onReport?: (id: string) => void;
}) {
  const [shopId, setShopId] = useState(shops.find((item) => item.id === initialShop)?.id ?? shops[0]?.id ?? "");
  const chosen = shops.find((x) => x.id === shopId);
  const openingNow = chosen?.opening ?? opening;
  const expectedNow = chosen?.expected ?? expected;
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const numeric = counted.trim() !== "" && Number.isFinite(Number(counted)) ? Number(counted) : null;
  const difference = numeric === null ? null : Math.round((numeric - expectedNow) * 100) / 100;
  const format = (n: number) => formatMoneyExact(n, currency);
  const stamp = new Date().toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const save = () => {
    if (numeric === null || numeric < 0) { setError(tr("Enter the counted cash")); return; }
    if (difference !== 0 && !note.trim()) { setError(tr("Say why the cash is different")); return; }
    try { if (shopId) onPickShop?.(shopId); onSave(numeric, note.trim()); setDone(true); setError(""); }
    catch (e) { setError(tr(e instanceof Error ? e.message : "Something went wrong")); }
  };
  return <GlassPage label={tr("Cash Closing")} onClose={onClose} narrow><div className={compact ? "dash-reconcile dash-compact-closing" : "dash-reconcile"}>
    <h2>{tr("Cash Closing")}</h2>
    {(chosen?.closed ?? closed) && <p>{tr("Day closed")}</p>}
    {shops.length > 0 ? <label>{tr("Shop")}<select value={shopId} disabled={done} aria-label={tr("Shop")} onChange={(e) => { setShopId(e.target.value); setCounted(""); setNote(""); setError(""); }}>{shops.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label> : shop ? <p>{tr("Shop")}: <strong>{shop}</strong></p> : null}
    {!compact && <><p>{tr("Cash account")}: <strong>{tr("Cash")}</strong></p>
    <p>{tr("Date")}: <strong>{stamp}</strong></p>
    <p>{tr("Opening balance")}: <strong>{format(openingNow)}</strong></p></>}
    <p>{tr(compact ? "System cash (expected till)" : "Expected cash")}: <strong>{format(expectedNow)}</strong></p>
    {done ? <p role="status">{tr("Saved")}</p> : <>
      <div className="dash-reconcile-field-row">
        <label>{tr("Actual cash counted")}<input inputMode="decimal" value={counted} onChange={(e) => { setCounted(e.target.value); setError(""); }} aria-label={tr("Actual cash")} /></label>
        <label>{tr("Notes")}<input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} aria-label={tr("Reason")} /></label>
      </div>
      {difference !== null && <p role="status">{tr("Difference")}: <strong>{format(difference)}</strong></p>}
      {error && <p role="alert">{error}</p>}
      <button type="button" disabled={numeric === null || numeric < 0 || (difference !== 0 && !note.trim())} onClick={save}>{tr("Confirm Cash Closing")}</button>
    </>}
    {done && onReport && <button type="button" onClick={() => onReport(shopId)}>{tr("Daily summary")}</button>}
    <button type="button" onClick={onClose}>{tr(done ? "Close" : "Cancel")}</button>
  </div></GlassPage>;
}

/** Move money between this business's accounts, through the same transfer as Float. */
export function AccountTransfer({ accounts, currency, tr, onClose, onSave, onWithdraw, shop = "" }: { accounts: { method: string; name: string; amount: number }[]; currency: string; tr: Tr; onClose: () => void; onSave: (from: string, to: string, amount: number, note?: string) => void; onWithdraw?: ((from: string, amount: number, note: string) => void) | undefined; shop?: string }) {
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(accounts[0]?.method ?? "");
  const [to, setTo] = useState(accounts[1]?.method ?? accounts[0]?.method ?? "");
  const [amount, setAmount] = useState("");
  const [when, setWhen] = useState(today);
  const [note, setNote] = useState("");
  const [refNo, setRefNo] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const source = accounts.find((a) => a.method === from);
  const numeric = amount.trim() !== "" && Number.isFinite(Number(amount)) ? Number(amount) : null;
  const format = (n: number) => formatMoneyExact(n, currency);
  const save = () => {
    if (from === to) { setError(tr("Choose two different accounts")); return; }
    if (numeric === null || !(numeric > 0)) { setError(tr("Enter an amount")); return; }
    const noteText = [refNo.trim() && `${tr("Reference")} ${refNo.trim()}`, when !== today && when, note.trim()].filter(Boolean).join(" • ");
    try {
      if (to === "__owner_withdrawal__" && onWithdraw) onWithdraw(from, numeric, [tr("Owner withdrawal"), noteText].filter(Boolean).join(" • "));
      else onSave(from, to, numeric, noteText);
      setDone(true); setError("");
    }
    catch (e) { setError(tr(e instanceof Error ? e.message : "Something went wrong")); }
  };
  return <GlassPage label={tr("Transfers")} onClose={onClose} narrow><div className="dash-reconcile dash-transfer-form">
    <h2>{tr("Transfers")}</h2>
    <p className="dash-transfer-intro">{tr("Transfer between accounts")}</p>
    {shop && <p className="dash-transfer-shop">{tr("Shop")}: <strong>{shop}</strong></p>}
    {done ? <p className="dash-transfer-status" role="status">{tr("Saved")}</p> : <>
      <label className="dash-transfer-source">{tr("Source account")}<select value={from} aria-label={tr("From account")} onChange={(e) => setFrom(e.target.value)}>{accounts.map((a) => <option key={a.method} value={a.method}>{a.name}</option>)}</select></label>
      {source && <p className="dash-transfer-balance">{tr("Recorded balance")}: <strong>{format(source.amount)}</strong></p>}
      <label className="dash-transfer-destination">{tr("Destination account")}<select value={to} aria-label={tr("To account")} onChange={(e) => setTo(e.target.value)}>{accounts.map((a) => <option key={a.method} value={a.method}>{a.name}</option>)}{onWithdraw && <option value="__owner_withdrawal__">{tr("Owner withdrawal")}</option>}</select></label>
      <label className="dash-transfer-amount">{tr("Amount")}<input inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setError(""); }} aria-label={tr("Amount")} /></label>
      <label className="dash-transfer-date">{tr("Date")}<input type="date" value={when} max={today} onChange={(e) => setWhen(e.target.value)} aria-label={tr("Date")} />{onWithdraw && when !== today && <small>{tr("The selected date is saved as a note; the transaction is recorded now.")}</small>}</label>
      <label className="dash-transfer-reference">{tr("Reference")}<input value={refNo} maxLength={40} onChange={(e) => setRefNo(e.target.value)} aria-label={tr("Reference")} /></label>
      <label className="dash-transfer-notes">{tr("Notes")}<input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} aria-label={tr("Notes")} /></label>
      {error && <p className="dash-transfer-error" role="alert">{error}</p>}
      <button className="dash-transfer-confirm" type="button" disabled={!numeric || numeric <= 0 || from === to} onClick={save}>{tr(to === "__owner_withdrawal__" ? "Confirm withdrawal" : "Confirm Transfer")}</button>
    </>}
    <button className="dash-transfer-cancel" type="button" onClick={onClose}>{tr("Cancel")}</button>
  </div></GlassPage>;
}

/** The three live actions that replaced the Business Health rating. Opening one does not change a record. */
export function DashboardDesk({ recordedLabel, reviewCount, closed, tr, onPayments, onReview }: { recordedLabel: string; reviewCount: number; closed: boolean; tr: Tr; onPayments: () => void; onReview: () => void }) {
  return <section className="dash-desk" aria-label={tr("Payments")}>
    <button type="button" onClick={onPayments}><span>{tr("Payments")}</span><b>{recordedLabel}</b><small>{tr("Not confirmed")}</small></button>
    <button type="button" onClick={onReview}><span>{tr("To review")}</span><b>{reviewCount}</b><small>{tr("Approvals")}</small></button>
    <Link to="/pos" search={{ menu: "Cash", sub: "Close Day" }}><span>{tr("Till")}</span><b>{tr(closed ? "Day closed" : "Still open")}</b><small>{tr("Close the day")}</small></Link>
  </section>;
}

export function ReviewList({ items, tr }: { items: ReviewItem[]; tr: Tr }) {
  if (!items.length) return <p>{tr("Nothing to review")}</p>;
  return <ul className="dash-review-list">{items.map((a) => <li key={a.id}><Link to={a.inventory ? "/inventory" : "/sales"} search={a.inventory ?? { menu: "Alerts" }} title={a.text}>{a.text}</Link></li>)}</ul>;
}

/** Announcements · Actionable Alerts · Approvals (owner, 2026-12-23): the three buttons choose what the box under them shows, in
 *  that same box: no list floats over the page. Actionable Alerts is the first choice; tapping a chosen button, outside, or Escape
 *  goes back to it. `floating` is kept for the callers and no longer changes anything. */
export function LaptopNews({ alerts, reviews = [], tr }: { alerts: Alert[]; reviews?: ReviewItem[]; tr: Tr; floating?: boolean }) {
  const [open, setOpen] = useState<Panel>("alerts");
  const [list, setList] = useState<Announcement[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { let live = true; const show = (items: Announcement[]) => { if (live) setList(visibleAnnouncements(items, Date.now(), dismissedIds())); }; show(cachedAnnouncements().list); void refreshAnnouncements().then((r) => show(r.list)).catch(() => undefined); return () => { live = false; }; }, []);
  useEffect(() => { if (open === "alerts") return; const outside = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen("alerts"); }; const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen("alerts"); }; document.addEventListener("pointerdown", outside); document.addEventListener("keydown", key); return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", key); }; }, [open]);
  const choose = (p: Panel) => setOpen((old) => old === p && p !== "alerts" ? "alerts" : p);
  const label = tr(open === "alerts" ? "Actionable Alerts" : open === "approvals" ? "Approvals" : "Announcements");
  return <div className="dash-laptop-news dash-laptop-only" data-news-show={open} ref={ref}>
    <h2 className="dash-glass-alert-title"><Bell aria-hidden />{tr("Alerts & Approvals")} <span className="dash-alerts-count">{alerts.length}</span></h2>
    <button type="button" onClick={() => choose("announcements")} aria-pressed={open === "announcements"} aria-controls="dash-laptop-news-list"><Megaphone aria-hidden/><strong>{tr("Announcements")}</strong>{list[0] && <span className="dash-laptop-headline">{list[0].message}</span>}<ChevronDown aria-hidden/></button>
    <button type="button" onClick={() => choose("alerts")} aria-pressed={open === "alerts"} aria-controls="dash-laptop-news-list"><Bell aria-hidden/><strong>{tr("Actionable Alerts")}</strong><span className="dash-alerts-count">{alerts.length}</span><ChevronDown aria-hidden/></button>
    <button type="button" onClick={() => choose("approvals")} aria-pressed={open === "approvals"} aria-controls="dash-laptop-news-list"><CheckSquare aria-hidden/><strong>{tr("Approvals")}</strong>{reviews.length > 0 && <span className="dash-alerts-count">{reviews.length}</span>}<ChevronDown aria-hidden/></button>
    <div id="dash-laptop-news-list" className="dash-glass-alert-list" tabIndex={0} aria-label={label} aria-live="polite">
      {open === "alerts" && (alerts.length ? alerts.map((a) => <Link key={a.id} to={a.go.to} search={a.go.search} className={`dash-glass-alert is-${a.tone}`} title={a.title}><span aria-hidden>●</span><span className="dash-alert-copy">{a.title}</span><span className="dash-alert-action">{a.action}<span aria-hidden> →</span></span></Link>) : <p>{tr("No urgent alerts right now")}</p>)}
      {open === "announcements" && (list.length ? list.map((a) => <div key={a.id} className="dash-glass-alert is-info" title={a.message}><span aria-hidden>●</span><span className="dash-alert-copy">{a.message}</span></div>) : <p>{tr("No announcements right now")}</p>)}
      {open === "approvals" && (reviews.length ? reviews.map((a) => <Link key={a.id} to={a.inventory ? "/inventory" : "/sales"} search={a.inventory ?? { menu: "Alerts" }} className="dash-glass-alert is-warn" title={a.text}><span aria-hidden>●</span><span className="dash-alert-copy">{a.text}</span><span className="dash-alert-action">{tr("Review")}<span aria-hidden> →</span></span></Link>) : <p>{tr("Nothing to review")}</p>)}
    </div>
  </div>;
}
