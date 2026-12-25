import { expect, it } from "vitest";
import { dayMs, productActivity, stockAge } from "@/lib/retail-insights";
import type { ErpState } from "@/lib/erp";

const now = 200 * dayMs;
const products = [{ id:"a", name:"Soap", qty:7, buy:60, sell:100, createdAt:0 }];
it("ages remaining units by location without inventing missing receipts", () => {
  const movements = [
    {productId:"a",qty:5,at:now-90*dayMs},
    {productId:"a",qty:3,at:now-30*dayMs},
    {productId:"a",qty:-4,at:now},
    {productId:"a",locationId:"b",qty:2,at:now-60*dayMs},
  ] as ErpState["movements"];
  expect(stockAge({products,movements},now)[0]).toMatchObject({buckets:[0,3,2,1],unknown:1});
  expect(movements[0]?.qty).toBe(5);
});
it("accounts for discounts and returns and ignores fully returned sales for inactivity", () => {
  const sale = (days:number, returned:number) => ({at:now-days*dayMs, subtotal:300,total:270,items:[{productId:"a",qty:3,returned,price:100}]});
  const sales = [sale(90,1),sale(3,3),sale(120,0)] as ErpState["sales"];
  expect(productActivity({products,sales},now-90*dayMs,now,now)[0]).toMatchObject({units:2,revenue:180,idle:90,profit:40,margin:40});
});
