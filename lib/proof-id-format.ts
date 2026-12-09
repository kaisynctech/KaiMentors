// Pure helpers for reading IDs from verification pictures (no server deps).

export type ProofImageMediaType = "image/jpeg" | "image/png" | "image/webp";

const MEDIA_TYPES: Record<string, ProofImageMediaType> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export function proofMediaTypeFromPath(path: string): ProofImageMediaType | null {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return MEDIA_TYPES[ext] ?? null;
}

/** Broker IDs are digits; XM client IDs are 5-12 digits. */
export function normalizeDetectedAccountId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const digits = value.replace(/[\s-]/g, "");
  return /^\d{5,12}$/.test(digits) ? digits : null;
}
