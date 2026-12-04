// Create Change Topic modal role controller (`role === "add-topic"`).
import { div } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { randomUUID } from "crypto";
import { checking, closeOverlay, readTextFile, run, setShared, theme } from "herdr";
import {
  MOD_NAME,
  SHARED_BUMP_KEY,
  buildUntrackedDiffLines,
  joinPosixPath,
  normalizeRepoPath,
  resolvePalette,
  sliceUnifiedHunks,
  upsertTopicsInDocument,
  withAlpha,
} from "../model.js";
import { gitRead, mutateReviewFile } from "../services/review-io.js";
import { icon, monoFontFamily, stopPropagation } from "../ui/primitives.js";

export class AddTopicDialogController {
  /** @param {any} p @param {any} cx */
  init(p, cx) {
    this.copyProps = p ?? {};
    this.overlayId = p?.overlay ?? null;
    this.previousPane = p?.previousPane || null;
    this.savedExpandTopicId = null;
    this.handle = cx.focus_handle();
    this.dialogFiles = Array.isArray(p?.files) ? p.files : [];
    const initialSelected = p?.initialPaths?.length
      ? p.initialPaths
      : this.dialogFiles[0]?.path
        ? [this.dialogFiles[0].path]
        : [];

    this.selectedTopicPaths = new Set(initialSelected);
    this.topicTitle = "";
    this.topicRationale = "";
    this.topicAgent = p?.defaultAgent || "pi";
    this.topicCommitSubject = p?.suggestedSubject || "";
    this.dialogError = "";
    this.savingTopic = false;
    this.focusedField = "title";

    this.titleInput = InputState.new({
      value: "",
      placeholder: "e.g. Thread tenantId through session validation & routes",
    });
    this.titleInput.on("change", (_e, cx) => {
      this.topicTitle = this.titleInput.value();
      this.dialogError = "";
      cx.notify();
    });
    this.titleInput.on("focus", (_e, cx) => {
      this.focusedField = "title";
      cx.notify();
    });
    this.titleInput.on("submit", (_e, cx) => this.submitTopicDialog(cx));

    this.rationaleArea = TextareaState.new({
      value: "",
      rows: 2,
      placeholder: "Optional rationale: why these changes belong together or key trade-offs...",
    });
    this.rationaleArea.on("change", (_e, cx) => {
      this.topicRationale = this.rationaleArea.value();
      cx.notify();
    });
    this.rationaleArea.on("focus", (_e, cx) => {
      this.focusedField = "rationale";
      cx.notify();
    });

    this.commitSuggestInput = InputState.new({
      value: this.topicCommitSubject,
      placeholder: "Optional suggested commit message subject",
    });
    this.commitSuggestInput.on("change", (_e, cx) => {
      this.topicCommitSubject = this.commitSuggestInput.value();
      cx.notify();
    });
    this.commitSuggestInput.on("focus", (_e, cx) => {
      this.focusedField = "commit";
      cx.notify();
    });

    if (!checking()) {
      this.titleInput.focus();
      cx.timer.after(120, () => this.titleInput.focus());
    }
  }

  /** @param {string} filePath @param {any} cx */
  toggleDialogPath(filePath, cx) {
    if (this.selectedTopicPaths.has(filePath)) {
      this.selectedTopicPaths.delete(filePath);
    } else {
      this.selectedTopicPaths.add(filePath);
    }
    this.dialogError = "";
    cx.notify();
  }

  /** @param {any} cx */
  submitTopicDialog(cx) {
    if (this.savingTopic) return;
    const p = this.copyProps ?? {};
    const reviewPath = p.reviewPath;
    const root = p.root || "";
    const on = p.on ?? null;
    const title = this.topicTitle.trim();
    const paths = [...this.selectedTopicPaths].map((fp) => normalizeRepoPath(fp, root)).filter(Boolean);

    if (!title) {
      this.dialogError = "Enter a 1-line summary headline for this topic.";
      cx.notify();
      return;
    }
    if (paths.length === 0) {
      this.dialogError = "Select at least one changed file for this topic.";
      cx.notify();
      return;
    }
    if (!reviewPath) {
      this.dialogError = "No active Git repository.";
      cx.notify();
      return;
    }

    this.savingTopic = true;
    this.dialogError = "";
    cx.notify();

    cx.spawn(async (cx) => {
      try {
        const filesWithHunks = await Promise.all(
          paths.map(async (fp) => {
            const entry = this.dialogFiles.find((f) => f.path === fp);
            let diffHunk = "";
            if (root) {
              if (entry?.fresh) {
                const text = await readTextFile(joinPosixPath(root, fp), { on }).catch(() => null);
                diffHunk = buildUntrackedDiffLines(text, 25).join("\n");
              } else {
                for (const extra of [[], ["--cached"]]) {
                  const res = await gitRead(
                    ["diff", ...extra, "--no-ext-diff", "--no-textconv", "--no-color", "-U2", "--", fp],
                    { cwd: root, on },
                  );
                  if (res.code === 0) {
                    const hunks = sliceUnifiedHunks(res.stdout);
                    if (hunks.length) {
                      diffHunk = hunks.slice(0, 35).join("\n");
                      break;
                    }
                  }
                }
              }
            }
            return { filePath: fp, ...(diffHunk ? { diffHunk } : {}) };
          }),
        );

        const suggestedCommit = this.topicCommitSubject.trim()
          ? { subject: this.topicCommitSubject.trim(), agentName: this.topicAgent }
          : undefined;

        const headRes = root
          ? await gitRead(["rev-parse", "HEAD"], { cwd: root, on }).catch(() => ({ code: 1, stdout: "" }))
          : { code: 1, stdout: "" };
        const headSha = headRes.code === 0 ? headRes.stdout.trim() || null : undefined;

        const saved = await mutateReviewFile(reviewPath, on, (seed) =>
          upsertTopicsInDocument(seed, {
            topics: [
              {
                title,
                rationale: this.topicRationale.trim(),
                agentName: this.topicAgent,
                files: filesWithHunks,
              },
            ],
            suggestedCommit,
            headSha,
            nowIso: new Date().toISOString(),
            createId: () => `tpc-${randomUUID().slice(0, 8)}`,
          }),
        );

        this.savedExpandTopicId = saved.upserted[0]?.id ?? null;
        setShared(SHARED_BUMP_KEY, {
          at: Date.now(),
          expandTopicId: this.savedExpandTopicId,
          restoreFocusPane: this.previousPane || null,
        });
        if (this.overlayId) closeOverlay(this.overlayId);
      } catch (err) {
        this.dialogError = String(err?.message ?? err);
        this.savingTopic = false;
        cx.notify();
      }
    });
  }

  async close() {
    if (this.previousPane) run("pane.focus", { pane: this.previousPane });
    setShared(SHARED_BUMP_KEY, {
      at: Date.now(),
      ...(this.savedExpandTopicId ? { expandTopicId: this.savedExpandTopicId } : {}),
      restoreFocusPane: this.previousPane || null,
    });
    run(`${MOD_NAME}.focus`);
  }

  render() {
    const p = resolvePalette(theme());
    const mono = monoFontFamily();
    const stop = stopPropagation;
    const label = (text) => div().pb(4).font_family(mono).text_size(11).text_color(p.subtext).child(text);

    return v_flex()
      .id("add-topic-dialog")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .bg(p.mantle)
      .text_color(p.text)
      .text_size(12)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && this.overlayId) {
          cx.stop_propagation();
          closeOverlay(this.overlayId);
        }
      })
      .child(
        h_flex()
          .h(38)
          .px(14)
          .items_center()
          .justify_between()
          .bg(withAlpha(p.surface0, "66"))
          .border_b(1)
          .border_color(p.border)
          .font_family(mono)
          .child(
            h_flex()
              .gap(7)
              .items_center()
              .child(icon("layers", 14).text_color(p.mauve))
              .child(div().font_semibold().text_size(12).child("Create Change Topic")),
          )
          .child(
            div()
              .id("add-topic-close")
              .size(24)
              .flex()
              .items_center()
              .justify_center()
              .rounded(5)
              .text_color(p.dim)
              .cursor_pointer()
              .hover((s) => s.bg(p.hover).text_color(p.text))
              .on_mouse_down("left", stop)
              .on_click(() => {
                if (this.overlayId) closeOverlay(this.overlayId);
              })
              .child(icon("x", 13)),
          ),
      )
      .child(
        v_flex()
          .p(14)
          .gap(10)
          .child(
            v_flex()
              .child(label("Topic Summary Headline"))
              .child(
                div()
                  .id("topic-title-box")
                  .h(30)
                  .px(8)
                  .flex()
                  .items_center()
                  .rounded(5)
                  .bg(p.surface0)
                  .border_1()
                  .border_color(this.focusedField === "title" ? p.mauve : p.input)
                  .on_mouse_down("left", stop)
                  .child(Input.new(this.titleInput).h_full().text_size(12).text_color(p.text)),
              ),
          )
          .child(
            v_flex()
              .child(label(`Files in this Topic (${this.selectedTopicPaths.size} selected)`))
              .child(
                v_flex()
                  .id("topic-files-pick")
                  .max_h(132)
                  .p(4)
                  .gap(2)
                  .rounded(5)
                  .bg(p.base)
                  .border_1()
                  .border_color(p.border)
                  .overflow_y_scrollbar()
                  .children(
                    this.dialogFiles.map((f, idx) => {
                      const checked = this.selectedTopicPaths.has(f.path);
                      return h_flex()
                        .id(`tf-pick-${idx}`)
                        .h(24)
                        .px(6)
                        .gap(6)
                        .rounded(4)
                        .items_center()
                        .font_family(mono)
                        .text_size(11)
                        .cursor_pointer()
                        .when(checked, (el) => el.bg(withAlpha(p.mauve, "20")).text_color(p.text))
                        .when(!checked, (el) => el.text_color(p.subtext))
                        .hover((s) => s.bg(p.hover))
                        .on_mouse_down("left", stop)
                        .on_click((_e, cx) => this.toggleDialogPath(f.path, cx))
                        .child(
                          icon(checked ? "check-square" : "square", 12).text_color(
                            checked ? p.mauve : p.dim,
                          ),
                        )
                        .child(div().flex_1().truncate().child(f.path));
                    }),
                  )
                  .when(this.dialogFiles.length === 0, (el) =>
                    el.child(div().p(6).text_color(p.dim).child("No uncommitted files in workspace.")),
                  ),
              ),
          )
          .child(
            v_flex()
              .child(label("Optional Rationale"))
              .child(
                div()
                  .id("topic-rationale-box")
                  .h(52)
                  .p(6)
                  .rounded(5)
                  .bg(p.surface0)
                  .border_1()
                  .border_color(this.focusedField === "rationale" ? p.mauve : p.input)
                  .on_mouse_down("left", stop)
                  .child(Textarea.new(this.rationaleArea).size_full().text_size(11.5).text_color(p.text)),
              ),
          )
          .child(
            v_flex()
              .child(label("Suggested Commit Subject"))
              .child(
                div()
                  .id("topic-commit-box")
                  .h(28)
                  .px(8)
                  .flex()
                  .items_center()
                  .rounded(5)
                  .bg(p.surface0)
                  .border_1()
                  .border_color(this.focusedField === "commit" ? p.mauve : p.input)
                  .font_family(mono)
                  .on_mouse_down("left", stop)
                  .child(Input.new(this.commitSuggestInput).h_full().text_size(11.5).text_color(p.text)),
              ),
          )
          .when(Boolean(this.dialogError), (el) =>
            el.child(div().text_size(11).text_color(p.red).child(this.dialogError)),
          )
          .child(
            h_flex()
              .pt(6)
              .gap(8)
              .justify_end()
              .border_t(1)
              .border_color(p.border)
              .child(
                h_flex()
                  .id("topic-cancel-btn")
                  .h(28)
                  .px(12)
                  .items_center()
                  .rounded(5)
                  .bg(p.surface0)
                  .border_1()
                  .border_color(p.border)
                  .text_color(p.subtext)
                  .cursor_pointer()
                  .hover((s) => s.bg(p.hover).text_color(p.text))
                  .on_mouse_down("left", stop)
                  .on_click(() => {
                    if (this.overlayId) closeOverlay(this.overlayId);
                  })
                  .child("Cancel"),
              )
              .child(
                h_flex()
                  .id("topic-save-btn")
                  .h(28)
                  .px(12)
                  .items_center()
                  .rounded(5)
                  .bg(p.mauve)
                  .text_color(p.mauveFg)
                  .font_semibold()
                  .cursor_pointer()
                  .hover((s) => s.opacity(0.9))
                  .on_mouse_down("left", stop)
                  .on_click((_e, cx) => this.submitTopicDialog(cx))
                  .child(this.savingTopic ? "Saving…" : "Save Topic"),
              ),
          ),
      );
  }
}
