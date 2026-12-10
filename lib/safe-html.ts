// Lesson text is written in the rich text editor (bold, italic, underline,
// headings, lists...) and shown to students as HTML. Every academy is served
// from the same app, so a script hidden in one academy's lesson could act on
// a student's session in another academy. Keep only the plain formatting tags
// the editor produces, with no attributes at all, and escape everything else.

const ALLOWED_TAGS = new Set([
  "p", "br", "strong", "b", "em", "i", "u", "s", "strike", "code", "pre",
  "blockquote", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "hr",
]);
const VOID_TAGS = new Set(["br", "hr"]);
const DROP_WITH_CONTENT = /<(script|style|iframe|object|embed|template|noscript|textarea|title|xmp|svg|math)\b[\s\S]*?(<\/\1\s*>|$)/gi;
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^<>]*>/g;

function escapeText(text: string) {
  return text.replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function sanitizeLessonHtml(input: unknown): string {
  if (typeof input !== "string" || !input) return "";
  const html = input.replace(DROP_WITH_CONTENT, "");
  let output = "";
  let last = 0;
  for (const match of html.matchAll(TAG)) {
    const index = match.index ?? 0;
    output += escapeText(html.slice(last, index));
    last = index + match[0].length;
    const closing = match[1] === "/";
    const tag = match[2].toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) continue;
    if (VOID_TAGS.has(tag)) {
      if (!closing) output += `<${tag}>`;
      continue;
    }
    output += closing ? `</${tag}>` : `<${tag}>`;
  }
  output += escapeText(html.slice(last));
  return output;
}

// Only ordinary web links: never javascript:, data: or other schemes.
export function safeExternalUrl(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.toString();
  } catch {
    return null;
  }
}
