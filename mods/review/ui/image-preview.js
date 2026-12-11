// Stateless GPUI image preview renderer shared by Detail Mode and Compact Mode.
import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { fitImageDimensions, formatByteSize, withAlpha } from "../model.js";

function formatMetaLine(img, deltaBytes = null) {
  const parts = [];
  if (img?.width && img?.height) parts.push(`${img.width} × ${img.height}`);
  if (Number.isFinite(img?.bytes)) parts.push(formatByteSize(img.bytes));
  if (Number.isFinite(deltaBytes) && deltaBytes !== 0) {
    const sign = deltaBytes > 0 ? "+" : "-";
    parts.push(`(${sign}${formatByteSize(Math.abs(deltaBytes))})`);
  }
  if (img?.ext) parts.push(img.ext.toUpperCase());
  return parts.join(" · ");
}

function renderSingleImageCard({ label, toneColor, img, deltaBytes = null, maxW, maxH, compact }, ui) {
  const { p, mono } = ui;
  const fit = fitImageDimensions(img?.width, img?.height, maxW, maxH);

  return v_flex()
    .flex_1()
    .min_w(0)
    .rounded(6)
    .border_1()
    .border_color(withAlpha(toneColor, "44"))
    .bg(p.mantle)
    .overflow_hidden()
    .child(
      h_flex()
        .px(8)
        .py(compact ? 4 : 5)
        .gap(6)
        .items_center()
        .justify_between()
        .bg(withAlpha(toneColor, "14"))
        .border_b(1)
        .border_color(withAlpha(toneColor, "33"))
        .font_family(mono)
        .child(
          div()
            .text_size(compact ? 9.5 : 10)
            .font_semibold()
            .text_color(toneColor)
            .child(label),
        )
        .when(Boolean(img && !img.error), (el) =>
          el.child(
            div()
              .text_size(compact ? 9 : 9.5)
              .text_color(p.subtext)
              .truncate()
              .child(formatMetaLine(img, deltaBytes)),
          ),
        ),
    )
    .child(
      div()
        .w_full()
        .p(compact ? 8 : 14)
        .flex()
        .items_center()
        .justify_center()
        .bg(withAlpha(p.crust, "cc"))
        .when(Boolean(img?.error), (el) =>
          el.child(
            div()
              .font_family(mono)
              .text_size(10)
              .text_color(p.red)
              .child(img.error),
          ),
        )
        .when(Boolean(img?.relPath && !img?.error), (el) =>
          el.child(
            div()
              .p(4)
              .rounded(4)
              .border_1()
              .border_color(p.border)
              .bg(p.surface0)
              .child(image(img.relPath).w(fit.width).h(fit.height)),
          ),
        ),
    );
}

/**
 * Render an image preview (Before vs After side-by-side, or single Added/Deleted preview).
 * @param {{
 *   file: any,
 *   previewEntry: { loading?: boolean, before?: any, after?: any, error?: string } | null | undefined,
 *   compact?: boolean,
 * }} opts
 * @param {import("./primitives.js").UiThemeContext} ui
 */
export function renderImagePreviewBlock({ file, previewEntry, compact = false }, ui) {
  const { p, mono } = ui;

  if (!previewEntry || previewEntry.loading) {
    return div()
      .p(compact ? 8 : 14)
      .font_family(mono)
      .text_size(compact ? 10 : 11)
      .text_color(p.dim)
      .child("Loading image preview…");
  }

  if (previewEntry.error) {
    return div()
      .p(compact ? 8 : 14)
      .font_family(mono)
      .text_size(compact ? 10 : 11)
      .text_color(p.red)
      .child(previewEntry.error);
  }

  const { before, after } = previewEntry;
  if (!before && !after) {
    return div()
      .p(compact ? 8 : 14)
      .font_family(mono)
      .text_size(compact ? 10 : 11)
      .text_color(p.dim)
      .child("Image preview unavailable.");
  }

  if (before && after) {
    const deltaBytes =
      Number.isFinite(before.bytes) && Number.isFinite(after.bytes)
        ? after.bytes - before.bytes
        : null;
    const maxW = compact ? 210 : 420;
    const maxH = compact ? 150 : 380;
    return h_flex()
      .w_full()
      .p(compact ? 4 : 14)
      .gap(compact ? 8 : 12)
      .items_start()
      .child(
        renderSingleImageCard(
          {
            label: "Before (HEAD)",
            toneColor: p.red,
            img: before,
            maxW,
            maxH,
            compact,
          },
          ui,
        ),
      )
      .child(
        renderSingleImageCard(
          {
            label: "After (Working Tree)",
            toneColor: p.green,
            img: after,
            deltaBytes,
            maxW,
            maxH,
            compact,
          },
          ui,
        ),
      );
  }

  const isDeleted = Boolean(before && !after);
  const singleImg = isDeleted ? before : after;
  const label = isDeleted
    ? "Deleted (HEAD)"
    : file?.fresh
      ? "Untracked Image"
      : "Added Image";
  const toneColor = isDeleted ? p.red : p.green;
  const maxW = compact ? 360 : 680;
  const maxH = compact ? 200 : 480;

  return v_flex()
    .w_full()
    .p(compact ? 4 : 14)
    .child(
      renderSingleImageCard(
        {
          label,
          toneColor,
          img: singleImg,
          maxW,
          maxH,
          compact,
        },
        ui,
      ),
    );
}
