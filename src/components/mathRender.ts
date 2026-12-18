import katex from "katex";
import "katex/dist/katex.min.css";

/** Loaded only for a card that holds math: KaTeX and its fonts are kept out of startup. */

const MATH = /\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Plain text as HTML, with each formula Anki marks (`\( … \)` inline, `\[ … \]` as a block)
 * rendered. A formula KaTeX cannot read shows as its source, in red.
 */
export function renderMath(text: string): string {
  let html = "";
  let at = 0;
  for (const match of text.matchAll(MATH)) {
    html += escapeHtml(text.slice(at, match.index));
    const block = match[2] !== undefined;
    html += katex.renderToString((match[1] ?? match[2])!, { displayMode: block, throwOnError: false, output: "html" });
    at = match.index + match[0].length;
  }
  return html + escapeHtml(text.slice(at));
}
