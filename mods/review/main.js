// Thin GPUI View entrypoint for Herdr Review.
// Dispatches overlay and pane roles to dedicated role controllers.
import { View, div } from "gpui-kit";
import { checking, closeOverlay, focused, panes, props, run, spaces } from "herdr";
import { MOD_NAME, planPaneToggle } from "./model.js";
import { AddTopicDialogController } from "./roles/add-topic-dialog.js";
import { CommitDialogController } from "./roles/commit-dialog.js";
import { NvimBarController } from "./roles/nvim-bar.js";
import { PaneController } from "./roles/pane.js";

function resolveRole(p, overlayId) {
  if (!overlayId) return "pane";
  if (p.role === "add-topic" || p.role === "commit" || p.role === "nvim-bar") return p.role;
  return "runner";
}

export default class GitReviewView extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.overlayId = p.overlay ?? null;
    this.controller = null;
    this.role = resolveRole(p, this.overlayId);

    if (this.role === "runner") {
      if (!checking() && this.overlayId) {
        const owner = this.overlayId;
        const direction = p.direction || "right";
        cx.spawn(async () => {
          const action = planPaneToggle({
            spaces: spaces(),
            panes: panes(),
            focused: focused(),
            modName: MOD_NAME,
            direction,
          });
          run(action.command, action.args);
          closeOverlay(owner);
        });
      }
      return;
    }

    if (this.role === "add-topic") {
      this.controller = new AddTopicDialogController();
      this.controller.init(p, cx);
      return;
    }
    if (this.role === "commit") {
      this.controller = new CommitDialogController();
      this.controller.init(p, cx);
      return;
    }
    if (this.role === "nvim-bar") {
      this.controller = new NvimBarController();
      this.controller.init(p);
      return;
    }

    this.controller = new PaneController();
    this.controller.init(p, cx);
  }

  async close() {
    await this.controller?.close?.();
  }

  render(cx) {
    if (this.role === "runner") return div();
    return this.controller ? this.controller.render(cx) : div();
  }
}
