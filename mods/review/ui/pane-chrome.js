// Stateless pane chrome renderers: top toolbar, search/filter bar, discard/error banners, and footer.
import { div } from "gpui-kit";
import { h_flex, Input } from "gpui-base";
import { formatKeyLabel, withAlpha } from "../model.js";
import { icon, stopPropagation } from "./primitives.js";

/**
 * Render the top pane header with [Topics | Files] toggle, branch/reviewed badges, and quick actions.
 * @param {any} pane
 * @param {{
 *   loc: any,
 *   counts: any,
 *   reviewStats: { reviewed: number, total: number },
 *   topicGroups: any[],
 *   visibleFiles: any[],
 *   isDetail: boolean,
 *   isZoomed: boolean,
 *   hasDirtyFiles: boolean,
 *   hasStaged: boolean,
 *   allStaged: boolean,
 * }} state
 * @param {import("./primitives.js").UiThemeContext} ui
 */
export function renderPaneHeader(pane, {
  loc,
  counts,
  reviewStats,
  topicGroups,
  visibleFiles,
  isDetail,
  isZoomed,
  hasDirtyFiles,
  hasStaged,
  allStaged,
}, ui) {
  const { p, mono } = ui;

  const modePill = (mode, label, iconName, tip) => {
    const active = pane.viewMode === mode;
    return h_flex()
      .id(`mode-${mode}`)
      .h(20)
      .px(6)
      .gap(4)
      .items_center()
      .rounded(4)
      .cursor_pointer()
      .tooltip(tip)
      .when(active, (el) => el.bg(p.selected).text_color(p.mauve).font_bold())
      .when(!active, (el) => el.text_color(p.dim).hover((s) => s.text_color(p.text)))
      .on_mouse_down("left", stopPropagation)
      .on_click((_e, cx) => {
        pane.viewMode = mode;
        cx.notify();
      })
      .child(icon(iconName, 10))
      .child(label);
  };

  const headerIconBtn = (id, iconName, color, onClick, spinning = false, tip = "") =>
    div()
      .id(id)
      .size(23)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(5)
      .text_color(color ?? p.subtext)
      .cursor_pointer()
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .hover((s) => s.bg(p.hover).text_color(p.text))
      .on_mouse_down("left", stopPropagation)
      .on_click(onClick)
      .child(spinning ? icon(iconName, 12).spin(900) : icon(iconName, 12));

  const toggleDetailKey = formatKeyLabel(pane.keyMap.toggleDetail);
  const commitKey = formatKeyLabel(isDetail ? pane.keyMap.commitDetail : pane.keyMap.commitCompact);
  const detailTip = `${isDetail ? "Switch to Compact Mode" : "Switch to 2-Pane Detail Mode"}${toggleDetailKey ? ` (${toggleDetailKey})` : ""}`;
  const commitTip = !hasDirtyFiles
    ? "No uncommitted changes to commit"
    : `${hasStaged ? `Commit ${counts.staged} staged file${counts.staged === 1 ? "" : "s"}` : "Open Commit Changes dialog"}${commitKey ? ` (${commitKey})` : ""}`;

  return h_flex()
    .h(36)
    .flex_none()
    .px(8)
    .gap(6)
    .items_center()
    .justify_between()
    .bg(withAlpha(p.surface0, "66"))
    .border_b(1)
    .border_color(p.border)
    .font_family(mono)
    .child(
      h_flex()
        .flex_1()
        .min_w(0)
        .gap(6)
        .items_center()
        .child(icon("git-compare-arrows", 14).text_color(p.mauve))
        .child(
          h_flex()
            .p(1.5)
            .gap(1)
            .flex_none()
            .items_center()
            .rounded(5)
            .bg(p.mantle)
            .border_1()
            .border_color(p.border)
            .text_size(10)
            .child(modePill("TOPIC", "Topics", "layers", "Group changes by Change Topic"))
            .child(modePill("FILE", "Files", "file-text", "Flat list of changed files")),
        )
        .when(Boolean(pane.branch), (el) =>
          el.child(
            h_flex()
              .px(5)
              .py(1)
              .gap(3)
              .min_w(0)
              .items_center()
              .rounded(4)
              .bg(withAlpha(p.teal, "1f"))
              .border_1()
              .border_color(withAlpha(p.teal, "44"))
              .text_size(9.5)
              .text_color(p.teal)
              .child(icon("git-branch", 10))
              .child(div().max_w(88).truncate().child(pane.branch)),
          ),
        )
        .when(reviewStats.total > 0, (el) =>
          el.child(
            h_flex()
              .px(5)
              .py(1)
              .gap(3)
              .flex_none()
              .items_center()
              .rounded(4)
              .bg(
                reviewStats.reviewed === reviewStats.total
                  ? withAlpha(p.green, "22")
                  : withAlpha(p.surface0, "cc"),
              )
              .border_1()
              .border_color(
                reviewStats.reviewed === reviewStats.total
                  ? withAlpha(p.green, "55")
                  : p.border,
              )
              .text_size(9.5)
              .text_color(
                reviewStats.reviewed === reviewStats.total ? p.green : p.subtext,
              )
              .child(icon("check", 9))
              .child(`${reviewStats.reviewed}/${reviewStats.total}`),
          ),
        ),
    )
    .child(
      h_flex()
        .flex_none()
        .gap(3)
        .items_center()
        .child(
          h_flex()
            .id("hdr-detail-toggle")
            .h(22)
            .px(6)
            .gap(4)
            .items_center()
            .rounded(5)
            .border_1()
            .border_color(isDetail ? withAlpha(p.teal, "66") : p.border)
            .bg(isDetail ? withAlpha(p.teal, "22") : p.surface0)
            .text_size(10)
            .font_semibold()
            .text_color(isDetail ? p.teal : p.subtext)
            .cursor_pointer()
            .tooltip(detailTip)
            .hover((s) => s.bg(isDetail ? withAlpha(p.teal, "34") : p.hover).text_color(p.text))
            .on_mouse_down("left", stopPropagation)
            .on_click((_e, cx) => pane.toggleDetailMode(loc, cx))
            .child(icon("columns-2", 10))
            .child(isDetail ? (isZoomed ? "Detail (Zoom)" : "Detail") : "Compact"),
        )
        .child(
          h_flex()
            .id("hdr-add-topic")
            .h(22)
            .px(6)
            .gap(3)
            .items_center()
            .rounded(5)
            .border_1()
            .border_color(withAlpha(p.mauve, "66"))
            .bg(withAlpha(p.mauve, "24"))
            .text_size(10)
            .font_semibold()
            .text_color(p.mauve)
            .cursor_pointer()
            .tooltip("Create a new Change Topic")
            .hover((s) => s.bg(withAlpha(p.mauve, "38")))
            .on_mouse_down("left", stopPropagation)
            .on_click(() => pane.openAddTopicModal())
            .child(icon("plus", 10))
            .child("Topic"),
        )
        .child(
          h_flex()
            .id("hdr-open-commit")
            .h(22)
            .px(7)
            .gap(4)
            .items_center()
            .rounded(5)
            .border_1()
            .border_color(
              !hasDirtyFiles
                ? p.border
                : hasStaged
                  ? withAlpha(p.green, "66")
                  : p.input,
            )
            .bg(
              !hasDirtyFiles
                ? p.surface0
                : hasStaged
                  ? withAlpha(p.green, "24")
                  : p.surface0,
            )
            .text_size(10)
            .font_semibold()
            .text_color(!hasDirtyFiles ? p.dim : hasStaged ? p.green : p.text)
            .tooltip(commitTip)
            .when(hasDirtyFiles, (el) =>
              el.cursor_pointer().hover((s) => s.bg(hasStaged ? withAlpha(p.green, "38") : p.hover)),
            )
            .on_mouse_down("left", stopPropagation)
            .on_click(() => {
              if (hasDirtyFiles) pane.openCommitModal();
            })
            .child(icon("git-commit", 11))
            .child(hasStaged ? `Commit (${counts.staged})` : "Commit…")
            .when(counts.unresolvedTotal > 0 && hasDirtyFiles, (el) =>
              el.child(icon("alert-triangle", 9).text_color(p.yellow)),
            ),
        )
        .child(
          headerIconBtn(
            "hdr-expand-all",
            "chevrons-up-down",
            null,
            (_e, cx) => pane.toggleExpandAll(topicGroups, visibleFiles, cx),
            false,
            pane.viewMode === "TOPIC" ? "Expand or collapse all topics" : "Expand or collapse all file diffs",
          ),
        )
        .child(
          headerIconBtn(
            "hdr-stage-all",
            "check-check",
            allStaged ? p.green : null,
            (_e, cx) => pane.toggleStageAll(cx),
            false,
            allStaged ? "Unstage all changes" : "Stage all changes",
          ),
        )
        .child(
          headerIconBtn(
            "hdr-refresh",
            "refresh",
            pane.loading ? p.mauve : null,
            (_e, cx) => pane.refresh(cx, true),
            pane.loading,
            "Refresh git status and review state",
          ),
        ),
    );
}

/**
 * Render the search input and All/Unreviewed/Staged/Unstaged/Open filter pill bar.
 * @param {any} pane
 * @param {{ counts: any, reviewStats: { reviewed: number, total: number } }} state
 * @param {import("./primitives.js").UiThemeContext} ui
 */
export function renderFilterSearchBar(pane, { counts, reviewStats }, ui) {
  const { p, mono } = ui;

  const filterPill = (value, label, tip) => {
    const active = pane.filter === value;
    return div()
      .id(`flt-${value.toLowerCase()}`)
      .px(6)
      .py(2)
      .rounded(4)
      .cursor_pointer()
      .tooltip(tip)
      .when(active, (el) => el.bg(p.selected).text_color(p.text).font_semibold())
      .when(!active, (el) => el.text_color(p.dim).hover((s) => s.text_color(p.subtext)))
      .on_mouse_down("left", stopPropagation)
      .on_click((_e, cx) => {
        if (pane.filter !== value) {
          pane.filter = value;
          cx.notify();
        }
      })
      .child(label);
  };

  return h_flex()
    .flex_none()
    .px(8)
    .py(6)
    .gap(6)
    .items_center()
    .bg(p.mantle)
    .border_b(1)
    .border_color(p.border)
    .child(
      h_flex()
        .id("search-box")
        .flex_1()
        .min_w(0)
        .h(24)
        .px(7)
        .gap(5)
        .items_center()
        .rounded(5)
        .bg(p.surface0)
        .border_1()
        .border_color(pane.searchFocused ? p.mauve : p.border)
        .font_family(mono)
        .cursor_text()
        .on_mouse_down("left", stopPropagation)
        .child(icon("search", 11).text_color(p.dim))
        .child(Input.new(pane.searchInput).flex_1().h_full().text_size(11).text_color(p.text))
        .when(Boolean(pane.query), (el) =>
          el.child(
            div()
              .id("search-clear")
              .size(15)
              .flex()
              .items_center()
              .justify_center()
              .rounded(3)
              .text_color(p.dim)
              .cursor_pointer()
              .tooltip("Clear search filter")
              .hover((s) => s.text_color(p.text))
              .on_mouse_down("left", stopPropagation)
              .on_click((_e, cx) => {
                pane.query = "";
                pane.searchInput.set_value("");
                cx.notify();
              })
              .child(icon("x", 9)),
          ),
        ),
    )
    .child(
      h_flex()
        .flex_none()
        .p(2)
        .gap(1)
        .items_center()
        .rounded(5)
        .bg(withAlpha(p.surface0, "99"))
        .border_1()
        .border_color(p.border)
        .font_family(mono)
        .text_size(10)
        .child(filterPill("ALL", "All", "Show all changed files"))
        .child(
          filterPill(
            "UNREVIEWED",
            `Unreviewed${reviewStats.total - reviewStats.reviewed > 0 ? ` (${reviewStats.total - reviewStats.reviewed})` : ""}`,
            "Show files not yet marked reviewed",
          ),
        )
        .child(filterPill("STAGED", "Staged", "Show staged files"))
        .child(filterPill("UNSTAGED", "Unstaged", "Show unstaged files"))
        .child(
          filterPill(
            "OPEN",
            `Open${counts.draft + counts.open + counts.addressed > 0 ? ` (${counts.draft + counts.open + counts.addressed})` : ""}`,
            "Show files with active review threads",
          ),
        ),
    );
}

/**
 * Render the pending discard confirmation banner when active.
 * @param {any} pane
 * @param {import("./primitives.js").UiThemeContext} ui
 */
export function renderDiscardBanner(pane, ui) {
  if (!pane.pendingDiscard) return null;
  const { p, mono } = ui;

  return h_flex()
    .flex_none()
    .px(10)
    .py(6)
    .gap(8)
    .items_center()
    .justify_between()
    .bg(withAlpha(p.red, "24"))
    .border_b(1)
    .border_color(withAlpha(p.red, "66"))
    .font_family(mono)
    .text_size(10.5)
    .child(
      h_flex()
        .flex_1()
        .min_w(0)
        .gap(6)
        .items_center()
        .text_color(p.red)
        .child(icon("alert-triangle", 12))
        .child(
          div()
            .truncate()
            .child(`Discard changes in ${pane.pendingDiscard.label}?`),
        ),
    )
    .child(
      h_flex()
        .flex_none()
        .gap(5)
        .items_center()
        .child(
          div()
            .id("discard-confirm-btn")
            .px(8)
            .py(2)
            .rounded(4)
            .bg(p.red)
            .text_color(p.crust)
            .font_semibold()
            .cursor_pointer()
            .tooltip("Permanently discard these changes (y / Enter)")
            .hover((s) => s.opacity(0.9))
            .on_mouse_down("left", stopPropagation)
            .on_click((_e, cx) => pane.confirmDiscard(cx))
            .child("Discard (y / Enter)"),
        )
        .child(
          div()
            .id("discard-cancel-btn")
            .px(7)
            .py(2)
            .rounded(4)
            .bg(p.surface0)
            .border_1()
            .border_color(p.border)
            .text_color(p.subtext)
            .cursor_pointer()
            .tooltip("Keep changes (Esc)")
            .hover((s) => s.text_color(p.text))
            .on_mouse_down("left", stopPropagation)
            .on_click((_e, cx) => {
              pane.pendingDiscard = null;
              cx.notify();
            })
            .child("Cancel (Esc)"),
        ),
    );
}

/**
 * Render the dismissible action error banner when present.
 * @param {any} pane
 * @param {import("./primitives.js").UiThemeContext} ui
 */
export function renderActionErrorBanner(pane, ui) {
  if (!pane.actionError) return null;
  const { p, mono } = ui;

  return h_flex()
    .flex_none()
    .px(10)
    .py(4)
    .items_center()
    .justify_between()
    .bg(withAlpha(p.red, "20"))
    .border_b(1)
    .border_color(withAlpha(p.red, "4d"))
    .font_family(mono)
    .text_size(10.5)
    .text_color(p.red)
    .child(div().flex_1().truncate().child(pane.actionError))
    .child(
      div()
        .id("dismiss-err")
        .cursor_pointer()
        .tooltip("Dismiss error")
        .on_click((_e, cx) => {
          pane.actionError = null;
          cx.notify();
        })
        .child(icon("x", 11)),
    );
}

/**
 * Render the compact status footer (staged/unstaged/resolved/topics).
 * @param {any} pane
 * @param {any} counts
 * @param {import("./primitives.js").UiThemeContext} ui
 */
export function renderPaneFooter(pane, counts, ui) {
  const { p, mono } = ui;

  return h_flex()
    .h(22)
    .flex_none()
    .px(10)
    .items_center()
    .justify_between()
    .bg(p.crust)
    .border_t(1)
    .border_color(p.border)
    .font_family(mono)
    .text_size(9.5)
    .text_color(p.dim)
    .child(
      h_flex()
        .gap(6)
        .items_center()
        .child(
          h_flex()
            .gap(3)
            .child("Staged:")
            .child(div().font_bold().text_color(p.green).child(String(counts.staged))),
        )
        .child(div().child("•"))
        .child(
          h_flex()
            .gap(3)
            .child("Unstaged:")
            .child(div().font_bold().text_color(p.yellow).child(String(counts.unstaged))),
        ),
    )
    .child(
      h_flex()
        .gap(8)
        .items_center()
        .when(counts.resolved > 0, (el) =>
          el.child(
            div()
              .id("toggle-resolved-btn")
              .text_color(pane.showResolvedThreads ? p.teal : p.dim)
              .cursor_pointer()
              .tooltip(pane.showResolvedThreads ? "Hide resolved review threads" : "Show resolved review threads")
              .hover((s) => s.text_color(p.text))
              .on_click((_e, cx) => {
                pane.showResolvedThreads = !pane.showResolvedThreads;
                cx.notify();
              })
              .child(pane.showResolvedThreads ? "Hide resolved" : `${counts.resolved} resolved`),
          ),
        )
        .child(
          h_flex()
            .gap(3)
            .child("Topics:")
            .child(div().font_bold().text_color(p.mauve).child(String(counts.topics))),
        ),
    );
}
