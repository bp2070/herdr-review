// Standard workspace Review pane controller (`role === "pane"`).
import { div } from "gpui-kit";
import { v_flex, InputState, Scrollbar, ScrollHandle, VirtualListScrollHandle } from "gpui-base";
import { checking, focused, nextCommand, panes, run, shared, spaces } from "herdr";
import {
  MOD_NAME,
  SHARED_BUMP_KEY,
  buildCompactListRows,
  buildCompactNavItems,
  buildDetailFileList,
  buildDetailOutlineRows,
  buildTopicGroups,
  computeFooterCounts,
  countReviewedFiles,
  emptyReviewDocument,
  filterFilesForReview,
  findHunkIndices,
  isImageFilePath,
  locationKey,
  parseReviewSettings,
  resolveCompactListScrollIndex,
  resolveDetailMode,
  resolveDetailOutlineScrollIndex,
  resolveWorkspaceLocation,
  stepHunkIndex,
} from "../model.js";
import { createFolderWatchManager, readReviewSettingsFile, spaceAgents } from "../services/review-io.js";
import { getLoadedDiffRowsMap, loadFullDiff, refreshPaneRepo } from "../services/git-loader.js";
import { loadImagePreview } from "../services/image-preview.js";
import {
  confirmDiscard,
  copyReviewPrompt,
  deleteThread,
  deleteTopic,
  openAddTopicModal,
  openCommitModal,
  openInFloatingNvim,
  requestDiscard,
  saveInlineComment,
  setThreadStatus,
  submitReviewToAgent,
  toggleFileReviewed,
  toggleStageAll,
  toggleStageFile,
  toggleStageTopic,
} from "../services/actions.js";
import { handlePaneKeyDown } from "../input/keymap-handler.js";
import { createUiContext } from "../ui/primitives.js";
import { renderOverviewCard, renderReviewDispatchBar } from "../ui/overview.js";
import { renderCompactListRow } from "../ui/compact-list.js";
import { renderDetailWorkspace } from "../ui/detail-diff.js";
import {
  renderActionErrorBanner,
  renderDiscardBanner,
  renderFilterSearchBar,
  renderPaneFooter,
  renderPaneHeader,
} from "../ui/pane-chrome.js";

export class PaneController {
  /** @param {any} p @param {any} cx */
  init(p, cx) {
    this.copyProps = p ?? {};
    this.watchManager = createFolderWatchManager((cx, opts) => this.refresh(cx, false, opts));
    this.handle = cx.focus_handle();
    this.listScroll = ScrollHandle.new();
    this.outlineScroll = ScrollHandle.new();
    this.detailDiffScroll = VirtualListScrollHandle.new();
    this.lastCwdBySpace = new Map();

    this.contextKey = "";
    this.root = null;
    this.gitDir = null;
    this.reviewPath = null;
    this.on = null;
    this.branch = null;
    this.hasHead = true;
    this.headSha = null;

    this.files = [];
    this.limited = false;
    this.reviewDoc = emptyReviewDocument();
    this.reviewDocRevision = 0;
    this.reviewWriteChain = Promise.resolve();
    this.lastSelfReviewWriteAt = 0;
    this.keyMap = parseReviewSettings("").keys;

    this.viewMode = "TOPIC";
    this.filter = "ALL";
    this.query = "";
    this.searchFocused = false;

    this.detailOverride = null;
    this.lastZoomed = null;
    this.lastPaneFocused = false;
    this.focusRetryPending = false;
    this.detailFocusPane = "FILES";
    this.detailSelectedKey = null;
    this.detailOutlineSelectedKey = null;
    this.compactSelectedKey = null;
    this.detailFocusedRowIdx = 0;
    this.revealedCompactKey = null;
    this.revealedCompactIdx = -1;
    this.forceRevealCompact = false;
    this.revealedDetailKey = null;
    this.revealedDetailIdx = -1;
    this.forceRevealDetail = false;
    this.openingNvim = false;

    this.expandedTopics = new Set();
    this.expandedItemDiffs = new Set();
    this.forceFullDiffKeys = new Set();
    this.fullDiffCache = new Map();
    this.detailDiffCache = new Map();
    this.imagePreviewCache = new Map();
    this.svgCodeModePaths = new Set();
    this.autoExpandedRepo = "";

    this.composerTarget = null;
    this.composerText = "";
    this.composerFocused = false;
    this.showResolvedThreads = false;

    this.selectedAgentAddress = null;
    this.submittingReview = false;
    this.copiedFeedbackUntil = 0;
    this.overviewExpanded = true;

    this.loading = false;
    this.mutating = false;
    this.pendingRefresh = false;
    this.pendingDiscard = null;
    this.error = null;
    this.actionError = null;
    this.lastSeenBump = shared(SHARED_BUMP_KEY)?.at ?? null;

    this.searchInput = InputState.new({ value: "", placeholder: "Filter topic, file, comment..." });
    this.searchInput.on("change", (_e, cx) => { this.query = this.searchInput.value(); cx.notify(); });
    this.searchInput.on("focus", (_e, cx) => { this.searchFocused = true; cx.notify(); });
    this.searchInput.on("blur", (_e, cx) => { this.searchFocused = false; cx.notify(); });

    this.commentInput = InputState.new({
      value: "",
      placeholder: "Add review comment (Enter saves draft, Esc cancels)...",
    });
    this.commentInput.on("change", (_e, cx) => { this.composerText = this.commentInput.value(); cx.notify(); });
    this.commentInput.on("focus", (_e, cx) => { this.composerFocused = true; cx.notify(); });
    this.commentInput.on("blur", (_e, cx) => { this.composerFocused = false; cx.notify(); });
    this.commentInput.on("submit", (_e, cx) => this.saveInlineComment(cx));

    if (checking()) return;

    this.schedulePaneFocus(cx);
    cx.spawn(async (cx) => {
      for (;;) {
        const raw = await nextCommand();
        const cmd = String(raw || "").split(".").pop();
        if (cmd === "focus") { this.schedulePaneFocus(cx, { force: true }); cx.notify(); }
        else if (cmd === "refresh") this.refresh(cx, true);
        else if (cmd === "add-topic") this.openAddTopicModal();
        else if (cmd === "commit") this.openCommitModal();
        else if (cmd === "submit-review") this.submitReviewToAgent(cx);
      }
    });

    cx.timer.every(10000, (cx) => this.refresh(cx));
    this.loadReviewSettings(cx);
    this.refresh(cx);
  }

  async close() { this.stopWatches(); }
  stopWatches() { this.watchManager?.stop(); }
  startWatches(root, gitDir, on, cx) { this.watchManager?.start(root, gitDir, on, cx); }

  loadReviewSettings(cx) {
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        const parsed = await readReviewSettingsFile();
        this.keyMap = parsed.keys;
        if (parsed.error) this.actionError = parsed.error;
        cx.notify();
      } catch {
        // Keep defaults
      }
    });
  }

  currentLocation() {
    return resolveWorkspaceLocation({
      spaces: spaces(),
      panes: panes(),
      focused: focused(),
      props: this.copyProps,
      lastCwdBySpace: this.lastCwdBySpace,
    });
  }

  refresh(cx, manual = false, opts = {}) { refreshPaneRepo(this, cx, manual, opts); }
  loadFullDiff(filePath, expectedCtx = this.contextKey, opts = {}) { return loadFullDiff(this, filePath, expectedCtx, opts); }
  loadImagePreview(filePath, expectedCtx = this.contextKey) { return loadImagePreview(this, filePath, expectedCtx); }
  getLoadedDiffRowsMap() { return getLoadedDiffRowsMap(this); }

  toggleSvgCodeMode(filePath, cx) {
    if (!filePath) return;
    const ctxKey = this.contextKey;
    if (this.svgCodeModePaths.has(filePath)) {
      this.svgCodeModePaths.delete(filePath);
      if (!this.imagePreviewCache.has(filePath)) {
        cx.spawn(async (cx) => { await this.loadImagePreview(filePath, ctxKey); cx.notify(); });
      }
    } else {
      this.svgCodeModePaths.add(filePath);
      if (!this.fullDiffCache.has(filePath)) {
        cx.spawn(async (cx) => { await this.loadFullDiff(filePath, ctxKey); cx.notify(); });
      }
      if (!this.detailDiffCache.has(filePath)) {
        cx.spawn(async (cx) => { await this.loadFullDiff(filePath, ctxKey, { fullFile: true }); cx.notify(); });
      }
    }
    cx.notify();
  }

  getMyPane(loc) {
    const allPanes = panes() ?? [];
    if (loc?.tabId) {
      const inTab = allPanes.find((p) => p.tab === loc.tabId && p.mod === MOD_NAME);
      if (inTab) return inTab;
    }
    return allPanes.find((p) => p.mod === MOD_NAME && p.focused) ?? null;
  }

  resolvePaneDetailMode(loc) {
    const myPane = this.getMyPane(loc);
    const isZoomed = Boolean(myPane?.zoomed);
    const zoomChanged = this.lastZoomed !== null && this.lastZoomed !== isZoomed;
    if (zoomChanged) this.detailOverride = null;
    this.lastZoomed = isZoomed;
    return { isZoomed, zoomChanged, isDetail: resolveDetailMode({ manualOverride: this.detailOverride, isZoomed }), myPane };
  }

  schedulePaneFocus(cx, { force = false } = {}) {
    if (checking()) return;
    if (this.focusRetryPending && !force) return;
    this.focusRetryPending = true;
    const tryFocus = () => {
      if (this.searchFocused || this.composerFocused) return;
      if (!force) {
        const myPane = this.getMyPane(this.currentLocation());
        if (myPane && !myPane.focused) return;
      }
      if (!this.handle.is_focused()) this.handle.focus();
    };
    // Never call FocusHandle.focus() synchronously during render/layout; defer to a timer task.
    cx.timer.after(0, () => {
      tryFocus();
      cx.timer.after(45, () => {
        tryFocus();
        cx.timer.after(160, () => { this.focusRetryPending = false; tryFocus(); });
      });
    });
  }

  toggleDetailMode(loc, cx) {
    const { isDetail } = this.resolvePaneDetailMode(loc);
    this.detailOverride = isDetail ? "COMPACT" : "DETAIL";
    cx.notify();
  }

  scrollDetailRowToTop(rowIdx, totalRows) {
    if (!Number.isFinite(rowIdx) || rowIdx < 0 || !totalRows) return;
    try {
      const vpH = this.detailDiffScroll.viewport_size()?.height || 0;
      const offsetY = this.detailDiffScroll.offset()?.y || 0;
      const visibleRows = vpH > 22 ? Math.floor(vpH / 22) : 0;
      const currentTopRow = Math.floor(offsetY / 22);
      if (visibleRows > 1 && rowIdx > currentTopRow) {
        this.detailDiffScroll.scroll_to_item(Math.min(totalRows - 1, rowIdx + visibleRows - 1), "top");
      } else {
        this.detailDiffScroll.scroll_to_item(rowIdx, "top");
      }
    } catch { /* ignore scroll before layout */ }
  }

  selectDetailEntry(entry, cx) {
    if (!entry) return;
    this.detailSelectedKey = entry.key;
    this.detailOutlineSelectedKey = entry.key;
    if (this.viewMode === "TOPIC" && entry.topicId) {
      this.expandedTopics.add(entry.topicId);
    }
    this.detailFocusedRowIdx = 0;
    this.forceRevealDetail = true;
    const ctxKey = this.contextKey;
    if (isImageFilePath(entry.filePath) && !this.imagePreviewCache.has(entry.filePath)) {
      cx.spawn(async (cx) => {
        await this.loadImagePreview(entry.filePath, ctxKey);
        cx.notify();
      });
    }
    const cached = this.detailDiffCache.get(entry.filePath);
    if (!cached) {
      cx.spawn(async (cx) => {
        await this.loadFullDiff(entry.filePath, ctxKey, { fullFile: true });
        const loaded = this.detailDiffCache.get(entry.filePath);
        if (loaded?.rows?.length) {
          const hunks = findHunkIndices(loaded.rows);
          if (hunks.length > 0) {
            this.detailFocusedRowIdx = hunks[0];
            this.scrollDetailRowToTop(hunks[0], loaded.rows.length);
          }
        }
        cx.notify();
      });
    } else if (cached.rows?.length) {
      const hunks = findHunkIndices(cached.rows);
      const targetRow = hunks.length > 0 ? hunks[0] : 0;
      this.detailFocusedRowIdx = targetRow;
      this.scrollDetailRowToTop(targetRow, cached.rows.length);
    }
    cx.notify();
  }

  stepDetailFile(delta, detailEntries, cx) {
    if (!detailEntries || detailEntries.length === 0) return;
    const curIdx = detailEntries.findIndex((e) => e.key === this.detailSelectedKey);
    const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + detailEntries.length) % detailEntries.length;
    this.selectDetailEntry(detailEntries[nextIdx], cx);
  }

  stepDetailOutline(delta, detailOutlineRows, cx) {
    if (!detailOutlineRows || detailOutlineRows.length === 0) return;
    const curKey = this.detailOutlineSelectedKey ?? this.detailSelectedKey;
    const curIdx = detailOutlineRows.findIndex((r) => r.key === curKey);
    const nextIdx =
      curIdx < 0 ? 0 : (curIdx + delta + detailOutlineRows.length) % detailOutlineRows.length;
    const nextRow = detailOutlineRows[nextIdx];
    this.detailOutlineSelectedKey = nextRow.key;
    this.forceRevealDetail = true;
    if (nextRow.kind === "file" && nextRow.entry) {
      this.selectDetailEntry(nextRow.entry, cx);
    } else {
      cx.notify();
    }
  }

  stepDetailHunk(delta, rows, cx) {
    const hunks = findHunkIndices(rows);
    if (hunks.length === 0) return;
    const nextRow = stepHunkIndex(hunks, this.detailFocusedRowIdx, delta);
    if (nextRow < 0) return;
    this.detailFocusedRowIdx = nextRow;
    this.scrollDetailRowToTop(nextRow, rows.length);
    cx.notify();
  }

  stepDetailLine(delta, rows, cx) {
    if (!Array.isArray(rows) || rows.length === 0) return;
    const nextRow = Math.max(0, Math.min(rows.length - 1, this.detailFocusedRowIdx + delta));
    this.detailFocusedRowIdx = nextRow;
    try { this.detailDiffScroll.scroll_to_item(nextRow, "center"); } catch { /* ignore */ }
    cx.notify();
  }

  toggleTopicExpand(topicId, cx) {
    if (this.expandedTopics.has(topicId)) this.expandedTopics.delete(topicId);
    else this.expandedTopics.add(topicId);
    cx.notify();
  }

  toggleItemDiff(diffKey, filePath, needsLiveDiff, cx) {
    if (this.expandedItemDiffs.has(diffKey)) {
      this.expandedItemDiffs.delete(diffKey);
      cx.notify();
      return;
    }
    this.expandedItemDiffs.add(diffKey);
    const ctxKey = this.contextKey;
    cx.notify();
    if (isImageFilePath(filePath) && !this.imagePreviewCache.has(filePath)) {
      cx.spawn(async (cx) => { await this.loadImagePreview(filePath, ctxKey); cx.notify(); });
    }
    if (needsLiveDiff && !this.fullDiffCache.has(filePath)) {
      cx.spawn(async (cx) => { await this.loadFullDiff(filePath, ctxKey); cx.notify(); });
    }
  }

  toggleForceFullDiff(diffKey, filePath, cx) {
    if (this.forceFullDiffKeys.has(diffKey)) {
      this.forceFullDiffKeys.delete(diffKey);
      cx.notify();
      return;
    }
    this.forceFullDiffKeys.add(diffKey);
    const ctxKey = this.contextKey;
    cx.notify();
    if (!this.fullDiffCache.has(filePath)) {
      cx.spawn(async (cx) => { await this.loadFullDiff(filePath, ctxKey); cx.notify(); });
    }
  }

  toggleExpandAll(groups, visibleFiles, cx) {
    if (this.viewMode === "TOPIC") {
      const anyOpen = groups.some((g) => this.expandedTopics.has(g.id));
      if (anyOpen) this.expandedTopics.clear();
      else for (const g of groups) this.expandedTopics.add(g.id);
    } else {
      const anyOpen = visibleFiles.some((f) => this.expandedItemDiffs.has(`file::${f.path}`));
      if (anyOpen) {
        for (const f of visibleFiles) this.expandedItemDiffs.delete(`file::${f.path}`);
      } else {
        const ctxKey = this.contextKey;
        for (const f of visibleFiles) {
          this.expandedItemDiffs.add(`file::${f.path}`);
          if (isImageFilePath(f.path) && !this.imagePreviewCache.has(f.path)) {
            cx.spawn(async (cx) => { await this.loadImagePreview(f.path, ctxKey); cx.notify(); });
          }
          if (!this.fullDiffCache.has(f.path)) {
            cx.spawn(async (cx) => { await this.loadFullDiff(f.path, ctxKey); cx.notify(); });
          }
        }
      }
    }
    cx.notify();
  }

  openComposer(target, cx) {
    if (this.composerTarget?.key === target.key) {
      this.composerTarget = null;
      this.composerText = "";
      this.commentInput.set_value("");
      cx.notify();
      return;
    }
    this.composerTarget = target;
    this.composerText = "";
    this.commentInput.set_value("");
    this.commentInput.focus();
    cx.notify();
  }

  closeComposer(cx) {
    this.composerTarget = null;
    this.composerText = "";
    this.commentInput.set_value("");
    this.handle.focus();
    cx.notify();
  }

  resolvedTargetAgent(spaceId) {
    const candidates = spaceAgents(spaceId);
    if (!candidates.length) return null;
    if (this.selectedAgentAddress) {
      const exact = candidates.find((a) => a.address === this.selectedAgentAddress);
      if (exact) return exact;
    }
    return candidates.find((a) => a.focused) ?? candidates[0];
  }

  cycleTargetAgent(spaceId, cx) {
    const candidates = spaceAgents(spaceId);
    if (candidates.length <= 1) return;
    const current = this.resolvedTargetAgent(spaceId);
    const idx = candidates.findIndex((a) => a.address === current?.address);
    this.selectedAgentAddress = candidates[(idx + 1) % candidates.length].address;
    cx.notify();
  }

  // Action service delegations
  toggleFileReviewed(file, cx, opts) { toggleFileReviewed(this, file, cx, opts); }
  openInFloatingNvim(filePath, line, meta, cx) { openInFloatingNvim(this, filePath, line, meta, cx); }
  toggleStageFile(file, cx) { toggleStageFile(this, file, cx); }
  toggleStageTopic(group, cx) { toggleStageTopic(this, group, cx); }
  toggleStageAll(cx) { toggleStageAll(this, cx); }
  requestDiscard(label, files, cx) { requestDiscard(this, label, files, cx); }
  confirmDiscard(cx) { confirmDiscard(this, cx); }
  openAddTopicModal(initialPaths = []) { openAddTopicModal(this, initialPaths); }
  openCommitModal() { openCommitModal(this); }
  deleteTopic(topicId, cx) { deleteTopic(this, topicId, cx); }
  saveInlineComment(cx) { saveInlineComment(this, cx); }
  setThreadStatus(threadId, status, cx) { setThreadStatus(this, threadId, status, cx); }
  deleteThread(threadId, cx) { deleteThread(this, threadId, cx); }
  copyReviewPrompt(cx) { copyReviewPrompt(this, cx); }
  submitReviewToAgent(cx) { submitReviewToAgent(this, cx); }

  /**
   * Reconcile reactive Herdr workspace state (location, shared bumps, pane focus,
   * selection clamping, and lazy Detail diff loading) before building GPUI elements.
   * @param {any} loc
   * @param {any} cx
   */
  reconcilePaneState(loc, cx) {
    if (!checking()) {
      if (locationKey(loc) !== this.contextKey) this.refresh(cx);
      const bump = shared(SHARED_BUMP_KEY);
      if (bump?.at && bump.at !== this.lastSeenBump) {
        this.lastSeenBump = bump.at;
        if (bump.expandTopicId) this.expandedTopics.add(bump.expandTopicId);
        if (bump.restoreFocusPane) {
          const targetPane = bump.restoreFocusPane;
          cx.timer.after(30, () => run("pane.focus", { pane: targetPane }));
          this.schedulePaneFocus(cx, { force: true });
        }
        this.refresh(cx);
      }
    }

    const { isZoomed, zoomChanged, isDetail, myPane } = this.resolvePaneDetailMode(loc);
    const paneFocused = Boolean(myPane?.focused);
    if (!checking()) {
      const gainedPaneFocus = paneFocused && !this.lastPaneFocused;
      this.lastPaneFocused = paneFocused;
      if (
        paneFocused &&
        !this.searchFocused &&
        !this.composerFocused &&
        (gainedPaneFocus || zoomChanged || !this.handle.is_focused())
      ) {
        this.schedulePaneFocus(cx);
      }
    }

    const diffRowsByPath = this.getLoadedDiffRowsMap();
    const reviewStats = countReviewedFiles(this.reviewDoc, this.files, diffRowsByPath);
    const queryCtx = {
      files: this.files,
      topics: this.reviewDoc.topics,
      threads: this.reviewDoc.threads,
      filter: this.filter,
      query: this.query,
      reviewDoc: this.reviewDoc,
      diffRowsByPath,
    };
    const topicGroups = buildTopicGroups(queryCtx);
    const visibleFiles = filterFilesForReview(queryCtx);
    const detailEntries = buildDetailFileList({
      ...queryCtx,
      topicGroups,
      visibleFiles,
      viewMode: this.viewMode,
    });
    const compactNavItems = buildCompactNavItems({
      topicGroups,
      visibleFiles,
      viewMode: this.viewMode,
      expandedTopics: this.expandedTopics,
    });
    const compactListRows = buildCompactListRows({
      topicGroups,
      visibleFiles,
      viewMode: this.viewMode,
      expandedTopics: this.expandedTopics,
      composerTargetKey: this.composerTarget?.key ?? null,
    });
    const detailOutlineRows = buildDetailOutlineRows({
      topicGroups,
      detailEntries,
      viewMode: this.viewMode,
      expandedTopics: this.expandedTopics,
    });

    if (
      !isDetail &&
      compactNavItems.length > 0 &&
      !compactNavItems.some((item) => item.key === this.compactSelectedKey)
    ) {
      this.compactSelectedKey = compactNavItems[0].key;
    }

    const activeEntry =
      detailEntries.find((e) => e.key === this.detailSelectedKey) ?? detailEntries[0] ?? null;
    if (isDetail && activeEntry && this.detailSelectedKey !== activeEntry.key) {
      this.detailSelectedKey = activeEntry.key;
      this.detailFocusedRowIdx = 0;
    }

    if (
      isDetail &&
      detailOutlineRows.length > 0 &&
      !detailOutlineRows.some((row) => row.key === this.detailOutlineSelectedKey)
    ) {
      this.detailOutlineSelectedKey =
        activeEntry && detailOutlineRows.some((row) => row.key === activeEntry.key)
          ? activeEntry.key
          : detailOutlineRows[0].key;
    }

    if (isDetail) {
      this.revealedCompactKey = null;
      this.revealedCompactIdx = -1;
      this.forceRevealCompact = false;
      const detailKey = this.detailOutlineSelectedKey ?? activeEntry?.key ?? null;
      const outlineIdx = resolveDetailOutlineScrollIndex(detailOutlineRows, detailKey);
      if (
        !checking() &&
        (this.forceRevealDetail ||
          detailKey !== this.revealedDetailKey ||
          outlineIdx !== this.revealedDetailIdx)
      ) {
        this.revealedDetailKey = detailKey;
        this.revealedDetailIdx = outlineIdx;
        this.forceRevealDetail = false;
        if (outlineIdx >= 0) {
          try {
            this.outlineScroll.scroll_to_item(outlineIdx);
          } catch {
            // ignore scroll before layout
          }
        }
      }
    } else {
      this.revealedDetailKey = null;
      this.revealedDetailIdx = -1;
      this.forceRevealDetail = false;
      const compactIdx = resolveCompactListScrollIndex(compactListRows, this.compactSelectedKey);
      if (
        !checking() &&
        (this.forceRevealCompact ||
          this.compactSelectedKey !== this.revealedCompactKey ||
          compactIdx !== this.revealedCompactIdx)
      ) {
        this.revealedCompactKey = this.compactSelectedKey;
        this.revealedCompactIdx = compactIdx;
        this.forceRevealCompact = false;
        if (compactIdx >= 0) {
          try {
            this.listScroll.scroll_to_item(compactIdx);
          } catch {
            // ignore scroll before layout
          }
        }
      }
    }

    const activeDiffEntry = activeEntry ? this.detailDiffCache.get(activeEntry.filePath) : null;
    if (
      isDetail &&
      activeEntry &&
      isImageFilePath(activeEntry.filePath) &&
      !this.imagePreviewCache.has(activeEntry.filePath) &&
      !checking()
    ) {
      const targetPath = activeEntry.filePath;
      const ctxKey = this.contextKey;
      cx.spawn(async (cx) => {
        await this.loadImagePreview(targetPath, ctxKey);
        cx.notify();
      });
    }
    if (isDetail && activeEntry && !activeDiffEntry && !checking()) {
      const targetPath = activeEntry.filePath;
      const ctxKey = this.contextKey;
      cx.spawn(async (cx) => {
        await this.loadFullDiff(targetPath, ctxKey, { fullFile: true });
        const loaded = this.detailDiffCache.get(targetPath);
        if (loaded?.rows?.length) {
          const hunks = findHunkIndices(loaded.rows);
          if (hunks.length > 0 && this.detailFocusedRowIdx === 0) {
            this.detailFocusedRowIdx = hunks[0];
            this.scrollDetailRowToTop(hunks[0], loaded.rows.length);
          }
        }
        cx.notify();
      });
    }

    const activeRows =
      activeDiffEntry && !activeDiffEntry.loading && !activeDiffEntry.error
        ? activeDiffEntry.rows
        : [];
    const activeFileCommentKey = activeEntry ? `detail-file-cmt::${activeEntry.key}` : "";
    const counts = computeFooterCounts(this.files, this.reviewDoc.topics, this.reviewDoc.threads);

    return {
      isZoomed,
      isDetail,
      diffRowsByPath,
      reviewStats,
      topicGroups,
      visibleFiles,
      detailEntries,
      detailOutlineRows,
      compactNavItems,
      compactListRows,
      activeEntry,
      activeDiffEntry,
      activeRows,
      activeFileCommentKey,
      counts,
      allStaged: this.files.length > 0 && this.files.every((f) => f.staged),
      hasDirtyFiles: this.files.length > 0,
      hasStaged: counts.staged > 0,
    };
  }

  /** @param {any} cx */
  render(cx) {
    const loc = this.currentLocation();
    const state = this.reconcilePaneState(loc, cx);
    const ui = createUiContext();
    const { p, mono } = ui;

    const overviewCard = renderOverviewCard(this, state.counts, ui);
    const dispatchBar = renderReviewDispatchBar(this, state.counts, loc.spaceId, ui);
    const discardBanner = renderDiscardBanner(this, ui);
    const errorBanner = renderActionErrorBanner(this, ui);

    return v_flex()
      .id("git-review-pane")
      .track_focus(this.handle)
      .size_full()
      .min_h(0)
      .bg(p.mantle)
      .text_color(p.text)
      .text_size(12)
      .on_key_down((e, cx) => handlePaneKeyDown(this, e, cx, { loc, ...state }))
      .child(renderPaneHeader(this, { loc, ...state }, ui))
      .when(Boolean(overviewCard), (el) => el.child(overviewCard))
      .child(renderFilterSearchBar(this, state, ui))
      .when(Boolean(discardBanner), (el) => el.child(discardBanner))
      .when(Boolean(errorBanner), (el) => el.child(errorBanner))
      .when(state.isDetail, (el) => el.child(renderDetailWorkspace(this, state, ui)))
      .when(!state.isDetail, (el) =>
        el.child(
          div()
            .flex_1()
            .min_h(0)
            .relative()
            .bg(p.base)
            .child(
              v_flex()
                .id("git-review-list")
                .track_scroll(this.listScroll)
                .absolute()
                .inset_0()
                .overflow_y_scroll()
                .p(6)
                .when(this.viewMode === "FILE", (list) => list.gap(5))
                .children(
                  state.compactListRows.map((row) => renderCompactListRow(this, row, ui)),
                )
                .when(state.compactListRows.length === 0, (list) =>
                    list.child(
                      v_flex()
                        .w_full()
                        .py(28)
                        .px(12)
                        .gap(6)
                        .items_center()
                        .justify_center()
                        .font_family(mono)
                        .text_size(11)
                        .text_color(p.dim)
                        .child(
                          this.error
                            ? this.error
                            : this.loading && !this.root
                              ? "Loading repository review state…"
                              : !this.root
                                ? "No active Git workspace."
                                : this.files.length > 0
                                  ? "No changes match the active filter."
                                  : "Working tree clean — ready for next task.",
                        ),
                    ),
                ),
            )
            .child(Scrollbar.vertical("git-review-list").absolute().inset_0()),
        ),
      )
      .when(Boolean(dispatchBar), (el) => el.child(dispatchBar))
      .child(renderPaneFooter(this, state.counts, ui));
  }
}
