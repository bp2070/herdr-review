// Stateless inline comment composer and review thread card renderers.
import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { formatRelativeTime, withAlpha } from "../model.js";
import { icon, stopPropagation, threadStatusStyle } from "./primitives.js";

/**
 * Render the inline draft comment/reply composer when active for `keyPrefix`.
 * @param {any} pane
 * @param {string} keyPrefix
 * @param {import("./primitives.js").UiThemeContext} ui
 */
export function renderInlineComposer(pane, keyPrefix, ui) {
  const target = pane.composerTarget;
  if (!target || target.key !== keyPrefix) return null;
  const { p, mono } = ui;
  const canSave = Boolean(pane.composerText.trim());

  return v_flex()
    .id(`composer-${keyPrefix}`)
    .w_full()
    .mt(4)
    .mb(4)
    .p(6)
    .gap(6)
    .rounded(5)
    .bg(p.mantle)
    .border_1()
    .border_color(p.mauve)
    .on_mouse_down("left", stopPropagation)
    .on_click(stopPropagation)
    .child(
      h_flex()
        .items_center()
        .justify_between()
        .font_family(mono)
        .text_size(9.5)
        .text_color(p.mauve)
        .child(
          div().child(
            target.threadId
              ? "Reply to thread (queues as Draft)"
              : target.lineRange
                ? `Comment on ${target.filePath || ""} (${target.lineRange})`
                : target.filePath
                  ? `Comment on ${target.filePath}`
                  : "Comment on Topic",
          ),
        )
        .child(
          div()
            .id(`comp-cancel-x-${keyPrefix}`)
            .text_color(p.dim)
            .cursor_pointer()
            .tooltip("Cancel comment (Esc)")
            .hover((s) => s.text_color(p.text))
            .on_click((_e, cx) => pane.closeComposer(cx))
            .child("Esc"),
        ),
    )
    .child(
      h_flex()
        .gap(6)
        .items_center()
        .child(
          div()
            .id(`comp-input-${keyPrefix}`)
            .flex_1()
            .min_w(0)
            .h(26)
            .px(7)
            .flex()
            .items_center()
            .rounded(4)
            .bg(p.surface0)
            .border_1()
            .border_color(pane.composerFocused ? p.mauve : p.input)
            .child(Input.new(pane.commentInput).h_full().text_size(11.5).text_color(p.text)),
        )
        .child(
          h_flex()
            .id(`comp-save-${keyPrefix}`)
            .h(26)
            .px(8)
            .items_center()
            .rounded(4)
            .bg(canSave ? p.mauve : p.surface0)
            .text_color(canSave ? p.mauveFg : p.dim)
            .font_family(mono)
            .text_size(10.5)
            .font_semibold()
            .tooltip("Save as draft review comment (Enter)")
            .when(canSave, (el) => el.cursor_pointer())
            .on_click((_e, cx) => pane.saveInlineComment(cx))
            .child("Add Draft"),
        ),
    );
}

/**
 * Render an individual review thread card with reply/resolve/delete controls.
 * @param {any} pane
 * @param {any} thread
 * @param {string} scopePrefix
 * @param {import("./primitives.js").UiThemeContext} ui
 */
export function renderThreadCard(pane, thread, scopePrefix, ui) {
  if (thread.status === "resolved" && !pane.showResolvedThreads) return null;
  const { p, mono, nowMs } = ui;
  const st = threadStatusStyle(thread.status, p);
  const replyKey = `reply::${scopePrefix}::${thread.id}`;

  return v_flex()
    .id(`thr-${scopePrefix}-${thread.id}`)
    .w_full()
    .mt(3)
    .p(6)
    .gap(4)
    .rounded(5)
    .bg(p.mantle)
    .border_1()
    .border_color(st.border)
    .on_click(stopPropagation)
    .child(
      h_flex()
        .items_center()
        .justify_between()
        .font_family(mono)
        .text_size(9.5)
        .child(
          h_flex()
            .gap(5)
            .items_center()
            .child(icon("message-square", 10).text_color(st.fg))
            .child(
              div()
                .px(4)
                .py(0.5)
                .rounded(3)
                .bg(st.bg)
                .border_1()
                .border_color(st.border)
                .font_bold()
                .text_color(st.fg)
                .child(st.label),
            )
            .when(Boolean(thread.lineRange), (el) =>
              el.child(div().text_color(p.subtext).child(thread.lineRange)),
            )
            .child(div().text_color(p.dim).child(formatRelativeTime(thread.updatedAt, nowMs))),
        )
        .child(
          h_flex()
            .gap(6)
            .items_center()
            .child(
              h_flex()
                .id(`thr-reply-${scopePrefix}-${thread.id}`)
                .px(4)
                .py(1)
                .gap(3)
                .items_center()
                .rounded(3)
                .text_color(p.mauve)
                .cursor_pointer()
                .tooltip("Reply to this review thread")
                .hover((s) => s.bg(withAlpha(p.mauve, "20")))
                .on_mouse_down("left", stopPropagation)
                .on_click((_e, cx) =>
                  pane.openComposer(
                    {
                      key: replyKey,
                      threadId: thread.id,
                      topicId: thread.topicId || "",
                      filePath: thread.filePath || "",
                      lineRange: thread.lineRange || "",
                    },
                    cx,
                  ),
                )
                .child(icon("corner-down-right", 9))
                .child("Reply"),
            )
            .when(thread.status !== "resolved", (el) =>
              el.child(
                h_flex()
                  .id(`thr-resolve-${scopePrefix}-${thread.id}`)
                  .px(4)
                  .py(1)
                  .gap(3)
                  .items_center()
                  .rounded(3)
                  .text_color(p.green)
                  .cursor_pointer()
                  .tooltip("Mark review thread resolved")
                  .hover((s) => s.bg(withAlpha(p.green, "20")))
                  .on_mouse_down("left", stopPropagation)
                  .on_click((_e, cx) => pane.setThreadStatus(thread.id, "resolved", cx))
                  .child(icon("check", 9))
                  .child("Resolve"),
              ),
            )
            .child(
              div()
                .id(`thr-del-${scopePrefix}-${thread.id}`)
                .size(15)
                .flex()
                .items_center()
                .justify_center()
                .rounded(3)
                .text_color(p.dim)
                .cursor_pointer()
                .tooltip("Delete review thread")
                .hover((s) => s.bg(p.hover).text_color(p.red))
                .on_mouse_down("left", stopPropagation)
                .on_click((_e, cx) => pane.deleteThread(thread.id, cx))
                .child(icon("x", 9)),
            ),
        ),
    )
    .children(
      thread.messages.map((m) =>
        h_flex()
          .w_full()
          .gap(5)
          .items_start()
          .text_size(11)
          .child(
            div()
              .flex_none()
              .font_family(mono)
              .text_size(10)
              .font_semibold()
              .text_color(m.role === "agent" ? p.teal : p.mauve)
              .child(`${m.role === "agent" ? m.author : "you"}:`),
          )
          .child(div().flex_1().min_w(0).text_color(p.text).child(m.body)),
      ),
    )
    .when(pane.composerTarget?.key === replyKey, (el) =>
      el.child(renderInlineComposer(pane, replyKey, ui)),
    );
}
