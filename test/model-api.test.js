import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as model from "../mods/review/model.js";

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Phase 0 compatibility contract: the model.js barrel must retain every original
// named export across the Phase 2 split.
const MODEL_BASELINE_EXPORTS = [
  "CATPPUCCIN_MOCHA_FALLBACK", "DEFAULT_REVIEW_KEYS", "GIT_READ_ARGS", "MOD_NAME", "REVIEW_FILENAME", "SHARED_BUMP_KEY", "UNATTRIBUTED_TOPIC_ID",
  "addCommentToDocument", "annotateFullFileHunks", "buildCompactNavItems", "buildDetailFileList", "buildDiscardCommands", "buildEditorLaunchArgv", "buildFullFileDiffLines", "buildGitCommitCommands", "buildTopicGroups", "buildUntrackedDiffLines",
  "computeDiffContentHash", "computeFileStatSignature", "computeFooterCounts", "countActiveReviewThreads", "countLines", "countReviewedFiles", "deleteThreadFromDocument", "deriveCommitSuggestion", "deriveOverviewInfo", "emptyReviewDocument", "extractDiffHunkInfo", "filterFilesForReview", "findHunkIndices", "findHunkSpans", "formatKeyLabel", "formatRelativeTime", "formatReviewDispatchPrompt", "isFileReviewed", "joinPosixPath", "locationKey", "matchesKeyBinding", "mergeStatusAndStats", "normalizeOverview", "normalizeRepoPath", "normalizeReviewMessage", "normalizeSlashes", "normalizeSuggestedCommit", "normalizeThread", "normalizeTopic", "normalizeTopicFile", "parseDiffLines", "parseKeyCombo", "parseNumstatZ", "parsePorcelainStatusZ", "parseReviewDocument", "parseReviewSettings", "planPaneToggle", "promoteDraftThreadsToOpen", "pruneCleanStateInDocument", "removeTopicFromDocument", "resolveDetailMode", "resolvePalette", "resolveTargetLineForRow", "resolveWorkspaceLocation", "serializeReviewDocument", "setFileReviewedInDocument", "setThreadStatusInDocument", "sliceUnifiedHunks", "splitFilePath", "stageAllCommandArgs", "stageCommandArgs", "stagePathsCommandArgs", "stepHunkIndex", "untab", "upsertTopicsInDocument", "withAlpha",
].sort();

test("model.js barrel retains all 73 baseline public exports", () => {
  assert.equal(MODEL_BASELINE_EXPORTS.length, 73);
  const missing = MODEL_BASELINE_EXPORTS.filter((name) => !(name in model));
  assert.deepEqual(missing, []);
});

test("model leaf modules never import the model.js barrel", async () => {
  const leafDir = path.join(repoDir, "mods", "review", "model");
  const entries = (await fs.readdir(leafDir)).filter((name) => name.endsWith(".js"));
  assert.ok(entries.length >= 10);
  for (const name of entries) {
    const src = await fs.readFile(path.join(leafDir, name), "utf8");
    assert.doesNotMatch(src, /from\s+["']\.\.\/model\.js["']/, `${name} must not import ../model.js`);
  }
});
