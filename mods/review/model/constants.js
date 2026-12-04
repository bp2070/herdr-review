// Shared constants, read-only Git flags, and Catppuccin Mocha palette helpers.
// Keep free of Herdr, GPUI, and Node-specific imports.

export const MOD_NAME = "review";
export const REVIEW_FILENAME = "herdr-review.json";
export const SHARED_BUMP_KEY = "review.bump";
export const UNATTRIBUTED_TOPIC_ID = "__unattributed__";

// Prevent read-only git calls from touching .git/index or fsmonitor cookies (avoids watch loops).
export const GIT_READ_ARGS = [
  "--no-optional-locks",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "diff.autoRefreshIndex=false",
];

export const CATPPUCCIN_MOCHA_FALLBACK = {
  background: "#1e1e2e",
  surface: "#181825",
  chrome: "#181825",
  canvas: "#11111b",
  popover: "#181825",
  raised: "#313244",
  hover: "#313244",
  selected: "#3b3c4f",
  border: "#313244",
  input: "#585b70",
  foreground: "#cdd6f4",
  muted: "#bac2de",
  dim: "#7f849c",
  accent: "#cba6f7",
  accent_foreground: "#11111b",
  solid: "#cdd6f4",
  solid_foreground: "#11111b",
  ansi1: "#f38ba8", // red
  ansi2: "#a6e3a1", // green
  ansi3: "#f9e2af", // yellow
  ansi4: "#89b4fa", // blue
  ansi5: "#f5c2e7", // pink
  ansi6: "#94e2d5", // teal
};

export function withAlpha(color, alphaHex) {
  const raw = typeof color === "string" ? color.trim() : "";
  const alpha = String(alphaHex || "ff").replace(/^#/, "").slice(0, 2).padStart(2, "0");
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    const r = raw[1], g = raw[2], b = raw[3];
    return `#${r}${r}${g}${g}${b}${b}${alpha}`.toLowerCase();
  }
  if (/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(raw)) {
    return `${raw.slice(0, 7)}${alpha}`.toLowerCase();
  }
  return `#cba6f7${alpha}`;
}

export function resolvePalette(themeColors = {}) {
  const t = { ...CATPPUCCIN_MOCHA_FALLBACK, ...(themeColors || {}) };
  return {
    base: t.background,
    mantle: t.surface || t.chrome,
    crust: t.canvas,
    popover: t.popover || t.surface,
    surface0: t.raised,
    hover: t.hover || t.raised,
    selected: t.selected || t.raised,
    border: t.border,
    input: t.input || t.border,
    text: t.foreground,
    subtext: t.muted,
    dim: t.dim,
    mauve: t.accent,
    mauveFg: t.accent_foreground,
    solid: t.solid,
    solidFg: t.solid_foreground,
    red: t.ansi1,
    green: t.ansi2,
    yellow: t.ansi3,
    blue: t.ansi4,
    teal: t.ansi6,
  };
}
