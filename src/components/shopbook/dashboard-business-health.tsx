import { Activity } from "lucide-react";
import { businessHealthRating } from "@/lib/dashboard-health";

/** Rated against the same period and figures as the Profit card, only when verified complete. */
export function DashboardBusinessHealth({ sample, tr, profit, sales, reliable, target = 50 }: { sample: boolean; tr: (text: string) => string; profit: number | null; sales: number | null; reliable: boolean; target?: number }) {
  const status = businessHealthRating(profit, sales, reliable, target);
  const message = status === "Operating at a loss" ? "Expenses exceed income for this period."
    : status === "Unavailable" ? "Profit figures are not complete yet."
    : status === "Break-even" ? "Sales cover costs for this period."
    : status === "Profitable" ? "Profit margin is below the target."
    : status === "Good" ? "Profit margin meets the target."
    : "Profit margin exceeds the target.";
  return (
    <section className="dash-business-health" aria-label={tr("Business Health")}>
      <Activity className="dash-business-health-pulse" aria-hidden="true" />
      <div className="dash-business-health-content">
        <div className="dash-business-health-heading">
          <strong>{tr("Business Health")}</strong>
          <span className={`dash-business-health-badge ${status === "Operating at a loss" ? "is-loss" : ["Good", "Strong", "Profitable"].includes(status) ? "is-good" : ""}`}>
            {tr(status)}{sample && <small> · {tr("Demo")}</small>}
          </span>
        </div>
        <p>{tr(message)}</p>
      </div>
    </section>
  );
}
