// Repository status, review-document, and unified diff loading service for the Review pane.
// Keep free of GPUI element builders.
import { checking, readTextFile } from "herdr";
import {
  REVIEW_FILENAME,
  UNATTRIBUTED_TOPIC_ID,
  annotateFullFileHunks,
  buildFullFileDiffLines,
  buildUntrackedDiffLines,
  countLines,
  emptyReviewDocument,
  hasStaleReviewState,
  isImageFilePath,
  joinPosixPath,
  locationKey,
  mergeStatusAndStats,
  parseDiffLines,
  parseNumstatZ,
  parsePorcelainStatusZ,
  parseReviewDocument,
  pruneCleanStateInDocument,
  serializeReviewDocument,
} from "../model.js";
import { gitRead, mutateReviewFile } from "./review-io.js";
import { loadImagePreview } from "./image-preview.js";

/**
 * Collect all currently loaded non-errored diff rows keyed by repo-relative file path.
 * @param {any} pane
 * @returns {Map<string, any[]>}
 */
export function getLoadedDiffRowsMap(pane) {
  const map = new Map();
  for (const [fp, entry] of pane.fullDiffCache.entries()) {
    if (entry && !entry.loading && !entry.error && Array.isArray(entry.rows) && entry.rows.length > 0) {
      map.set(fp, entry.rows);
    }
  }
  for (const [fp, entry] of pane.detailDiffCache.entries()) {
    if (entry && !entry.loading && !entry.error && Array.isArray(entry.rows) && entry.rows.length > 0) {
      map.set(fp, entry.rows);
    }
  }
  return map;
}

/**
 * Load unified diff rows for a single file into either Compact (-U3) or Detail (-U99999 + annotated hunks) cache.
 * @param {any} pane
 * @param {string} filePath
 * @param {string} [expectedCtx]
 * @param {{ fullFile?: boolean }} [opts]
 */
export async function loadFullDiff(pane, filePath, expectedCtx = pane.contextKey, { fullFile = false } = {}) {
  const file = pane.files.find((f) => f.path === filePath);
  if (!file || !pane.root) return;
  const root = pane.root;
  const on = pane.on;
  const cache = fullFile ? pane.detailDiffCache : pane.fullDiffCache;
  const contextFlag = fullFile ? "-U99999" : "-U3";
  const maxLines = fullFile ? 12000 : 400;
  cache.set(filePath, { loading: true, rows: [], error: "" });

  try {
    let lines;
    if (file.fresh) {
      const text = await readTextFile(joinPosixPath(root, filePath), { on }).catch(() => null);
      lines = buildUntrackedDiffLines(text, maxLines);
    } else {
      const [stagedRes, unstagedRes] = await Promise.all([
        file.hasStaged
          ? gitRead(
              ["diff", "--cached", contextFlag, "--no-ext-diff", "--no-textconv", "--no-color", "--", filePath],
              { cwd: root, on },
            )
          : Promise.resolve({ code: 0, stdout: "" }),
        file.hasUnstaged
          ? gitRead(
              ["diff", contextFlag, "--no-ext-diff", "--no-textconv", "--no-color", "--", filePath],
              { cwd: root, on },
            )
          : Promise.resolve({ code: 0, stdout: "" }),
      ]);

      let untrackedText = null;
      if (!pane.hasHead && file.status === "A" && !stagedRes.stdout && !unstagedRes.stdout) {
        untrackedText = await readTextFile(joinPosixPath(root, filePath), { on }).catch(() => null);
      }

      lines = buildFullFileDiffLines({
        fresh: file.fresh,
        hasHead: pane.hasHead,
        status: file.status,
        binary: file.binary,
        stagedOut: stagedRes.code === 0 ? stagedRes.stdout : "",
        unstagedOut: unstagedRes.code === 0 ? unstagedRes.stdout : "",
        untrackedText,
        maxLines,
      });
    }

    if (pane.contextKey === expectedCtx) {
      const parsed = parseDiffLines(lines);
      cache.set(filePath, {
        loading: false,
        rows: fullFile ? annotateFullFileHunks(parsed) : parsed,
        error: "",
      });
    }
  } catch (err) {
    if (pane.contextKey === expectedCtx) {
      cache.set(filePath, {
        loading: false,
        rows: [],
        error: String(err?.message ?? err),
      });
    }
  }
}

/**
 * Refresh live git status, numstat, untracked line counts, herdr-review.json, and active diffs.
 * @param {any} pane
 * @param {any} cx
 * @param {boolean} [manual]
 * @param {{ reviewDocOnly?: boolean }} [opts]
 */
export function refreshPaneRepo(pane, cx, manual = false, { reviewDocOnly = false } = {}) {
  if (checking()) return;
  if (
    reviewDocOnly &&
    !manual &&
    pane.lastSelfReviewWriteAt &&
    Date.now() - pane.lastSelfReviewWriteAt < 1000
  ) {
    return;
  }
  pane.loadReviewSettings(cx);
  if (pane.loading || pane.mutating) {
    pane.pendingRefresh = true;
    return;
  }

  const loc = pane.currentLocation();
  const ctxKey = locationKey(loc);
  const sameContext = ctxKey === pane.contextKey;
  if (!sameContext) {
    pane.contextKey = ctxKey;
    pane.root = null;
    pane.gitDir = null;
    pane.reviewPath = null;
    pane.headSha = null;
    pane.files = [];
    pane.reviewDoc = emptyReviewDocument();
    pane.fullDiffCache.clear();
    pane.detailDiffCache.clear();
    pane.imagePreviewCache.clear();
    pane.expandedTopics.clear();
    pane.expandedItemDiffs.clear();
    pane.composerTarget = null;
    pane.error = null;
    pane.actionError = null;
    pane.stopWatches();
  }

  if (manual) {
    pane.actionError = null;
    pane.fullDiffCache.clear();
    pane.imagePreviewCache.clear();
  }

  if (!loc.cwd) {
    pane.branch = null;
    return;
  }

  // Fast path: only herdr-review.json changed externally; reload it without wiping diff/image caches.
  if (reviewDocOnly && !manual && sameContext && pane.reviewPath) {
    const startRev = pane.reviewDocRevision ?? 0;
    const reviewPath = pane.reviewPath;
    pane.loading = true;
    cx.spawn(async (cx) => {
      try {
        const reviewRaw = await readTextFile(reviewPath, { on: loc.on }).catch(() => null);
        if (locationKey(pane.currentLocation()) !== ctxKey) return;
        if ((pane.reviewDocRevision ?? 0) === startRev) {
          pane.reviewDoc = parseReviewDocument(reviewRaw ?? "");
        }
      } finally {
        pane.loading = false;
        cx.notify();
        if (pane.pendingRefresh) {
          pane.pendingRefresh = false;
          refreshPaneRepo(pane, cx);
        }
      }
    });
    return;
  }

  pane.loading = true;
  pane.on = loc.on;
  const startReviewDocRev = pane.reviewDocRevision ?? 0;
  if (manual) cx.notify();

  cx.spawn(async (cx) => {
    try {
      const [topRes, gitDirRes] = await Promise.all([
        gitRead(["rev-parse", "--show-toplevel"], { cwd: loc.cwd, on: loc.on }),
        gitRead(["rev-parse", "--path-format=absolute", "--git-dir"], { cwd: loc.cwd, on: loc.on }),
      ]);

      if (locationKey(pane.currentLocation()) !== ctxKey) return;

      if (topRes.code !== 0 || gitDirRes.code !== 0) {
        pane.root = null;
        pane.gitDir = null;
        pane.reviewPath = null;
        pane.branch = null;
        pane.headSha = null;
        pane.files = [];
        pane.reviewDoc = emptyReviewDocument();
        pane.error = "Not a Git repository";
        pane.stopWatches();
        return;
      }

      const root = topRes.stdout.trim();
      const gitDir = gitDirRes.stdout.trim();
      const reviewPath = joinPosixPath(gitDir, REVIEW_FILENAME);
      const repoGitRead = (args) => gitRead(args, { cwd: root, on: loc.on });

      const [statusRes, headRes, branchRes, stagedStatRes, unstagedStatRes, reviewRaw] =
        await Promise.all([
          repoGitRead(["status", "--porcelain=v1", "-z", "--untracked-files=all"]),
          repoGitRead(["rev-parse", "--verify", "HEAD"]),
          repoGitRead(["symbolic-ref", "--short", "-q", "HEAD"]),
          repoGitRead(["diff", "--cached", "--numstat", "-z", "--no-renames"]),
          repoGitRead(["diff", "--numstat", "-z", "--no-renames"]),
          readTextFile(reviewPath, { on: loc.on }).catch(() => null),
        ]);

      if (locationKey(pane.currentLocation()) !== ctxKey) return;
      if (statusRes.code !== 0) throw new Error(statusRes.stderr || "git status failed");

      const parsedStatus = parsePorcelainStatusZ(statusRes.stdout, 1000);
      const stagedStats = stagedStatRes.code === 0 ? parseNumstatZ(stagedStatRes.stdout) : {};
      const unstagedStats = unstagedStatRes.code === 0 ? parseNumstatZ(unstagedStatRes.stdout) : {};

      const untrackedLineCounts = {};
      const freshEntries = parsedStatus.entries.filter((e) => e.fresh).slice(0, 40);
      if (freshEntries.length > 0) {
        await Promise.all(
          freshEntries.map(async (entry) => {
            const text = await readTextFile(joinPosixPath(root, entry.path), { on: loc.on }).catch(() => null);
            if (text !== null && !text.includes("\0")) {
              untrackedLineCounts[entry.path] = countLines(text);
            }
          }),
        );
      }

      if (locationKey(pane.currentLocation()) !== ctxKey) return;

      const files = mergeStatusAndStats(
        parsedStatus.entries,
        stagedStats,
        unstagedStats,
        untrackedLineCounts,
      );
      const headSha = headRes.code === 0 ? headRes.stdout.trim() : "";
      const dirtyPaths = new Set(parsedStatus.entries.map((e) => e.path));
      const parsedDoc = parseReviewDocument(reviewRaw ?? "");
      const headChanged = Boolean(
        (pane.root === root && pane.headSha && headSha && pane.headSha !== headSha) ||
          (headSha && parsedDoc.headSha && parsedDoc.headSha !== headSha),
      );
      const isStale = headChanged || hasStaleReviewState(parsedDoc, dirtyPaths, headSha || undefined);

      let reviewDoc = parsedDoc;
      if (reviewRaw !== null && isStale) {
        const pruned = pruneCleanStateInDocument(reviewRaw, dirtyPaths, {
          dropResolvedThreads: true,
          resetSummary: headChanged,
          headSha: headSha || undefined,
        });
        reviewDoc = pruned.doc;
        if (pruned.text !== serializeReviewDocument(parsedDoc)) {
          await mutateReviewFile(reviewPath, loc.on, (seed) =>
            pruneCleanStateInDocument(seed, dirtyPaths, {
              dropResolvedThreads: true,
              resetSummary: headChanged,
              headSha: headSha || undefined,
            }),
          ).catch(() => {});
        }
      }

      pane.root = root;
      pane.gitDir = gitDir;
      pane.reviewPath = reviewPath;
      pane.hasHead = headRes.code === 0;
      pane.headSha = headSha;
      pane.branch =
        branchRes.code === 0 ? branchRes.stdout.trim() : loc.branch || (pane.hasHead ? "detached" : "main");
      pane.files = files;
      pane.limited = parsedStatus.limited;
      // Do not clobber a newer local optimistic reviewDoc mutation (e.g. Mark Reviewed click)
      if ((pane.reviewDocRevision ?? 0) === startReviewDocRev) {
        pane.reviewDoc = reviewDoc;
      }
      pane.error = null;

      if (pane.autoExpandedRepo !== root) {
        pane.autoExpandedRepo = root;
        for (const t of reviewDoc.topics.slice(0, 5)) {
          pane.expandedTopics.add(t.id);
        }
        if (reviewDoc.topics.length === 0 && files.length > 0) {
          pane.expandedTopics.add(UNATTRIBUTED_TOPIC_ID);
        }
      }

      const neededCompactPaths = new Set();
      for (const key of pane.expandedItemDiffs) {
        const idx = key.indexOf("::");
        if (idx >= 0) {
          const fp = key.slice(idx + 2);
          if (files.some((f) => f.path === fp)) neededCompactPaths.add(fp);
        }
      }
      let neededDetailPath = null;
      if (pane.detailSelectedKey) {
        const idx = pane.detailSelectedKey.indexOf("::");
        if (idx >= 0) {
          const fp = pane.detailSelectedKey.slice(idx + 2);
          if (files.some((f) => f.path === fp)) neededDetailPath = fp;
        }
      }
      pane.fullDiffCache.clear();
      pane.detailDiffCache.clear();
      pane.imagePreviewCache.clear();
      const neededImagePaths = new Set();
      for (const fp of neededCompactPaths) {
        if (isImageFilePath(fp)) neededImagePaths.add(fp);
      }
      if (neededDetailPath && isImageFilePath(neededDetailPath)) {
        neededImagePaths.add(neededDetailPath);
      }
      await Promise.all([
        ...[...neededCompactPaths].map((fp) => loadFullDiff(pane, fp, ctxKey, { fullFile: false })),
        ...(neededDetailPath ? [loadFullDiff(pane, neededDetailPath, ctxKey, { fullFile: true })] : []),
        ...[...neededImagePaths].map((fp) => loadImagePreview(pane, fp, ctxKey)),
      ]);

      pane.startWatches(root, gitDir, loc.on, cx);
    } catch (err) {
      if (locationKey(pane.currentLocation()) === ctxKey) {
        pane.error = String(err?.message ?? err);
      }
    } finally {
      pane.loading = false;
      cx.notify();
      if (pane.pendingRefresh) {
        pane.pendingRefresh = false;
        refreshPaneRepo(pane, cx);
      }
    }
  });
}
