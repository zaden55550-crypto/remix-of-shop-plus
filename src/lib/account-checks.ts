import { activeBusiness, commit, ErpError, isAdmin, methodName, type Audit, type ErpState } from "./erp";
import { scopeToBusiness, scopeToShop } from "./shop-scope";
import { balanceOf, floatBalances, shownAccounts } from "./finance";
import { nonCashMethod } from "./dashboard";
import { listLocations } from "./locations";
import { tillCashier } from "./till-cashier";

export type Check = { method: string; name: string; expected: number; counted: number; difference: number; reason: string };
export type CheckInput = Pick<Check, "method" | "expected" | "counted" | "reason"> & { shop: string; business: string };
export const checkDifference = (expected:number, counted:number) => Math.round((counted-expected)*100)/100;

export function checkAccounts(s: ErpState) {
  const balances = floatBalances(s);
  return shownAccounts(s,balances).filter(m=>!nonCashMethod(s,m)).map(method=>({
    method, name:methodName(method,s), amount:balanceOf(balances,method)
  }));
}

export function checkHistory(s: Pick<ErpState,"audit">) {
  return s.audit.filter((a): a is Audit & { reconciliation: Check } => a.action==="ACCOUNT CHECK" && !!a.reconciliation)
    .sort((a,b)=>b.at-a.at);
}

// A comparison is an audit event. It never posts an adjustment to payments or the till.
export const saveAccountCheck = (input:CheckInput) => commit((state,c)=>{
  if (!isAdmin() || tillCashier()) throw new ErpError("Only the owner or an admin can save account checks.");
  const business=scopeToBusiness(state,activeBusiness(state));
  if (input.business!==activeBusiness(state) || !listLocations(business).some(l=>l.id===input.shop && l.active!==false))
    throw new ErpError("The shop changed. Reopen the account check.");
  const s=scopeToShop(business,input.shop);
  const account=checkAccounts(s).find(a=>a.method===input.method);
  if (!account || input.expected!==account.amount) throw new ErpError("The balance changed. Check it again.");
  const counted=input.counted, reason=input.reason.trim();
  if (!Number.isFinite(counted) || !Number.isSafeInteger(Math.round(counted*100)) || Math.round(counted*100)/100!==counted || (account.method==="cash" && counted<0))
    throw new ErpError("Enter a valid balance with up to two decimal places.");
  const difference=checkDifference(account.amount,counted);
  if (difference && !reason) throw new ErpError("Enter a reason for the difference.");
  if (reason.length>120) throw new ErpError("Use up to 120 characters.");
  const latest=checkHistory(s).find(a=>a.reconciliation.method===input.method);
  if (latest && Date.now()-latest.at<60000 && latest.reconciliation.expected===account.amount && latest.reconciliation.counted===counted && latest.reconciliation.reason===reason)
    throw new ErpError("Already saved. See history.");
  const check:Check={method:account.method,name:account.name,expected:account.amount,counted,difference,reason};
  c.audit("ACCOUNT CHECK", [account.name,"Recorded "+account.amount,"Verified "+counted,"Difference "+difference,reason].filter(Boolean).join(" / "));
  const row=state.audit[0]!;
  row.locationId=input.shop;
  row.reconciliation=check;
  return row.id;
});

export type Review = { id:string; text:string; user:string; at:number; inventory?:{menu:string;sub:string;filter:string} };
export function pendingReviews(s:ErpState, tr:(label:string)=>string):Review[] {
  const rows:Review[]=[];
  const add=(menu:string,sub:string,ref:string,reason:string,at:number,user:string)=>{
    rows.push({id:sub+ref,at,user,text:[ref,tr(sub),reason].filter(Boolean).join(" · "), inventory:{menu,sub,filter:ref}});
  };
  for(const d of s.stockOuts)if(d.status==="pending")add("products & stock","Stock Out",d.ref,d.reason,d.at,d.user);
  for(const d of s.stockAdjustments)if(d.status==="pending")add("products & stock","Stock Adjustment",d.ref,d.reason,d.at,d.user);
  for(const [docs,sub] of [[s.sales,"Customer Returns"],[s.purchases,"Supplier Returns"]] as const)
    for(const d of docs)for(const r of d.cases??[])if(r.status==="Pending")add("returns & transfers",sub,r.ref,r.reason,r.events[0]?.at??d.at,r.events[0]?.user??"");
  for(const d of s.transfers)if(d.status==="PENDING")add("returns & transfers","Transfers",d.ref,d.to,d.at,d.user);
  return rows.sort((a,b)=>b.at-a.at);
}
