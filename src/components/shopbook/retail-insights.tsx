import { DailyActions } from "./daily-actions";
import { dailyBrief, dashboardMetrics } from "@/lib/daily-brief";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useLanguage } from "@/hooks/use-language";
import { productActivity } from "@/lib/retail-insights";
import { position } from "@/lib/summary";
import { stockValuation } from "@/lib/erp";
import { listLocations } from "@/lib/locations";
import { scopeToShop } from "@/lib/shop-scope";
import { periodFigures } from "@/lib/dashboard";
import type { ErpState } from "@/lib/erp";
import { moneyFormatter } from "@/lib/money-format";
import { GlassPage } from "./glass-page";
import { inSampleShop } from "@/lib/sample-shop";
import { Kpi, KpiRow } from "./kpi";

export function RetailInsights({ firstMetric, chooseMetric, s, business, cur, range, period, figures, close, cashUp, daily, reconcile, preview }: {
  firstMetric?: typeof dashboardMetrics[number]; chooseMetric?: (value:typeof dashboardMetrics[number]) => void;
  s: ErpState; business: ErpState; cur: string; range: {from:number; to:number}; period:string;
  figures: ReturnType<typeof periodFigures> & {salesChange:number|null};
  close: () => void; cashUp: () => void; daily: () => void; reconcile: () => void; preview: () => void;
}) {
  const { tr } = useLanguage();
  const money = moneyFormatter(cur);
  const brief = dailyBrief(s,business);
  const [tab,setTab] = useState("Top sellers");
  const {from,to} = range;
  const branches = tab === "Branch comparison";
  const guide = tab === "Inventory";
  const top = tab === "Top sellers";
  const rows = guide ? [] : branches ? listLocations(business).filter(l => l.active !== false).map(l => {
    const local = scopeToShop(business,l.id);
    const k = periodFigures(local,from,to);
    const balances = position(local);
    const closings = local.cash.filter(c=>c.type==="CASH UP" && c.at>=from && c.at<=to);
    return [l.name, tr(l.type), money(k.sales), money(k.expenses), money(k.profit), money(stockValuation(local).cost),
      money(balances.receivables), money(balances.payables), closings.length ? money(closings.reduce((n,c)=>n+c.amount,0)) : "-"];
  }) : productActivity(s,from,to).filter(r => top ? r.units > 0 : r.p.qty > 0 && r.idle >= 30)
    .sort((a,b) => top ? b.revenue-a.revenue : b.idle-a.idle)
    .map(r => top ? [r.p.name, Number(r.units.toFixed(3)), money(r.revenue), r.p.qty]
      : [r.p.name, r.idle, r.p.qty, money(r.p.buy*r.p.qty), tr(r.idle >= 90 ? "Dead stock" : "Slow-moving stock")]);
  const columns = branches ? ["Location","Type","Sales","Expenses","Estimated net profit","Stock at cost","Receivables","Payables","Cash difference"] :
    top ? ["Product","Net units sold","Sales value","Available"] : ["Product","Inactive days","Available","Value at cost","Status"];
  return <GlassPage label={tr("Retail insights")} onClose={close}>
    <div className="shop-app space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold">{tr("Retail insights")} · {period}</h2>
        {inSampleShop() && <button className="pw-btn is-primary" onClick={() => {
          close();
          preview();
        }}>Test Dashboard</button>}
        <button className="pw-btn" onClick={close}>{tr("Close")}</button>
      </div>
      <DailyActions s={s} business={business} sales={brief.today.sales} profit={brief.today.profit} money={money}/>
      <section className="dash-panel p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>{tr(brief.greeting)} &middot; {tr("Today")}</strong>
          <span className="inline-flex items-center gap-2">{tr("Business Health")}
            <span aria-hidden className="rounded-full size-3" style={{background: !brief.reliable || brief.status==="No sales today" ? "#94a3b8" : brief.status==="Operating at a loss" ? "#ef4444" : brief.status==="Profitable" ? "#10b981" : "#eab308"}}/>
            {tr(brief.status)}
          </span>
          {chooseMetric && <label>{tr("First card")} <select className="inventory-input" value={firstMetric} onChange={event=>{
            const metric=dashboardMetrics.find(m=>m===event.target.value);
            if(metric) chooseMetric(metric);
          }}>{dashboardMetrics.map(m=><option key={m} value={m}>{tr(m)}</option>)}</select></label>}
        </div>
        <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-start">
          <thead><tr>{["","Net Sales","Expenses","Estimated net profit"].map(h=><th className="text-start pe-3" key={h}>{h && tr(h)}</th>)}</tr></thead>
          <tbody>{[brief.today,brief.yesterday].map((day,i)=><tr key={i}>
            <td className="pe-3">{tr(i ? "Yesterday at this time":"Today")}</td>
            <td>{money(day.sales)}</td><td>{money(day.expenses)}</td><td>{money(day.profit)}</td>
          </tr>)}</tbody>
        </table></div>
        {!!brief.warnings.length && <p role="status">{brief.warnings.map(w=>tr(w)).join(" / ")}</p>}
      </section>
      <div className="flex gap-2 overflow-x-auto whitespace-nowrap">
        <Link className="pw-btn is-primary" to="/sales" search={{menu:"Sales",filter:"new-sale"}}>{tr("New Sale")}</Link>
        <Link className="pw-btn" to="/inventory" search={{menu:"products & stock",sub:"Stock In"}}>{tr("Stock In")}</Link>
        <Link className="pw-btn" to="/expenses" search={{menu:"Expenses",filter:"new-expense"}}>{tr("Add Expense")}</Link>
        <Link className="pw-btn" to="/sales" search={{menu:"Payments",sub:"Add Payment"}}>{tr("Receive Payment")}</Link>
        <button className="pw-btn" onClick={daily}>{tr("Daily summary")}</button>
        <button className="pw-btn" onClick={reconcile}>{tr("Reconciliations")}</button>
        <button className="pw-btn" onClick={cashUp}>{tr("Cash Closing")}</button>
      </div>
      <KpiRow>
        <Kpi label={tr("Sales")} value={money(figures.sales)} tone="good"/>
        <Kpi label={tr("vs previous period")} value={figures.salesChange == null ? "-" : figures.salesChange+"%"} />
        <Kpi label={tr("Gross profit")} value={money(figures.profit+figures.expenses)} tone="profit"/>
        <Kpi label={tr("Estimated net profit")} value={money(figures.profit)} tone="profit"/>
      </KpiRow>
      <div className="flex gap-2 overflow-x-auto whitespace-nowrap">
        {["Top sellers","Slow and dead stock","Branch comparison","Inventory"].map(name =>
          <button className={"pw-btn "+(tab===name?"is-primary":"")} key={name} aria-pressed={tab===name} onClick={()=>setTab(name)}>{tr(name)}</button>)}
      </div>
      {guide ? <div className="space-y-3 overflow-auto max-h-[44vh]">
        {[
          { menu: "overview", label: "Overview", items: ["Summary", "Pending Approvals", "Expiring Soon", "Alerts"] },
          { menu: "reports", label: "Reports", items: ["Profitability", "Stock Aging", "Slow-moving stock", "Dead stock", "Stock Valuation", "Reorder Report", "Reservations", "Stock Movement"] },
          { menu: "products & stock", label: "Products & Stock", items: ["All Products", "Stock History", "Stock Count", "Stock by Location", "Stock Conversion", "Warehouse Stock"] },
          { menu: "returns & transfers", label: "Returns & Transfers", items: ["All", "Transfers", "Sent", "Received"] },
          { menu: "configuration", label: "Configuration", items: ["Business Features", "Pricing Setup", "Barcode & Labels", "Inventory Preferences"] },
        ].map(group => <section key={group.menu}>
          <h3 className="font-bold mb-1">{tr(group.label)}</h3>
          <div className="flex flex-wrap gap-2">{group.items.map(sub =>
            <Link key={sub} className="pw-btn" to="/inventory" search={{menu:group.menu,sub}}>{tr(sub)}</Link>)}</div>
        </section>)}
      </div> : <>
      {branches && <p>{tr("Stock and outstanding balances are current. Sales, expenses and cash differences use the selected dates.")}</p>}
      <div className="overflow-auto max-h-[44vh]">
        <table className="w-full text-left whitespace-nowrap [&_td]:p-2 [&_th]:p-2">
          <thead><tr>{columns.map(c=><th key={c}>{tr(c)}</th>)}</tr></thead>
          <tbody>{rows.map((r,i)=><tr key={i} className="border-t">{r.map((cell,j)=><td key={j}>{cell}</td>)}</tr>)}</tbody>
        </table>
        {!rows.length && <p className="dash-empty">{tr("No matching records")}</p>}
      </div>
      <Link className="pw-btn" to="/inventory" search={{menu:"reports",sub:top?"Profitability":branches?"Stock Valuation":"Stock Aging"}}>{tr("Inventory")} · {tr(top?"Profitability":branches?"Stock Valuation":"Stock Aging")}</Link>
      </>}
    </div>
  </GlassPage>;
}
