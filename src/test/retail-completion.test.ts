import { beforeEach, it, expect } from "vitest";
import * as erp from "@/lib/erp";
import { confirmPurchase, addSupplier, addExpense, returnPurchase } from "@/lib/finance";
import { dailyBrief, firstCard } from "@/lib/daily-brief";
import { dailySummary } from "@/lib/whatsapp";
import { supplierPrices, replenishment } from "@/lib/retail-sourcing";
import { saveLocation, MAIN_LOCATION } from "@/lib/locations";

beforeEach(()=>{
  localStorage.clear();
  localStorage.setItem("shopbook.account",JSON.stringify({shopName:"Main",email:"o@x.co",currency:"KES",plan:"growth"}));
});
const pay = (cash:number,credit=0)=>({cash,mpesa:0,bank:0,credit});
it("compares suppliers, respects a full supplier return and closes a till after a refund",()=>{
  const product=erp.addProduct({name:"Soap",qty:0,sell:100,buy:50});
  const purchase=(name:string,cost:number)=>confirmPurchase({supplierId:addSupplier(name).id,lines:[{productId:product.id,qty:10,cost}],pay:pay(0,cost*10),updateCost:false});
  purchase("Depot",50);
  const other=purchase("Agent",65);
  expect(supplierPrices(erp.load()).map(x=>x.difference)).toEqual([0,15]);
  returnPurchase(other.id,[{productId:product.id,qty:10}],"credit");
  expect(supplierPrices(erp.load()).map(x=>x.supplier)).toEqual(["Depot"]);
  const sale=erp.confirmSale({cart:[{productId:product.id,qty:5}],pay:pay(500),discount:0,channel:"POS"});
  erp.returnSale(sale.id,[{productId:product.id,qty:1}],"cash");
  addExpense({category:"Delivery",amount:50,method:"cash"});
  erp.cashUp(340,"Short by ten");
  const s=erp.load(), before=JSON.stringify(s);
  expect(s.products[0]?.qty).toBe(6);
  expect(dailyBrief(s,s).today).toMatchObject({sales:400,expenses:50,profit:150});
  const text=dailySummary(s,{business:"Main",tr:x=>x,money:String});
  expect(text).toContain("Cash difference: -10");
  expect(text).toContain("Net Profit: 150");
  expect(JSON.stringify(s)).toBe(before);
  expect(()=>erp.confirmSale({cart:[{productId:product.id,qty:7}],pay:pay(700),discount:0,channel:"POS"})).toThrow();
  expect(JSON.stringify(erp.load())).toBe(before);
});
it("uses only connected warehouse stock and never posts a transfer",()=>{
  const w=saveLocation({name:"Depot",type:"warehouse"});
  const p=erp.addProduct({name:"Flour",qty:2,minStock:10,buy:90,sell:120});
  erp.stockIn(p.id,6,"Delivery",undefined,w.id);
  expect(replenishment(erp.load())).toEqual([]);
  saveLocation({id:MAIN_LOCATION,name:"Main",type:"shop",connected:[w.id]});
  const s=erp.load(), before=JSON.stringify(s);
  expect(replenishment(s)).toEqual([{product:"Flour",from:"Depot",to:"Main",qty:6,remaining:2}]);
  expect(JSON.stringify(s)).toBe(before);
});
it("uses yesterday up to the same time and ignores later sales",()=>{
  const product=erp.addProduct({name:"Tea",qty:20,buy:10,sell:30});
  const sell=(qty:number)=>erp.confirmSale({cart:[{productId:product.id,qty}],pay:pay(qty*30),discount:0,channel:"POS"});
  sell(10);sell(5);sell(3);
  const s=erp.load();
  s.sales[0]!.at=new Date(2026,2,2,9).getTime();
  s.sales[1]!.at=new Date(2026,2,1,9).getTime();
  s.sales[2]!.at=new Date(2026,2,1,16).getTime();
  const b=dailyBrief(s,s,new Date(2026,2,2,12));
  expect(b.yesterday.sales).toBe(150);
  expect(b.today.sales).toBe(90);
  expect(b.warnings).toContain("Sales down at least 20%");
  expect(firstCard(["sales","purchases","expenses"],2)).toEqual(["expenses","sales","purchases"]);
});
