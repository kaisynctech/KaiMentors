/**
 * An academy's look: colours, light or dark, fonts and corners. The app's CSS
 * reads these as --t-* variables with today's colours as the fallback, so an
 * academy with no theme looks exactly as before.
 */

export const THEME_FONTS = [
  "Inter",
  "Archivo",
  "Manrope",
  "Poppins",
  "Montserrat",
  "DM Sans",
  "Space Grotesk",
  "Outfit",
  "Lato",
  "Playfair Display",
] as const;

export type ThemeFont = (typeof THEME_FONTS)[number];
export type ThemeMode = "light" | "dark";
export type ThemeCorners = "square" | "soft" | "round";

export interface AcademyTheme {
  mode: ThemeMode;
  background: string;
  surface: string;
  text: string;
  muted: string;
  border: string;
  primary: string;
  accent: string;
  headingFont: ThemeFont;
  bodyFont: ThemeFont;
  headingUppercase: boolean;
  corners: ThemeCorners;
}

export const LIGHT_THEME: AcademyTheme = {
  mode: "light",
  background: "#f6f7f8",
  surface: "#ffffff",
  text: "#111315",
  muted: "#687078",
  border: "#dce1e4",
  primary: "#111315",
  accent: "#2563eb",
  headingFont: "Inter",
  bodyFont: "Inter",
  headingUppercase: false,
  corners: "soft",
};

export const DARK_THEME: AcademyTheme = {
  mode: "dark",
  background: "#08090a",
  surface: "#121417",
  text: "#f2f4f5",
  muted: "#9aa3ab",
  border: "#262a2f",
  primary: "#1fd286",
  accent: "#ffc94a",
  headingFont: "Archivo",
  bodyFont: "Manrope",
  headingUppercase: true,
  corners: "round",
};

const HEX = /^#[0-9a-f]{6}$/;
const COLOUR_KEYS = ["background", "surface", "text", "muted", "border", "primary", "accent"] as const;

export function isHexColour(value: unknown): value is string {
  return typeof value === "string" && HEX.test(value.toLowerCase());
}

/** Reads a stored theme; anything missing or invalid falls back to the mode's preset. */
export function normaliseTheme(raw: unknown): AcademyTheme | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const mode: ThemeMode = row.mode === "dark" ? "dark" : "light";
  const base = mode === "dark" ? DARK_THEME : LIGHT_THEME;
  const theme: AcademyTheme = { ...base, mode };
  for (const key of COLOUR_KEYS) {
    if (isHexColour(row[key])) theme[key] = (row[key] as string).toLowerCase();
  }
  if (THEME_FONTS.includes(row.headingFont as ThemeFont)) theme.headingFont = row.headingFont as ThemeFont;
  if (THEME_FONTS.includes(row.bodyFont as ThemeFont)) theme.bodyFont = row.bodyFont as ThemeFont;
  if (typeof row.headingUppercase === "boolean") theme.headingUppercase = row.headingUppercase;
  if (row.corners === "square" || row.corners === "soft" || row.corners === "round") theme.corners = row.corners;
  return theme;
}

function channels(hex: string): [number, number, number] {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Black or white, whichever reads better on this colour. */
export function readableOn(hex: string): "#08090a" | "#ffffff" {
  return contrastRatio(hex, "#08090a") >= contrastRatio(hex, "#ffffff") ? "#08090a" : "#ffffff";
}

/** Mixes two colours: amount 0 is a, 1 is b. */
export function mix(a: string, b: string, amount: number): string {
  const ca = channels(a);
  const cb = channels(b);
  return `#${ca
    .map((c, i) => Math.round(c + (cb[i] - c) * amount).toString(16).padStart(2, "0"))
    .join("")}`;
}

const RADII: Record<ThemeCorners, [number, number, number]> = {
  square: [4, 6, 8],
  soft: [10, 16, 24],
  round: [14, 22, 30],
};

function fontStack(font: ThemeFont): string {
  return `"${font}", system-ui, -apple-system, "Segoe UI", Arial, sans-serif`;
}

/** The CSS that applies a theme to the whole page. Only built from validated values. */
export function themeCss(theme: AcademyTheme): string {
  const surfaceMuted = mix(theme.surface, theme.text, theme.mode === "dark" ? 0.06 : 0.035);
  const onPrimary = readableOn(theme.primary);
  const [sm, md, lg] = RADII[theme.corners];
  const vars: Record<string, string> = {
    "--t-bg": theme.background,
    "--t-surface": theme.surface,
    "--t-surface-muted": surfaceMuted,
    "--t-text": theme.text,
    "--t-muted": theme.muted,
    "--t-border": theme.border,
    "--t-primary": theme.primary,
    "--t-on-primary": onPrimary,
    "--t-accent": theme.accent,
    "--background": theme.background,
    "--surface": theme.surface,
    "--surface-muted": surfaceMuted,
    "--surface-hover": surfaceMuted,
    "--foreground": theme.text,
    "--text-primary": theme.text,
    "--muted": theme.muted,
    "--text-muted": theme.muted,
    "--border": theme.border,
    "--primary": theme.primary,
    "--accent": theme.accent,
    "--brand": theme.primary,
    "--brand-hover": mix(theme.primary, onPrimary, 0.12),
    "--brand-soft": mix(theme.surface, theme.primary, 0.14),
    "--brand-text": onPrimary,
    "--radius-sm": `${sm}px`,
    "--radius-md": `${md}px`,
    "--radius-lg": `${lg}px`,
    "--t-font-heading": fontStack(theme.headingFont),
    "--t-font-body": fontStack(theme.bodyFont),
  };
  const declarations = Object.entries(vars)
    .map(([key, value]) => `${key}:${value};`)
    .join("");
  return [
    `:root{${declarations}color-scheme:${theme.mode};}`,
    `body{background:var(--t-bg);color:var(--t-text);font-family:var(--t-font-body);}`,
    `h1,h2,h3{font-family:var(--t-font-heading);${theme.headingUppercase ? "text-transform:uppercase;letter-spacing:-0.01em;" : ""}}`,
    `input,select,textarea{background-color:var(--t-surface);color:var(--t-text);border-color:var(--t-border);}`,
  ].join("\n");
}

/** Google Fonts stylesheet for the theme's fonts, or null when it only uses Inter (already loaded). */
export function themeFontsHref(theme: AcademyTheme): string | null {
  const fonts = Array.from(new Set([theme.headingFont, theme.bodyFont])).filter((font) => font !== "Inter");
  if (!fonts.length) return null;
  const families = fonts
    .map((font) => `family=${font.replace(/ /g, "+")}:wght@400;500;600;700;800`)
    .join("&");
  return `https://fonts.googleapis.com/css2?${families}&display=swap`;
}
