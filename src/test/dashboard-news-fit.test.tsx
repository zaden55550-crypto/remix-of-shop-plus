import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useFitFont } from "@/lib/fit-font";

function Example() {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useFitFont(ref, { scroller: ".dash-main", min: 9 });
  return <div ref={ref} className="dashboard-screen">
    <main className="dash-main"><div className="dash-laptop-news" data-news-open={open ? "true" : undefined}>
      <button onClick={() => setOpen(!open)}>Toggle</button>{open && <section>Panel</section>}
    </div></main>
  </div>;
}

const originalMatchMedia = window.matchMedia;
afterEach(() => { window.matchMedia = originalMatchMedia; });

describe("laptop expanded news fit", () => {
  it("keeps the news inside the card without forcing page scrolling", async () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    const { container } = render(<Example />);
    const root = container.querySelector<HTMLElement>(".dashboard-screen")!;
    const main = container.querySelector<HTMLElement>(".dash-main")!;
    await waitFor(() => expect(root.hasAttribute("data-fitted")).toBe(true));
    fireEvent.click(screen.getByText("Toggle"));
    expect(screen.getByText("Panel")).toBeTruthy();
    await waitFor(() => expect(root.hasAttribute("data-scroll")).toBe(false));
    expect(main.scrollTop).toBe(0);
    fireEvent.click(screen.getByText("Toggle"));
    await waitFor(() => expect(screen.queryByText("Panel")).toBeNull());
    expect(root.hasAttribute("data-scroll")).toBe(false);
  });
});
