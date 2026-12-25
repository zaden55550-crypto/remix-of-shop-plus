import { expect, it } from "vitest";
import { empty, type ErpState } from "@/lib/erp";
import { dashboardAccess, businessAlerts } from "@/lib/dashboard";
import { reorderPlan } from "@/lib/reorder-plan";
import { filterForStaff } from "@/lib/staff-access";

it("forecasts net sales, respects inbound stock and avoids duplicate low warnings", () => {
  const s = empty(), now = Date.now();
  s.products = [{id:"p",qty:10,minStock:4,buy:1,sell:2}] as ErpState["products"];
  s.sales = [{at:now,items:[{productId:"p",qty:32,returned:2}],pay:{credit:0}}] as ErpState["sales"];
  const risk = () => businessAlerts(s,{cur:"KSh",now,tr:x=>x,sync:{phase:"idle"}}).some(a=>a.id==="reorder");
  expect(reorderPlan(s,14,now)[0]?.[2]).toBe(4);
  expect(risk()).toBe(true);
  s.purchaseOrders = [{status:"Partially Received",lines:[{productId:"p",qty:5,received:1}]}] as ErpState["purchaseOrders"];
  expect(risk()).toBe(false);
  s.products[0]!.qty = 4;
  expect(risk()).toBe(false);
});
it("keeps reconciliation amounts out of audit-only copies", () => {
  const s = empty();
  s.audit = [{id:"1",action:"ACCOUNT CHECK",detail:"Balance",at:1,user:"owner"}];
  const access = {locationRefs:[],role:"manager",permissions:["audit.view"]};
  expect(filterForStaff(s,access).audit).toHaveLength(0);
  access.permissions.push("finance.view_balances");
  expect(filterForStaff(s,access).audit).toHaveLength(1);
  expect(s.audit).toHaveLength(1);
});
it("requires the source records before showing profit", () => {
  const p = ["module.pos.view","profit.view_margin","products.view_cost"];
  expect(dashboardAccess(p)).toMatchObject({sales:true,profit:false,stockValue:false});
  expect(dashboardAccess([...p,"module.expenses.view"]).profit).toBe(true);
});
it("plans a 10000 product catalog with 50000 sales lines", () => {
  const s=empty(), at=Date.now();
  s.products=Array.from({length:10000},(_,i)=>({id:String(i),qty:8,minStock:1})) as ErpState["products"];
  s.sales=Array.from({length:50000},(_,i)=>({at,items:[{productId:String(i%10000),qty:6,returned:0}]})) as ErpState["sales"];
  expect(reorderPlan(s,14,at)).toHaveLength(10000);
});
