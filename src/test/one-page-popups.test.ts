import { expect, it } from "vitest";
import { fitOnePage } from "@/lib/one-page";

it("keeps the form scale when an independent scrollable picker opens", () => {
  const page = document.createElement("main");
  page.className = "auth-split-page";
  const header = document.createElement("header");
  const list = document.createElement("div");
  list.style.overflowY = "auto";
  list.dataset["ownScroll"] = "";
  Object.defineProperties(list, {clientHeight:{value:180},scrollHeight:{value:4500}});
  header.append(list);
  page.append(header);
  document.body.append(page);
  try {
    fitOnePage(true);
    expect(page.dataset["fit"]).toBe("1.000");
    delete list.dataset["ownScroll"];
    list.className = "glass-scrim";
    fitOnePage(true);
    expect(page.dataset["fit"]).toBe("1.000");
    list.className = "";
    fitOnePage(true);
    expect(Number(page.dataset["fit"])).toBeLessThan(1);
  } finally { page.remove(); }
});
