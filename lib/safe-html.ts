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

// Article text is the lesson formatting plus links. A link keeps only its
// address, and only an ordinary web or email address; it always opens in a
// new tab without giving the other site access to this page.
const ARTICLE_TAGS = new Set([...ALLOWED_TAGS, "a"]);
const HREF = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;

function safeArticleHref(raw: string): string | null {
  const value = raw.replace(/&amp;/g, "&").trim();
  if (/^mailto:[^\s<>"']+@[^\s<>"']+$/i.test(value)) return value;
  return safeExternalUrl(value);
}

export function sanitizeArticleHtml(input: unknown): string {
  if (typeof input !== "string" || !input) return "";
  const html = input.replace(DROP_WITH_CONTENT, "");
  let output = "";
  let last = 0;
  let openLinks = 0;
  for (const match of html.matchAll(TAG)) {
    const index = match.index ?? 0;
    output += escapeText(html.slice(last, index));
    last = index + match[0].length;
    const closing = match[1] === "/";
    const tag = match[2].toLowerCase();
    if (!ARTICLE_TAGS.has(tag)) continue;
    if (tag === "a") {
      if (closing) {
        if (openLinks > 0) {
          output += "</a>";
          openLinks -= 1;
        }
        continue;
      }
      const hrefMatch = match[0].match(HREF);
      const href = hrefMatch ? safeArticleHref(hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? "") : null;
      if (!href) continue;
      output += `<a href="${escapeText(href).replace(/&(?!amp;|lt;|gt;|quot;)/g, "&amp;")}" target="_blank" rel="noopener noreferrer nofollow">`;
      openLinks += 1;
      continue;
    }
    if (VOID_TAGS.has(tag)) {
      if (!closing) output += `<${tag}>`;
      continue;
    }
    output += closing ? `</${tag}>` : `<${tag}>`;
  }
  output += escapeText(html.slice(last));
  while (openLinks > 0) {
    output += "</a>";
    openLinks -= 1;
  }
  return output;
}

/** The words of a piece of article HTML, for summaries and reading time. */
export function htmlToPlainText(input: unknown): string {
  if (typeof input !== "string" || !input) return "";
  return input
    .replace(DROP_WITH_CONTENT, "")
    .replace(/<(br|\/p|\/h[1-6]|\/li|\/blockquote)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
