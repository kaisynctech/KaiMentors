import assert from "node:assert/strict";
import test from "node:test";
import {
  DARK_THEME,
  LIGHT_THEME,
  contrastRatio,
  normaliseTheme,
  readableOn,
  themeCss,
  themeFontsHref,
} from "../lib/academy-theme.ts";

test("no stored theme means no theme", () => {
  assert.equal(normaliseTheme(null), null);
  assert.equal(normaliseTheme("dark"), null);
});

test("keeps valid values and drops anything that could break out of CSS", () => {
  const theme = normaliseTheme({
    mode: "dark",
    primary: "#1FD286",
    background: "red;}body{display:none",
    headingFont: "Comic Sans",
    corners: "round",
  });
  assert.equal(theme.primary, "#1fd286");
  assert.equal(theme.background, DARK_THEME.background);
  assert.equal(theme.headingFont, DARK_THEME.headingFont);
  const css = themeCss(theme);
  assert.doesNotMatch(css, /display:none/);
  assert.match(css, /--t-primary:#1fd286;/);
  assert.match(css, /color-scheme:dark/);
});

test("picks readable text for buttons", () => {
  assert.equal(readableOn("#1fd286"), "#08090a");
  assert.equal(readableOn("#111315"), "#ffffff");
  assert.ok(contrastRatio("#ffffff", "#000000") > 20);
});

test("loads only the fonts it needs", () => {
  assert.equal(themeFontsHref(LIGHT_THEME), null);
  assert.equal(
    themeFontsHref(DARK_THEME),
    "https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700;800&family=Manrope:wght@400;500;600;700;800&display=swap",
  );
});
