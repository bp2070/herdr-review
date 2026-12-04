// Floating Neovim top bar role controller (`role === "nvim-bar"`).
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { closeOverlay, hc, run, setShared, theme } from "herdr";
import { MOD_NAME, SHARED_BUMP_KEY, resolvePalette, withAlpha } from "../model.js";
import { icon, monoFontFamily, stopPropagation } from "../ui/primitives.js";

export class NvimBarController {
  /** @param {any} p */
  init(p) {
    this.overlayId = p.overlay ?? null;
    this.nvimTerminal = p.terminal || null;
    this.nvimFilePath = p.filePath || "";
    this.nvimLine = Number(p.line) > 0 ? Number(p.line) : 1;
    this.nvimTopicTitle = p.topicTitle || "";
    this.nvimFileSummary = p.fileSummary || "";
    this.nvimPreviousPane = p.previousPane || null;
  }

  async close() {
    if (this.nvimPreviousPane) run("pane.focus", { pane: this.nvimPreviousPane });
    setShared(SHARED_BUMP_KEY, {
      at: Date.now(),
      restoreFocusPane: this.nvimPreviousPane || null,
    });
    run(`${MOD_NAME}.focus`);
  }

  render() {
    const p = resolvePalette(theme());
    const mono = monoFontFamily();
    const stop = stopPropagation;

    return h_flex()
      .id("nvim-float-bar")
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .justify_between()
      .bg(p.crust)
      .border_b(1)
      .border_color(p.border)
      .font_family(mono)
      .text_size(11)
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .gap(8)
          .items_center()
          .child(
            h_flex()
              .px(5)
              .py(1)
              .gap(4)
              .flex_none()
              .items_center()
              .rounded(4)
              .bg(withAlpha(p.teal, "24"))
              .border_1()
              .border_color(withAlpha(p.teal, "55"))
              .text_size(9.5)
              .font_semibold()
              .text_color(p.teal)
              .child(icon("code", 10))
              .child("editor"),
          )
          .child(
            div()
              .flex_none()
              .font_semibold()
              .text_color(p.text)
              .child(`${this.nvimFilePath}:${this.nvimLine}`),
          )
          .when(Boolean(this.nvimTopicTitle || this.nvimFileSummary), (el) =>
            el.child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .text_size(10)
                .text_color(p.subtext)
                .child(
                  this.nvimFileSummary
                    ? `${this.nvimTopicTitle ? `[${this.nvimTopicTitle}] ` : ""}${this.nvimFileSummary}`
                    : this.nvimTopicTitle,
                ),
            ),
          ),
      )
      .child(
        h_flex()
          .flex_none()
          .gap(8)
          .items_center()
          .child(div().text_size(9.5).text_color(p.dim).child("Exit editor to close"))
          .child(
            h_flex()
              .id("nvim-float-close")
              .h(20)
              .px(7)
              .gap(4)
              .items_center()
              .rounded(4)
              .bg(p.surface0)
              .border_1()
              .border_color(p.border)
              .text_size(10)
              .text_color(p.subtext)
              .cursor_pointer()
              .tooltip("Close floating editor")
              .hover((s) => s.bg(withAlpha(p.red, "24")).text_color(p.red))
              .on_mouse_down("left", stop)
              .on_click((_e, cx) => {
                const term = this.nvimTerminal;
                const overlay = this.overlayId;
                const prevPane = this.nvimPreviousPane;
                cx.spawn(async () => {
                  if (term) await hc(["kill", term]).catch(() => {});
                  if (overlay) closeOverlay(overlay);
                  if (prevPane) run("pane.focus", { pane: prevPane });
                });
              })
              .child(icon("x", 10))
              .child("Close"),
          ),
      );
  }
}
