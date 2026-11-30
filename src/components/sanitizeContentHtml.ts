import DOMPurify from "dompurify";

/**
 * Node content can arrive from DSL imports, MCP writes, or pasted HTML, and is
 * rendered via innerHTML — sanitize every value at this funnel. The URI regexp
 * extends DOMPurify's default with obsidian:// (source-note links) and asset:
 * (palace background images).
 */
const CONTENT_URI_REGEXP =
  /^(?:(?:https?|mailto|tel|callto|sms|cid|xmpp|obsidian|asset):|data:image\/|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i;

export function sanitizeContentHtml(value: string) {
  return DOMPurify.sanitize(value, { ALLOWED_URI_REGEXP: CONTENT_URI_REGEXP });
}
