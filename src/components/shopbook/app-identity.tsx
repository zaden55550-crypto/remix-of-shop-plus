import type { CSSProperties } from "react";
import type { APPS } from "@/lib/shopbook";
import { TILE_TONE } from "@/lib/app-colours";

export function identityStyle(id: string): CSSProperties {
  return { "--app-accent": TILE_TONE[id] ?? "#3b82f6" } as CSSProperties;
}

export function AppIdentity({ app, dark, label }: {
  app: (typeof APPS)[number]; dark: boolean; label: string;
}) {
  return <span className="app-identity" data-app={app.id} title={label}>
    <img src={dark ? app.iconDark : app.icon} alt="" />
    <span data-fit-text="true">{label}</span>
  </span>;
}
