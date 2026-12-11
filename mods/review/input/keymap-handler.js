// Keyboard dispatch for Detail Mode and Compact Mode in the Herdr Review pane.
import {
  extractDiffHunkInfo,
  matchesKeyBinding,
  parseDiffLines,
  resolveTargetLineForRow,
} from "../model.js";

/**
 * Handle key events while Detail Mode is active.
 * @param {any} pane
 * @param {any} e
 * @param {any} cx
 * @param {{
 *   detailEntries: any[],
 *   activeEntry: any,
 *   activeRows: any[],
 *   activeFileCommentKey: string,
 *   hasDirtyFiles: boolean,
 * }} state
 */
export function handleDetailKey(pane, e, cx, {
  detailEntries,
  detailOutlineRows = [],
  activeEntry,
  activeRows,
  activeFileCommentKey,
  hasDirtyFiles,
}) {
  const km = pane.keyMap;
  const outlineKey = pane.detailOutlineSelectedKey ?? activeEntry?.key ?? null;
  const selectedOutlineRow = Array.isArray(detailOutlineRows)
    ? detailOutlineRows.find((r) => r.key === outlineKey) ?? null
    : null;
  const isTopicSelected =
    pane.detailFocusPane === "FILES" && selectedOutlineRow?.kind === "topic";

  if (matchesKeyBinding(e, km.focusFiles)) {
    if (pane.detailFocusPane !== "FILES") {
      pane.detailFocusPane = "FILES";
      cx.notify();
    }
    cx.stop_propagation();
    return;
  }
  if (pane.detailFocusPane === "FILES" && matchesKeyBinding(e, km.toggleExpand)) {
    if (isTopicSelected) {
      pane.toggleTopicExpand(selectedOutlineRow.topicId, cx);
    } else if (pane.detailFocusPane !== "DIFF") {
      pane.detailFocusPane = "DIFF";
      cx.notify();
    }
    cx.stop_propagation();
    return;
  }
  if (matchesKeyBinding(e, km.focusDiff)) {
    if (pane.detailFocusPane !== "DIFF") {
      pane.detailFocusPane = "DIFF";
      cx.notify();
    }
    cx.stop_propagation();
    return;
  }
  if (matchesKeyBinding(e, km.lineDown)) {
    pane.detailFocusPane = "DIFF";
    pane.stepDetailLine(1, activeRows, cx);
    cx.stop_propagation();
    return;
  }
  if (matchesKeyBinding(e, km.lineUp)) {
    pane.detailFocusPane = "DIFF";
    pane.stepDetailLine(-1, activeRows, cx);
    cx.stop_propagation();
    return;
  }
  if (matchesKeyBinding(e, km.down)) {
    if (pane.detailFocusPane === "FILES") {
      if (typeof pane.stepDetailOutline === "function" && detailOutlineRows.length > 0) {
        pane.stepDetailOutline(1, detailOutlineRows, cx);
      } else {
        pane.stepDetailFile(1, detailEntries, cx);
      }
    } else {
      pane.stepDetailHunk(1, activeRows, cx);
    }
    cx.stop_propagation();
    return;
  }
  if (matchesKeyBinding(e, km.up)) {
    if (pane.detailFocusPane === "FILES") {
      if (typeof pane.stepDetailOutline === "function" && detailOutlineRows.length > 0) {
        pane.stepDetailOutline(-1, detailOutlineRows, cx);
      } else {
        pane.stepDetailFile(-1, detailEntries, cx);
      }
    } else {
      pane.stepDetailHunk(-1, activeRows, cx);
    }
    cx.stop_propagation();
    return;
  }
  if (matchesKeyBinding(e, km.nextFile)) {
    pane.stepDetailFile(1, detailEntries, cx);
    cx.stop_propagation();
    return;
  }
  if (matchesKeyBinding(e, km.prevFile)) {
    pane.stepDetailFile(-1, detailEntries, cx);
    cx.stop_propagation();
    return;
  }
  if (matchesKeyBinding(e, km.nextHunk)) {
    pane.detailFocusPane = "DIFF";
    pane.stepDetailHunk(1, activeRows, cx);
    cx.stop_propagation();
    return;
  }
  if (matchesKeyBinding(e, km.prevHunk)) {
    pane.detailFocusPane = "DIFF";
    pane.stepDetailHunk(-1, activeRows, cx);
    cx.stop_propagation();
    return;
  }
  if (activeEntry && matchesKeyBinding(e, km.reviewedNext)) {
    pane.toggleFileReviewed(activeEntry.gitFile, cx, {
      advanceToNextUnreviewed: true,
      detailEntries,
    });
    cx.stop_propagation();
    return;
  }
  if (activeEntry && matchesKeyBinding(e, km.reviewed)) {
    pane.toggleFileReviewed(activeEntry.gitFile, cx, {
      advanceToNextUnreviewed: false,
      detailEntries,
    });
    cx.stop_propagation();
    return;
  }
  if (isTopicSelected && matchesKeyBinding(e, km.stage)) {
    pane.toggleStageTopic(selectedOutlineRow.group, cx);
    cx.stop_propagation();
    return;
  }
  if (activeEntry && matchesKeyBinding(e, km.stage)) {
    pane.toggleStageFile(activeEntry.gitFile, cx);
    cx.stop_propagation();
    return;
  }
  if (isTopicSelected && matchesKeyBinding(e, km.discard)) {
    const count = selectedOutlineRow.group.gitFiles.length;
    pane.requestDiscard(
      `topic "${selectedOutlineRow.group.title}" (${count} file${count === 1 ? "" : "s"})`,
      selectedOutlineRow.group.gitFiles,
      cx,
    );
    cx.stop_propagation();
    return;
  }
  if (activeEntry && matchesKeyBinding(e, km.discard)) {
    pane.requestDiscard(activeEntry.filePath, [activeEntry.gitFile], cx);
    cx.stop_propagation();
    return;
  }
  if (activeEntry && matchesKeyBinding(e, km.edit)) {
    const targetLine = resolveTargetLineForRow(activeRows, pane.detailFocusedRowIdx);
    pane.openInFloatingNvim(
      activeEntry.filePath,
      targetLine,
      {
        topicTitle: activeEntry.topicTitle,
        fileSummary: activeEntry.summary,
      },
      cx,
    );
    cx.stop_propagation();
    return;
  }
  if (activeEntry && matchesKeyBinding(e, km.comment)) {
    const row = activeRows[pane.detailFocusedRowIdx];
    const targetLine = resolveTargetLineForRow(activeRows, pane.detailFocusedRowIdx);
    const targetKey =
      row?.kind === "@"
        ? `detail-hunk::${activeEntry.key}::${pane.detailFocusedRowIdx}`
        : row
          ? `detail-line::${activeEntry.key}::${pane.detailFocusedRowIdx}`
          : activeFileCommentKey;
    pane.openComposer(
      {
        key: targetKey,
        topicId: activeEntry.topicId,
        filePath: activeEntry.filePath,
        lineNumber: targetLine,
        lineRange: targetLine ? `L${targetLine}` : activeEntry.lineRange || "",
        codeExcerpt: row?.text || "",
      },
      cx,
    );
    cx.stop_propagation();
    return;
  }
  if (matchesKeyBinding(e, km.commitDetail) && hasDirtyFiles) {
    pane.openCommitModal();
    cx.stop_propagation();
  }
}

/**
 * Handle key events while Compact Mode is active.
 * @param {any} pane
 * @param {any} e
 * @param {any} cx
 * @param {{
 *   compactNavItems: any[],
 *   topicGroups: any[],
 *   diffRowsByPath: Map<string, any[]>,
 *   hasDirtyFiles: boolean,
 * }} state
 */
export function handleCompactKey(pane, e, cx, {
  compactNavItems,
  topicGroups,
  diffRowsByPath,
  hasDirtyFiles,
}) {
  const km = pane.keyMap;

  if (matchesKeyBinding(e, km.down) || matchesKeyBinding(e, km.up)) {
    if (compactNavItems.length > 0) {
      const delta = matchesKeyBinding(e, km.down) ? 1 : -1;
      const curIdx = compactNavItems.findIndex((it) => it.key === pane.compactSelectedKey);
      const nextIdx =
        curIdx < 0
          ? 0
          : (curIdx + delta + compactNavItems.length) % compactNavItems.length;
      const nextItem = compactNavItems[nextIdx];
      pane.compactSelectedKey = nextItem.key;
      pane.forceRevealCompact = true;
      cx.notify();
    }
    cx.stop_propagation();
    return;
  }

  const activeCompact =
    compactNavItems.find((it) => it.key === pane.compactSelectedKey) ?? null;

  if (activeCompact && matchesKeyBinding(e, km.toggleExpand)) {
    if (activeCompact.kind === "topic") {
      pane.toggleTopicExpand(activeCompact.topicId, cx);
    } else if (activeCompact.file) {
      const hunkInfo = activeCompact.item
        ? extractDiffHunkInfo(activeCompact.item)
        : { hasDiff: false };
      const forceFull = pane.forceFullDiffKeys.has(activeCompact.diffKey);
      const needsLiveDiff = !hunkInfo.hasDiff || forceFull;
      pane.toggleItemDiff(activeCompact.diffKey, activeCompact.file.path, needsLiveDiff, cx);
    }
    cx.stop_propagation();
    return;
  }
  if (activeCompact && matchesKeyBinding(e, km.stage)) {
    if (activeCompact.kind === "topic") {
      pane.toggleStageTopic(activeCompact.group, cx);
    } else if (activeCompact.file) {
      pane.toggleStageFile(activeCompact.file, cx);
    }
    cx.stop_propagation();
    return;
  }
  if (activeCompact && matchesKeyBinding(e, km.discard)) {
    if (activeCompact.kind === "topic") {
      const count = activeCompact.group.gitFiles.length;
      pane.requestDiscard(
        `topic "${activeCompact.group.title}" (${count} file${count === 1 ? "" : "s"})`,
        activeCompact.group.gitFiles,
        cx,
      );
    } else if (activeCompact.file) {
      pane.requestDiscard(activeCompact.file.path, [activeCompact.file], cx);
    }
    cx.stop_propagation();
    return;
  }
  if (activeCompact?.kind === "file" && activeCompact.file && matchesKeyBinding(e, km.reviewed)) {
    pane.toggleFileReviewed(activeCompact.file, cx);
    cx.stop_propagation();
    return;
  }
  if (activeCompact?.kind === "file" && activeCompact.file && matchesKeyBinding(e, km.edit)) {
    const loadedRows = diffRowsByPath.get(activeCompact.file.path) ?? null;
    const hunkLines = activeCompact.item ? extractDiffHunkInfo(activeCompact.item).lines : [];
    const firstLine = resolveTargetLineForRow(
      loadedRows || parseDiffLines(hunkLines),
      0,
    );
    pane.openInFloatingNvim(
      activeCompact.file.path,
      firstLine,
      { fileSummary: activeCompact.item?.summary || "" },
      cx,
    );
    cx.stop_propagation();
    return;
  }
  if (matchesKeyBinding(e, km.commitCompact) && hasDirtyFiles) {
    pane.openCommitModal();
    cx.stop_propagation();
  }
}

/**
 * Top-level keydown dispatcher for the review pane (handles Esc, pending discard, Detail toggle, and mode dispatch).
 * @param {any} pane
 * @param {any} e
 * @param {any} cx
 * @param {{
 *   loc: any,
 *   isDetail: boolean,
 *   detailEntries: any[],
 *   activeEntry: any,
 *   activeRows: any[],
 *   activeFileCommentKey: string,
 *   compactNavItems: any[],
 *   topicGroups: any[],
 *   diffRowsByPath: Map<string, any[]>,
 *   hasDirtyFiles: boolean,
 * }} state
 */
export function handlePaneKeyDown(pane, e, cx, state) {
  if (e.key === "escape") {
    if (pane.pendingDiscard) {
      pane.pendingDiscard = null;
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (pane.composerTarget) {
      pane.closeComposer(cx);
      cx.stop_propagation();
    } else if (pane.searchFocused) {
      pane.handle.focus();
      cx.stop_propagation();
      cx.notify();
    }
    return;
  }
  if (pane.searchFocused || pane.composerFocused) return;

  const key = String(e.key || "");
  if (pane.pendingDiscard) {
    if (
      !e.modifiers?.control &&
      !e.modifiers?.alt &&
      !e.modifiers?.platform &&
      (key === "y" || key === "Y" || key === "enter")
    ) {
      pane.confirmDiscard(cx);
      cx.stop_propagation();
      return;
    }
    if (
      !e.modifiers?.control &&
      !e.modifiers?.alt &&
      !e.modifiers?.platform &&
      (key === "n" || key === "N")
    ) {
      pane.pendingDiscard = null;
      cx.stop_propagation();
      cx.notify();
      return;
    }
    return;
  }

  if (matchesKeyBinding(e, pane.keyMap.toggleDetail)) {
    pane.toggleDetailMode(state.loc, cx);
    cx.stop_propagation();
    return;
  }

  if (state.isDetail) {
    handleDetailKey(pane, e, cx, state);
  } else {
    handleCompactKey(pane, e, cx, state);
  }
}
