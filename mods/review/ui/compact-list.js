// Stateless Compact Mode file row, topic accordion card, and By-File row renderers.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  extractDiffHunkInfo,
  formatKeyLabel,
  formatRelativeTime,
  isFileReviewed,
  isImageFilePath,
  isSvgFilePath,
  parseDiffLines,
  resolveTargetLineForRow,
  withAlpha,
} from "../model.js";
import { icon, renderStatPill, statusBadgeColors, stopPropagation } from "./primitives.js";
import { renderInteractiveDiffBlock } from "./compact-diff.js";
import { renderImagePreviewBlock } from "./image-preview.js";
import { renderInlineComposer, renderThreadCard } from "./threads.js";

/**
 * Render a single file item row inside a topic card or By-File list.
 * @param {any} pane
 * @param {{ topicId: string, item: any }} opts
 * @param {import("./primitives.js").UiThemeContext} ui
 */
export function renderFileItemRow(pane, { topicId, item }, ui) {
  const { p, mono } = ui;
  const file = item.gitFile;
  const diffKey = `${topicId}::${file.path}`;
  const isDiffOpen = pane.expandedItemDiffs.has(diffKey);
  const forceFull = pane.forceFullDiffKeys.has(diffKey);
  const hunkInfo = extractDiffHunkInfo(item);
  const needsLiveDiff = !hunkInfo.hasDiff || forceFull;
  const fullDiffEntry = pane.fullDiffCache.get(file.path);
  const badge = statusBadgeColors(file.status, p);
  const fileCommentKey = `file-cmt::${diffKey}`;

  const fileLevelThreads = item.threads.filter((t) => !t.lineNumber || !isDiffOpen);
  const activeFileThreads = item.threads.filter((t) => t.status !== "resolved");
  const loadedRows = fullDiffEntry && !fullDiffEntry.loading && !fullDiffEntry.error ? fullDiffEntry.rows : null;
  const reviewed = isFileReviewed(pane.reviewDoc, file, loadedRows);
  const isCompactSelected = pane.compactSelectedKey === `item::${diffKey}`;

  const checkIcon = file.staged ? "check-square" : file.partiallyStaged ? "minus-square" : "square";
  const checkColor = file.staged ? p.green : file.partiallyStaged ? p.yellow : p.dim;
  const stageKey = formatKeyLabel(pane.keyMap.stage);
  const revKey = formatKeyLabel(pane.keyMap.reviewed);
  const editKey = formatKeyLabel(pane.keyMap.edit);

  return v_flex()
    .id(`fitem-${diffKey}`)
    .w_full()
    .flex_none()
    .rounded(5)
    .border_1()
    .border_color(isCompactSelected ? p.mauve : isDiffOpen ? p.input : p.border)
    .bg(
      isCompactSelected
        ? withAlpha(p.mauve, "1c")
        : withAlpha(p.surface0, isDiffOpen ? "66" : "33"),
    )
    .child(
      h_flex()
        .id(`fitem-hdr-${diffKey}`)
        .h(26)
        .px(6)
        .gap(5)
        .items_center()
        .justify_between()
        .cursor_pointer()
        .hover((s) => s.bg(p.hover))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          pane.compactSelectedKey = `item::${diffKey}`;
          pane.toggleItemDiff(diffKey, file.path, needsLiveDiff, cx);
        })
        .child(
          h_flex()
            .flex_1()
            .min_w(0)
            .gap(5)
            .items_center()
            .child(icon(isDiffOpen ? "chevron-down" : "chevron-right", 11).text_color(p.dim))
            .child(
              div()
                .id(`fchk-${diffKey}`)
                .size(16)
                .flex_none()
                .flex()
                .items_center()
                .justify_center()
                .rounded(3)
                .text_color(checkColor)
                .tooltip(`${file.staged ? "Unstage file" : "Stage file"}${stageKey ? ` (${stageKey})` : ""}`)
                .hover((s) => s.bg(p.surface0).text_color(p.green))
                .on_mouse_down("left", stopPropagation)
                .on_click((_e, cx) => {
                  cx.stop_propagation();
                  pane.toggleStageFile(file, cx);
                })
                .child(icon(checkIcon, 12)),
            )
            .child(
              div()
                .px(4)
                .py(0.5)
                .flex_none()
                .rounded(3)
                .border_1()
                .border_color(badge.border)
                .bg(badge.bg)
                .font_family(mono)
                .font_bold()
                .text_size(9)
                .text_color(badge.fg)
                .child(file.status),
            )
            .child(
              h_flex()
                .flex_1()
                .min_w(0)
                .font_family(mono)
                .text_size(11)
                .when(Boolean(file.dir), (el) =>
                  el.child(div().min_w(0).truncate().text_color(p.dim).child(file.dir)),
                )
                .child(div().flex_none().font_semibold().text_color(p.text).child(file.name)),
            )
            .when(Boolean(hunkInfo.lineRange), (el) =>
              el.child(
                div()
                  .px(4)
                  .rounded(3)
                  .bg(p.crust)
                  .font_family(mono)
                  .text_size(9)
                  .text_color(p.subtext)
                  .child(hunkInfo.lineRange),
              ),
            ),
        )
        .child(
          h_flex()
            .flex_none()
            .gap(5)
            .items_center()
            .font_family(mono)
            .text_size(9.5)
            .when(activeFileThreads.length > 0, (el) =>
              el.child(
                h_flex()
                  .px(4)
                  .gap(2)
                  .items_center()
                  .rounded(3)
                  .bg(withAlpha(p.yellow, "22"))
                  .text_color(p.yellow)
                  .child(icon("message-square", 9))
                  .child(String(activeFileThreads.length)),
              ),
            )
            .child(renderStatPill(file.additions, file.deletions, p, { textSize: 9.5, showSlash: true }))
            .child(
              div()
                .id(`frev-btn-${diffKey}`)
                .size(18)
                .flex()
                .items_center()
                .justify_center()
                .rounded_full()
                .border_1()
                .border_color(reviewed ? withAlpha(p.teal, "88") : withAlpha(p.border, "aa"))
                .bg(reviewed ? withAlpha(p.teal, "2a") : "#00000000")
                .text_color(reviewed ? p.teal : withAlpha(p.dim, "88"))
                .cursor_pointer()
                .tooltip(
                  `${reviewed ? "Reviewed — click to mark unreviewed" : "Mark file reviewed"}${revKey ? ` (${revKey})` : ""}`,
                )
                .hover((s) =>
                  s
                    .border_color(p.teal)
                    .bg(withAlpha(p.teal, reviewed ? "38" : "18"))
                    .text_color(p.teal),
                )
                .on_mouse_down("left", stopPropagation)
                .on_click((_e, cx) => {
                  cx.stop_propagation();
                  pane.toggleFileReviewed(file, cx);
                })
                .child(icon("check", 9)),
            )
            .child(
              div()
                .id(`fnvim-btn-${diffKey}`)
                .size(18)
                .flex()
                .items_center()
                .justify_center()
                .rounded(3)
                .text_color(p.dim)
                .cursor_pointer()
                .tooltip(`Open in floating editor${editKey ? ` (${editKey})` : ""}`)
                .hover((s) => s.bg(p.surface0).text_color(p.teal))
                .on_mouse_down("left", stopPropagation)
                .on_click((_e, cx) => {
                  cx.stop_propagation();
                  const firstLine = resolveTargetLineForRow(
                    loadedRows || parseDiffLines(hunkInfo.lines),
                    0,
                  );
                  pane.openInFloatingNvim(
                    file.path,
                    firstLine,
                    { fileSummary: item.summary || "" },
                    cx,
                  );
                })
                .child(icon("code", 10)),
            )
            .child(
              div()
                .id(`fcmt-btn-${diffKey}`)
                .size(18)
                .flex()
                .items_center()
                .justify_center()
                .rounded(3)
                .text_color(p.dim)
                .cursor_pointer()
                .tooltip("Add review comment on this file")
                .hover((s) => s.bg(p.surface0).text_color(p.mauve))
                .on_mouse_down("left", stopPropagation)
                .on_click((_e, cx) => {
                  cx.stop_propagation();
                  pane.openComposer(
                    {
                      key: fileCommentKey,
                      topicId,
                      filePath: file.path,
                      lineRange: hunkInfo.lineRange || "",
                    },
                    cx,
                  );
                })
                .child(icon("message-square", 10)),
            ),
        ),
    )
    .when(isDiffOpen && Boolean(item.summary), (el) =>
      el.child(
        div()
          .px(8)
          .pb(4)
          .text_size(10.5)
          .text_color(p.subtext)
          .child(`↳ ${item.summary}`),
      ),
    )
    .when(pane.composerTarget?.key === fileCommentKey, (el) =>
      el.child(div().px(6).child(renderInlineComposer(pane, fileCommentKey, ui))),
    )
    .when(fileLevelThreads.length > 0, (el) =>
      el.child(
        v_flex()
          .px(6)
          .pb(4)
          .children(
            fileLevelThreads
              .map((t) => renderThreadCard(pane, t, `fl-${diffKey}`, ui))
              .filter(Boolean),
          ),
      ),
    )
    .when(isDiffOpen, (el) => {
      const isImageFile = isImageFilePath(file.path);
      const isSvgFile = isSvgFilePath(file.path);
      const showImagePreview = isImageFile && (!isSvgFile || !pane.svgCodeModePaths.has(file.path));
      const imagePreviewEntry = isImageFile ? pane.imagePreviewCache.get(file.path) : null;
      const rows = !needsLiveDiff ? parseDiffLines(hunkInfo.lines) : fullDiffEntry?.rows ?? [];
      return el.child(
        v_flex()
          .p(5)
          .border_t(1)
          .border_color(p.border)
          .bg(p.crust)
          .child(
            h_flex()
              .pb(3)
              .mb(3)
              .items_center()
              .justify_between()
              .border_b(1)
              .border_color(p.border)
              .font_family(mono)
              .text_size(9.5)
              .text_color(p.dim)
              .child(
                div().child(
                  showImagePreview
                    ? "Image preview"
                    : !needsLiveDiff
                      ? `Topic diff hunk${hunkInfo.lineRange ? ` (${hunkInfo.lineRange})` : ""} · click any line to comment`
                      : "Full Git diff · click any line to comment",
                ),
              )
              .when(isSvgFile, (hdr) =>
                hdr.child(
                  div()
                    .id(`toggle-svg-mode-${diffKey}`)
                    .text_color(p.mauve)
                    .cursor_pointer()
                    .tooltip(showImagePreview ? "Switch to SVG source diff" : "Switch to SVG image preview")
                    .hover((s) => s.text_color(p.teal))
                    .on_mouse_down("left", stopPropagation)
                    .on_click((_e, cx) => pane.toggleSvgCodeMode(file.path, cx))
                    .child(showImagePreview ? "Show Code Diff" : "Show Image Preview"),
                ),
              )
              .when(!showImagePreview && !isSvgFile && hunkInfo.hasDiff, (hdr) =>
                hdr.child(
                  div()
                    .id(`toggle-full-${diffKey}`)
                    .text_color(p.teal)
                    .cursor_pointer()
                    .tooltip(forceFull ? "Switch back to topic diff hunk" : "Load full Git diff for this file")
                    .hover((s) => s.text_color(p.mauve))
                    .on_mouse_down("left", stopPropagation)
                    .on_click((_e, cx) => pane.toggleForceFullDiff(diffKey, file.path, cx))
                    .child(forceFull ? "Show Topic Hunk" : "Show Full File Diff"),
                ),
              ),
          )
          .when(showImagePreview, (d) =>
            d.child(
              renderImagePreviewBlock(
                { file, previewEntry: imagePreviewEntry, compact: true },
                ui,
              ),
            ),
          )
          .when(!showImagePreview && needsLiveDiff && (!fullDiffEntry || fullDiffEntry.loading), (d) =>
            d.child(div().py(4).font_family(mono).text_size(10).text_color(p.dim).child("Loading git diff…")),
          )
          .when(!showImagePreview && needsLiveDiff && Boolean(fullDiffEntry?.error), (d) =>
            d.child(div().py(4).font_family(mono).text_size(10).text_color(p.red).child(fullDiffEntry.error)),
          )
          .when(!showImagePreview && (!needsLiveDiff || (fullDiffEntry && !fullDiffEntry.loading && !fullDiffEntry.error)), (d) =>
            d.child(
              renderInteractiveDiffBlock(
                pane,
                {
                  diffKey,
                  topicId,
                  filePath: file.path,
                  rows,
                  threads: item.threads,
                },
                ui,
              ),
            ),
          ),
      );
    });
}

function topicCardBorderColor(pane, group, isExpanded, p) {
  const isCompactSelected = pane.compactSelectedKey === `topic::${group.id}`;
  return isCompactSelected
    ? p.mauve
    : isExpanded
      ? group.isUnattributed
        ? p.input
        : withAlpha(p.mauve, "77")
      : p.border;
}

/**
 * Render the header slice of a Change Topic card (direct child of `git-review-list`).
 */
function renderTopicHeaderSlice(pane, row, ui) {
  const { p, mono } = ui;
  const { group, topicIndex, isExpanded, hasBody } = row;
  const isCompactSelected = pane.compactSelectedKey === `topic::${group.id}`;
  const topicCommentKey = `topic-cmt::${group.id}`;

  const checkIcon = group.staged
    ? "check-square"
    : group.partiallyStaged
      ? "minus-square"
      : "square";
  const checkColor = group.staged ? p.green : group.partiallyStaged ? p.yellow : p.dim;
  const stageKey = formatKeyLabel(pane.keyMap.stage);
  const borderColor = topicCardBorderColor(pane, group, isExpanded, p);

  return v_flex()
    .id(`topic-card-${group.id}`)
    .w_full()
    .flex_none()
    .overflow_hidden()
    .when(topicIndex > 0, (el) => el.mt(5))
    .when(!hasBody, (el) => el.rounded(6).border_1())
    .when(hasBody, (el) => el.rounded_t(6).border_t(1).border_l(1).border_r(1))
    .border_color(borderColor)
    .bg(isExpanded ? withAlpha(p.mantle, "ee") : withAlpha(p.mantle, "88"))
    .child(
      h_flex()
        .id(`topic-hdr-${group.id}`)
        .min_h(30)
        .px(7)
        .py(4)
        .gap(6)
        .items_center()
        .justify_between()
        .when(isCompactSelected, (el) => el.bg(withAlpha(p.mauve, "20")))
        .cursor_pointer()
        .hover((s) => s.bg(p.hover))
        .on_click((_e, cx) => {
          pane.compactSelectedKey = `topic::${group.id}`;
          pane.toggleTopicExpand(group.id, cx);
        })
        .child(
          h_flex()
            .flex_1()
            .min_w(0)
            .gap(6)
            .items_center()
            .child(
              icon(isExpanded ? "chevron-down" : "chevron-right", 12).text_color(
                isExpanded ? p.mauve : p.dim,
              ),
            )
            .child(
              div()
                .id(`tchk-${group.id}`)
                .size(18)
                .flex_none()
                .flex()
                .items_center()
                .justify_center()
                .rounded(4)
                .text_color(checkColor)
                .tooltip(`${group.staged ? "Unstage all files in topic" : "Stage all files in topic"}${stageKey ? ` (${stageKey})` : ""}`)
                .hover((s) => s.bg(p.surface0).text_color(p.green))
                .on_mouse_down("left", stopPropagation)
                .on_click((_e, cx) => {
                  cx.stop_propagation();
                  pane.toggleStageTopic(group, cx);
                })
                .child(icon(checkIcon, 13)),
            )
            .child(
              div()
                .px(5)
                .py(1)
                .flex_none()
                .rounded(3)
                .border_1()
                .border_color(group.isUnattributed ? p.border : withAlpha(p.mauve, "55"))
                .bg(group.isUnattributed ? p.surface0 : withAlpha(p.mauve, "22"))
                .font_family(mono)
                .font_semibold()
                .text_size(9.5)
                .text_color(group.isUnattributed ? p.dim : p.mauve)
                .child(group.isUnattributed ? "Unattributed" : `Topic ${topicIndex + 1}`),
            )
            .child(
              div()
                .flex_1()
                .min_w(0)
                .font_semibold()
                .text_size(11.5)
                .text_color(group.isUnattributed ? p.subtext : p.text)
                .child(group.title),
            ),
        )
        .child(
          h_flex()
            .flex_none()
            .gap(6)
            .items_center()
            .font_family(mono)
            .text_size(10)
            .when(group.activeThreadCount > 0, (el) =>
              el.child(
                h_flex()
                  .px(5)
                  .h(17)
                  .gap(3)
                  .items_center()
                  .rounded_full()
                  .bg(withAlpha(p.yellow, "24"))
                  .border_1()
                  .border_color(withAlpha(p.yellow, "55"))
                  .text_color(p.yellow)
                  .font_semibold()
                  .child(icon("message-square", 9))
                  .child(String(group.activeThreadCount)),
              ),
            )
            .child(
              div()
                .px(4)
                .rounded(3)
                .bg(p.surface0)
                .text_color(p.subtext)
                .child(`${group.items.length}f`),
            )
            .child(renderStatPill(group.additions, group.deletions, p, { textSize: 10, showSlash: true }))
            .child(
              div()
                .id(`tcmt-btn-${group.id}`)
                .size(18)
                .flex()
                .items_center()
                .justify_center()
                .rounded(3)
                .text_color(p.dim)
                .cursor_pointer()
                .tooltip("Add review comment on this topic")
                .hover((s) => s.bg(p.surface0).text_color(p.mauve))
                .on_mouse_down("left", stopPropagation)
                .on_click((_e, cx) => {
                  cx.stop_propagation();
                  pane.expandedTopics.add(group.id);
                  pane.openComposer({ key: topicCommentKey, topicId: group.id }, cx);
                })
                .child(icon("message-square", 10)),
            )
            .when(!group.isUnattributed, (el) =>
              el.child(
                div()
                  .id(`tdel-btn-${group.id}`)
                  .size(18)
                  .flex()
                  .items_center()
                  .justify_center()
                  .rounded(3)
                  .text_color(p.dim)
                  .cursor_pointer()
                  .tooltip("Remove topic (files move to Unattributed)")
                  .hover((s) => s.bg(p.surface0).text_color(p.red))
                  .on_mouse_down("left", stopPropagation)
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    pane.deleteTopic(group.id, cx);
                  })
                  .child(icon("x", 10)),
              ),
            ),
        ),
    );
}

/**
 * Render the metadata/threads slice of an expanded Change Topic card (direct child of `git-review-list`).
 */
function renderTopicMetaSlice(pane, row, ui) {
  const { p, mono, nowMs } = ui;
  const { group, isLastInTopic } = row;
  const topicCommentKey = `topic-cmt::${group.id}`;
  const borderColor = topicCardBorderColor(pane, group, true, p);

  return h_flex()
    .id(`topic-meta-${group.id}`)
    .w_full()
    .flex_none()
    .pl(12)
    .pr(6)
    .pt(2)
    .pb(isLastInTopic ? 6 : 5)
    .gap(8)
    .bg(withAlpha(p.mantle, "ee"))
    .border_l(1)
    .border_r(1)
    .when(isLastInTopic, (el) => el.border_b(1).rounded_b(6))
    .border_color(borderColor)
    .child(div().w(1).flex_none().bg(p.border))
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .gap(5)
        .when(Boolean(group.rationale || group.agentName), (r) =>
          r.child(
            h_flex()
              .w_full()
              .items_start()
              .justify_between()
              .gap(8)
              .px(2)
              .when(Boolean(group.rationale), (rt) =>
                rt.child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .text_size(11)
                    .text_color(p.subtext)
                    .child(group.rationale),
                ),
              )
              .when(Boolean(group.agentName), (ag) =>
                ag.child(
                  h_flex()
                    .flex_none()
                    .gap(4)
                    .font_family(mono)
                    .text_size(9.5)
                    .text_color(p.dim)
                    .child(div().text_color(p.mauve).font_semibold().child(group.agentName))
                    .when(Boolean(formatRelativeTime(group.timestamp, nowMs)), (tm) =>
                      tm
                        .child(div().child("•"))
                        .child(div().child(formatRelativeTime(group.timestamp, nowMs))),
                    ),
                ),
              ),
          ),
        )
        .when(group.isUnattributed && group.items.length > 0, (u) =>
          u.child(
            h_flex()
              .px(2)
              .child(
                h_flex()
                  .id("group-unattributed-btn")
                  .h(20)
                  .px(7)
                  .gap(4)
                  .items_center()
                  .rounded(4)
                  .border_1()
                  .border_color(withAlpha(p.mauve, "55"))
                  .bg(withAlpha(p.mauve, "1f"))
                  .font_family(mono)
                  .text_size(9.5)
                  .text_color(p.mauve)
                  .cursor_pointer()
                  .tooltip("Create a Change Topic from these unattributed files")
                  .hover((s) => s.bg(withAlpha(p.mauve, "33")))
                  .on_mouse_down("left", stopPropagation)
                  .on_click(() =>
                    pane.openAddTopicModal(group.items.map((it) => it.filePath)),
                  )
                  .child(icon("plus", 9))
                  .child("Group into Topic"),
              ),
          ),
        )
        .when(pane.composerTarget?.key === topicCommentKey, (c) =>
          c.child(renderInlineComposer(pane, topicCommentKey, ui)),
        )
        .children(
          group.topicThreads
            .map((t) => renderThreadCard(pane, t, `tp-${group.id}`, ui))
            .filter(Boolean),
        ),
    );
}

/**
 * Render a single file slice of an expanded Change Topic card (direct child of `git-review-list`).
 */
function renderTopicFileSlice(pane, row, ui) {
  const { p } = ui;
  const { group, item, isFirstInBody, isLastInTopic } = row;
  const borderColor = topicCardBorderColor(pane, group, true, p);

  return h_flex()
    .id(`topic-file-slot-${group.id}::${item.filePath}`)
    .w_full()
    .flex_none()
    .pl(12)
    .pr(6)
    .pt(isFirstInBody ? 2 : 0)
    .pb(isLastInTopic ? 6 : 5)
    .gap(8)
    .bg(withAlpha(p.mantle, "ee"))
    .border_l(1)
    .border_r(1)
    .when(isLastInTopic, (el) => el.border_b(1).rounded_b(6))
    .border_color(borderColor)
    .child(div().w(1).flex_none().bg(p.border))
    .child(
      div()
        .flex_1()
        .min_w(0)
        .child(renderFileItemRow(pane, { topicId: group.id, item }, ui)),
    );
}

/**
 * Render a flattened Compact Mode list row descriptor (direct child of `git-review-list`).
 * @param {any} pane
 * @param {any} row
 * @param {import("./primitives.js").UiThemeContext} ui
 */
export function renderCompactListRow(pane, row, ui) {
  if (row.kind === "topic-header") return renderTopicHeaderSlice(pane, row, ui);
  if (row.kind === "topic-meta") return renderTopicMetaSlice(pane, row, ui);
  if (row.kind === "topic-file") return renderTopicFileSlice(pane, row, ui);
  return renderByFileRow(pane, row.file, ui);
}

/**
 * Render a file row in By-File view mode.
 * @param {any} pane
 * @param {any} file
 * @param {import("./primitives.js").UiThemeContext} ui
 */
export function renderByFileRow(pane, file, ui) {
  const fileTopics = pane.reviewDoc.topics.filter((t) =>
    t.files.some((tf) => tf.filePath === file.path),
  );
  const fileThreads = pane.reviewDoc.threads.filter((t) => t.filePath === file.path);
  const summaryText = fileTopics.map((t) => t.title).join(" · ");

  return renderFileItemRow(
    pane,
    {
      topicId: "file",
      item: {
        filePath: file.path,
        gitFile: file,
        summary: summaryText,
        lineRange: "",
        diffHunk: "",
        threads: fileThreads,
      },
    },
    ui,
  );
}
