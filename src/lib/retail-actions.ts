import { activeShop, atBusiness, carriedAt, commit, ErpError, isAdmin, MAIN_LOCATION, selectedShop, shopPrice, type ErpState } from "./erp";
import { expiringStock } from "./batches";
import { reorderPlan } from "./reorder-plan";

export function salesPace(s: ErpState, now=Date.now()) {
  const units = new Map<string,number>();
  for (const sale of s.sales) {
    if (sale.at > now || sale.at < now - 30*86400000) continue;
    for (const item of sale.items) units.set(item.productId,(units.get(item.productId)??0)+item.qty-item.returned);
  }
  return (id:string,qty:number) => {
    const sold=units.get(id)??0;
    return qty<=0 ? 0 : sold>0 ? Math.floor(qty*30/sold) : null;
  };
}

export function repeatedShortages(s:ErpState) {
  const seen=new Set<string>(), repeated=new Set<string>();
  const docs=s.stockAdjustments.filter(d=>d.status==="approved" && !d.cancelled).sort((a,b)=>b.at-a.at);
  const latest=new Map<string,number>();
  for(const d of docs) for(const line of d.lines) {
    if(line.method!=="count") continue;
    const key=JSON.stringify([d.locationId??MAIN_LOCATION,d.from??null,line.productId]);
    if(seen.has(key)) continue;
    if(!latest.has(key)){latest.set(key,line.delta);continue;}
    seen.add(key);
    if(latest.get(key)!<0 && line.delta<0) repeated.add(line.productId);
  }
  return repeated;
}

export function priorities(s:ErpState) {
  const tasks:{label:string;count:number;menu:string;sub:string}[]=[];
  const batches=expiringStock(s,7);
  const expired=batches.filter(b=>b.daysLeft<0).length;
  if(expired) tasks.push({label:"Expired batches",count:expired,menu:"products & stock",sub:"Expiry"});
  const shortages=repeatedShortages(s);
  if(shortages.size) tasks.push({label:"Repeated shortages",count:shortages.size,menu:"products & stock",sub:"Stock Count"});
  if(batches.length>expired) tasks.push({label:"Expiring within 7 days",count:batches.length-expired,menu:"products & stock",sub:"Expiry"});
  const out=s.products.filter(p=>!p.archived && p.qty<=0).length;
  if(out) tasks.push({label:"Out of Stock",count:out,menu:"products & stock",sub:"All Products"});
  const pending=s.stockOuts.filter(d=>d.status==="pending").length+s.stockAdjustments.filter(d=>d.status==="pending").length;
  if(pending) tasks.push({label:"Pending Approvals",count:pending,menu:"overview",sub:"Pending Approvals"});
  const need=reorderPlan(s).length;
  if(need && !out) tasks.push({label:"Reorder Report",count:need,menu:"reports",sub:"Reorder Report"});
  return tasks.slice(0,3);
}

export const adjustedPrice=(price:number,delta:number)=>Math.round((price+delta)*100)/100;

export function changeSellingPrices(rows:{id:string;sell:number;buy:number}[],delta:number,site:string|null) {
  return commit((s,c)=>{
    if(!isAdmin() || !rows.length || !Number.isFinite(delta) || !delta || selectedShop(s)!==site)
      throw new ErpError("Review the shop and prices");
    if(site && site!==MAIN_LOCATION && !s.locations.some(l=>l.id===site && l.type==="shop" && l.active!==false && atBusiness(l,c.business)))
      throw new ErpError("Choose a shop");
    const shop=site??MAIN_LOCATION;
    const carried=site ? carriedAt(s,activeShop(s)) : null;
    const products=new Map(s.products.map(p=>[p.id,p]));
    const checked=new Set<string>();
    for(const row of rows){
      const p=products.get(row.id);
      if(!p || p.archived || !atBusiness(p,c.business) || checked.has(row.id) || (carried && !carried.has(row.id))
        || shopPrice(p,shop)!==row.sell || p.buy!==row.buy) throw new ErpError("Products changed. Review prices again.");
      checked.add(row.id);
      const next=adjustedPrice(row.sell,delta);
      if(!Number.isFinite(next) || next<row.buy || next<0 || next===row.sell) throw new ErpError("Review the proposed prices");
      if(shop===MAIN_LOCATION) p.sell=next;
      else p.prices={...p.prices,[shop]:next};
      c.audit("BULK SELLING PRICE",p.name+" / "+row.sell+" -> "+next,p.id);
    }
  });
}
