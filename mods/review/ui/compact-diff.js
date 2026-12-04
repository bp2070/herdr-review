// Stateless Compact Mode interactive diff block renderer.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { withAlpha } from "../model.js";
import { stopPropagation } from "./primitives.js";
import { renderInlineComposer, renderThreadCard } from "./threads.js";

/**
 * Render an interactive line-commentable diff block inside a Compact Mode file row.
 * @param {any} pane
 * @param {{ diffKey: string, topicId: string, filePath: string, rows: any[], threads: any[] }} opts
 * @param {import("./primitives.js").UiThemeContext} ui
 */
export function renderInteractiveDiffBlock(pane, { diffKey, topicId, filePath, rows, threads }, ui) {
  const { p, mono } = ui;
  const threadsByLine = new Map();
  for (const t of threads) {
    if (t.lineNumber) {
      const list = threadsByLine.get(t.lineNumber) ?? [];
      list.push(t);
      threadsByLine.set(t.lineNumber, list);
    }
  }

  return div()
    .id(`diff-x-${diffKey}`)
    .w_full()
    .overflow_x_scrollbar()
    .child(
      v_flex()
        .w_full()
        .font_family(mono)
        .text_size(10.5)
        .children(
          rows.map((row, idx) => {
            if (row.kind === "section") {
              return div()
                .w_full()
                .px(6)
                .py(2)
                .bg(withAlpha(p.surface0, "99"))
                .text_color(p.mauve)
                .font_semibold()
                .child(row.text);
            }
            if (row.kind === "@") {
              return div()
                .w_full()
                .px(6)
                .py(1)
                .bg(withAlpha(p.surface0, "70"))
                .text_color(p.dim)
                .child(row.text);
            }

            const isAdd = row.kind === "+";
            const isDel = row.kind === "-";
            const lineNum = row.lineNumber;
            const lineKey = `line::${diffKey}::${idx}`;
            const lineRange = lineNum ? `L${lineNum}` : "";
            const lineThreads = lineNum && !isDel ? threadsByLine.get(lineNum) ?? [] : [];

            return v_flex()
              .w_full()
              .child(
                h_flex()
                  .id(`dr-${diffKey}-${idx}`)
                  .w_full()
                  .px(4)
                  .py(1)
                  .gap(6)
                  .items_center()
                  .rounded(2)
                  .cursor_pointer()
                  .when(isAdd, (el) => el.bg(withAlpha(p.green, "1c")).text_color(p.green))
                  .when(isDel, (el) => el.bg(withAlpha(p.red, "1c")).text_color(p.red))
                  .when(!isAdd && !isDel, (el) => el.text_color(p.subtext))
                  .hover((s) => s.bg(withAlpha(p.mauve, "22")))
                  .on_mouse_down("left", stopPropagation)
                  .on_click((_e, cx) => {
                    pane.openComposer(
                      {
                        key: lineKey,
                        topicId,
                        filePath,
                        lineNumber: lineNum,
                        lineRange,
                        codeExcerpt: row.text,
                      },
                      cx,
                    );
                  })
                  .child(
                    div()
                      .w(14)
                      .flex_none()
                      .text_center()
                      .text_size(9.5)
                      .text_color(p.mauve)
                      .child("+"),
                  )
                  .child(
                    div()
                      .w(28)
                      .flex_none()
                      .text_right()
                      .text_color(p.dim)
                      .child(lineNum !== null && lineNum !== undefined ? String(lineNum) : ""),
                  )
                  .child(div().whitespace_nowrap().child(row.text || " ")),
              )
              .children(
                lineThreads
                  .map((t) => renderThreadCard(pane, t, `${diffKey}-L${idx}`, ui))
                  .filter(Boolean),
              )
              .when(pane.composerTarget?.key === lineKey, (el) =>
                el.child(renderInlineComposer(pane, lineKey, ui)),
              );
          }),
        ),
    );
}
