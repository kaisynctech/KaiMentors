// Community gallery helpers shared by the server and the browser.

// Turns a YouTube or Vimeo link into a safe embed URL. Anything else
// (including javascript: or data: links) returns null and is refused.
export function videoEmbedUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.replace(/^www\.|^m\./, "").toLowerCase();
  const youtubeId = /^[A-Za-z0-9_-]{6,20}$/;

  if (host === "youtu.be") {
    const id = url.pathname.split("/")[1] ?? "";
    return youtubeId.test(id) ? `https://www.youtube.com/embed/${id}` : null;
  }
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    let id = url.searchParams.get("v") ?? "";
    const parts = url.pathname.split("/").filter(Boolean);
    if (!id && ["embed", "shorts", "live", "v"].includes(parts[0] ?? "")) {
      id = parts[1] ?? "";
    }
    return youtubeId.test(id) ? `https://www.youtube.com/embed/${id}` : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id = url.pathname.split("/").filter(Boolean).find((part) => /^\d{5,12}$/.test(part));
    return id ? `https://player.vimeo.com/video/${id}` : null;
  }
  return null;
}

// A storage path is only accepted (and only ever signed) when it lives in
// this academy's own folder for that kind of upload.
export function isAcademyMediaPath(
  path: string | null | undefined,
  traderId: string,
  category?: "gallery" | "trades",
): path is string {
  if (!path || path.includes("..") || path.includes("//")) return false;
  const prefix = category ? `${traderId}/${category}/` : `${traderId}/`;
  return path.startsWith(prefix) && path.length > prefix.length;
}
