import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "@tanstack/react-router";
import { inSampleShop } from "@/lib/sample-shop";
import { store } from "@/lib/shopbook";
import "./retail-tour.css";

const stops = [
  ["Reconciliations", ".dash-recon-button", "Count the cash and save a reason for any difference."],
  ["Cash Closing", ".dash-cash-button", "See how the day ended in one report."],
  ["Approvals", ".dash-laptop-news button:last-of-type", "Review a request without leaving the Dashboard."],
  ["Retail insights", '[data-retail-insights]', "Compare two shops and see what each one earned."],
  ["Business Features", "configuration", "Choose a shop type and see which tools appear."],
  ["Pricing Setup", "configuration", "See the price change automatically for a large order."],
  ["Stock History", "products & stock", "Find out who changed a price and when."],
  ["Stock Valuation", "reports", "See how a new delivery changes the average cost."],
  ["Received", "returns & transfers", "Check a delivery when some goods are missing."],
  ["Pending Approvals", "overview", "See how a cashier can request a change while offline."],
] as const;
const firstInventory = 4;
const money = (n: number) => "KSh " + n.toLocaleString("en-KE", {maximumFractionDigits:2});
type Practice = {cash:string; note:string; approval:string; total:string; type:string; units:string; received:string; issue:string; sync:number};
const initial: Practice = {cash:"4950",note:"",approval:"",total:"",type:"Kiosk",units:"1",received:"8",issue:"",sync:0};
const whole = (s:string) => /^\d+$/.test(s) && Number.isSafeInteger(Number(s));
function Example({index, data:d, update}: {index:number; data:Practice; update:(change:Partial<Practice>)=>void}) {
  const paid = Number(d.cash);
  const correct = /^\d+(\.\d{1,2})?$/.test(d.cash) && Number.isFinite(paid);
  const row = (label:string,value:string) => <div className="rt-row"><span>{label}</span><b>{value}</b></div>;
  const field = (label:string,key:"units"|"received"|"cash") => <label>{label}<input inputMode={key==="cash"?"decimal":"numeric"} maxLength={10} value={d[key]} onChange={e=>update({[key]:e.target.value,...(key==="cash"?{total:""}:key==="received"?{issue:""}:{})})}/></label>;
  switch(index){
    case 0:return <>
      {row("Expected cash",money(5000))}
      {field("Cash counted (KSh)","cash")}
      {correct ? row("Difference",money(paid-5000)) : <p>Enter the cash amount.</p>}
      <label>Reason<input placeholder="Example: change given twice" value={d.note} onChange={e=>update({note:e.target.value,total:""})}/></label>
      <button disabled={!correct || (paid!==5000&&!d.note.trim())} onClick={()=>update({total:d.cash})}>Save practice entry</button>
      {d.total && <p role="status">Saved in this tour. Open the next report to check it.</p>}
    </>;
    case 1:return <>
      {row("Opening cash",money(1000))}{row("Cash sales",money(4500))}{row("Expenses",money(500))}
      {row("Expected at closing",money(5000))}
      {d.total ? <>{row("Counted",money(+d.total))}{row("Difference",money(+d.total-5000))}<p>{d.note}</p></> : <p>Go back to enter a cash count, or continue without one.</p>}
    </>;
    case 2:return <><p>OUT-003 · Amina reports 3 damaged packets of flour.</p>
      {row("Stock before","20 packets")}{row("After approval",d.approval==="Approved"?"17 packets":"20 packets")}
      {d.approval ? <><p role="status">{d.approval}</p><button onClick={()=>update({approval:""})}>Try again</button></> :
        <div className="rt-actions"><button onClick={()=>update({approval:"Approved"})}>Approve</button><button onClick={()=>update({approval:"Returned for review"})}>Send back</button></div>}</>;
    case 3:return <><p>Today's sales after the cost of goods and expenses</p>
      {["Central","Market"].map((name,i)=><div key={name}><strong>{name}</strong>{row("Sales",money(i?8000:12000))}{row("Cost of goods",money(i?4600:9000))}{row("Expenses",money(i?600:1000))}{row("Net profit",money(i?2800:2000))}</div>)}
      <p>Market earned KSh 800 more, even with fewer sales.</p></>;
    case 4:return <><div className="rt-actions">{["Kiosk","Pharmacy","Supermarket"].map(type=><button key={type} aria-pressed={d.type===type} onClick={()=>update({type})}>{type}</button>)}</div>
      <p>Sell · Buy · Check stock · Record expenses</p>
      <strong>{d.type==="Kiosk"?"Ready to sell. No other setup needed.":d.type==="Pharmacy"?"Also show batches, expiry and prescriptions.":"Also show counters, promotions and approvals."}</strong></>;
    case 5:return <><p>Soap costs KSh 100 each. Buy 6 or more for KSh 85 each.</p>{field("Number of bars","units")}
      <button onClick={()=>update({units:+d.units>=6?"1":"6"})}>{+d.units>=6?"Try 1 bar":"Try 6 bars"}</button>
      {whole(d.units)&&+d.units>0 ? <>{row("Price per bar",money(+d.units>=6?85:100))}{row("Total",money(+d.units*(+d.units>=6?85:100)))}</>:<p>Enter a whole number above zero.</p>}</>;
    case 6:return <><p>Soap · Price history</p>{row("Yesterday · Amina", "KSh 95 → 100")}{row("Reason","Supplier cost increased")}{row("Today · Owner","KSh 100 → 85")}{row("Applies to","6 or more bars")}</>;
    case 7:return <><p>10 bars at KSh 60 are in stock. Receive another 10 at KSh 80.</p>
      {row("Old stock",money(600))}{row("New delivery",money(800))}{row("20 bars in total",money(1400))}{row("Average per bar",money(70))}
      <p>The system would calculate this for you.</p></>;
    case 8:return <>{row("Sent","10 cartons")}{field("Cartons received","received")}
      {whole(d.received)&&+d.received<=10 ? <>{row("Missing",String(10-Number(d.received)))}<button onClick={()=>update({issue:+d.received===10?"All cartons accounted for.":"Missing cartons sent for review. Only received goods count as stock."})}>Check delivery</button><p role="status">{d.issue}</p></> : <p>Enter 0 to 10 cartons.</p>}</>;
    default:return <><p>Cashier · Request to remove 2 damaged items</p>
      <strong role="status">{["Offline. Only a manager can approve this change.","Waiting on this device. Stock is unchanged.","Back online. One request reached the manager. Stock is still unchanged."][d.sync]}</strong>
      <button onClick={()=>update({sync:(d.sync+1)%3})}>{["Request approval","Simulate reconnect","Try again"][d.sync]}</button></>;
  }
}

export function RetailTour({path}:{path:string}) {
  const nav=useNavigate();
  const [step,setStep]=useState(-1);
  const [open,setOpen]=useState(false);
  const [data,setData]=useState(initial);
  const spot=useRef<HTMLButtonElement>(null);
  const panel=useRef<HTMLDivElement>(null);
  const current=stops[step];
  const active=!!current && (path==="/dashboard" || path==="/inventory") && inSampleShop() && store.signedIn();
  const inventory=step>=firstInventory;
  const exit=()=>{setStep(-1); setOpen(false); setData(initial)};
  useEffect(()=>{
    function start(){
      if(path==="/dashboard" && inSampleShop() && store.signedIn()){
        setData(initial);setStep(0);setOpen(false);
      }
    }
    if(location.hash==="#retail-tour") start();
    window.addEventListener("shopbook-retail-tour",start);
    return ()=>window.removeEventListener("shopbook-retail-tour",start);
  },[path]);
  useEffect(()=>{
    if(!active)return;
    const key=(e:KeyboardEvent)=>{
      if(e.key==="Escape"){e.preventDefault(); if(open)setOpen(false);else exit()}
    };
    window.addEventListener("keydown",key);
    const main=document.querySelector<HTMLElement>(".shopbot-workspace");
    if(main) main.inert=true;
    panel.current?.focus();
    return ()=>{window.removeEventListener("keydown",key);if(main)main.inert=false};
  },[step,open,active]);
  useEffect(()=>{
    if(!current || open || !spot.current || !panel.current)return;
    const ring=spot.current,card=panel.current;
    const [title,target]=current;
    let selected:Element|null=null;
    const position=()=>{
      const find=(name:string)=>document.querySelector<HTMLElement>('.inventory-nav-wrap [data-shop-tab="'+name+'"]');
      const menu=inventory?find(target):null;
      if(menu && menu.getAttribute("aria-selected")!=="true"){
        menu.click();return;
      }
      const item=inventory?find(title):document.querySelector<HTMLElement>(target);
      if(!item || !item.getClientRects().length){ring.hidden=true;return}
      if(item!==selected){
        selected=item;
        if(inventory)item.scrollIntoView({block:"nearest",inline:"center"});
      }
      const r=item.getBoundingClientRect();
      const scale=ring.parentElement!.getBoundingClientRect().width / ring.parentElement!.offsetWidth || 1;
      ring.hidden=false;
      Object.assign(ring.style,{left:r.left/scale-4+"px",top:r.top/scale-4+"px",width:r.width/scale+8+"px",height:r.height/scale+8+"px"});
      card.dataset['edge']=r.top+r.height/2>innerHeight/2?"top":"bottom";
    };
    position();
    const timer=setInterval(position,350);
    window.addEventListener("resize",position);
    return ()=>{clearInterval(timer);window.removeEventListener("resize",position)};
  },[current,inventory,open,path]);
  if(!active || !current)return null;
  const move=(n:number)=>{
    if(n<0 || n>=stops.length){exit();return}
    if((n>=firstInventory)!==inventory)void nav({to:n>=firstInventory?"/inventory":"/dashboard"});
    setOpen(false);setStep(n);
  };
  return createPortal(<div className="rt-cover" data-open={open}>
    {!open && <button hidden ref={spot} className="rt-ring" aria-label={"Try "+current[0]} onClick={()=>setOpen(true)}/>}
    <div className="rt-card" role="dialog" aria-modal="true" aria-label={current[0]} tabIndex={-1} ref={panel} key={step+"-"+open}>
      <div className="rt-top"><strong>{inventory?"Inventory":"Dashboard"} · {step+1} of {stops.length}</strong><button onClick={exit}>Exit tour</button></div>
      <progress value={step+1} max={stops.length}/>
      <h2>{current[0]}</h2>
      {open ? <Example index={step} data={data} update={patch=>setData({...data,...patch})}/> : <p>{current[2]}</p>}
      <small>Practice only · No shop records will change</small>
      <div className="rt-actions">
        {(step>0||open)&&<button onClick={()=>open?setOpen(false):move(step-1)}>Back</button>}
        {!open&&<button className="rt-main" onClick={()=>setOpen(true)}>Try it</button>}
        <button className={open?"rt-main":""} onClick={()=>move(step+1)}>{step===9?"Finish":step===3?"Inventory →":open?"Next →":"Skip"}</button>
      </div>
    </div>
  </div>,document.body);
}
