import { beforeEach, it, expect } from "vitest";
import { changeSellingPrices, priorities, repeatedShortages, salesPace } from "@/lib/retail-actions";
import * as e from "@/lib/erp";
import { saveAdjustment, approveAdjustment } from "@/lib/stock-docs";
import { assignBarcodes } from "@/lib/day-tools";
import { saveLocation } from "@/lib/locations";
import { scopeToShop } from "@/lib/shop-scope";

beforeEach(()=>{
  localStorage.clear();
  localStorage.setItem("shopbook.account",JSON.stringify({shopName:"Main",email:"o@x.co",plan:"growth",currency:"KES"}));
});
const product=(name:string)=>e.addProduct({name,qty:20,buy:50,sell:100});
it("changes the selected prices together, keeping their identities, movements and history",()=>{
  const a=product("Soap"),b=product("Tea");
  const before=e.load();
  expect(()=>changeSellingPrices([a,{...b,sell:110}],5,null)).toThrow();
  expect(()=>changeSellingPrices([a,b],-60,null)).toThrow();
  expect(e.load()).toEqual(before);
  changeSellingPrices([a,b],5,null);
  expect(e.load().products.map(p=>p.sell)).toEqual([105,105]);
  expect(e.load().movements).toEqual(before.movements);
  e.updateProduct(a.id,{name:"Laundry soap",sell:110});
  expect(e.load().audit.filter(r=>r.priceProductId===a.id)).toHaveLength(2);
  e.runErpTransaction(()=>assignBarcodes([a.id,b.id]));
  const codes=e.load().products.map(p=>p.barcode);
  expect(new Set(codes).size).toBe(2);
  expect(codes.every(c=>c?.length===13)).toBe(true);
  expect(assignBarcodes([a.id,b.id])).toBe(0);
});
it("only changes the selected branch price",()=>{
  const town=saveLocation({name:"Town",type:"shop"});
  e.selectShop(town.id);
  const p=product("Flour");
  changeSellingPrices([p],10,town.id);
  const s=e.load();
  expect(s.products[0]!.sell).toBe(100);
  expect(scopeToShop(s,town.id).products[0]!.sell).toBe(110);
  e.selectShop(null);
  expect(()=>changeSellingPrices([p],10,town.id)).toThrow();
});
it("counts only posted shortages and estimates cover after returns",()=>{
  const p=product("Milk");
  const sale=e.confirmSale({cart:[{productId:p.id,qty:7}],pay:{cash:700,credit:0,bank:0,mpesa:0},channel:"POS",discount:0});
  e.returnSale(sale.id,[{productId:p.id,qty:1}],"cash");
  expect(salesPace(e.load())(p.id,14)).toBe(70);
  const count=(counted:number)=>saveAdjustment({reason:"Physical Stock Count",explanation:"Shelf count",lines:[{productId:p.id,method:"count",counted}]},{submit:true});
  approveAdjustment(count(13).id);
  const second=count(12);
  expect(repeatedShortages(e.load()).size).toBe(0);
  approveAdjustment(second.id);
  expect(repeatedShortages(e.load()).has(p.id)).toBe(true);
  expect(priorities(e.load())[0]?.sub).toBe("Stock Count");
});
