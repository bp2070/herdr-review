import assert from "node:assert/strict";
import test from "node:test";
import {
  UNATTRIBUTED_TOPIC_ID,
  addCommentToDocument,
  annotateFullFileHunks,
  buildCompactNavItems,
  buildDetailFileList,
  buildDiscardCommands,
  buildEditorLaunchArgv,
  buildFullFileDiffLines,
  buildGitCommitCommands,
  buildTopicGroups,
  computeDiffContentHash,
  computeFileStatSignature,
  countActiveReviewThreads,
  countReviewedFiles,
  deriveCommitSuggestion,
  deriveOverviewInfo,
  extractDiffHunkInfo,
  filterFilesForReview,
  findHunkIndices,
  findHunkSpans,
  formatKeyLabel,
  formatRelativeTime,
  formatReviewDispatchPrompt,
  isFileReviewed,
  matchesKeyBinding,
  mergeStatusAndStats,
  normalizeRepoPath,
  parseDiffLines,
  parseNumstatZ,
  parsePorcelainStatusZ,
  parseReviewSettings,
  planPaneToggle,
  promoteDraftThreadsToOpen,
  pruneCleanStateInDocument,
  resolveDetailMode,
  resolveTargetLineForRow,
  resolveWorkspaceLocation,
  setFileReviewedInDocument,
  setThreadStatusInDocument,
  stageAllCommandArgs,
  stageCommandArgs,
  stagePathsCommandArgs,
  stepHunkIndex,
  upsertTopicsInDocument,
  withAlpha,
} from "../mods/review/model.js";

test("normalizeRepoPath handles Windows separators, repo roots, and leading ./", () => {
  assert.equal(
    normalizeRepoPath("C:\\Users\\dev\\repo\\src\\auth\\session.ts", "C:/Users/dev/repo"),
    "src/auth/session.ts",
  );
  assert.equal(normalizeRepoPath("./src/outbox/poller.ts"), "src/outbox/poller.ts");
  assert.equal(normalizeRepoPath("README.md"), "README.md");
});

test("resolveWorkspaceLocation preserves sibling terminal cwd when review mod pane is focused", () => {
  const lastCwdBySpace = new Map();
  const spaces = [
    {
      id: "sp1",
      active: true,
      folder: "",
      machine: null,
      branch: "main",
      tabs: [{ id: "tb1", active: true }],
    },
  ];
  const panes = [
    { pane: "p-term", tab: "tb1", terminal: "t1", cwd: "C:/repo/service-outbox", branch: "feat/outbox" },
    { pane: "p-mod", tab: "tb1", terminal: null, mod: "review", cwd: null, branch: null },
  ];

  const loc = resolveWorkspaceLocation({
    spaces,
    panes,
    focused: { space: "sp1", tab: "tb1", pane: "p-mod", terminal: null, cwd: null },
    lastCwdBySpace,
  });

  assert.equal(loc.cwd, "C:/repo/service-outbox");
  assert.equal(loc.branch, "feat/outbox");
  assert.equal(loc.on, null);
});

test("planPaneToggle splits right when absent and closes pane when present", () => {
  const spaces = [{ id: "sp1", active: true, tabs: [{ id: "tb1", active: true }] }];
  const openAction = planPaneToggle({
    spaces,
    panes: [{ pane: "p1", tab: "tb1", terminal: "t1" }],
    focused: { space: "sp1", tab: "tb1", pane: "p1" },
  });
  assert.deepEqual(openAction, {
    command: "pane.split",
    args: { direction: "right", pane: "p1", mod: "review" },
  });

  const closeAction = planPaneToggle({
    spaces,
    panes: [
      { pane: "p1", tab: "tb1", terminal: "t1" },
      { pane: "p2", tab: "tb1", terminal: null, mod: "review" },
    ],
    focused: { space: "sp1", tab: "tb1", pane: "p2" },
  });
  assert.deepEqual(closeAction, {
    command: "pane.close",
    args: { pane: "p2" },
  });
});

test("parsePorcelainStatusZ, mergeStatusAndStats, and topic staging commands handle all statuses", () => {
  const raw = [
    " M src/outbox/poller.ts",
    "M  src/db/schema/permissions.ts",
    "MM src/auth/session.ts",
    "?? src/components/EditableCell.tsx",
    " D README.md",
    "R  src/new-name.ts",
    "src/old-name.ts",
    "UU src/conflict.ts",
    "",
  ].join("\0");

  const parsed = parsePorcelainStatusZ(raw);
  assert.equal(parsed.entries.length, 7);

  const stagedStats = parseNumstatZ(
    ["28\t5\tsrc/db/schema/permissions.ts", "4\t1\tsrc/auth/session.ts", ""].join("\0"),
  );
  const unstagedStats = parseNumstatZ(
    ["14\t3\tsrc/outbox/poller.ts", "2\t0\tsrc/auth/session.ts", "0\t12\tREADME.md", ""].join("\0"),
  );

  const files = mergeStatusAndStats(parsed.entries, stagedStats, unstagedStats, {
    "src/components/EditableCell.tsx": 45,
  });

  assert.deepEqual(stageCommandArgs({ path: "a.ts", staged: false }, true), ["add", "-A", "--", "a.ts"]);
  assert.deepEqual(stageCommandArgs({ path: "a.ts", staged: true }, false), ["rm", "--cached", "-r", "--", "a.ts"]);
  assert.deepEqual(
    stagePathsCommandArgs([{ path: "a.ts" }, { path: "b.ts", origPath: "old-b.ts" }], true, true),
    ["add", "-A", "--", "a.ts", "old-b.ts", "b.ts"],
  );
  assert.deepEqual(stageAllCommandArgs(files, true), ["add", "-A"]);
});

test("buildTopicGroups groups multi-file topics, derives Overview, and guarantees Unattributed bucket", () => {
  const upserted = upsertTopicsInDocument("", {
    overview: "Threads tenantId across auth session validation and API route handlers.",
    topics: [
      {
        id: "tpc-auth",
        title: "Thread tenantId into session validation and routes",
        rationale: "Required so downstream outbox queries isolate per tenant.",
        agentName: "pi",
        order: 1,
        files: [
          { filePath: "src/auth/session.ts", lineRange: "L18-L32" },
          { filePath: "src/api/routes.ts", lineRange: "L44-L49" },
        ],
      },
    ],
    suggestedCommit: {
      subject: "feat(auth): thread tenantId through session and routes",
      body: "- Propagate tenantId parameter\n- Enforce non-empty tenantId",
    },
    nowIso: "2026-11-20T16:00:00.000Z",
  });

  const gitFiles = [
    {
      path: "src/auth/session.ts",
      dir: "src/auth/",
      name: "session.ts",
      status: "M",
      staged: true,
      hasStaged: true,
      hasUnstaged: false,
      additions: 14,
      deletions: 2,
    },
    {
      path: "src/api/routes.ts",
      dir: "src/api/",
      name: "routes.ts",
      status: "M",
      staged: false,
      hasStaged: false,
      hasUnstaged: true,
      additions: 10,
      deletions: 2,
    },
    {
      path: "README.md",
      dir: "",
      name: "README.md",
      status: "M",
      staged: false,
      hasStaged: false,
      hasUnstaged: true,
      additions: 3,
      deletions: 0,
    },
  ];

  const groups = buildTopicGroups(gitFiles, upserted.doc.topics, upserted.doc.threads);
  assert.equal(groups.length, 2);

  const authGroup = groups[0];
  assert.equal(authGroup.id, "tpc-auth");
  assert.equal(authGroup.items.length, 2);
  assert.equal(authGroup.additions, 24);
  assert.equal(authGroup.deletions, 4);
  assert.equal(authGroup.partiallyStaged, true);

  const unattrib = groups[1];
  assert.equal(unattrib.id, UNATTRIBUTED_TOPIC_ID);
  assert.equal(unattrib.isUnattributed, true);
  assert.equal(unattrib.items.length, 1);
  assert.equal(unattrib.items[0].filePath, "README.md");

  assert.equal(filterFilesForReview(gitFiles, upserted.doc.topics, [], { query: "tenantId" }).length, 2);

  const overviewInfo = deriveOverviewInfo({
    files: gitFiles,
    topics: upserted.doc.topics,
    overview: upserted.doc.overview,
  });
  assert.equal(overviewInfo.synthesized, false);
  assert.match(overviewInfo.text, /Threads tenantId across auth/);
  assert.equal(overviewInfo.additions, 27);

  const synthOverview = deriveOverviewInfo({
    files: gitFiles,
    topics: upserted.doc.topics,
    overview: null,
  });
  assert.equal(synthOverview.synthesized, true);
  assert.match(synthOverview.text, /Thread tenantId into session/);
});

test("ReviewThread back-and-forth lifecycle, dispatch prompt, and post-commit pruning", () => {
  const step1 = addCommentToDocument(
    "",
    {
      topicId: "tpc-auth",
      filePath: "src/auth/session.ts",
      lineNumber: 24,
      lineRange: "L24",
      codeExcerpt: "+ export function validate(token: string, tenantId?: string)",
      author: "you",
      role: "user",
      body: "Make tenantId required instead of optional here.",
    },
    { nowIso: "2026-11-20T16:10:00.000Z", createId: () => "t-100" },
  );
  assert.equal(step1.thread.status, "draft");

  const step2 = promoteDraftThreadsToOpen(step1.text, "2026-11-20T16:11:00.000Z");
  assert.equal(step2.promotedCount, 1);
  assert.equal(step2.openThreads[0].status, "open");

  const prompt = formatReviewDispatchPrompt(step2.doc.threads, [
    { id: "tpc-auth", title: "Thread tenantId into session" },
  ]);
  assert.match(prompt, /Thread `t-100`/);
  assert.match(prompt, /Topic: "Thread tenantId into session"/);
  assert.match(prompt, /record_change_topics/);

  const step3 = addCommentToDocument(
    step2.text,
    {
      threadId: "t-100",
      author: "pi",
      role: "agent",
      body: "Updated tenantId to required string and fixed callers.",
      status: "addressed",
    },
    { nowIso: "2026-11-20T16:12:00.000Z" },
  );
  assert.equal(step3.thread.status, "addressed");
  assert.equal(step3.thread.messages.length, 2);
  assert.equal(countActiveReviewThreads(step3.doc.threads).unresolvedTotal, 0);
  assert.equal(countActiveReviewThreads(step3.doc.threads).addressed, 1);

  const step4 = setThreadStatusInDocument(step3.text, "t-100", "resolved", "2026-11-20T16:13:00.000Z");
  const pruned = pruneCleanStateInDocument(step4.text, new Set());
  assert.equal(pruned.doc.threads.length, 0);
});

test("summary and suggestedCommit reset after full or partial commit and hide when working tree is clean", () => {
  const initial = upsertTopicsInDocument("", {
    overview: "Updates auth session validation and outbox retry jitter.",
    suggestedCommit: {
      subject: "feat: auth session validation and outbox retry jitter",
      body: "- auth\n- outbox",
    },
    topics: [
      { id: "tpc-1", title: "Thread tenantId in auth", files: [{ filePath: "src/auth.ts" }] },
      { id: "tpc-2", title: "Add retry jitter in outbox", files: [{ filePath: "src/outbox.ts" }] },
    ],
    nowIso: "2026-11-20T16:20:00.000Z",
  });

  // When working tree has 0 dirty files (e.g. right after terminal git commit), summary must be null
  assert.equal(
    deriveOverviewInfo({
      files: [],
      topics: initial.doc.topics,
      overview: initial.doc.overview,
    }),
    null,
  );

  // When all recorded topic files are clean and only an unrelated file is dirty, stale overview is ignored
  const unrelatedOverview = deriveOverviewInfo({
    files: [{ path: "notes.txt", additions: 2, deletions: 0 }],
    topics: initial.doc.topics,
    overview: initial.doc.overview,
  });
  assert.equal(unrelatedOverview.synthesized, true);
  assert.match(unrelatedOverview.text, /1 uncommitted file in working tree/);

  // Partial commit: src/auth.ts was committed, leaving src/outbox.ts dirty
  const afterPartial = pruneCleanStateInDocument(initial.text, new Set(["src/outbox.ts"]));
  assert.equal(afterPartial.removedTopics, 1);
  assert.equal(afterPartial.doc.topics.length, 1);
  assert.equal(afterPartial.doc.topics[0].id, "tpc-2");
  assert.equal(afterPartial.doc.overview, null);
  assert.equal(afterPartial.doc.suggestedCommit, null);

  // Remaining dirty topic synthesizes fresh summary & commit suggestion
  const remainingOverview = deriveOverviewInfo({
    files: [{ path: "src/outbox.ts", additions: 5, deletions: 1 }],
    topics: afterPartial.doc.topics,
    overview: afterPartial.doc.overview,
  });
  assert.equal(remainingOverview.synthesized, true);
  assert.equal(remainingOverview.text, "Add retry jitter in outbox");

  // Full commit with leftover untracked file clears topics, overview, and suggestedCommit
  const afterAllTopicsCommitted = pruneCleanStateInDocument(initial.text, new Set(["untracked.txt"]));
  assert.equal(afterAllTopicsCommitted.doc.topics.length, 0);
  assert.equal(afterAllTopicsCommitted.doc.overview, null);
  assert.equal(afterAllTopicsCommitted.doc.suggestedCommit, null);
});

test("deriveCommitSuggestion scopes to staged topic when partial staging is active and builds git commit args", () => {
  const topics = [
    { id: "t1", title: "feat(auth): thread tenantId", rationale: "Isolate tenants.", files: [{ filePath: "a.ts" }] },
    { id: "t2", title: "fix(outbox): add retry jitter", rationale: "Avoid herd.", files: [{ filePath: "b.ts" }] },
  ];
  const suggestedCommit = { subject: "feat: tenant isolation and outbox retry jitter", body: "- auth\n- outbox" };

  const full = deriveCommitSuggestion({
    files: [
      { path: "a.ts", hasStaged: false },
      { path: "b.ts", hasStaged: false },
    ],
    topics,
    suggestedCommit,
  });
  assert.equal(full.subject, "feat: tenant isolation and outbox retry jitter");

  const scoped = deriveCommitSuggestion({
    files: [
      { path: "a.ts", hasStaged: true },
      { path: "b.ts", hasStaged: false },
    ],
    topics,
    suggestedCommit,
  });
  assert.equal(scoped.subject, "feat(auth): thread tenantId");

  assert.deepEqual(buildGitCommitCommands({ subject: "feat: test", body: "- one", hasStagedFiles: true }), [
    ["commit", "-m", "feat: test", "-m", "- one"],
  ]);
  assert.deepEqual(buildGitCommitCommands({ subject: "feat: all", hasStagedFiles: false }), [
    ["add", "-A"],
    ["commit", "-m", "feat: all"],
  ]);
});

test("extractDiffHunkInfo, buildFullFileDiffLines, parseDiffLines, formatRelativeTime, withAlpha", () => {
  const info = extractDiffHunkInfo({ diffHunk: "@@ -24,1 +24,2 @@\n-old\n+new1\n+new2" });
  assert.equal(info.lineRange, "L24-L25");
  assert.equal(info.hasDiff, true);

  const lines = buildFullFileDiffLines({
    stagedOut: "diff --git a/a.js b/a.js\n@@ -1,2 +1,2 @@\n-old\n+staged\n ctx\n",
    unstagedOut: "diff --git a/a.js b/a.js\n@@ -10,1 +10,2 @@\n ctx2\n+unstaged\n",
  });
  const rows = parseDiffLines(lines);
  assert.equal(rows[0].kind, "section");
  assert.equal(rows[2].lineNumber, 1);

  const base = Date.parse("2026-11-20T12:10:00.000Z");
  assert.equal(formatRelativeTime("2026-11-20T12:09:40.000Z", base), "Just now");
  assert.equal(withAlpha("#cba6f7ff", "1a"), "#cba6f71a");
});

test("pruneCleanStateInDocument preserves summary on single-file revert and resets on headSha change", () => {
  const initial = upsertTopicsInDocument("", {
    headSha: "aaaa1111",
    overview: "Adds retry jitter across poller and types.",
    suggestedCommit: {
      subject: "feat(outbox): add retry jitter",
      body: "- poller\n- types",
    },
    topics: [
      {
        id: "tpc-1",
        title: "Retry jitter",
        files: [{ filePath: "src/poller.ts" }, { filePath: "src/types.ts" }],
      },
    ],
    nowIso: "2026-11-20T16:20:00.000Z",
  });
  assert.equal(initial.doc.headSha, "aaaa1111");

  // Reverting one file inside an active topic with the same HEAD preserves overview & suggestedCommit
  const afterSingleRevert = pruneCleanStateInDocument(initial.text, new Set(["src/poller.ts"]), {
    headSha: "aaaa1111",
  });
  assert.equal(afterSingleRevert.headChanged, false);
  assert.equal(afterSingleRevert.doc.topics.length, 1);
  assert.equal(afterSingleRevert.doc.topics[0].files.length, 1);
  assert.equal(afterSingleRevert.doc.overview?.text, "Adds retry jitter across poller and types.");
  assert.equal(afterSingleRevert.doc.suggestedCommit?.subject, "feat(outbox): add retry jitter");
  assert.equal(afterSingleRevert.doc.headSha, "aaaa1111");

  // Committing one file changes HEAD, clearing stale overview & suggestedCommit and updating headSha
  const afterHeadMove = pruneCleanStateInDocument(initial.text, new Set(["src/poller.ts"]), {
    headSha: "bbbb2222",
  });
  assert.equal(afterHeadMove.headChanged, true);
  assert.equal(afterHeadMove.doc.topics.length, 1);
  assert.equal(afterHeadMove.doc.overview, null);
  assert.equal(afterHeadMove.doc.suggestedCommit, null);
  assert.equal(afterHeadMove.doc.headSha, "bbbb2222");

  // Clean working tree clears headSha as well
  const afterClean = pruneCleanStateInDocument(afterHeadMove.text, new Set(), {
    headSha: "bbbb2222",
  });
  assert.equal(afterClean.doc.headSha, null);
  assert.equal(afterClean.doc.topics.length, 0);
});

test("reviewedFiles persist in herdr-review.json, auto-unmark on edit, and prune on clean/commit", () => {
  const fileA = {
    path: "src/a.ts",
    xy: " M",
    stagedAdd: 0,
    stagedDel: 0,
    unstagedAdd: 2,
    unstagedDel: 1,
    additions: 2,
    deletions: 1,
    hasStaged: false,
    hasUnstaged: true,
    staged: false,
    binary: false,
  };
  const fileB = {
    path: "src/b.ts",
    xy: " M",
    stagedAdd: 0,
    stagedDel: 0,
    unstagedAdd: 5,
    unstagedDel: 0,
    additions: 5,
    deletions: 0,
    hasStaged: false,
    hasUnstaged: true,
    staged: false,
    binary: false,
  };

  const rowsA = parseDiffLines(["@@ -10,2 +10,3 @@", " const x = 1;", "-const y = 2;", "+const y = 3;", "+const z = 4;"]);
  const rowsAEditedSameCounts = parseDiffLines([
    "@@ -10,2 +10,3 @@",
    " const x = 1;",
    "-const y = 2;",
    "+const y = 999;",
    "+const z = 4;",
  ]);

  const initial = upsertTopicsInDocument("", {
    headSha: "sha-1",
    topics: [{ id: "tpc-1", title: "Core", files: [{ filePath: "src/a.ts" }, { filePath: "src/b.ts" }] }],
  });

  const marked = setFileReviewedInDocument(initial.text, "src/a.ts", true, {
    statSig: computeFileStatSignature(fileA),
    diffHash: computeDiffContentHash(rowsA),
    nowIso: "2026-11-20T18:00:00.000Z",
  });

  assert.equal(isFileReviewed(marked.doc, fileA, rowsA), true);
  assert.equal(isFileReviewed(marked.doc, fileB, null), false);
  assert.deepEqual(countReviewedFiles(marked.doc, [fileA, fileB], new Map([["src/a.ts", rowsA]])), {
    reviewed: 1,
    total: 2,
  });

  // Auto-unmarks if stat signature changes (e.g. agent adds another line)
  const fileAMoreLines = { ...fileA, unstagedAdd: 3, additions: 3 };
  assert.equal(isFileReviewed(marked.doc, fileAMoreLines, rowsA), false);

  // Auto-unmarks even if line counts stay identical when diff content changes
  assert.equal(isFileReviewed(marked.doc, fileA, rowsAEditedSameCounts), false);

  // UNREVIEWED filter hides reviewed files
  const unrevFiles = filterFilesForReview([fileA, fileB], marked.doc.topics, [], {
    filter: "UNREVIEWED",
    reviewDoc: marked.doc,
    diffRowsByPath: new Map([["src/a.ts", rowsA]]),
  });
  assert.deepEqual(
    unrevFiles.map((f) => f.path),
    ["src/b.ts"],
  );

  // Pruning drops reviewed entry when HEAD advances
  const afterCommit = pruneCleanStateInDocument(marked.text, new Set(["src/a.ts"]), { headSha: "sha-2" });
  assert.equal(isFileReviewed(afterCommit.doc, fileA, rowsA), false);
});

test("Detail Mode helpers: resolveDetailMode, buildDetailFileList, hunk stepping, and target line resolution", () => {
  assert.equal(resolveDetailMode({ manualOverride: null, isZoomed: false }), false);
  assert.equal(resolveDetailMode({ manualOverride: null, isZoomed: true }), true);
  assert.equal(resolveDetailMode({ manualOverride: "DETAIL", isZoomed: false }), true);
  assert.equal(resolveDetailMode({ manualOverride: "COMPACT", isZoomed: true }), false);

  const files = [
    { path: "src/a.ts", name: "a.ts", dir: "src/", xy: " M", additions: 1, deletions: 0, hasStaged: false, hasUnstaged: true, staged: false },
    { path: "src/b.ts", name: "b.ts", dir: "src/", xy: " M", additions: 2, deletions: 1, hasStaged: false, hasUnstaged: true, staged: false },
  ];
  const topics = [
    {
      id: "tpc-1",
      title: "Refactor",
      rationale: "Cleaner flow",
      files: [{ filePath: "src/a.ts", summary: "Updated handler" }],
    },
  ];
  const groups = buildTopicGroups(files, topics, []);
  const topicEntries = buildDetailFileList({ topicGroups: groups, visibleFiles: files, topics, threads: [], viewMode: "TOPIC" });
  assert.equal(topicEntries.length, 2);
  assert.equal(topicEntries[0].filePath, "src/a.ts");
  assert.equal(topicEntries[0].summary, "Updated handler");
  assert.equal(topicEntries[1].filePath, "src/b.ts");
  assert.equal(topicEntries[1].isUnattributed, true);

  const fileEntries = buildDetailFileList({ topicGroups: groups, visibleFiles: files, topics, threads: [], viewMode: "FILE" });
  assert.equal(fileEntries[0].topicTitle, "Refactor");
  assert.equal(fileEntries[0].summary, "Updated handler");

  const rows = parseDiffLines([
    "@@ -10,2 +10,3 @@ function first()",
    " line10",
    "+line11",
    "@@ -50,1 +51,2 @@ function second()",
    " line51",
    "+line52",
  ]);
  const hunks = findHunkIndices(rows);
  assert.deepEqual(hunks, [0, 3]);
  assert.equal(stepHunkIndex(hunks, 0, 1), 3);
  assert.equal(stepHunkIndex(hunks, 3, 1), 0);
  assert.equal(stepHunkIndex(hunks, 0, -1), 3);
  assert.equal(resolveTargetLineForRow(rows, 0), 10);
  assert.equal(resolveTargetLineForRow(rows, 2), 11);
  assert.equal(resolveTargetLineForRow(rows, 3), 51);

  // Full-file (-U99999) single-header diff splits into contiguous change block spans
  const fullFileRows = parseDiffLines([
    "@@ -1,10 +1,12 @@",
    " ctx1",
    " ctx2",
    "+add1",
    "+add2",
    " ctx3",
    " ctx4",
    " ctx5",
    " ctx6",
    "-del1",
    "+rep1",
    " ctx7",
  ]);
  const fullSpans = findHunkSpans(fullFileRows);
  assert.deepEqual(fullSpans, [
    { start: 3, end: 5 },
    { start: 9, end: 11 },
  ]);
  assert.deepEqual(findHunkIndices(fullFileRows), [3, 9]);

  // annotateFullFileHunks injects per-hunk @@ headers inside the full file and frames each hunk span
  const annotated = annotateFullFileHunks(fullFileRows);
  const annotatedSpans = findHunkSpans(annotated);
  assert.equal(annotatedSpans.length, 2);
  assert.equal(annotated[annotatedSpans[0].start].kind, "@");
  assert.match(annotated[annotatedSpans[0].start].text, /\+2 \/ -0/);
  assert.equal(annotatedSpans[0].end - annotatedSpans[0].start, 3); // header + 2 added lines
  assert.equal(annotated[annotatedSpans[1].start].kind, "@");
  assert.match(annotated[annotatedSpans[1].start].text, /\+1 \/ -1/);
  assert.equal(annotatedSpans[1].end - annotatedSpans[1].start, 3); // header + del + add

  // buildEditorLaunchArgv launches via shell profile with $VISUAL/$EDITOR support
  const winArgv = buildEditorLaunchArgv({ filePath: "src/it's.ts", line: 42, isWindows: true });
  assert.equal(winArgv[0], "pwsh");
  assert.equal(winArgv[1], "-NoLogo");
  assert.match(winArgv[3], /\$f = 'src\/it''s\.ts'/);
  assert.match(winArgv[3], /\$env:VISUAL/);
  assert.match(winArgv[3], /\$env:EDITOR/);
  assert.doesNotMatch(winArgv[3], /;\s*(elseif|else)\b/);

  const posixArgv = buildEditorLaunchArgv({ filePath: "src/app.ts", line: 17, isWindows: false });
  assert.equal(posixArgv[0], "sh");
  assert.equal(posixArgv[1], "-lc");
  assert.equal(posixArgv[4], "src/app.ts");
  assert.equal(posixArgv[5], "17");

  // buildCompactNavItems includes topics + expanded topic files, and omits collapsed topic children
  const collapsedNav = buildCompactNavItems({
    topicGroups: groups,
    visibleFiles: files,
    viewMode: "TOPIC",
    expandedTopics: new Set(),
  });
  assert.deepEqual(
    collapsedNav.map((n) => n.key),
    ["topic::tpc-1", `topic::${UNATTRIBUTED_TOPIC_ID}`],
  );
  const expandedNav = buildCompactNavItems({
    topicGroups: groups,
    visibleFiles: files,
    viewMode: "TOPIC",
    expandedTopics: new Set(["tpc-1"]),
  });
  assert.deepEqual(
    expandedNav.map((n) => n.key),
    ["topic::tpc-1", "item::tpc-1::src/a.ts", `topic::${UNATTRIBUTED_TOPIC_ID}`],
  );

  // buildDiscardCommands handles modified, untracked, staged-added, and renamed files
  const discardCmds = buildDiscardCommands(
    [
      { path: "src/mod.ts", status: "M", fresh: false },
      { path: "src/new.ts", status: "A", fresh: true },
      { path: "src/staged-new.ts", status: "A", fresh: false },
      { path: "src/renamed.ts", origPath: "src/old.ts", status: "R", fresh: false },
    ],
    true,
  );
  assert.deepEqual(discardCmds, [
    ["rm", "-f", "--", "src/renamed.ts"],
    ["checkout", "HEAD", "--", "src/mod.ts", "src/old.ts"],
    ["rm", "-f", "--", "src/staged-new.ts"],
    ["clean", "-fd", "--", "src/new.ts"],
  ]);
});

test("parseReviewSettings, matchesKeyBinding, and formatKeyLabel support custom review.json bindings", () => {
  const defaults = parseReviewSettings("");
  assert.equal(defaults.error, null);
  assert.deepEqual(defaults.keys.stage, ["space", "s"]);
  assert.equal(formatKeyLabel(defaults.keys.stage), "space");
  assert.equal(formatKeyLabel(defaults.keys.toggleDetail), "D");

  const custom = parseReviewSettings(
    JSON.stringify({
      keys: {
        stage: "a",
        discard: "ctrl-x",
        toggleDetail: "tab",
        edit: null,
      },
    }),
  );
  assert.equal(custom.error, null);
  assert.deepEqual(custom.keys.stage, ["a"]);
  assert.deepEqual(custom.keys.discard, ["ctrl-x"]);
  assert.deepEqual(custom.keys.edit, []);
  assert.equal(formatKeyLabel(custom.keys.stage), "a");
  assert.equal(formatKeyLabel(custom.keys.discard), "Ctrl+x");
  assert.equal(formatKeyLabel(custom.keys.edit), "");

  assert.equal(matchesKeyBinding({ key: "a", modifiers: {} }, custom.keys.stage), true);
  assert.equal(matchesKeyBinding({ key: " ", modifiers: {} }, custom.keys.stage), false);
  assert.equal(matchesKeyBinding({ key: "x", modifiers: { control: true } }, custom.keys.discard), true);
  assert.equal(matchesKeyBinding({ key: "x", modifiers: {} }, custom.keys.discard), false);
  assert.equal(matchesKeyBinding({ key: "D", modifiers: { shift: true } }, defaults.keys.toggleDetail), true);
  assert.equal(matchesKeyBinding({ key: "d", modifiers: {} }, defaults.keys.toggleDetail), false);

  const invalid = parseReviewSettings("{bad json");
  assert.ok(invalid.error);
  assert.deepEqual(invalid.keys.discard, ["d"]);
});
