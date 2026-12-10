// Finds web links in a chat message, for the "Links" tab in Group info.
// Only http(s) links count, so text like "javascript:" can never become one.
const LINK_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;

export function extractLinks(text: string): { url: string; host: string }[] {
  const found: { url: string; host: string }[] = [];
  const seen = new Set<string>();
  for (const match of text.match(LINK_PATTERN) ?? []) {
    const trimmed = match.replace(/[.,!?;:)\]]+$/, "");
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      continue;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
    if (!parsed.hostname.includes(".")) continue;
    const url = parsed.toString();
    if (seen.has(url)) continue;
    seen.add(url);
    found.push({ url, host: parsed.hostname.replace(/^www\./, "") });
  }
  return found;
}

// Splits text into plain parts and link parts, so links in a message can be
// shown as clickable. Each link part carries the safe https URL to open.
export function splitByLinks(
  text: string,
): { text: string; url: string | null }[] {
  const parts: { text: string; url: string | null }[] = [];
  let last = 0;
  for (const match of text.matchAll(LINK_PATTERN)) {
    const raw = match[0].replace(/[.,!?;:)\]]+$/, "");
    const start = match.index ?? 0;
    const link = extractLinks(raw)[0];
    if (!link) continue;
    if (start > last) parts.push({ text: text.slice(last, start), url: null });
    parts.push({ text: raw, url: link.url });
    last = start + raw.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), url: null });
  return parts;
}
