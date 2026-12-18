import { useEffect, useState } from "react";

/** Whether text holds a formula as Anki writes them: `\( … \)` or `\[ … \]`. */
export function hasMath(text: string | null | undefined): boolean {
  return !!text && /\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]/.test(text);
}

/** Card text with its formulas rendered. Text without one renders as it is, and KaTeX is never loaded for it. */
export function MathText({ text }: { text: string }) {
  const [rendered, setRendered] = useState<{ text: string; html: string } | null>(null);
  useEffect(() => {
    if (!hasMath(text)) return;
    let live = true;
    void import("./mathRender").then(({ renderMath }) => live && setRendered({ text, html: renderMath(text) }));
    return () => {
      live = false;
    };
  }, [text]);
  // The source shows until KaTeX is loaded, and for the moment a new text waits for it.
  if (rendered?.text !== text) return <>{text}</>;
  return <span dangerouslySetInnerHTML={{ __html: rendered.html }} />;
}
