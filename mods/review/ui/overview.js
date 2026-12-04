// Stateless top Summary (Overview) card and bottom Review Dispatch bar renderers.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { deriveOverviewInfo, formatRelativeTime, withAlpha } from "../model.js";
import { spaceAgents } from "../services/review-io.js";
import { icon, renderStatPill, stopPropagation } from "./primitives.js";

/**
 * Render the collapsible top overall Summary card.
 * @param {any} pane
 * @param {any} counts
 * @param {import("./primitives.js").UiThemeContext} ui
 */
export function renderOverviewCard(pane, counts, ui) {
  const { p, mono, nowMs } = ui;
  const info = deriveOverviewInfo({
    files: pane.files,
    topics: pane.reviewDoc.topics,
    overview: pane.reviewDoc.overview,
  });
  if (!info) return null;

  const relTime = info.updatedAt ? formatRelativeTime(info.updatedAt, nowMs) : "";

  return v_flex()
    .flex_none()
    .px(8)
    .py(6)
    .gap(4)
    .bg(withAlpha(p.surface0, "4d"))
    .border_b(1)
    .border_color(p.border)
    .child(
      h_flex()
        .id("overview-toggle")
        .items_center()
        .justify_between()
        .gap(6)
        .cursor_pointer()
        .tooltip(pane.overviewExpanded ? "Collapse summary" : "Expand summary")
        .on_click((_e, cx) => {
          pane.overviewExpanded = !pane.overviewExpanded;
          cx.notify();
        })
        .child(
          h_flex()
            .gap(5)
            .items_center()
            .font_family(mono)
            .text_size(10)
            .child(
              icon(pane.overviewExpanded ? "chevron-down" : "chevron-right", 11).text_color(p.dim),
            )
            .child(icon("sparkles", 11).text_color(p.mauve))
            .child(div().font_bold().text_color(p.text).child("Summary"))
            .child(div().text_color(p.dim).child("•"))
            .child(div().text_color(p.subtext).child(`${pane.files.length}f`))
            .when(counts.topics > 0, (el) =>
              el.child(
                div()
                  .text_color(p.subtext)
                  .child(`· ${counts.topics} topic${counts.topics === 1 ? "" : "s"}`),
              ),
            )
            .child(renderStatPill(info.additions, info.deletions, p, { showSlash: true })),
        )
        .child(
          h_flex()
            .gap(4)
            .items_center()
            .font_family(mono)
            .text_size(9.5)
            .text_color(p.dim)
            .when(Boolean(info.agentName), (el) =>
              el.child(div().text_color(p.mauve).font_semibold().child(info.agentName)),
            )
            .when(Boolean(relTime), (el) =>
              el.child(div().child("•")).child(div().child(relTime)),
            ),
        ),
    )
    .when(pane.overviewExpanded, (el) =>
      el.child(
        div()
          .id("overview-body")
          .max_h(88)
          .pl(16)
          .pr(4)
          .overflow_y_scrollbar()
          .text_size(11.5)
          .text_color(info.synthesized ? p.subtext : p.text)
          .child(info.text),
      ),
    );
}

/**
 * Render the bottom review dispatch bar when draft/open/addressed threads exist.
 * @param {any} pane
 * @param {any} counts
 * @param {string | null} spaceId
 * @param {import("./primitives.js").UiThemeContext} ui
 */
export function renderReviewDispatchBar(pane, counts, spaceId, ui) {
  const hasReviewActivity = counts.draft > 0 || counts.open > 0 || counts.addressed > 0;
  if (!hasReviewActivity) return null;

  const { p, mono } = ui;
  const candidates = spaceAgents(spaceId);
  const targetAgent = pane.resolvedTargetAgent(spaceId);
  const agentLabel = targetAgent
    ? `${targetAgent.app || targetAgent.program?.name || "agent"} (${targetAgent.address})`
    : "clipboard";
  const submitCount = counts.draft + counts.open;
  const copiedRecently = Date.now() < pane.copiedFeedbackUntil;

  const statusChips = [];
  if (counts.draft > 0) statusChips.push(`${counts.draft} draft`);
  if (counts.open > 0) statusChips.push(`${counts.open} open`);
  if (counts.addressed > 0) statusChips.push(`${counts.addressed} addressed`);

  return h_flex()
    .flex_none()
    .px(8)
    .py(6)
    .gap(6)
    .items_center()
    .justify_between()
    .bg(withAlpha(p.surface0, "88"))
    .border_t(1)
    .border_color(p.border)
    .font_family(mono)
    .text_size(10)
    .child(
      h_flex()
        .flex_1()
        .min_w(0)
        .gap(6)
        .items_center()
        .child(icon("message-square", 12).text_color(counts.addressed > 0 ? p.teal : p.yellow))
        .child(div().truncate().text_color(p.text).child(statusChips.join(" • ")))
        .when(candidates.length > 1, (el) =>
          el.child(
            div()
              .id("cycle-agent-btn")
              .px(5)
              .py(1)
              .rounded(3)
              .border_1()
              .border_color(p.border)
              .bg(p.mantle)
              .text_color(p.mauve)
              .cursor_pointer()
              .tooltip("Switch target agent for review dispatch")
              .hover((s) => s.border_color(p.mauve))
              .on_mouse_down("left", stopPropagation)
              .on_click((_e, cx) => pane.cycleTargetAgent(spaceId, cx))
              .child(`→ ${agentLabel}`),
          ),
        ),
    )
    .child(
      h_flex()
        .flex_none()
        .gap(5)
        .items_center()
        .when(submitCount > 0, (el) =>
          el
            .child(
              h_flex()
                .id("copy-review-btn")
                .h(24)
                .px(7)
                .gap(4)
                .items_center()
                .rounded(5)
                .bg(p.mantle)
                .border_1()
                .border_color(p.border)
                .text_color(copiedRecently ? p.green : p.subtext)
                .cursor_pointer()
                .tooltip("Copy formatted review comments to clipboard")
                .hover((s) => s.bg(p.hover).text_color(p.text))
                .on_mouse_down("left", stopPropagation)
                .on_click((_e, cx) => pane.copyReviewPrompt(cx))
                .child(icon("copy", 10))
                .child(copiedRecently ? "Copied" : "Copy"),
            )
            .child(
              h_flex()
                .id("submit-review-btn")
                .h(24)
                .px(8)
                .gap(5)
                .items_center()
                .rounded(5)
                .bg(p.mauve)
                .text_color(p.mauveFg)
                .font_semibold()
                .cursor_pointer()
                .tooltip("Promote draft comments to Open and send to agent")
                .hover((s) => s.opacity(0.9))
                .on_mouse_down("left", stopPropagation)
                .on_click((_e, cx) => pane.submitReviewToAgent(cx))
                .child(icon("send", 10))
                .child(
                  pane.submittingReview
                    ? "Sending…"
                    : `Submit Review → ${targetAgent?.app || "agent"} (${submitCount})`,
                ),
            ),
        ),
    );
}
