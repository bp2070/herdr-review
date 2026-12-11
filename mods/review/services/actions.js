// Staging, discard, topic/thread/reviewed mutations, floating editor launch, modal openers, and review dispatch.
// Keep free of GPUI element builders.
import { randomUUID } from "crypto";
import { exec, focused, hc, notify, openOverlay, setShared, window as app } from "herdr";
import {
  MOD_NAME,
  SHARED_BUMP_KEY,
  UNATTRIBUTED_TOPIC_ID,
  addCommentToDocument,
  buildDiscardCommands,
  buildEditorLaunchArgv,
  computeDiffContentHash,
  computeFileStatSignature,
  computeFooterCounts,
  deleteThreadFromDocument,
  formatReviewDispatchPrompt,
  isFileReviewed,
  promoteDraftThreadsToOpen,
  removeTopicFromDocument,
  setFileReviewed,
  setFileReviewedInDocument,
  setThreadStatusInDocument,
  stageAllCommandArgs,
  stageCommandArgs,
  stagePathsCommandArgs,
} from "../model.js";
import { mutateReviewFile, spaceAgents } from "./review-io.js";

/** @param {any} pane @param {string[] | null} args @param {any} cx */
export function runGitStageMutation(pane, args, cx) {
  if (!pane.root || !args || pane.mutating) return;
  const root = pane.root;
  const on = pane.on;
  pane.mutating = true;
  pane.actionError = null;
  cx.notify();

  cx.spawn(async (cx) => {
    try {
      const res = await exec("git", args, { cwd: root, on });
      if (res.code !== 0) {
        throw new Error((res.stderr || res.stdout || "git stage failed").trim());
      }
    } catch (err) {
      pane.actionError = String(err?.message ?? err);
    } finally {
      pane.mutating = false;
      pane.refresh(cx);
      cx.notify();
    }
  });
}

/** @param {any} pane @param {any} file @param {any} cx */
export function toggleStageFile(pane, file, cx) {
  runGitStageMutation(pane, stageCommandArgs(file, pane.hasHead), cx);
}

/** @param {any} pane @param {any} group @param {any} cx */
export function toggleStageTopic(pane, group, cx) {
  runGitStageMutation(pane, stagePathsCommandArgs(group.gitFiles, !group.staged, pane.hasHead), cx);
}

/** @param {any} pane @param {any} cx */
export function toggleStageAll(pane, cx) {
  runGitStageMutation(pane, stageAllCommandArgs(pane.files, pane.hasHead), cx);
}

/** @param {any} pane @param {string} label @param {any[]} files @param {any} cx */
export function requestDiscard(pane, label, files, cx) {
  if (!pane.root || !Array.isArray(files) || files.length === 0 || pane.mutating) return;
  pane.pendingDiscard = { label, files };
  cx.notify();
}

/** @param {any} pane @param {any} cx */
export function confirmDiscard(pane, cx) {
  if (!pane.pendingDiscard || !pane.root || pane.mutating) return;
  const { files } = pane.pendingDiscard;
  const cmds = buildDiscardCommands(files, pane.hasHead);
  pane.pendingDiscard = null;
  if (cmds.length === 0) {
    cx.notify();
    return;
  }
  const root = pane.root;
  const on = pane.on;
  pane.mutating = true;
  pane.actionError = null;
  cx.notify();

  cx.spawn(async (cx) => {
    try {
      for (const args of cmds) {
        const res = await exec("git", args, { cwd: root, on });
        if (res.code !== 0) {
          throw new Error((res.stderr || res.stdout || "git discard failed").trim());
        }
      }
    } catch (err) {
      pane.actionError = String(err?.message ?? err);
    } finally {
      pane.mutating = false;
      pane.refresh(cx, true);
      cx.notify();
    }
  });
}

/**
 * Toggle reviewed state for a file and optionally advance to the next unreviewed entry in Detail Mode.
 * @param {any} pane
 * @param {any} file
 * @param {any} cx
 * @param {{ advanceToNextUnreviewed?: boolean, detailEntries?: any[] | null }} [opts]
 */
export function toggleFileReviewed(pane, file, cx, { advanceToNextUnreviewed = false, detailEntries = null } = {}) {
  if (!file?.path || !pane.reviewPath) return;
  const reviewPath = pane.reviewPath;
  const on = pane.on;
  const cached = pane.detailDiffCache.get(file.path) ?? pane.fullDiffCache.get(file.path);
  const loadedRows = cached && !cached.loading && !cached.error ? cached.rows : null;
  const currentlyReviewed = isFileReviewed(pane.reviewDoc, file, loadedRows);
  const nextReviewed = !currentlyReviewed;
  const statSig = computeFileStatSignature(file);
  const diffHash = loadedRows ? computeDiffContentHash(loadedRows) : "";

  // Optimistic update so the UI responds immediately without waiting for disk/watch cycles
  const prevDoc = pane.reviewDoc;
  const optimistic = setFileReviewed(pane.reviewDoc, file.path, nextReviewed, { statSig, diffHash });
  pane.reviewDoc = optimistic.doc;
  pane.reviewDocRevision = (pane.reviewDocRevision ?? 0) + 1;
  const writeRev = pane.reviewDocRevision;

  if (advanceToNextUnreviewed && nextReviewed && Array.isArray(detailEntries) && detailEntries.length > 1) {
    const diffRowsByPath = pane.getLoadedDiffRowsMap();
    const curIdx = detailEntries.findIndex((e) => e.key === pane.detailSelectedKey);
    for (let step = 1; step < detailEntries.length; step++) {
      const candidate = detailEntries[(Math.max(0, curIdx) + step) % detailEntries.length];
      const candRows = diffRowsByPath.get(candidate.filePath) ?? null;
      if (!isFileReviewed(pane.reviewDoc, candidate.gitFile, candRows)) {
        pane.selectDetailEntry(candidate, cx);
        break;
      }
    }
  }
  cx.notify();

  // Serialize writes on pane.reviewWriteChain so rapid clicks never race or flicker
  const prior = pane.reviewWriteChain ?? Promise.resolve();
  const nextChain = prior
    .catch(() => {})
    .then(async () => {
      try {
        const res = await mutateReviewFile(reviewPath, on, (text) =>
          setFileReviewedInDocument(text, file.path, nextReviewed, { statSig, diffHash }),
        );
        pane.lastSelfReviewWriteAt = Date.now();
        if ((pane.reviewDocRevision ?? 0) === writeRev) {
          pane.reviewDoc = res.doc;
        }
      } catch (err) {
        pane.actionError = String(err?.message ?? err);
        if ((pane.reviewDocRevision ?? 0) === writeRev) {
          pane.reviewDoc = prevDoc;
        }
      }
    });
  pane.reviewWriteChain = nextChain;
  cx.spawn(async (cx) => {
    await nextChain;
    cx.notify();
  });
}

/**
 * Launch the user's editor inside a floating Herdr dialog overlay at the requested file/line.
 * @param {any} pane
 * @param {string} filePath
 * @param {number} [line]
 * @param {{ topicTitle?: string, fileSummary?: string }} [meta]
 * @param {any} cx
 */
export function openInFloatingNvim(pane, filePath, line = 1, { topicTitle = "", fileSummary = "" } = {}, cx) {
  if (!pane.root || !filePath || pane.openingNvim) return;
  const root = pane.root;
  const on = pane.on;
  const targetLine = Number(line) > 0 ? Math.floor(Number(line)) : 1;
  const previousPane = pane.getMyPane(pane.currentLocation())?.pane ?? focused()?.pane ?? null;
  pane.openingNvim = true;
  pane.actionError = null;
  cx?.notify?.();

  cx.spawn(async (cx) => {
    try {
      const isWindows = !on && app()?.platform === "windows";
      const editorArgv = buildEditorLaunchArgv({
        filePath,
        line: targetLine,
        isWindows,
      });
      if (!editorArgv) throw new Error("Missing file path to open in editor.");
      const args = [
        "run",
        "--json",
        "--bg",
        "--rm",
        "--no-parent",
        ...(on ? ["--on", on] : []),
        "--cwd",
        root,
        "--",
        ...editorArgv,
      ];
      const res = await hc(args);
      if (res.code !== 0) {
        let msg = (res.stderr || res.stdout || `exit ${res.code}`).trim();
        try {
          const parsed = JSON.parse(res.stderr);
          if (parsed?.error?.message) msg = parsed.error.message;
        } catch {
          // keep raw stderr
        }
        throw new Error(`Could not launch editor: ${msg}`);
      }
      const parsed = JSON.parse(res.stdout);
      const address = parsed?.address;
      if (!address) throw new Error("hc run did not return a terminal address for editor.");

      openOverlay({
        kind: "dialog",
        width: 0.92,
        height: 0.9,
        layout: {
          type: "column",
          children: [
            {
              type: "block",
              size: { px: 28 },
              content: {
                mod: MOD_NAME,
                props: {
                  role: "nvim-bar",
                  terminal: address,
                  filePath,
                  line: targetLine,
                  topicTitle,
                  fileSummary,
                  previousPane,
                },
              },
            },
            { type: "block", content: { terminal: address } },
          ],
        },
      });
    } catch (err) {
      pane.actionError = String(err?.message ?? err);
      notify({
        title: "Editor",
        body: pane.actionError,
        level: "error",
      });
    } finally {
      pane.openingNvim = false;
      cx.notify();
    }
  });
}

/** @param {any} pane @param {string[]} [initialPaths] */
export function openAddTopicModal(pane, initialPaths = []) {
  if (!pane.root || !pane.reviewPath) {
    notify({
      title: "Review",
      body: "Open a Git repository in the active space first.",
      level: "warning",
    });
    return;
  }
  const loc = pane.currentLocation();
  const previousPane = pane.getMyPane(loc)?.pane ?? focused()?.pane ?? null;
  const candidateAgents = spaceAgents(loc.spaceId);
  const activeAgent = candidateAgents.find((a) => a.focused) ?? candidateAgents[0];

  openOverlay({
    mod: MOD_NAME,
    kind: "dialog",
    width: 480,
    height: 465,
    props: {
      role: "add-topic",
      root: pane.root,
      reviewPath: pane.reviewPath,
      on: pane.on,
      files: pane.files.map((f) => ({ path: f.path, name: f.name, fresh: f.fresh })),
      initialPaths,
      defaultAgent: activeAgent?.app || activeAgent?.program?.key || "pi",
      suggestedSubject: pane.reviewDoc.suggestedCommit?.subject || "",
      previousPane,
    },
  });
}

/** @param {any} pane */
export function openCommitModal(pane) {
  if (!pane.root || !pane.files.length) {
    notify({
      title: "Review",
      body: pane.root ? "No uncommitted changes to commit." : "Open a Git repository first.",
      level: "info",
    });
    return;
  }
  const counts = computeFooterCounts(pane.files, pane.reviewDoc.topics, pane.reviewDoc.threads);
  const previousPane = pane.getMyPane(pane.currentLocation())?.pane ?? focused()?.pane ?? null;
  openOverlay({
    mod: MOD_NAME,
    kind: "dialog",
    width: 510,
    height: 405,
    props: {
      role: "commit",
      root: pane.root,
      on: pane.on,
      branch: pane.branch,
      reviewPath: pane.reviewPath,
      files: pane.files.map((f) => ({
        path: f.path,
        name: f.name,
        hasStaged: f.hasStaged,
        hasUnstaged: f.hasUnstaged,
      })),
      topics: pane.reviewDoc.topics,
      suggestedCommit: pane.reviewDoc.suggestedCommit,
      unresolvedTotal: counts.unresolvedTotal,
      previousPane,
    },
  });
}

/** @param {any} pane @param {string} topicId @param {any} cx */
export function deleteTopic(pane, topicId, cx) {
  if (!pane.reviewPath || topicId === UNATTRIBUTED_TOPIC_ID) return;
  const reviewPath = pane.reviewPath;
  const on = pane.on;
  cx.spawn(async (cx) => {
    try {
      await mutateReviewFile(reviewPath, on, (seed) => removeTopicFromDocument(seed, topicId));
      setShared(SHARED_BUMP_KEY, { at: Date.now() });
      pane.refresh(cx);
    } catch (err) {
      pane.actionError = String(err?.message ?? err);
      cx.notify();
    }
  });
}

/** @param {any} pane @param {any} cx */
export function saveInlineComment(pane, cx) {
  const target = pane.composerTarget;
  const body = pane.composerText.trim();
  if (!target || !body || !pane.reviewPath) return;

  const reviewPath = pane.reviewPath;
  const on = pane.on;

  pane.composerTarget = null;
  pane.composerText = "";
  pane.commentInput.set_value("");
  cx.notify();

  cx.spawn(async (cx) => {
    try {
      await mutateReviewFile(reviewPath, on, (seed) =>
        addCommentToDocument(
          seed,
          {
            threadId: target.threadId || "",
            topicId: target.topicId && target.topicId !== UNATTRIBUTED_TOPIC_ID ? target.topicId : "",
            filePath: target.filePath || "",
            lineNumber: target.lineNumber ?? null,
            lineRange: target.lineRange || "",
            codeExcerpt: target.codeExcerpt || "",
            author: "you",
            role: "user",
            body,
            status: "draft",
          },
          {
            nowIso: new Date().toISOString(),
            createId: () => `t-${randomUUID().slice(0, 8)}`,
          },
        ),
      );
      setShared(SHARED_BUMP_KEY, { at: Date.now() });
      pane.refresh(cx);
    } catch (err) {
      pane.actionError = String(err?.message ?? err);
      cx.notify();
    }
  });
}

/** @param {any} pane @param {string} threadId @param {string} status @param {any} cx */
export function setThreadStatus(pane, threadId, status, cx) {
  if (!pane.reviewPath) return;
  const reviewPath = pane.reviewPath;
  const on = pane.on;
  cx.spawn(async (cx) => {
    try {
      await mutateReviewFile(reviewPath, on, (seed) =>
        setThreadStatusInDocument(seed, threadId, status, new Date().toISOString()),
      );
      setShared(SHARED_BUMP_KEY, { at: Date.now() });
      pane.refresh(cx);
    } catch (err) {
      pane.actionError = String(err?.message ?? err);
      cx.notify();
    }
  });
}

/** @param {any} pane @param {string} threadId @param {any} cx */
export function deleteThread(pane, threadId, cx) {
  if (!pane.reviewPath) return;
  const reviewPath = pane.reviewPath;
  const on = pane.on;
  cx.spawn(async (cx) => {
    try {
      await mutateReviewFile(reviewPath, on, (seed) => deleteThreadFromDocument(seed, threadId));
      setShared(SHARED_BUMP_KEY, { at: Date.now() });
      pane.refresh(cx);
    } catch (err) {
      pane.actionError = String(err?.message ?? err);
      cx.notify();
    }
  });
}

/** @param {any} pane @param {any} cx */
export function copyReviewPrompt(pane, cx) {
  const prompt = formatReviewDispatchPrompt(pane.reviewDoc.threads, pane.reviewDoc.topics);
  if (!prompt) return;
  cx.write_to_clipboard(prompt);
  pane.copiedFeedbackUntil = Date.now() + 2000;
  notify({
    title: "Review Copied",
    body: "Copied structured review comments to clipboard.",
    level: "info",
  });
  cx.notify();
}

/** @param {any} pane @param {any} cx */
export function submitReviewToAgent(pane, cx) {
  if (pane.submittingReview || !pane.reviewPath) return;
  const reviewPath = pane.reviewPath;
  const on = pane.on;
  const loc = pane.currentLocation();
  const targetAgent = pane.resolvedTargetAgent(loc.spaceId);

  pane.submittingReview = true;
  pane.actionError = null;
  cx.notify();

  cx.spawn(async (cx) => {
    try {
      const promoted = await mutateReviewFile(reviewPath, on, (seed) =>
        promoteDraftThreadsToOpen(seed, new Date().toISOString()),
      );
      const prompt = formatReviewDispatchPrompt(promoted.doc.threads, promoted.doc.topics);
      if (!prompt) {
        pane.actionError = "No draft or open review comments to submit.";
        return;
      }

      if (!targetAgent) {
        cx.write_to_clipboard(prompt);
        notify({
          title: "No Active Agent in Space",
          body: "Promoted comments to Open and copied the review prompt to clipboard.",
          level: "warning",
        });
        return;
      }

      const sendRes = await hc(["send", "--json", targetAgent.address, prompt]);
      if (sendRes.code !== 0) {
        cx.write_to_clipboard(prompt);
        notify({
          title: "Agent Busy / Blocked — Copied Review",
          body: `Could not type directly into ${targetAgent.address}; copied review prompt to clipboard instead.`,
          level: "warning",
        });
      } else {
        const agentLabel = targetAgent.app || targetAgent.program?.name || targetAgent.address;
        notify({
          title: `Sent Review to ${agentLabel}`,
          body: `Dispatched ${promoted.openThreads.length} review comment(s) to ${targetAgent.address}.`,
          level: "success",
        });
      }

      setShared(SHARED_BUMP_KEY, { at: Date.now() });
    } catch (err) {
      pane.actionError = String(err?.message ?? err);
    } finally {
      pane.submittingReview = false;
      pane.refresh(cx);
      cx.notify();
    }
  });
}
