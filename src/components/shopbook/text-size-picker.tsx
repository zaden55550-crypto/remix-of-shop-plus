import { useRef, useState } from "react";
import { setTextSize, TEXT_SIZES, type TextSize } from "@/lib/prefs";

export function TextSizePicker({ value, tr }: { value: TextSize; tr: (x: string) => string }) {
  const dragging = useRef(false);
  const [preview, setPreview] = useState<number | null>(null);
  const step = preview ?? TEXT_SIZES.indexOf(value);
  const last = TEXT_SIZES.length - 1;
  // Keep the track still under a finger. Apply the page zoom on release.
  function finish(input: HTMLInputElement) {
    if (!dragging.current) return;
    dragging.current = false;
    setPreview(null);
    setTextSize(TEXT_SIZES[input.valueAsNumber]!);
  }
  return <div className="shop-size-scale" dir="ltr">
    <div aria-hidden="true"><span>A</span><span>A</span></div>
    <div className="size-ticks" aria-hidden="true">
      {TEXT_SIZES.map(size => <i key={size} />)}
    </div>
    <input type="range" aria-label={tr("Text Size")} min={0} max={last} step={1} value={step}
      aria-valuetext={`${step + 1}/${last + 1}` + (TEXT_SIZES[step] === "large" ? " (" + tr("Recommended") + ")" : "")}
      style={{backgroundSize: `calc(100% - 24px) 5px`, backgroundImage: `linear-gradient(to right, #10b981 ${step * 100 / last}%, var(--size-track) 0%)`}}
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return;
        dragging.current = true;
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }}
      onChange={e => {
        const index = e.currentTarget.valueAsNumber;
        if (dragging.current) setPreview(index);
        else setTextSize(TEXT_SIZES[index]!);
      }}
      onPointerUp={e => finish(e.currentTarget)}
      onLostPointerCapture={e => finish(e.currentTarget)}
      onPointerCancel={() => { dragging.current = false; setPreview(null); }}
      onBlur={e => finish(e.currentTarget)}
    />
  </div>;
}
