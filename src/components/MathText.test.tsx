import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderMath } from "./mathRender";
import { hasMath, MathText } from "./MathText";

describe("renderMath", () => {
  it("renders inline and block formulas, and escapes the text around them", () => {
    const html = renderMath("Area <b> & \\(\\pi r^2\\) then \\[e^{i\\pi}=-1\\]");
    expect(html.startsWith("Area &lt;b&gt; &amp; ")).toBe(true);
    const page = document.createElement("div");
    page.innerHTML = html;
    expect(page.querySelectorAll(".katex")).toHaveLength(2);
    expect(page.querySelectorAll(".katex-display")).toHaveLength(1);
    expect(page.textContent).toContain(" then ");
  });

  it("shows a formula it cannot read as its source, without throwing", () => {
    expect(renderMath("\\(\\frac{1}\\)")).toContain("\\frac{1}");
  });
});

describe("MathText", () => {
  it("knows math only by Anki's marks", () => {
    expect(hasMath("costs $5 and $6")).toBe(false);
    expect(hasMath("a \\(x\\) b")).toBe(true);
    expect(hasMath("\\[\n x \n\\]")).toBe(true);
  });

  it("renders the formulas of a card, and plain text as it is", async () => {
    const { container } = render(
      <p>
        <MathText text="Solve \(x^2=4\)" /> · <MathText text="No math here" />
      </p>,
    );
    screen.getByText(/No math here/);
    await screen.findByText((_, element) => element?.classList.contains("katex") ?? false);
    expect(container.textContent).toContain("Solve ");
  });
});
