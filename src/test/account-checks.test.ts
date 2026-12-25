import {beforeEach,expect,it} from "vitest";
import { activeBusiness,activeShop, cashEvent,load, empty } from "@/lib/erp";
import { checkHistory, saveAccountCheck, pendingReviews } from "@/lib/account-checks";
import { floatBalances } from "@/lib/finance";
beforeEach(()=>localStorage.clear());
function input(){
  const s=load();
  return {business:activeBusiness(s),shop:activeShop(s),method:"cash",expected:floatBalances(s).cash,counted:90,reason:"Check change"};
}
it("saves the difference as an audit event only and rejects double submission",()=>{
  cashEvent("CASH IN",100);
  const before=load(),data=input(), id=saveAccountCheck(data);
  const after=load();
  expect(checkHistory(after)[0]).toMatchObject({id,reconciliation:{difference:-10,expected:100,counted:90,reason:"Check change"}});
  expect(after.cash).toEqual(before.cash);
  expect(after.payments).toEqual(before.payments);
  expect(after.movements).toEqual(before.movements);
  expect(()=>saveAccountCheck(data)).toThrow(/Already saved/);
  expect(checkHistory(load())).toHaveLength(1);
});
it("rejects stale, invalid, unexplained or cross-shop comparisons",()=>{
  const data=input();
  expect(()=>saveAccountCheck({...data,reason:""})).toThrow(/reason/);
  expect(()=>saveAccountCheck({...data,counted:1.111})).toThrow();
  expect(()=>saveAccountCheck({...data,shop:"other"})).toThrow();
  cashEvent("CASH IN",50);
  expect(()=>saveAccountCheck(data)).toThrow(/balance changed/);
  expect(checkHistory(load())).toHaveLength(0);
});
it("routes pending items to the correct inventory register",()=>{
  const s=empty();
  s.transfers.push({id:"a",ref:"TR-1",productId:"a",qty:1,from:"Shop",to:"Town",at:5,user:"Owner",status:"PENDING"});
  expect(pendingReviews(s,x=>x)[0]?.inventory).toEqual({menu:"returns & transfers",sub:"Transfers",filter:"TR-1"});
  s.transfers[0]!.status="APPROVED";
  expect(pendingReviews(s,x=>x)).toHaveLength(0);
});
