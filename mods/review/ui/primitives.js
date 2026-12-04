// Shared stateless GPUI primitives and theme context helpers for Herdr Review.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { settings, theme } from "herdr";
import { MOD_NAME, resolvePalette, withAlpha } from "../model.js";

/**
 * @typedef {{
 *   p: ReturnType<typeof resolvePalette>,
 *   mono: string,
 *   nowMs: number,
 *   stop: (_e: any, cx: any) => void,
 * }} UiThemeContext
 */

/** @param {string} name @param {number} [size] */
export function icon(name, size = 13) {
  return svg(`mods/${MOD_NAME}/${name}.svg`).size(size).flex_none();
}

export function monoFontFamily() {
  const s = settings() ?? {};
  return String(s.font || s.font_family || "JetBrains Mono");
}

/** @param {any} _e @param {any} cx */
export function stopPropagation(_e, cx) {
  cx.stop_propagation();
}

/** @returns {UiThemeContext} */
export function createUiContext() {
  return {
    p: resolvePalette(theme()),
    mono: monoFontFamily(),
    nowMs: Date.now(),
    stop: stopPropagation,
  };
}

/** @param {string} status @param {any} p */
export function statusBadgeColors(status, p) {
  switch (status) {
    case "A":
      return { fg: p.green, bg: withAlpha(p.green, "24"), border: withAlpha(p.green, "4d") };
    case "D":
    case "U":
      return { fg: p.red, bg: withAlpha(p.red, "24"), border: withAlpha(p.red, "4d") };
    case "R":
      return { fg: p.blue, bg: withAlpha(p.blue, "24"), border: withAlpha(p.blue, "4d") };
    default:
      return { fg: p.yellow, bg: withAlpha(p.yellow, "24"), border: withAlpha(p.yellow, "4d") };
  }
}

/** @param {string} status @param {any} p */
export function threadStatusStyle(status, p) {
  switch (status) {
    case "draft":
      return { label: "Draft", fg: p.yellow, bg: withAlpha(p.yellow, "22"), border: withAlpha(p.yellow, "55") };
    case "open":
      return { label: "Open", fg: p.blue, bg: withAlpha(p.blue, "22"), border: withAlpha(p.blue, "55") };
    case "addressed":
      return { label: "Addressed", fg: p.teal, bg: withAlpha(p.teal, "22"), border: withAlpha(p.teal, "55") };
    default:
      return { label: "Resolved", fg: p.dim, bg: withAlpha(p.surface0, "44"), border: p.border };
  }
}

/**
 * Compact `+N -M` line-stat pill.
 * @param {number} additions
 * @param {number} deletions
 * @param {any} p
 * @param {{ binary?: boolean, textSize?: number, showSlash?: boolean }} [opts]
 */
export function renderStatPill(additions, deletions, p, { binary = false, textSize = 10, showSlash = false } = {}) {
  if (binary) {
    return div().flex_none().text_size(textSize).text_color(p.dim).child("bin");
  }
  return h_flex()
    .flex_none()
    .gap(showSlash ? 1 : 3)
    .text_size(textSize)
    .when(additions > 0 || showSlash, (el) => el.child(div().text_color(p.green).child(`+${additions}`)))
    .when(showSlash, (el) => el.child(div().text_color(p.dim).child("/")))
    .when(deletions > 0 || showSlash, (el) => el.child(div().text_color(p.red).child(`-${deletions}`)));
}
