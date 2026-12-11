// Barrel re-export for Herdr Review pure model modules.
// Keep free of Herdr, GPUI, and Node-specific imports.

export {
  CATPPUCCIN_MOCHA_FALLBACK,
  GIT_READ_ARGS,
  MOD_NAME,
  REVIEW_FILENAME,
  SHARED_BUMP_KEY,
  UNATTRIBUTED_TOPIC_ID,
  resolvePalette,
  withAlpha,
} from "./model/constants.js";

export {
  joinPosixPath,
  locationKey,
  normalizeRepoPath,
  normalizeSlashes,
  planPaneToggle,
  resolveWorkspaceLocation,
  splitFilePath,
} from "./model/workspace.js";

export {
  buildDiscardCommands,
  buildFullFileDiffLines,
  buildUntrackedDiffLines,
  countLines,
  extractDiffHunkInfo,
  mergeStatusAndStats,
  parseDiffLines,
  parseNumstatZ,
  parsePorcelainStatusZ,
  sliceUnifiedHunks,
  stageAllCommandArgs,
  stageCommandArgs,
  stagePathsCommandArgs,
  untab,
} from "./model/git.js";

export {
  emptyReviewDocument,
  normalizeOverview,
  normalizeReviewDocument,
  normalizeReviewMessage,
  normalizeSuggestedCommit,
  normalizeThread,
  normalizeTopic,
  normalizeTopicFile,
  parseReviewDocument,
  serializeReviewDocument,
} from "./model/document.js";

export {
  addComment,
  addCommentToDocument,
  deleteThread,
  deleteThreadFromDocument,
  hasStaleReviewState,
  promoteDraftThreads,
  promoteDraftThreadsToOpen,
  pruneCleanState,
  pruneCleanStateInDocument,
  removeTopic,
  removeTopicFromDocument,
  setThreadStatus,
  setThreadStatusInDocument,
  upsertTopics,
  upsertTopicsInDocument,
} from "./model/mutations.js";

export {
  computeDiffContentHash,
  computeFileStatSignature,
  countReviewedFiles,
  isFileReviewed,
  setFileReviewed,
  setFileReviewedInDocument,
} from "./model/reviewed.js";

export {
  buildTopicGroups,
  countActiveReviewThreads,
  filterFilesForReview,
} from "./model/grouping.js";

export {
  buildCompactListRows,
  buildCompactNavItems,
  buildGitCommitCommands,
  computeFooterCounts,
  deriveCommitSuggestion,
  deriveOverviewInfo,
  formatRelativeTime,
  formatReviewDispatchPrompt,
  resolveCompactListScrollIndex,
} from "./model/derive.js";

export {
  annotateFullFileHunks,
  buildDetailFileList,
  buildDetailOutlineRows,
  buildEditorLaunchArgv,
  findHunkIndices,
  findHunkSpans,
  resolveDetailMode,
  resolveDetailOutlineScrollIndex,
  resolveTargetLineForRow,
  stepHunkIndex,
} from "./model/detail.js";

export {
  DEFAULT_REVIEW_KEYS,
  formatKeyLabel,
  matchesKeyBinding,
  parseKeyCombo,
  parseReviewSettings,
} from "./model/keys.js";

export {
  IMAGE_EXTENSIONS,
  fitImageDimensions,
  formatByteSize,
  getImageExtension,
  isImageFilePath,
  isSvgFilePath,
  parseImageDimensions,
} from "./model/image.js";
