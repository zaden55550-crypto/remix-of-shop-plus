import { useState } from "react";
import { ChevronDown } from "lucide-react";

/** A sibling of the Profit link: opening the explanation never follows the link. */
export function DashboardMarginControl({ margin, label }: { margin: number; label: string }) {
  const [open, setOpen] = useState(false);
  const text = `${label}: ${margin}%`;
  return (
    <div className="dash-margin-control" onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}>
      <button type="button" className="dash-margin-toggle" aria-label={text} aria-expanded={open} aria-controls="dash-margin-details" onClick={() => setOpen((wasOpen) => !wasOpen)}>
        <ChevronDown aria-hidden="true" />
      </button>
      <div id="dash-margin-details" className="dash-margin-details" role="region" aria-label={label} hidden={!open}>{text}</div>
    </div>
  );
}
