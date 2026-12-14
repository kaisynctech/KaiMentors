/**
 * Resource files live in the academy-media bucket under
 * `<traderId>/resources/...`. Pages sign these paths with the admin client,
 * which skips storage policies, so a path must always be checked against
 * the academy that owns the row before it is saved or signed.
 */
export function isAcademyResourcePath(traderId: string, path: unknown): path is string {
  if (typeof path !== "string" || !traderId) return false;
  if (path.includes("..") || path.includes("//")) return false;
  return path.startsWith(`${traderId}/resources/`);
}
