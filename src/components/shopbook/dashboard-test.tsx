import { createPortal } from "react-dom";
import { useEffect, useRef } from "react";
import { useLanguage } from "@/hooks/use-language";

const steps = [
  ["Reconciliations","Enter the amount you counted and save. Check History, then close the window.","Check my balance"],
  ["Daily summary","Look for your saved check under Reconciliations. Close the report to continue.","See my report"],
  ["Approvals","Review pending requests. Sales warnings appear in Alerts. Close the list to continue.","Review requests"],
  ["Retail insights","Use the chart beside the bell. Compare branches and top sellers, then close the window.","Compare shops"],
] as const;

// Every action opens the same working Dashboard panel used outside this guide.
export function DashboardTest({step,setStep,launch}:{step:number;setStep:(n:number)=>void;launch:()=>void}){
  const {tr}=useLanguage();
  const dialog=useRef<HTMLDialogElement>(null);
  const current=steps[step];
  useEffect(()=>{
    const node=dialog.current;
    node?.showModal();
    return ()=>node?.close();
  },[]);
  return createPortal(<dialog className="rt-cover dashboard-test" data-step={step} ref={dialog} onCancel={()=>setStep(-1)} aria-labelledby="test-heading">
    <div className="rt-card" key={step}>
      <div className="rt-top">
        <strong>{tr("Dashboard")} · {Math.min(step+1,steps.length)} / {steps.length}</strong>
        <button onClick={()=>setStep(-1)}>{tr("Exit")}</button>
      </div>
      <h2 id="test-heading">{tr(current?.[0]??"Dashboard review")}</h2>
      <p>{tr(current?.[1]??"You can repeat the steps or continue using the sample shop.")}</p>
      <small>{tr("Sample shop only. Saved entries stay in this sample.")}</small>
      <div className="rt-actions">
        {step>0&&<button onClick={()=>setStep(step-1)}>{tr("Back")}</button>}
        <button className="rt-main" onClick={current?launch:()=>setStep(-1)}>{tr(current?.[2]??"Finish")}</button>
        {current&&<button onClick={()=>setStep(step+1)}>{tr("Skip")}</button>}
      </div>
    </div>
  </dialog>,document.body);
}
