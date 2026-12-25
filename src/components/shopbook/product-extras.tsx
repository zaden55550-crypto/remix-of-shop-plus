// Product form extras (owner, 2026-12-26): Add and Edit Product always show only the essentials (name, category, brand, SKU,
// barcode; unit, pieces, buying and selling price). Everything else (shop price, wholesale, stock levels, prices per shop,
// description, photo, attributes) is behind a "+" button and opens only when switched on; what is switched on is remembered on
// this device. A switched-off field keeps its saved value; its button shows that it has one.
// Sections that belong to a kind of product show by themselves: Serial / IMEI & warranty for electronics and phones, and
// Prescription needed for medicines, so Inventory › Prescriptions and the till know which products need one.
import { useEffect, useState } from "react";
import { Check, Plus } from "lucide-react";
import type * as erp from "@/lib/erp";
import { cn } from "@/lib/utils";

export type ExtraKey = "shopPrice" | "wholesale" | "minStock" | "reorder" | "shopPrices" | "description" | "photo" | "attributes" | "trade";
const KEY = "shopbook.productExtras";

function readOn(): ExtraKey[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}

/** The extras switched on, remembered on this device (read after mount, so server rendering matches). */
export function useExtras(): [Set<ExtraKey>, (k: ExtraKey) => void] {
  const [on, setOn] = useState<ExtraKey[]>([]);
  useEffect(() => { setOn(readOn()); }, []);
  const toggle = (k: ExtraKey) => setOn((prev) => {
    const next = prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k];
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage full: still works for this form */ }
    return next;
  });
  return [new Set(on), toggle];
}

export type ExtraChip = { key: ExtraKey; label: string; filled?: boolean };

export function ExtraChips({ chips, on, toggle, tr, children }: { chips: ExtraChip[]; on: Set<ExtraKey>; toggle: (k: ExtraKey) => void; tr: (t: string) => string; children?: React.ReactNode }) {
  if (!chips.length && !children) return null;
  return (
    <div className="pw-extras" role="group" aria-label={tr("More details")}>
      <span className="pw-extras-label">{tr("More details")}</span>
      {chips.map((c) => {
        const open = on.has(c.key);
        return (
          <button key={c.key} type="button" className={cn("pw-extra-chip", open && "is-on", c.filled && "is-filled")} aria-pressed={open} onClick={() => toggle(c.key)}
            title={c.filled && !open ? tr("Has a saved value") : undefined}>
            {open ? <Check aria-hidden /> : <Plus aria-hidden />}<span>{tr(c.label)}</span>
          </button>
        );
      })}
      {children}
    </div>
  );
}

const ELECTRONIC = /phone|mobile|electronic|laptop|computer|\bpc\b|tablet|ipad|\btvs?\b|television|camera|charger|gadget|accessor|audio|speaker|headphone|earphone|earbud|smart ?watch|console|router|modem|printer|power ?bank|appliance/i;
const MEDICINE = /pharm|medic|drug|chemist|clinic|antibiotic|syrup|capsule|ointment|injection|vaccine|vet(erinary)?\b/i;

/** Which kind-specific sections a product gets: from its category's name, the business types and the switched-on features. */
export function productKind(s: Pick<erp.ErpState, "categories">, categoryId: string | undefined, types: readonly string[], features: { serials: boolean; prescriptions: boolean }) {
  const cat = categoryId ? s.categories.find((c) => c.id === categoryId)?.name ?? "" : "";
  const typeText = types.join(" ");
  return {
    electronic: features.serials || ELECTRONIC.test(cat) || /mobile phones|electronic/i.test(typeText),
    medicine: features.prescriptions || MEDICINE.test(cat) || /pharmacy|chemist/i.test(typeText),
  };
}

export type RxChoice = "" | "prescription" | "controlled";

export function RxSelect({ value, onChange, tr, Field }: { value: RxChoice; onChange: (v: RxChoice) => void; tr: (t: string) => string; Field: (props: { label: string; children: React.ReactNode }) => React.ReactNode }) {
  return (
    <Field label={tr("Prescription needed")}>
      <select className="inventory-input" value={value} onChange={(e) => onChange(e.target.value as RxChoice)}>
        <option value="">{tr("Not needed")}</option>
        <option value="prescription">{tr("Prescription only")}</option>
        <option value="controlled">{tr("Controlled drug (register)")}</option>
      </select>
    </Field>
  );
}
