// Client start (TanStack Start picks up src/client.tsx in place of its default, which this copies). A narrow desktop window —
// Lovable's mobile preview, a phone simulator, a small browser window — draws the app in a 1280px frame instead of starting it
// here (src/lib/canvas-frame.ts), so it shows the same laptop layout a phone does.
import { StrictMode, startTransition } from "react";
import { hydrateRoot } from "react-dom/client";
import { StartClient } from "@tanstack/react-start/client";
import { canvasWanted, mountCanvas, revealPage } from "@/lib/canvas-frame";

if (canvasWanted()) mountCanvas();
else {
  revealPage();
  startTransition(() => {
    hydrateRoot(
      document,
      <StrictMode>
        <StartClient />
      </StrictMode>,
    );
  });
}
