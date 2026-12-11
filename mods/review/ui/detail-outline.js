// Stateless Detail Mode left file/topic outline sidebar renderer.
import { div } from "gpui-kit";
import { h_flex, v_flex, Scrollbar } from "gpui-base";
import { formatKeyLabel, isFileReviewed, withAlpha } from "../model.js";
import { icon, statusBadgeColors, stopPropagation } from "./primitives.js";

/**
 * Render the Detail Mode left sidebar listing topics & files (or flat files in FILE mode).
 * @param {any} pane
 * @param {{
 *   topicGroups: any[],
 *   detailEntries: any[],
 *   activeEntry: any,
 *   diffRowsByPath: Map<string, any[]>,
 *   filesPaneActive: boolean,
 * }} state
 * @param {import("./primitives.js").UiThemeContext} ui
 */
export function renderDetailOutline(pane, {
  detailEntries,
  detailOutlineRows,
  activeEntry,
  diffRowsByPath,
  filesPaneActive,
}, ui) {
  const { p, mono } = ui;

  const revKey = formatKeyLabel(pane.keyMap.reviewed);

  const renderOutlineRow = (entry) => {
    const file = entry.gitFile;
    const isActiveFile = activeEntry?.key === entry.key;
    const isOutlineSelected =
      (pane.detailOutlineSelectedKey ?? activeEntry?.key) === entry.key;
    const loadedRows = diffRowsByPath.get(file.path) ?? null;
    const reviewed = isFileReviewed(pane.reviewDoc, file, loadedRows);
    const badge = statusBadgeColors(file.status, p);
    const activeThreads = entry.threads.filter((t) => t.status !== "resolved");

    return h_flex()
      .id(`out-row-${entry.key}`)
      .w_full()
      .flex_none()
      .min_h(26)
      .px(6)
      .py(3)
      .gap(5)
      .items_center()
      .justify_between()
      .rounded(4)
      .border_l(2)
      .border_color(
        isOutlineSelected
          ? p.mauve
          : isActiveFile
            ? withAlpha(p.mauve, "55")
            : "#00000000",
      )
      .bg(
        isOutlineSelected
          ? withAlpha(p.mauve, "1e")
          : isActiveFile
            ? withAlpha(p.surface0, "66")
            : "#00000000",
      )
      .cursor_pointer()
      .hover((s) => s.bg(isOutlineSelected ? withAlpha(p.mauve, "28") : p.hover))
      .on_click((_e, cx) => {
        pane.detailFocusPane = "FILES";
        pane.selectDetailEntry(entry, cx);
      })
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .gap(5)
          .items_center()
          .child(
            div()
              .w(15)
              .h(15)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(3)
              .bg(badge.bg)
              .font_family(mono)
              .text_size(9)
              .font_bold()
              .text_color(badge.fg)
              .child(file.status),
          )
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .child(
                div()
                  .truncate()
                  .font_family(mono)
                  .text_size(10.5)
                  .when(isOutlineSelected || isActiveFile, (el) => el.font_semibold().text_color(p.text))
                  .when(!isOutlineSelected && !isActiveFile, (el) => el.text_color(reviewed ? p.dim : p.text))
                  .child(file.name),
              )
              .when(Boolean(file.dir), (el) =>
                el.child(
                  div()
                    .truncate()
                    .font_family(mono)
                    .text_size(9)
                    .text_color(p.dim)
                    .child(file.dir),
                ),
              ),
          ),
      )
      .child(
        h_flex()
          .flex_none()
          .gap(4)
          .items_center()
          .font_family(mono)
          .text_size(9)
          .when(activeThreads.length > 0, (el) =>
            el.child(
              h_flex()
                .px(3)
                .gap(2)
                .items_center()
                .rounded(3)
                .bg(withAlpha(p.yellow, "22"))
                .text_color(p.yellow)
                .child(icon("message-square", 8))
                .child(String(activeThreads.length)),
            ),
          )
          .child(
            h_flex()
              .gap(1)
              .child(div().text_color(p.green).child(`+${file.additions}`))
              .child(div().text_color(p.red).child(`-${file.deletions}`)),
          )
          .child(
            div()
              .id(`out-rev-${entry.key}`)
              .size(18)
              .flex_none()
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
          ),
      );
  };

  const outlineChildren = (detailOutlineRows ?? []).map((row) => {
    if (row.kind === "topic") {
      const { group, topicIndex: ti, entries: groupEntries, isExpanded, isFirst } = row;
      const isTopicSelected = pane.detailOutlineSelectedKey === row.key;
      const reviewedInGroup = groupEntries.filter((e) =>
        isFileReviewed(pane.reviewDoc, e.gitFile, diffRowsByPath.get(e.filePath) ?? null),
      ).length;

      return h_flex()
        .id(`out-tpc-${group.id}`)
        .w_full()
        .flex_none()
        .when(!isFirst, (el) => el.mt(4))
        .px(5)
        .py(3)
        .gap(5)
        .items_center()
        .justify_between()
        .rounded(4)
        .border_l(2)
        .border_color(isTopicSelected ? p.mauve : "#00000000")
        .bg(isTopicSelected ? withAlpha(p.mauve, "24") : withAlpha(p.surface0, "88"))
        .cursor_pointer()
        .hover((s) => s.bg(isTopicSelected ? withAlpha(p.mauve, "30") : p.hover))
        .on_click((_e, cx) => {
          pane.detailFocusPane = "FILES";
          pane.detailOutlineSelectedKey = row.key;
          pane.forceRevealDetail = true;
          pane.toggleTopicExpand(group.id, cx);
        })
        .child(
          h_flex()
            .flex_1()
            .min_w(0)
            .gap(5)
            .items_center()
            .child(
              icon(isExpanded ? "chevron-down" : "chevron-right", 10).text_color(
                isExpanded ? p.mauve : p.dim,
              ),
            )
            .child(
              div()
                .px(4)
                .py(0.5)
                .flex_none()
                .rounded(3)
                .bg(group.isUnattributed ? p.mantle : withAlpha(p.mauve, "24"))
                .font_family(mono)
                .text_size(8.5)
                .font_semibold()
                .text_color(group.isUnattributed ? p.dim : p.mauve)
                .child(group.isUnattributed ? "Other" : `T${ti + 1}`),
            )
            .child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .text_size(10.5)
                .font_semibold()
                .text_color(group.isUnattributed ? p.subtext : p.text)
                .child(group.title),
            ),
        )
        .child(
          div()
            .flex_none()
            .font_family(mono)
            .text_size(9)
            .text_color(reviewedInGroup === groupEntries.length ? p.teal : p.dim)
            .child(`${reviewedInGroup}/${groupEntries.length}`),
        );
    }
    return renderOutlineRow(row.entry);
  });

  return v_flex()
    .w(265)
    .flex_none()
    .h_full()
    .min_h(0)
    .bg(p.mantle)
    .rounded(6)
    .border_1()
    .border_color(filesPaneActive ? p.mauve : p.border)
    .overflow_hidden()
    .on_mouse_down("left", (_e, cx) => {
      if (pane.detailFocusPane !== "FILES") {
        pane.detailFocusPane = "FILES";
        cx.notify();
      }
    })
    .child(
      h_flex()
        .h(22)
        .flex_none()
        .px(8)
        .items_center()
        .justify_between()
        .bg(filesPaneActive ? withAlpha(p.mauve, "1c") : withAlpha(p.surface0, "66"))
        .border_b(1)
        .border_color(filesPaneActive ? withAlpha(p.mauve, "55") : p.border)
        .font_family(mono)
        .text_size(9.5)
        .child(
          div()
            .font_semibold()
            .text_color(filesPaneActive ? p.mauve : p.dim)
            .child(pane.viewMode === "TOPIC" ? "Topics & Files" : "Files"),
        )
        .child(
          div()
            .text_size(9)
            .text_color(filesPaneActive ? p.text : p.dim)
            .child(`${detailEntries.length}`),
        ),
    )
    .child(
      div()
        .flex_1()
        .min_h(0)
        .relative()
        .child(
          v_flex()
            .id("detail-outline-list")
            .track_scroll(pane.outlineScroll)
            .absolute()
            .inset_0()
            .overflow_y_scroll()
            .p(5)
            .gap(2)
            .children(outlineChildren)
            .when(outlineChildren.length === 0, (el) =>
              el.child(
                div()
                  .py(18)
                  .px(8)
                  .font_family(mono)
                  .text_size(10.5)
                  .text_color(p.dim)
                  .child(
                    pane.files.length > 0
                      ? "No files match filter."
                      : "Working tree clean.",
                  ),
              ),
            ),
        )
        .child(Scrollbar.vertical("detail-outline-list").absolute().inset_0()),
    );
}
