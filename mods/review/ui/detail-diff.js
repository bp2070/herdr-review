// Stateless Detail Mode right-hand diff viewer and workspace composer.
import { div } from "gpui-kit";
import { h_flex, v_flex, Scrollbar, v_virtual_list } from "gpui-base";
import {
  findHunkSpans,
  formatKeyLabel,
  isFileReviewed,
  isImageFilePath,
  isSvgFilePath,
  resolveTargetLineForRow,
  withAlpha,
} from "../model.js";
import { icon, renderStatPill, statusBadgeColors, stopPropagation } from "./primitives.js";
import { renderDetailOutline } from "./detail-outline.js";
import { renderImagePreviewBlock } from "./image-preview.js";
import { renderInlineComposer, renderThreadCard } from "./threads.js";

/**
 * Render the Detail Mode dynamic keybinding hint bar.
 * @param {any} pane
 * @param {boolean} filesPaneActive
 * @param {import("./primitives.js").UiThemeContext} ui
 */
function renderDetailHintBar(pane, filesPaneActive, ui) {
  const { p, mono } = ui;
  const km = pane.keyMap;
  const pair = (a, b) => {
    const la = formatKeyLabel(a);
    const lb = formatKeyLabel(b);
    if (la && lb) return `${la}/${lb}`;
    return la || lb || "";
  };
  const hints = [];
  const panePair = pair(km.focusFiles, km.focusDiff);
  if (panePair) hints.push(`${panePair} pane`);
  const navPair = pair(km.down, km.up);
  if (filesPaneActive) {
    if (navPair) hints.push(`${navPair} file`);
  } else {
    const linePair = pair(km.lineDown, km.lineUp);
    const diffNav = [navPair ? `${navPair} hunk` : "", linePair ? `${linePair} line` : ""]
      .filter(Boolean)
      .join(" · ");
    if (diffNav) hints.push(diffNav);
  }
  const revLbl = formatKeyLabel(km.reviewed);
  const revNextLbl = formatKeyLabel(km.reviewedNext);
  if (revLbl) hints.push(revNextLbl ? `${revLbl} reviewed (${revNextLbl} next)` : `${revLbl} reviewed`);
  const stageLbl = formatKeyLabel(km.stage);
  if (stageLbl) hints.push(`${stageLbl} stage`);
  const discardLbl = formatKeyLabel(km.discard);
  if (discardLbl) hints.push(`${discardLbl} discard`);
  const cmtLbl = formatKeyLabel(km.comment);
  if (cmtLbl) hints.push(`${cmtLbl} comment`);
  const editLbl = formatKeyLabel(km.edit);
  if (editLbl) hints.push(`${editLbl} edit`);
  const toggleLbl = formatKeyLabel(km.toggleDetail);
  if (toggleLbl) hints.push(`${toggleLbl} compact`);

  return h_flex()
    .h(20)
    .flex_none()
    .px(10)
    .gap(10)
    .items_center()
    .bg(withAlpha(p.surface0, "66"))
    .border_t(1)
    .border_color(p.border)
    .font_family(mono)
    .text_size(9)
    .text_color(p.dim)
    .child(
      div()
        .font_semibold()
        .text_color(p.mauve)
        .child(filesPaneActive ? "[Files]" : "[Diff]"),
    )
    .children(hints.map((h) => div().child(h)));
}

/**
 * Render the right-hand active file diff viewer for Detail Mode.
 * @param {any} pane
 * @param {{
 *   detailEntries: any[],
 *   activeEntry: any,
 *   activeRows: any[],
 *   activeDiffEntry: any,
 *   filesPaneActive: boolean,
 *   diffPaneActive: boolean,
 * }} state
 * @param {import("./primitives.js").UiThemeContext} ui
 */
export function renderDetailDiffPane(pane, {
  detailEntries,
  activeEntry,
  activeRows,
  activeDiffEntry,
  filesPaneActive,
  diffPaneActive,
}, ui) {
  const { p, mono } = ui;

  if (!activeEntry) {
    return v_flex()
      .flex_1()
      .min_w(0)
      .h_full()
      .items_center()
      .justify_center()
      .bg(p.base)
      .rounded(6)
      .border_1()
      .border_color(diffPaneActive ? p.mauve : p.border)
      .font_family(mono)
      .text_size(11)
      .text_color(p.dim)
      .on_click((_e, cx) => {
        pane.detailFocusPane = "DIFF";
        cx.notify();
      })
      .child(
        pane.error
          ? pane.error
          : pane.files.length > 0
            ? "No changes match the active filter."
            : "Working tree clean — ready for next task.",
      );
  }

  const file = activeEntry.gitFile;
  const diffKey = activeEntry.key;
  const badge = statusBadgeColors(file.status, p);
  const reviewed = isFileReviewed(pane.reviewDoc, file, activeRows.length ? activeRows : null);
  const hunkSpans = findHunkSpans(activeRows);
  const hunks = hunkSpans.map((s) => s.start);
  let activeHunkNum = 0;
  for (let i = 0; i < hunkSpans.length; i++) {
    if (hunkSpans[i].start <= pane.detailFocusedRowIdx) activeHunkNum = i + 1;
  }
  if (activeHunkNum === 0 && hunkSpans.length > 0) activeHunkNum = 1;

  const visibleFileThreads = activeEntry.threads.filter(
    (t) => pane.showResolvedThreads || t.status !== "resolved",
  );

  const threadsByLine = new Map();
  for (const t of visibleFileThreads) {
    if (t.lineNumber) {
      const list = threadsByLine.get(t.lineNumber) ?? [];
      list.push(t);
      threadsByLine.set(t.lineNumber, list);
    }
  }

  const activeIdx = detailEntries.findIndex((e) => e.key === activeEntry.key);
  const targetNvimLine = resolveTargetLineForRow(activeRows, pane.detailFocusedRowIdx);
  const focusedRow = activeRows[pane.detailFocusedRowIdx] ?? null;

  let maxChars = 80;
  for (let i = 0; i < activeRows.length; i++) {
    const len = activeRows[i]?.text?.length || 0;
    if (len > maxChars) maxChars = len;
  }
  const diffMinWidth = Math.min(4800, Math.max(640, Math.ceil(maxChars * 7.2) + 120));

  const isDetailComposerForActiveFile = Boolean(
    pane.composerTarget &&
      pane.composerTarget.filePath === file.path &&
      !pane.composerTarget.key.startsWith("reply::"),
  );

  const hunkOrdinalByRowIdx = new Map();
  for (let hi = 0; hi < hunks.length; hi++) {
    hunkOrdinalByRowIdx.set(hunks[hi], hi + 1);
  }

  const activeHunkIdx = activeHunkNum > 0 ? activeHunkNum - 1 : -1;
  const activeHunkStart = activeHunkIdx >= 0 ? hunkSpans[activeHunkIdx].start : -1;
  const activeHunkEnd = activeHunkIdx >= 0 ? hunkSpans[activeHunkIdx].end : -1;

  const renderVirtualDiffRow = (idx) => {
    const row = activeRows[idx];
    if (!row) return div().h(22);
    const isFocusedRow = idx === pane.detailFocusedRowIdx;
    const inActiveHunk =
      activeHunkStart >= 0 && idx >= activeHunkStart && idx < activeHunkEnd;

    if (row.kind === "section") {
      return h_flex()
        .w_full()
        .h(22)
        .px(10)
        .items_center()
        .bg(withAlpha(p.surface0, "aa"))
        .font_family(mono)
        .text_size(10.5)
        .text_color(p.mauve)
        .font_semibold()
        .child(row.text);
    }

    if (row.kind === "@") {
      const hunkOrdinal = hunkOrdinalByRowIdx.get(idx) ?? 1;
      const isCurrentHunkHeader = idx === activeHunkStart;
      return h_flex()
        .w_full()
        .h(22)
        .px(8)
        .gap(8)
        .items_center()
        .border_l(2)
        .border_color(isCurrentHunkHeader ? p.mauve : "#00000000")
        .bg(
          isCurrentHunkHeader
            ? withAlpha(p.mauve, isFocusedRow ? "30" : "22")
            : withAlpha(p.surface0, "77"),
        )
        .font_family(mono)
        .text_size(10)
        .child(
          div()
            .px(4)
            .flex_none()
            .rounded(3)
            .bg(isCurrentHunkHeader ? withAlpha(p.mauve, "33") : p.mantle)
            .text_size(9)
            .font_semibold()
            .text_color(isCurrentHunkHeader ? p.mauve : p.subtext)
            .child(`H${hunkOrdinal}/${hunks.length}`),
        )
        .child(
          div()
            .whitespace_nowrap()
            .text_color(isCurrentHunkHeader ? p.text : p.dim)
            .child(row.text),
        );
    }

    const isAdd = row.kind === "+";
    const isDel = row.kind === "-";
    const lineNum = row.lineNumber;
    const lineThreads = lineNum && !isDel ? threadsByLine.get(lineNum) ?? [] : [];

    return h_flex()
      .w_full()
      .h(22)
      .px(6)
      .gap(6)
      .items_center()
      .border_l(2)
      .border_color(
        isFocusedRow ? p.mauve : inActiveHunk ? withAlpha(p.mauve, "55") : "#00000000",
      )
      .font_family(mono)
      .text_size(11)
      .when(isFocusedRow, (el) => el.bg(withAlpha(p.mauve, "28")))
      .when(!isFocusedRow && inActiveHunk && isAdd, (el) => el.bg(withAlpha(p.green, "26")))
      .when(!isFocusedRow && inActiveHunk && isDel, (el) => el.bg(withAlpha(p.red, "26")))
      .when(!isFocusedRow && inActiveHunk && !isAdd && !isDel, (el) =>
        el.bg(withAlpha(p.mauve, "10")),
      )
      .when(!isFocusedRow && !inActiveHunk && isAdd, (el) => el.bg(withAlpha(p.green, "16")))
      .when(!isFocusedRow && !inActiveHunk && isDel, (el) => el.bg(withAlpha(p.red, "16")))
      .when(isAdd, (el) => el.text_color(p.green))
      .when(isDel, (el) => el.text_color(p.red))
      .when(!isAdd && !isDel, (el) => el.text_color(p.subtext))
      .child(
        div()
          .w(36)
          .flex_none()
          .text_right()
          .text_color(isFocusedRow ? p.text : p.dim)
          .child(lineNum !== null && lineNum !== undefined ? String(lineNum) : ""),
      )
      .when(lineThreads.length > 0, (el) =>
        el.child(
          div()
            .px(4)
            .flex_none()
            .rounded(3)
            .bg(withAlpha(p.yellow, "2a"))
            .text_size(9)
            .font_semibold()
            .text_color(p.yellow)
            .child(`#${lineThreads.length}`),
        ),
      )
      .child(div().whitespace_nowrap().child(row.text || " "));
  };

  const stageIcon = file.staged ? "check-square" : file.partiallyStaged ? "minus-square" : "square";
  const stageColor = file.staged ? p.green : file.partiallyStaged ? p.yellow : p.dim;
  const stageKey = formatKeyLabel(pane.keyMap.stage);
  const prevHunkKey = formatKeyLabel(pane.keyMap.prevHunk) || "[";
  const nextHunkKey = formatKeyLabel(pane.keyMap.nextHunk) || "]";
  const prevFileKey = formatKeyLabel(pane.keyMap.prevFile) || "p";
  const nextFileKey = formatKeyLabel(pane.keyMap.nextFile) || "n";
  const editKey = formatKeyLabel(pane.keyMap.edit);
  const cmtKey = formatKeyLabel(pane.keyMap.comment);
  const revKey = formatKeyLabel(pane.keyMap.reviewed);
  const revNextKey = formatKeyLabel(pane.keyMap.reviewedNext);
  const isImageFile = isImageFilePath(file.path);
  const isSvgFile = isSvgFilePath(file.path);
  const showImagePreview = isImageFile && (!isSvgFile || !pane.svgCodeModePaths.has(file.path));
  const activeImagePreview = isImageFile ? pane.imagePreviewCache.get(file.path) : null;

  return v_flex()
    .flex_1()
    .min_w(0)
    .h_full()
    .min_h(0)
    .bg(p.base)
    .rounded(6)
    .border_1()
    .border_color(diffPaneActive ? p.mauve : p.border)
    .overflow_hidden()
    .on_mouse_down("left", (_e, cx) => {
      if (pane.detailFocusPane !== "DIFF") {
        pane.detailFocusPane = "DIFF";
        cx.notify();
      }
    })
    // Pinned File + Action Toolbar
    .child(
      v_flex()
        .flex_none()
        .bg(withAlpha(p.mantle, "f0"))
        .border_b(1)
        .border_color(p.border)
        .child(
          h_flex()
            .px(10)
            .py(6)
            .gap(8)
            .items_center()
            .justify_between()
            .font_family(mono)
            .child(
              h_flex()
                .flex_1()
                .min_w(0)
                .gap(6)
                .items_center()
                .child(
                  div()
                    .id("detail-stage-file")
                    .size(20)
                    .flex_none()
                    .flex()
                    .items_center()
                    .justify_center()
                    .rounded(4)
                    .text_color(stageColor)
                    .cursor_pointer()
                    .tooltip(`${file.staged ? "Unstage file" : "Stage file"}${stageKey ? ` (${stageKey})` : ""}`)
                    .hover((s) => s.bg(p.surface0).text_color(p.green))
                    .on_mouse_down("left", stopPropagation)
                    .on_click((_e, cx) => pane.toggleStageFile(file, cx))
                    .child(icon(stageIcon, 13)),
                )
                .child(
                  div()
                    .w(18)
                    .h(18)
                    .flex_none()
                    .flex()
                    .items_center()
                    .justify_center()
                    .rounded(3)
                    .bg(badge.bg)
                    .text_size(9.5)
                    .font_bold()
                    .text_color(badge.fg)
                    .child(file.status),
                )
                .child(
                  h_flex()
                    .flex_1()
                    .min_w(0)
                    .gap(1)
                    .items_baseline()
                    .when(Boolean(file.dir), (el) =>
                      el.child(div().text_size(11).text_color(p.dim).truncate().child(file.dir)),
                    )
                    .child(div().text_size(12).font_semibold().text_color(p.text).child(file.name)),
                )
                .child(renderStatPill(file.additions, file.deletions, p, { textSize: 10.5, showSlash: true })),
            )
            .child(
              h_flex()
                .flex_none()
                .gap(4)
                .items_center()
                .text_size(10)
                .when(isSvgFile, (el) =>
                  el.child(
                    h_flex()
                      .id("detail-svg-mode-toggle")
                      .h(22)
                      .px(7)
                      .gap(4)
                      .items_center()
                      .rounded(4)
                      .border_1()
                      .border_color(withAlpha(p.mauve, "66"))
                      .bg(withAlpha(p.mauve, "1c"))
                      .text_color(p.mauve)
                      .font_semibold()
                      .cursor_pointer()
                      .tooltip(showImagePreview ? "Switch to SVG source diff" : "Switch to SVG image preview")
                      .hover((s) => s.bg(withAlpha(p.mauve, "30")))
                      .on_mouse_down("left", stopPropagation)
                      .on_click((_e, cx) => pane.toggleSvgCodeMode(file.path, cx))
                      .child(showImagePreview ? "Show Diff" : "Show Image"),
                  ),
                )
                .when(!showImagePreview && hunks.length > 0, (el) =>
                  el.child(
                    h_flex()
                      .px(4)
                      .h(22)
                      .gap(3)
                      .items_center()
                      .rounded(4)
                      .bg(p.surface0)
                      .border_1()
                      .border_color(p.border)
                      .child(
                        div()
                          .id("detail-prev-hunk")
                          .px(3)
                          .text_color(p.subtext)
                          .cursor_pointer()
                          .tooltip(`Previous hunk (${prevHunkKey})`)
                          .hover((s) => s.text_color(p.text))
                          .on_mouse_down("left", stopPropagation)
                          .on_click((_e, cx) => pane.stepDetailHunk(-1, activeRows, cx))
                          .child(prevHunkKey),
                      )
                      .child(
                        div()
                          .text_size(9.5)
                          .text_color(p.dim)
                          .child(`H${activeHunkNum}/${hunks.length}`),
                      )
                      .child(
                        div()
                          .id("detail-next-hunk")
                          .px(3)
                          .text_color(p.subtext)
                          .cursor_pointer()
                          .tooltip(`Next hunk (${nextHunkKey})`)
                          .hover((s) => s.text_color(p.text))
                          .on_mouse_down("left", stopPropagation)
                          .on_click((_e, cx) => pane.stepDetailHunk(1, activeRows, cx))
                          .child(nextHunkKey),
                      ),
                  ),
                )
                .child(
                  h_flex()
                    .px(4)
                    .h(22)
                    .gap(3)
                    .items_center()
                    .rounded(4)
                    .bg(p.surface0)
                    .border_1()
                    .border_color(p.border)
                    .child(
                      div()
                        .id("detail-prev-file")
                        .px(3)
                        .text_color(p.subtext)
                        .cursor_pointer()
                        .tooltip(`Previous file (${prevFileKey})`)
                        .hover((s) => s.text_color(p.text))
                        .on_mouse_down("left", stopPropagation)
                        .on_click((_e, cx) => pane.stepDetailFile(-1, detailEntries, cx))
                        .child(prevFileKey),
                    )
                    .child(
                      div()
                        .text_size(9.5)
                        .text_color(p.dim)
                        .child(`${activeIdx + 1}/${detailEntries.length}`),
                    )
                    .child(
                      div()
                        .id("detail-next-file")
                        .px(3)
                        .text_color(p.subtext)
                        .cursor_pointer()
                        .tooltip(`Next file (${nextFileKey})`)
                        .hover((s) => s.text_color(p.text))
                        .on_mouse_down("left", stopPropagation)
                        .on_click((_e, cx) => pane.stepDetailFile(1, detailEntries, cx))
                        .child(nextFileKey),
                    ),
                )
                .child(
                  h_flex()
                    .id("detail-open-nvim")
                    .h(22)
                    .px(7)
                    .gap(4)
                    .items_center()
                    .rounded(4)
                    .border_1()
                    .border_color(withAlpha(p.teal, "66"))
                    .bg(withAlpha(p.teal, "20"))
                    .text_color(p.teal)
                    .font_semibold()
                    .cursor_pointer()
                    .tooltip(`Open in floating editor at line ${targetNvimLine}${editKey ? ` (${editKey})` : ""}`)
                    .hover((s) => s.bg(withAlpha(p.teal, "34")))
                    .on_mouse_down("left", stopPropagation)
                    .on_click((_e, cx) =>
                      pane.openInFloatingNvim(
                        file.path,
                        targetNvimLine,
                        {
                          topicTitle: activeEntry.topicTitle,
                          fileSummary: activeEntry.summary,
                        },
                        cx,
                      ),
                    )
                    .child(icon("code", 10))
                    .child(pane.openingNvim ? "Opening…" : `edit :${targetNvimLine}`),
                )
                .child(
                  h_flex()
                    .id("detail-file-cmt")
                    .h(22)
                    .px(6)
                    .gap(3)
                    .items_center()
                    .rounded(4)
                    .border_1()
                    .border_color(p.border)
                    .bg(p.surface0)
                    .text_color(p.subtext)
                    .cursor_pointer()
                    .tooltip(`Add review comment${targetNvimLine ? ` at line ${targetNvimLine}` : ""}${cmtKey ? ` (${cmtKey})` : ""}`)
                    .hover((s) => s.bg(p.hover).text_color(p.mauve))
                    .on_mouse_down("left", stopPropagation)
                    .on_click((_e, cx) => {
                      pane.openComposer(
                        {
                          key: `detail-line::${diffKey}::${pane.detailFocusedRowIdx}`,
                          topicId: activeEntry.topicId,
                          filePath: file.path,
                          lineNumber: targetNvimLine,
                          lineRange: targetNvimLine ? `L${targetNvimLine}` : activeEntry.lineRange || "",
                          codeExcerpt: focusedRow?.text || "",
                        },
                        cx,
                      );
                    })
                    .child(icon("message-square", 10))
                    .child(targetNvimLine ? `L${targetNvimLine}` : "Note"),
                )
                .child(
                  h_flex()
                    .id("detail-toggle-reviewed")
                    .h(22)
                    .px(7)
                    .gap(4)
                    .items_center()
                    .rounded(4)
                    .border_1()
                    .border_color(reviewed ? withAlpha(p.teal, "77") : p.border)
                    .bg(reviewed ? withAlpha(p.teal, "26") : p.surface0)
                    .text_color(reviewed ? p.teal : p.subtext)
                    .font_semibold()
                    .cursor_pointer()
                    .tooltip(
                      reviewed
                        ? `Mark file unreviewed${revKey ? ` (${revKey})` : ""}`
                        : `Mark reviewed and advance to next unreviewed file${revNextKey ? ` (${revNextKey})` : ""}`,
                    )
                    .hover((s) => s.bg(withAlpha(p.teal, "34")).text_color(p.teal))
                    .on_mouse_down("left", stopPropagation)
                    .on_click((_e, cx) =>
                      pane.toggleFileReviewed(file, cx, {
                        advanceToNextUnreviewed: !reviewed,
                        detailEntries,
                      }),
                    )
                    .child(icon("check", 10))
                    .child(reviewed ? "Reviewed" : "Mark Reviewed"),
                ),
            ),
        )
        .when(
          Boolean(activeEntry.topicTitle || activeEntry.topicRationale || activeEntry.summary),
          (el) =>
            el.child(
              v_flex()
                .px(10)
                .py(5)
                .gap(2)
                .border_t(1)
                .border_color(withAlpha(p.border, "aa"))
                .bg(
                  activeEntry.isUnattributed
                    ? withAlpha(p.surface0, "44")
                    : withAlpha(p.mauve, "10"),
                )
                .when(Boolean(activeEntry.topicTitle), (ctxEl) =>
                  ctxEl.child(
                    h_flex()
                      .gap(6)
                      .items_center()
                      .child(
                        div()
                          .px(5)
                          .py(0.5)
                          .flex_none()
                          .rounded(3)
                          .bg(
                            activeEntry.isUnattributed
                              ? p.surface0
                              : withAlpha(p.mauve, "24"),
                          )
                          .font_family(mono)
                          .text_size(9)
                          .font_semibold()
                          .text_color(activeEntry.isUnattributed ? p.dim : p.mauve)
                          .child(
                            activeEntry.isUnattributed
                              ? "Unattributed"
                              : activeEntry.topicIndex >= 0
                                ? `Topic ${activeEntry.topicIndex + 1}`
                                : "Topic",
                          ),
                      )
                      .child(
                        div()
                          .text_size(11)
                          .font_semibold()
                          .text_color(p.text)
                          .child(activeEntry.topicTitle),
                      ),
                  ),
                )
                .when(Boolean(activeEntry.topicRationale), (ctxEl) =>
                  ctxEl.child(
                    div()
                      .text_size(10.5)
                      .text_color(p.subtext)
                      .child(activeEntry.topicRationale),
                  ),
                )
                .when(Boolean(activeEntry.summary), (ctxEl) =>
                  ctxEl.child(
                    div()
                      .text_size(10.5)
                      .text_color(p.teal)
                      .child(`↳ File note: ${activeEntry.summary}`),
                  ),
                ),
            ),
        ),
    )
    // Image Preview or Virtualized Diff Area
    .child(
      div()
        .flex_1()
        .min_h(0)
        .relative()
        .bg(p.crust)
        .when(showImagePreview, (el) =>
          el
            .child(
              v_flex()
                .id("detail-image-preview")
                .absolute()
                .inset_0()
                .overflow_y_scroll()
                .child(
                  renderImagePreviewBlock(
                    { file, previewEntry: activeImagePreview, compact: false },
                    ui,
                  ),
                ),
            )
            .child(Scrollbar.vertical("detail-image-preview").absolute().inset_0()),
        )
        .when(!showImagePreview && (!activeDiffEntry || activeDiffEntry.loading), (el) =>
          el.child(
            div()
              .p(12)
              .font_family(mono)
              .text_size(11)
              .text_color(p.dim)
              .child("Loading git diff…"),
          ),
        )
        .when(!showImagePreview && Boolean(activeDiffEntry?.error), (el) =>
          el.child(
            div()
              .p(12)
              .font_family(mono)
              .text_size(11)
              .text_color(p.red)
              .child(activeDiffEntry.error),
          ),
        )
        .when(
          !showImagePreview &&
            Boolean(activeDiffEntry && !activeDiffEntry.loading && !activeDiffEntry.error),
          (el) =>
            el
              .child(
                div()
                  .id("detail-diff-x")
                  .absolute()
                  .inset_0()
                  .overflow_x_scrollbar()
                  .child(
                    div()
                      .w_full()
                      .min_w(diffMinWidth)
                      .h_full()
                      .child(
                        v_virtual_list(
                          "detail-diff-vlist",
                          activeRows.length,
                          22,
                          (i) => String(i),
                          (range) => {
                            const out = [];
                            for (let i = range.start; i < range.end; i++) {
                              out.push(renderVirtualDiffRow(i));
                            }
                            return out;
                          },
                        )
                          .track_scroll(pane.detailDiffScroll)
                          .on_item_click((key, cx) => {
                            const idx = Number(key);
                            if (!Number.isFinite(idx) || idx < 0 || idx >= activeRows.length) return;
                            pane.detailFocusPane = "DIFF";
                            if (pane.detailFocusedRowIdx === idx) {
                              const row = activeRows[idx];
                              const lineNum = resolveTargetLineForRow(activeRows, idx);
                              pane.openComposer(
                                {
                                  key: `detail-line::${diffKey}::${idx}`,
                                  topicId: activeEntry.topicId,
                                  filePath: file.path,
                                  lineNumber: lineNum,
                                  lineRange: lineNum ? `L${lineNum}` : "",
                                  codeExcerpt: row?.text || "",
                                },
                                cx,
                              );
                            } else {
                              pane.detailFocusedRowIdx = idx;
                              cx.notify();
                            }
                          })
                          .size_full(),
                      ),
                  ),
              )
              .child(
                Scrollbar.vertical("detail-diff-vlist")
                  .viewport_from_layout()
                  .absolute()
                  .inset_0(),
              ),
        ),
    )
    // Docked Comments & Inline Composer Drawer
    .when(isDetailComposerForActiveFile || visibleFileThreads.length > 0, (el) =>
      el.child(
        v_flex()
          .id("detail-threads-drawer")
          .flex_none()
          .max_h(190)
          .overflow_y_scrollbar()
          .px(10)
          .py(6)
          .gap(4)
          .bg(p.mantle)
          .border_t(1)
          .border_color(p.border)
          .when(isDetailComposerForActiveFile, (d) =>
            d
              .child(
                div()
                  .font_family(mono)
                  .text_size(9.5)
                  .text_color(p.mauve)
                  .child(
                    `Commenting on ${file.name}${pane.composerTarget.lineRange ? ` (${pane.composerTarget.lineRange})` : ""}`,
                  ),
              )
              .child(renderInlineComposer(pane, pane.composerTarget.key, ui)),
          )
          .children(
            visibleFileThreads
              .map((t) => renderThreadCard(pane, t, `dth-${diffKey}`, ui))
              .filter(Boolean),
          ),
      ),
    )
    .child(renderDetailHintBar(pane, filesPaneActive, ui));
}

/**
 * Render the complete 2-pane Detail Mode workspace (left outline + right diff viewer).
 * @param {any} pane
 * @param {{
 *   topicGroups: any[],
 *   detailEntries: any[],
 *   activeEntry: any,
 *   activeRows: any[],
 *   activeDiffEntry: any,
 *   diffRowsByPath: Map<string, any[]>,
 * }} state
 * @param {import("./primitives.js").UiThemeContext} ui
 */
export function renderDetailWorkspace(pane, state, ui) {
  const { p } = ui;
  const filesPaneActive = pane.detailFocusPane === "FILES";
  const diffPaneActive = pane.detailFocusPane === "DIFF";

  return h_flex()
    .flex_1()
    .min_h(0)
    .w_full()
    .p(6)
    .gap(6)
    .bg(p.crust)
    .items_stretch()
    .child(renderDetailOutline(pane, { ...state, filesPaneActive }, ui))
    .child(renderDetailDiffPane(pane, { ...state, filesPaneActive, diffPaneActive }, ui));
}
