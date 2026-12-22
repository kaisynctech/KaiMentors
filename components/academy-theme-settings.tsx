"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  DARK_THEME,
  LIGHT_THEME,
  THEME_FONTS,
  contrastRatio,
  readableOn,
  type AcademyTheme,
  type ThemeCorners,
  type ThemeFont,
} from "@/lib/academy-theme";

const COLOURS: Array<{ key: keyof AcademyTheme; label: string; hint: string }> = [
  { key: "background", label: "Page background", hint: "Behind everything" },
  { key: "surface", label: "Cards", hint: "Panels, cards and inputs" },
  { key: "text", label: "Text", hint: "Headings and body text" },
  { key: "muted", label: "Quiet text", hint: "Labels and notes" },
  { key: "border", label: "Lines", hint: "Borders and dividers" },
  { key: "primary", label: "Main colour", hint: "Buttons, active tabs, links" },
  { key: "accent", label: "Highlight", hint: "Badges and small highlights" },
];

const box: React.CSSProperties = {
  display: "grid",
  gap: "0.9rem",
  padding: "1rem",
  borderRadius: "var(--radius-md, 16px)",
  border: "1px solid var(--border)",
  background: "var(--surface)",
  marginBottom: "1.25rem",
};

const pill: React.CSSProperties = {
  padding: "0.55rem 1rem",
  borderRadius: "999px",
  border: "1px solid var(--border)",
  background: "var(--surface)",
  color: "var(--foreground)",
  fontWeight: 700,
  cursor: "pointer",
};

interface Props {
  initialTheme: AcademyTheme | null;
  canManage: boolean;
}

export function AcademyThemeSettings({ initialTheme, canManage }: Props) {
  const router = useRouter();
  const [theme, setTheme] = useState<AcademyTheme>(initialTheme ?? LIGHT_THEME);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const onPrimary = readableOn(theme.primary);
  const textContrast = contrastRatio(theme.text, theme.surface);

  function update<K extends keyof AcademyTheme>(key: K, value: AcademyTheme[K]) {
    setTheme((current) => ({ ...current, [key]: value }));
    setStatus("");
  }

  async function send(payload: object, done: string) {
    setBusy(true);
    setStatus("Saving…");
    const response = await fetch("/api/academy/theme", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      const body = (await response?.json().catch(() => null)) as { error?: string } | null;
      setStatus(body?.error ?? "Could not save. Please try again.");
      return;
    }
    setStatus(done);
    router.refresh();
  }

  const radius = theme.corners === "square" ? 6 : theme.corners === "round" ? 22 : 16;

  return (
    <div>
      <section style={box}>
        <div>
          <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Academy look</h2>
          <p style={{ margin: "0.35rem 0 0", color: "var(--muted)" }}>
            Your students and mentors see these colours and fonts on your academy&apos;s own domain and in your
            dashboard. Every feature works the same.
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button disabled={!canManage} onClick={() => setTheme(LIGHT_THEME)} style={pill} type="button">
            Start from light
          </button>
          <button disabled={!canManage} onClick={() => setTheme(DARK_THEME)} style={pill} type="button">
            Start from dark
          </button>
        </div>

        <div style={{ display: "grid", gap: "0.75rem", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))" }}>
          {COLOURS.map((item) => (
            <label key={item.key} style={{ display: "grid", gap: "0.3rem", fontWeight: 600 }}>
              {item.label}
              <span style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                <input
                  disabled={!canManage}
                  onChange={(event) => update(item.key, event.target.value as never)}
                  style={{ width: 44, height: 36, padding: 0, border: "1px solid var(--border)", borderRadius: 8 }}
                  type="color"
                  value={theme[item.key] as string}
                />
                <code style={{ fontSize: "0.85rem" }}>{theme[item.key] as string}</code>
              </span>
              <small style={{ color: "var(--muted)", fontWeight: 400 }}>{item.hint}</small>
            </label>
          ))}
        </div>

        <div style={{ display: "grid", gap: "0.75rem", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))" }}>
          <label style={{ display: "grid", gap: "0.3rem", fontWeight: 600 }}>
            Light or dark
            <select
              disabled={!canManage}
              onChange={(event) => update("mode", event.target.value === "dark" ? "dark" : "light")}
              value={theme.mode}
            >
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <label style={{ display: "grid", gap: "0.3rem", fontWeight: 600 }}>
            Heading font
            <select
              disabled={!canManage}
              onChange={(event) => update("headingFont", event.target.value as ThemeFont)}
              value={theme.headingFont}
            >
              {THEME_FONTS.map((font) => (
                <option key={font}>{font}</option>
              ))}
            </select>
          </label>
          <label style={{ display: "grid", gap: "0.3rem", fontWeight: 600 }}>
            Body font
            <select
              disabled={!canManage}
              onChange={(event) => update("bodyFont", event.target.value as ThemeFont)}
              value={theme.bodyFont}
            >
              {THEME_FONTS.map((font) => (
                <option key={font}>{font}</option>
              ))}
            </select>
          </label>
          <label style={{ display: "grid", gap: "0.3rem", fontWeight: 600 }}>
            Corners
            <select
              disabled={!canManage}
              onChange={(event) => update("corners", event.target.value as ThemeCorners)}
              value={theme.corners}
            >
              <option value="square">Square</option>
              <option value="soft">Soft</option>
              <option value="round">Round</option>
            </select>
          </label>
          <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontWeight: 600 }}>
            <input
              checked={theme.headingUppercase}
              disabled={!canManage}
              onChange={(event) => update("headingUppercase", event.target.checked)}
              type="checkbox"
            />
            Headings in capitals
          </label>
        </div>

        <p style={{ margin: 0, fontWeight: 600 }}>Preview</p>
        <div
          style={{
            background: theme.background,
            color: theme.text,
            padding: "1.25rem",
            borderRadius: radius,
            border: `1px solid ${theme.border}`,
          }}
        >
          <div
            style={{
              background: theme.surface,
              border: `1px solid ${theme.border}`,
              borderRadius: radius,
              padding: "1rem",
              display: "grid",
              gap: "0.6rem",
            }}
          >
            <span style={{ color: theme.muted, fontSize: "0.8rem", fontWeight: 700, letterSpacing: "0.06em" }}>
              THIS WEEK
            </span>
            <strong
              style={{
                fontFamily: `"${theme.headingFont}", sans-serif`,
                fontSize: "1.5rem",
                textTransform: theme.headingUppercase ? "uppercase" : "none",
              }}
            >
              Welcome back
            </strong>
            <span style={{ fontFamily: `"${theme.bodyFont}", sans-serif`, color: theme.muted }}>
              Your next lesson and today&apos;s signal are ready.
            </span>
            <span style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
              <span
                style={{
                  background: theme.primary,
                  color: onPrimary,
                  borderRadius: 999,
                  padding: "0.5rem 1rem",
                  fontWeight: 700,
                }}
              >
                Open course
              </span>
              <span
                style={{
                  border: `1px solid ${theme.accent}`,
                  color: theme.accent,
                  borderRadius: 999,
                  padding: "0.2rem 0.6rem",
                  fontSize: "0.8rem",
                  fontWeight: 700,
                }}
              >
                Gold
              </span>
            </span>
          </div>
        </div>
        {textContrast < 4.5 ? (
          <p style={{ margin: 0, color: "var(--danger, #c53434)" }}>
            The text colour is hard to read on the card colour. Pick a lighter or darker one.
          </p>
        ) : null}

        {canManage ? (
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
            <button
              disabled={busy || textContrast < 4.5}
              onClick={() => void send({ action: "save", theme }, "Saved. Your academy now uses this look.")}
              style={{ ...pill, background: "var(--brand)", color: "var(--brand-text)", borderColor: "transparent" }}
              type="button"
            >
              Save look
            </button>
            {initialTheme ? (
              <button
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Go back to the standard KaiMentors look?")) {
                    void send({ action: "reset" }, "Back to the standard look.");
                  }
                }}
                style={pill}
                type="button"
              >
                Use the standard look
              </button>
            ) : null}
            {status ? <span style={{ color: "var(--muted)" }}>{status}</span> : null}
          </div>
        ) : (
          <p style={{ margin: 0, color: "var(--muted)" }}>Only the academy owner can change the look.</p>
        )}
      </section>
    </div>
  );
}
