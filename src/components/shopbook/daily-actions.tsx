import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { selectedShop, type ErpState } from "@/lib/erp";
import { priorities } from "@/lib/retail-actions";
import { useLanguage } from "@/hooks/use-language";
import { readSettings, saveSettings } from "@/lib/settings-config";
import { store } from "@/lib/shopbook";

export function DailyActions({s,business,sales,profit,money}:{s:ErpState;business:ErpState;sales:number;profit:number;money:(n:number)=>string}) {
  const {tr}=useLanguage();
  const tasks=priorities(s);
  const scope=JSON.stringify([store.get()?.email,selectedShop(business)]);
  return <section className="dash-panel p-3 space-y-2">
    <div className="flex items-center gap-2 overflow-x-auto whitespace-nowrap">
      <strong>{tr("Today's priorities")}</strong>
      {!tasks.length && <span>{tr("No urgent alerts right now")}</span>}
      {tasks.map(t=><Link key={t.label} className="pw-btn" to="/inventory" search={{menu:t.menu,sub:t.sub,...(t.label==="Out of Stock"?{filter:"OUT"}:{})}}>
        {tr(t.label)} ({t.count})
      </Link>)}
    </div>
    <Targets key={scope} scope={scope} sales={sales} profit={profit} money={money}/>
  </section>;
}

function Targets({scope,sales,profit,money}:{scope:string;sales:number;profit:number;money:(n:number)=>string}) {
  const {tr}=useLanguage();
  const [goal,setGoal]=useState(()=>readSettings().dailyTargets?.[scope]);
  const [editing,edit]=useState(false);
  if(editing) return <form className="flex gap-2 flex-wrap items-end" onSubmit={ev=>{
    ev.preventDefault();
    const form=new FormData(ev.currentTarget);
    const sales=Number(form.get("sales")),profit=Number(form.get("profit"));
    if(![sales,profit].every(v=>Number.isFinite(v)&&v>0))return;
    try {
      const current=readSettings().dailyTargets;
      saveSettings({dailyTargets:{...current,[scope]:{sales,profit}}});
      setGoal({sales,profit});edit(false);
    } catch { toast.error(tr("Could not save")); }
  }}>
    {(["sales","profit"] as const).map(key=><label key={key} className="inventory-field">{tr(key==="sales"?"Daily sales target":"Daily profit target")}
      <input className="inventory-input" type="number" min="0.01" step="0.01" required name={key} defaultValue={goal?.[key]} />
    </label>)}
    <button className="pw-btn is-primary">{tr("Save")}</button>
    <button className="pw-btn" type="button" onClick={()=>edit(false)}>{tr("Cancel")}</button>
  </form>;
  return <div className="flex items-center gap-3 overflow-x-auto whitespace-nowrap">
    <button className="pw-btn" onClick={()=>edit(true)}>{tr("Daily targets")}</button>
    {goal && (["sales","profit"] as const).map(k=>{
      const value=k==="sales"?sales:profit;
      const pct=Math.round(100*value/goal[k]);
      return <div key={k} className="flex-1 min-w-max">
        <span>{tr(k==="sales"?"Net Sales":"Estimated net profit")} {money(value)} / {money(goal[k])} ({pct}%)</span>
        <progress aria-label={tr(k==="sales"?"Net Sales":"Profit")} className="block h-2 w-full accent-emerald-500" max={100} value={Math.max(0,Math.min(100,pct))}/>
      </div>
    })}
  </div>;
}
