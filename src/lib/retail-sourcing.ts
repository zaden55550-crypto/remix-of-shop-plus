import { DEFAULT_MIN_STOCK, type ErpState } from "./erp";
import { listLocations } from "./locations";
import { scopeToShop } from "./shop-scope";
import { reorderPlan } from "./reorder-plan";

/** Last actual cost per stock unit per active supplier. Never treat a historic cost as a quote. */
export function supplierPrices(s: ErpState) {
  const suppliers = new Map(s.suppliers.filter(x=>x.active!==false).map(x=>[x.id,x.name]));
  const products = new Map(s.products.filter(x=>!x.archived).map(x=>[x.id,x]));
  const rows = new Map<string,{id:string; name:string; unit:string; supplier:string; cost:number; at:number; ref:string}>();
  for (const purchase of s.purchases) {
    if (purchase.cancelled || !purchase.supplierId) continue;
    const supplier = suppliers.get(purchase.supplierId);
    if (!supplier) continue;
    for (const line of purchase.items) {
      const p = products.get(line.productId);
      if (!p || line.returned >= line.qty || !(line.cost > 0)) continue;
      const key = JSON.stringify([p.id,purchase.supplierId]);
      const last = rows.get(key);
      if (last && last.at >= purchase.at) continue;
      rows.set(key,{id:p.id,name:p.name,unit:p.unit||"pc",supplier,cost:line.cost,at:purchase.at,ref:purchase.ref});
    }
  }
  const sorted = [...rows.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id)||a.cost-b.cost||b.at-a.at);
  const best = new Map<string,number>();
  return sorted.map(row=>{
    if (!best.has(row.id)) best.set(row.id,row.cost);
    return {...row, difference: Math.round((row.cost-best.get(row.id)!)*100)/100};
  });
}

/** Allocate each spare unit once. No transfer is posted. Only active shops receive stock. */
export function replenishment(s: ErpState, days=14, now=Date.now()) {
  const sites=listLocations(s).filter(x=>x.active!==false);
  const pending=new Set<string>();
  for(const t of s.transfers) if(["PENDING","APPROVED","SENT"].includes(t.status)) {
    for(const line of t.lines?.length ? t.lines : [t]) pending.add(line.productId);
  }
  const supply=new Map<string,{id:string; name:string; warehouse:boolean; qty:number}[]>();
  const needs:{id:string;name:string;to:string;dest:string;need:number;connected:string[]}[]=[];
  for(const site of sites) {
    const local=scopeToShop(s,site.id);
    const warehouse=site.type!=="shop";
    const demand=new Map<string,number>();
    for(const sale of local.sales) if(sale.at>=now-30*86400000 && sale.at<=now)
      for(const l of sale.items) demand.set(l.productId,(demand.get(l.productId)??0)+l.qty-l.returned);
    for(const p of local.products) {
      if(p.archived || pending.has(p.id)) continue;
      const keep=warehouse ? 0 : Math.max(p.minStock??DEFAULT_MIN_STOCK,Math.ceil((demand.get(p.id)??0)*days/30));
      const qty=Math.floor(p.qty-keep);
      if(qty<=0) continue;
      const rows=supply.get(p.id)??[];
      rows.push({id:site.id,name:site.name,warehouse,qty});
      supply.set(p.id,rows);
    }
    if(!warehouse) for(const [p,,need] of reorderPlan(local,days,now)) {
      if(!pending.has(p.id)) needs.push({id:p.id,name:p.name,to:site.name,dest:site.id,need,connected:site.connected??[]});
    }
  }
  const rows:{product:string;from:string;to:string;qty:number;remaining:number}[]=[];
  for(const need of needs.sort((a,b)=>b.need-a.need)) {
    const offers=(supply.get(need.id)??[]).filter(x=>x.id!==need.dest && (!x.warehouse||need.connected.includes(x.id)))
      .sort((a,b)=>Number(b.warehouse)-Number(a.warehouse)||b.qty-a.qty);
    for(const source of offers) {
      const qty=Math.min(need.need,source.qty);
      if(qty<=0) continue;
      source.qty-=qty;
      need.need-=qty;
      rows.push({product:need.name,from:source.name,to:need.to,qty,remaining:need.need});
      if(!need.need) break;
    }
  }
  return rows;
}
