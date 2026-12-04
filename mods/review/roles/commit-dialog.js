// Commit Changes modal role controller (`role === "commit"`).
import { div } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { checking, closeOverlay, exec, notify, run, setShared, theme } from "herdr";
import {
  MOD_NAME,
  SHARED_BUMP_KEY,
  buildGitCommitCommands,
  deriveCommitSuggestion,
  parsePorcelainStatusZ,
  pruneCleanStateInDocument,
  resolvePalette,
  withAlpha,
} from "../model.js";
import { gitRead, mutateReviewFile } from "../services/review-io.js";
import { icon, monoFontFamily, stopPropagation } from "../ui/primitives.js";

export class CommitDialogController {
  /** @param {any} p @param {any} cx */
  init(p, cx) {
    this.copyProps = p ?? {};
    this.overlayId = p?.overlay ?? null;
    this.previousPane = p?.previousPane || null;
    this.handle = cx.focus_handle();
    this.dlgFiles = Array.isArray(p?.files) ? p.files : [];
    this.dlgTopics = Array.isArray(p?.topics) ? p.topics : [];
    this.dlgSuggestedCommit = p?.suggestedCommit || null;
    this.dlgUnresolvedCount = Number(p?.unresolvedTotal) || 0;
    this.dlgBranch = p?.branch || "";

    const stagedCount = this.dlgFiles.filter((f) => f.hasStaged).length;
    this.dlgStageAll = stagedCount === 0;
    this.dlgUserEdited = false;
    this.dlgCommitting = false;
    this.dlgError = "";
    this.dlgFocusedField = "subject";

    const initial = this.computeDialogSuggestion();
    this.dlgSubject = initial.subject;
    this.dlgBody = initial.body;

    this.dlgSubjectInput = InputState.new({
      value: this.dlgSubject,
      placeholder: "Commit message subject...",
    });
    this.dlgSubjectInput.on("change", (_e, cx) => {
      this.dlgSubject = this.dlgSubjectInput.value();
      this.dlgUserEdited = true;
      this.dlgError = "";
      cx.notify();
    });
    this.dlgSubjectInput.on("focus", (_e, cx) => {
      this.dlgFocusedField = "subject";
      cx.notify();
    });
    this.dlgSubjectInput.on("submit", (_e, cx) => this.submitCommitDialog(cx));

    this.dlgBodyArea = TextareaState.new({
      value: this.dlgBody,
      rows: 5,
      placeholder: "Optional multi-line commit body...",
    });
    this.dlgBodyArea.on("change", (_e, cx) => {
      this.dlgBody = this.dlgBodyArea.value();
      this.dlgUserEdited = true;
      cx.notify();
    });
    this.dlgBodyArea.on("focus", (_e, cx) => {
      this.dlgFocusedField = "body";
      cx.notify();
    });

    if (!checking()) {
      this.dlgSubjectInput.focus();
      cx.timer.after(120, () => this.dlgSubjectInput.focus());
    }
  }

  computeDialogSuggestion() {
    const scopedFiles = this.dlgStageAll
      ? this.dlgFiles.map((f) => ({ ...f, hasStaged: false }))
      : this.dlgFiles;
    return deriveCommitSuggestion({
      files: scopedFiles,
      topics: this.dlgTopics,
      suggestedCommit: this.dlgSuggestedCommit,
    });
  }

  /** @param {any} cx */
  resetDialogSuggested(cx) {
    this.dlgUserEdited = false;
    const derived = this.computeDialogSuggestion();
    this.dlgSubject = derived.subject;
    this.dlgBody = derived.body;
    this.dlgSubjectInput.set_value(this.dlgSubject);
    this.dlgBodyArea.set_value(this.dlgBody);
    cx.notify();
  }

  /** @param {boolean} stageAll @param {any} cx */
  setDialogScope(stageAll, cx) {
    this.dlgStageAll = stageAll;
    if (!this.dlgUserEdited) {
      const derived = this.computeDialogSuggestion();
      this.dlgSubject = derived.subject;
      this.dlgBody = derived.body;
      this.dlgSubjectInput.set_value(this.dlgSubject);
      this.dlgBodyArea.set_value(this.dlgBody);
    }
    cx.notify();
  }

  /** @param {any} cx */
  submitCommitDialog(cx) {
    const subject = this.dlgSubject.trim();
    const p = this.copyProps ?? {};
    const root = p.root;
    const on = p.on ?? null;
    const reviewPath = p.reviewPath;

    if (!subject) {
      this.dlgError = "Enter a commit subject.";
      cx.notify();
      return;
    }
    if (!root || !this.dlgFiles.length || this.dlgCommitting) return;

    const commands = buildGitCommitCommands({
      subject,
      body: this.dlgBody,
      hasStagedFiles: !this.dlgStageAll,
    });
    if (!commands.length) return;

    this.dlgCommitting = true;
    this.dlgError = "";
    cx.notify();

    cx.spawn(async (cx) => {
      try {
        for (const args of commands) {
          const res = await exec("git", args, { cwd: root, on });
          if (res.code !== 0) {
            throw new Error((res.stderr || res.stdout || "git commit failed").trim());
          }
        }

        if (reviewPath) {
          const [postStatus, postHead] = await Promise.all([
            gitRead(["status", "--porcelain=v1", "-z", "--untracked-files=all"], { cwd: root, on }),
            gitRead(["rev-parse", "HEAD"], { cwd: root, on }).catch(() => ({ code: 1, stdout: "" })),
          ]);
          const remainingPaths =
            postStatus.code === 0
              ? new Set(parsePorcelainStatusZ(postStatus.stdout, 10000).entries.map((e) => e.path))
              : new Set();
          const postHeadSha = postHead.code === 0 ? postHead.stdout.trim() || null : undefined;
          await mutateReviewFile(reviewPath, on, (seed) =>
            pruneCleanStateInDocument(seed, remainingPaths, {
              dropResolvedThreads: true,
              resetSummary: true,
              headSha: postHeadSha,
            }),
          ).catch(() => {});
        }

        notify({
          title: "Committed Changes",
          body: subject,
          level: "success",
        });
        setShared(SHARED_BUMP_KEY, {
          at: Date.now(),
          restoreFocusPane: this.previousPane || null,
        });
        if (this.overlayId) closeOverlay(this.overlayId);
      } catch (err) {
        this.dlgError = String(err?.message ?? err);
        this.dlgCommitting = false;
        cx.notify();
      }
    });
  }

  async close() {
    if (this.previousPane) run("pane.focus", { pane: this.previousPane });
    setShared(SHARED_BUMP_KEY, {
      at: Date.now(),
      restoreFocusPane: this.previousPane || null,
    });
    run(`${MOD_NAME}.focus`);
  }

  render() {
    const p = resolvePalette(theme());
    const mono = monoFontFamily();
    const stop = stopPropagation;
    const stagedCount = this.dlgFiles.filter((f) => f.hasStaged).length;
    const totalCount = this.dlgFiles.length;
    const canSubmit = Boolean(this.dlgSubject.trim() && totalCount > 0 && !this.dlgCommitting);
    const execLabel = this.dlgCommitting
      ? "Committing…"
      : !this.dlgStageAll
        ? `Commit Staged (${stagedCount})`
        : `Stage & Commit (${totalCount})`;

    return v_flex()
      .id("commit-dialog")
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
              .child(icon("git-commit", 14).text_color(p.mauve))
              .child(div().font_semibold().text_size(12).child("Commit Changes"))
              .when(Boolean(this.dlgBranch), (el) =>
                el.child(
                  h_flex()
                    .px(5)
                    .py(1)
                    .gap(3)
                    .items_center()
                    .rounded(4)
                    .bg(withAlpha(p.teal, "1f"))
                    .border_1()
                    .border_color(withAlpha(p.teal, "44"))
                    .text_size(9.5)
                    .text_color(p.teal)
                    .child(icon("git-branch", 10))
                    .child(this.dlgBranch),
                ),
              ),
          )
          .child(
            div()
              .id("commit-dlg-close")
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
            h_flex()
              .items_center()
              .justify_between()
              .gap(8)
              .font_family(mono)
              .text_size(10)
              .child(
                stagedCount > 0 && stagedCount < totalCount
                  ? h_flex()
                      .p(2)
                      .gap(2)
                      .items_center()
                      .rounded(5)
                      .bg(p.surface0)
                      .border_1()
                      .border_color(p.border)
                      .child(
                        div()
                          .id("scope-staged-btn")
                          .px(7)
                          .py(2)
                          .rounded(4)
                          .cursor_pointer()
                          .when(!this.dlgStageAll, (el) =>
                            el.bg(withAlpha(p.green, "28")).text_color(p.green).font_bold(),
                          )
                          .when(this.dlgStageAll, (el) => el.text_color(p.subtext))
                          .on_mouse_down("left", stop)
                          .on_click((_e, cx) => this.setDialogScope(false, cx))
                          .child(`Staged only (${stagedCount})`),
                      )
                      .child(
                        div()
                          .id("scope-all-btn")
                          .px(7)
                          .py(2)
                          .rounded(4)
                          .cursor_pointer()
                          .when(this.dlgStageAll, (el) => el.bg(p.selected).text_color(p.text).font_bold())
                          .when(!this.dlgStageAll, (el) => el.text_color(p.subtext))
                          .on_mouse_down("left", stop)
                          .on_click((_e, cx) => this.setDialogScope(true, cx))
                          .child(`All files (${totalCount})`),
                      )
                  : div()
                      .text_color(stagedCount > 0 ? p.green : p.subtext)
                      .child(
                        stagedCount > 0
                          ? `Committing ${stagedCount} staged file${stagedCount === 1 ? "" : "s"}`
                          : `Will stage and commit all ${totalCount} changed file${totalCount === 1 ? "" : "s"}`,
                      ),
              )
              .when(this.dlgUnresolvedCount > 0, (el) =>
                el.child(
                  h_flex()
                    .px(6)
                    .py(2)
                    .gap(4)
                    .items_center()
                    .rounded(4)
                    .bg(withAlpha(p.yellow, "22"))
                    .border_1()
                    .border_color(withAlpha(p.yellow, "55"))
                    .text_color(p.yellow)
                    .child(icon("alert-triangle", 10))
                    .child(
                      `${this.dlgUnresolvedCount} unresolved comment${this.dlgUnresolvedCount === 1 ? "" : "s"}`,
                    ),
                ),
              ),
          )
          .child(
            v_flex()
              .gap(4)
              .child(
                h_flex()
                  .items_center()
                  .justify_between()
                  .font_family(mono)
                  .text_size(11)
                  .child(div().text_color(p.subtext).child("Commit Subject"))
                  .when(this.dlgUserEdited, (el) =>
                    el.child(
                      div()
                        .id("dlg-reset-suggested")
                        .text_size(10)
                        .text_color(p.mauve)
                        .cursor_pointer()
                        .hover((s) => s.text_color(p.text))
                        .on_mouse_down("left", stop)
                        .on_click((_e, cx) => this.resetDialogSuggested(cx))
                        .child("↺ Reset to Suggested"),
                    ),
                  ),
              )
              .child(
                div()
                  .id("dlg-commit-subject")
                  .h(32)
                  .px(8)
                  .flex()
                  .items_center()
                  .rounded(5)
                  .bg(p.surface0)
                  .border_1()
                  .border_color(this.dlgFocusedField === "subject" ? p.mauve : p.input)
                  .font_family(mono)
                  .on_mouse_down("left", stop)
                  .child(Input.new(this.dlgSubjectInput).h_full().text_size(12).text_color(p.text)),
              ),
          )
          .child(
            v_flex()
              .gap(4)
              .child(
                div()
                  .font_family(mono)
                  .text_size(11)
                  .text_color(p.subtext)
                  .child("Optional Commit Body"),
              )
              .child(
                div()
                  .id("dlg-commit-body")
                  .h(104)
                  .p(7)
                  .rounded(5)
                  .bg(p.crust)
                  .border_1()
                  .border_color(this.dlgFocusedField === "body" ? p.mauve : p.input)
                  .font_family(mono)
                  .on_mouse_down("left", stop)
                  .child(Textarea.new(this.dlgBodyArea).size_full().text_size(11).text_color(p.text)),
              ),
          )
          .when(Boolean(this.dlgError), (el) =>
            el.child(div().font_family(mono).text_size(11).text_color(p.red).child(this.dlgError)),
          )
          .child(
            h_flex()
              .pt(8)
              .gap(8)
              .justify_end()
              .border_t(1)
              .border_color(p.border)
              .child(
                h_flex()
                  .id("dlg-commit-cancel")
                  .h(30)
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
                  .id("dlg-commit-submit")
                  .h(30)
                  .px(14)
                  .gap(5)
                  .items_center()
                  .rounded(5)
                  .bg(canSubmit ? (!this.dlgStageAll ? p.green : p.mauve) : p.surface0)
                  .text_color(canSubmit ? p.crust : p.dim)
                  .font_family(mono)
                  .text_size(11)
                  .font_semibold()
                  .when(canSubmit, (el) => el.cursor_pointer().hover((s) => s.opacity(0.9)))
                  .on_mouse_down("left", stop)
                  .on_click((_e, cx) => this.submitCommitDialog(cx))
                  .child(icon("git-commit", 12))
                  .child(execLabel),
              ),
          ),
      );
  }
}
