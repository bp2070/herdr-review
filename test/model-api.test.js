import assert from "node:assert/strict";
import test from "node:test";
import * as model from "../mods/review/model.js";

// Phase 0 compatibility contract: Phase 2 may move implementations, but the
// model.js barrel must retain this exact public surface for existing consumers.
const MODEL_PUBLIC_API = [
  "CATPPUCCIN_MOCHA_FALLBACK", "DEFAULT_REVIEW_KEYS", "GIT_READ_ARGS", "MOD_NAME", "REVIEW_FILENAME", "SHARED_BUMP_KEY", "UNATTRIBUTED_TOPIC_ID",
  "addCommentToDocument", "annotateFullFileHunks", "buildCompactNavItems", "buildDetailFileList", "buildDiscardCommands", "buildEditorLaunchArgv", "buildFullFileDiffLines", "buildGitCommitCommands", "buildTopicGroups", "buildUntrackedDiffLines",
  "computeDiffContentHash", "computeFileStatSignature", "computeFooterCounts", "countActiveReviewThreads", "countLines", "countReviewedFiles", "deleteThreadFromDocument", "deriveCommitSuggestion", "deriveOverviewInfo", "emptyReviewDocument", "extractDiffHunkInfo", "filterFilesForReview", "findHunkIndices", "findHunkSpans", "formatKeyLabel", "formatRelativeTime", "formatReviewDispatchPrompt", "isFileReviewed", "joinPosixPath", "locationKey", "matchesKeyBinding", "mergeStatusAndStats", "normalizeOverview", "normalizeRepoPath", "normalizeReviewMessage", "normalizeSlashes", "normalizeSuggestedCommit", "normalizeThread", "normalizeTopic", "normalizeTopicFile", "parseDiffLines", "parseKeyCombo", "parseNumstatZ", "parsePorcelainStatusZ", "parseReviewDocument", "parseReviewSettings", "planPaneToggle", "promoteDraftThreadsToOpen", "pruneCleanStateInDocument", "removeTopicFromDocument", "resolveDetailMode", "resolvePalette", "resolveTargetLineForRow", "resolveWorkspaceLocation", "serializeReviewDocument", "setFileReviewedInDocument", "setThreadStatusInDocument", "sliceUnifiedHunks", "splitFilePath", "stageAllCommandArgs", "stageCommandArgs", "stagePathsCommandArgs", "stepHunkIndex", "untab", "upsertTopicsInDocument", "withAlpha",
].sort();

test("model.js barrel retains its 73-symbol public API", () => {
  assert.equal(MODEL_PUBLIC_API.length, 73);
  assert.deepEqual(Object.keys(model).sort(), MODEL_PUBLIC_API);
});
