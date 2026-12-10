// Each person gets their own colour for their avatar and name, like names in
// a WhatsApp group. The same person always gets the same colour. All colours
// are dark enough to read on white and to carry white initials.
const PALETTE = [
  "#2563eb", // blue
  "#059669", // emerald
  "#d97706", // amber
  "#db2777", // pink
  "#7c3aed", // violet
  "#0891b2", // cyan
  "#dc2626", // red
  "#4f46e5", // indigo
  "#0d9488", // teal
  "#c2410c", // orange
  "#9333ea", // purple
  "#16a34a", // green
] as const;

export function personColour(seed: string | null | undefined): string {
  if (!seed) return "#6b7280";
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return PALETTE[Math.abs(hash) % PALETTE.length];
}
