import { useState } from "react";
import { createPortal } from "react-dom";
import { useLanguage } from "@/hooks/use-language";
import { activeBusiness, activeShop, MAIN_LOCATION, selectedShop, type ErpState } from "@/lib/erp";
import { listLocations } from "@/lib/locations";
import { checkAccounts, checkDifference, checkHistory, pendingReviews, saveAccountCheck } from "@/lib/account-checks";
import { scopeToShop } from "@/lib/shop-scope";
import { formatMoneyExact } from "@/lib/money-format";
import { periodFigures } from "@/lib/dashboard";
import { localIso, analyticsRange } from "@/lib/period";
import { GlassPage } from "./glass-page";
import { PrintPreview } from "./print";

type Props = { business:ErpState; currency:string; onClose:()=>void };

export function AccountChecks({business,currency,onClose}:Props) {
  const {tr}=useLanguage();
  const places=listLocations(business).filter(l=>l.active!==false);
  const [id,select]=useState(activeShop(business));
  const shop=places.find(l=>l.id===id);
  const s=scopeToShop(business,id);
  const accounts=checkAccounts(s);
  const history=checkHistory(s);
  const [method,choose]=useState(accounts[0]?.method??"");
  const [actual,setActual]=useState("");
  const [reason,setReason]=useState("");
  const [saved,setSaved]=useState("");
  const [error,setError]=useState("");
  const [showHistory,toggle]=useState(false);
  const account=accounts.find(a=>a.method===method);
  const valid=/^-?\d+(\.\d{1,2})?$/.test(actual) && Number.isFinite(+actual) && (method!=="cash"||+actual>=0);
  const difference=valid && account?checkDifference(account.amount,+actual):null;
  const fmt=(n:number)=>formatMoneyExact(n,currency);
  function save(){
    if(!account || difference===null || saved)return;
    try{
      setSaved(saveAccountCheck({business:activeBusiness(business),shop:id,method,expected:account.amount,counted:+actual,reason:difference?reason:''}));
      setError("");toggle(true);
    }catch(e){setError(e instanceof Error?e.message:tr("Unable to save"))}
  }
  function reset(){setActual("");setReason("");setSaved("");setError("")}
  return <GlassPage label={tr("Reconciliations")} narrow onClose={onClose}>
    <div className="dash-reconcile dashboard-check-form">
      <h2>{tr("Reconciliations")}</h2>
      {places.length>1 ? <label>{tr("Shop")}<select value={id} onChange={e=>{select(e.target.value);choose(checkAccounts(scopeToShop(business,e.target.value))[0]?.method??"");reset()}}>
        {places.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
      </select></label> : <p>{tr("Shop")} · <strong>{shop?.name??tr("Main Shop")}</strong></p>}
      {showHistory ? <>
        {saved && <p role="status">{tr("Saved")} · {tr("No adjustment is posted.")}</p>}
        <h3>{tr("History")} ({history.length})</h3>
        {!history.length && <p>{tr("No records")}</p>}
        <div className="max-h-[42vh] overflow-auto">
          {history.map(a=><details className="border-b py-2" key={a.id} open={a.id===saved}>
            <summary className="cursor-pointer">{a.reconciliation.name} · {new Date(a.at).toLocaleString()} · {fmt(a.reconciliation.difference)}</summary>
            <p>{tr("System balance")} {fmt(a.reconciliation.expected)} · {tr("Actual balance counted")} {fmt(a.reconciliation.counted)}</p>
            <p className="break-words">{a.user} · {a.reconciliation.reason || tr("Balanced")}</p>
          </details>)}
        </div>
      </> : <>
        <label>{tr("Account to reconcile")}<select value={method} onChange={e=>{choose(e.target.value);reset()}}>
          {accounts.map(a=><option key={a.method} value={a.method}>{a.name}</option>)}
        </select></label>
        <p>{tr("System balance")} <strong>{account?fmt(account.amount):"—"}</strong></p>
        <label>{tr("Actual balance counted")}<input inputMode="decimal" maxLength={16} placeholder="0.00" value={actual} onChange={e=>{setActual(e.target.value);setError("")}}/></label>
        {actual && !valid && <p role="alert">{tr("Enter a valid amount")}</p>}
        {difference!==null && <p role="status">{tr("Difference")} <strong>{fmt(difference)} · {tr(difference<0?"Short":difference>0?"Extra":"Balanced")}</strong></p>}
        {!!difference && <label>{tr("Reason")} *<input maxLength={120} value={reason} onChange={e=>setReason(e.target.value)}/></label>}
        <p>{tr("No adjustment is posted.")}</p>
        {error && <p role="alert">{error}</p>}
      </>}
      <div className="dash-reconcile-actions dashboard-check-actions">
        <button onClick={onClose}>{tr("Close")}</button>
        <button onClick={()=>{if(saved)reset();toggle(!showHistory)}}>{tr(showHistory?"Back":"History")}</button>
        {!showHistory && <button disabled={difference===null||!!difference&&!reason.trim()} onClick={save}>{tr("Save")}</button>}
      </div>
    </div>
  </GlassPage>
}

export function DayReport({business,currency,onClose,initialShop}:Props & {initialShop?: string | undefined}){
  const {tr}=useLanguage();
  const [print,setPrint]=useState(false);
  const [day,setDay]=useState(localIso(new Date()));
  const [shop,pick]=useState(initialShop ?? selectedShop(business) ?? "");
  const places=listLocations(business).filter(l=>l.active!==false);
  const s=shop?scopeToShop(business,shop):business;
  const title=tr("Daily summary")+" · "+(places.find(l=>l.id===shop)?.name??tr("All shops"))+" · "+day;
  const {from,to}=analyticsRange("Custom",[day,day]);
  const ends=Math.min(to,Date.now());
  const inDay=(r:{at:number})=>r.at>=from&&r.at<=ends;
  const k=periodFigures(s,from,ends);
  const fmt=(n:number)=>formatMoneyExact(n,currency);
  const closing=s.cash.filter(c=>c.type==="CASH UP"&&inDay(c));
  const checks=checkHistory(s).filter(inDay);
  const rows:[string,string][]=[
    ["Sales",fmt(k.sales)],["Purchases",fmt(k.purchases)],["Gross profit",fmt(k.profit+k.expenses)],
    ["Expenses",fmt(k.expenses)],["Estimated net profit",fmt(k.profit)],
    ["Returns",fmt(s.returns.filter(inDay).reduce((n,r)=>n+r.amount,0))],
  ];
  const report=<div className="space-y-2">
    <h2 className="font-bold">{title}</h2>
    <table className="w-full text-left"><tbody>{rows.map(([label,amount])=><tr key={label} className="border-b"><th className="py-1">{tr(label)}</th><td className="text-right">{amount}</td></tr>)}</tbody></table>
    <p>{tr("Payroll and stock adjustments are not deducted.")}</p>
    <h3 className="font-bold">{tr("Cash Closing")} ({closing.length})</h3>
    {!closing.length && <p>{tr("No records")}</p>}
    {closing.map(c=><p key={c.id}>{places.find(l=>l.id===(c.locationId??MAIN_LOCATION))?.name} · {c.user} · {new Date(c.at).toLocaleTimeString()} · {tr("Expected")} {c.expected==null?"—":fmt(c.expected)} · {tr("Counted")} {c.counted==null?"—":fmt(c.counted)} · {tr("Difference")} {fmt(c.amount)} {c.note}</p>)}
    <h3 className="font-bold">{tr("Reconciliations")} ({checks.length})</h3>
    {checks.map(c=><p key={c.id}>{places.find(l=>l.id===(c.locationId??MAIN_LOCATION))?.name} · {c.reconciliation.name} · {c.user} · {tr("Difference")} {fmt(c.reconciliation.difference)} {c.reconciliation.reason}</p>)}
    {day===localIso(new Date()) && <p>{tr("Pending Approvals")} · {pendingReviews(s,tr).length}</p>}
  </div>;
  if(print)return createPortal(<PrintPreview title={title} onClose={()=>setPrint(false)}>{report}</PrintPreview>,document.body);
  return <GlassPage label={title} onClose={onClose}><div className="dash-reconcile">
    <div className="dash-reconcile-actions dashboard-check-actions"><button onClick={onClose}>{tr("Close")}</button><button onClick={()=>setPrint(true)}>{tr("Print")}</button></div>
    <div className="dash-reconcile-field-row">
      <label>{tr("Date")}<input type="date" max={localIso(new Date())} value={day} onChange={e=>{if(e.target.value&&e.target.validity.valid)setDay(e.target.value)}}/></label>
      {places.length>1 && <label>{tr("Shop")}<select value={shop} onChange={e=>pick(e.target.value)}><option value="">{tr("All shops")}</option>{places.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}
    </div>
    <div className="max-h-[50vh] overflow-auto pr-2">{report}</div>
  </div></GlassPage>
}
