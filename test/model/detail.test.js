import assert from "node:assert/strict";
import test from "node:test";
import {
  annotateFullFileHunks,
  buildCompactListRows,
  buildDetailFileList,
  buildDetailOutlineRows,
  buildEditorLaunchArgv,
  buildTopicGroups,
  findHunkIndices,
  findHunkSpans,
  parseDiffLines,
  resolveCompactListScrollIndex,
  resolveDetailMode,
  resolveDetailOutlineScrollIndex,
  resolveTargetLineForRow,
  stepHunkIndex,
} from "../../mods/review/model.js";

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

  // Supports shared ReviewQueryContext `files` fallback in FILE mode
  const fileEntries = buildDetailFileList({ topicGroups: groups, files, topics, threads: [], viewMode: "FILE" });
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

  const annotated = annotateFullFileHunks(fullFileRows);
  const annotatedSpans = findHunkSpans(annotated);
  assert.equal(annotatedSpans.length, 2);
  assert.equal(annotated[annotatedSpans[0].start].kind, "@");
  assert.match(annotated[annotatedSpans[0].start].text, /\+2 \/ -0/);
  assert.equal(annotatedSpans[0].end - annotatedSpans[0].start, 3);
  assert.equal(annotated[annotatedSpans[1].start].kind, "@");
  assert.match(annotated[annotatedSpans[1].start].text, /\+1 \/ -1/);
  assert.equal(annotatedSpans[1].end - annotatedSpans[1].start, 3);
});

test("buildEditorLaunchArgv launches via shell profile with $VISUAL/$EDITOR support", () => {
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
});

test("buildCompactListRows and resolveCompactListScrollIndex flatten expanded topics for per-row scrolling", () => {
  const files = [
    { path: "src/a.ts", name: "a.ts", dir: "src/", xy: " M", additions: 1, deletions: 0, hasStaged: false, hasUnstaged: true, staged: false },
    { path: "src/b.ts", name: "b.ts", dir: "src/", xy: " M", additions: 2, deletions: 0, hasStaged: false, hasUnstaged: true, staged: false },
    { path: "src/c.ts", name: "c.ts", dir: "src/", xy: " M", additions: 3, deletions: 0, hasStaged: false, hasUnstaged: true, staged: false },
  ];
  const topics = [
    {
      id: "tpc-1",
      title: "Core",
      rationale: "Explains why",
      files: [{ filePath: "src/a.ts" }, { filePath: "src/b.ts" }],
    },
  ];
  const groups = buildTopicGroups(files, topics, []);

  // Expanded first topic (has rationale meta + 2 files), collapsed second (Unattributed)
  const topicRows = buildCompactListRows({
    topicGroups: groups,
    visibleFiles: files,
    viewMode: "TOPIC",
    expandedTopics: new Set(["tpc-1"]),
  });
  assert.deepEqual(
    topicRows.map((r) => [r.kind, r.navKey]),
    [
      ["topic-header", "topic::tpc-1"],
      ["topic-meta", null],
      ["topic-file", "item::tpc-1::src/a.ts"],
      ["topic-file", "item::tpc-1::src/b.ts"],
      ["topic-header", `topic::${groups[1].id}`],
    ],
  );
  assert.equal(resolveCompactListScrollIndex(topicRows, "topic::tpc-1"), 0);
  assert.equal(resolveCompactListScrollIndex(topicRows, "item::tpc-1::src/a.ts"), 2);
  assert.equal(resolveCompactListScrollIndex(topicRows, "item::tpc-1::src/b.ts"), 3);
  assert.equal(resolveCompactListScrollIndex(topicRows, `topic::${groups[1].id}`), 4);
  assert.equal(resolveCompactListScrollIndex(topicRows, "missing"), -1);

  // FILE mode maps 1-to-1 with visibleFiles
  const fileRows = buildCompactListRows({
    topicGroups: groups,
    visibleFiles: files,
    viewMode: "FILE",
  });
  assert.equal(fileRows.length, 3);
  assert.equal(resolveCompactListScrollIndex(fileRows, "item::file::src/a.ts"), 0);
  assert.equal(resolveCompactListScrollIndex(fileRows, "item::file::src/c.ts"), 2);
});

test("buildDetailOutlineRows and resolveDetailOutlineScrollIndex flatten topics and files for per-row scrolling", () => {
  const files = [
    { path: "src/a.ts", name: "a.ts", dir: "src/", xy: " M", additions: 1, deletions: 0, hasStaged: false, hasUnstaged: true, staged: false },
    { path: "src/b.ts", name: "b.ts", dir: "src/", xy: " M", additions: 2, deletions: 0, hasStaged: false, hasUnstaged: true, staged: false },
    { path: "src/c.ts", name: "c.ts", dir: "src/", xy: " M", additions: 3, deletions: 0, hasStaged: false, hasUnstaged: true, staged: false },
  ];
  const topics = [
    {
      id: "tpc-1",
      title: "Core",
      files: [{ filePath: "src/a.ts" }, { filePath: "src/b.ts" }],
    },
  ];
  const groups = buildTopicGroups(files, topics, []);
  const topicEntries = buildDetailFileList({
    topicGroups: groups,
    visibleFiles: files,
    topics,
    threads: [],
    viewMode: "TOPIC",
  });

  const outlineRows = buildDetailOutlineRows({
    topicGroups: groups,
    detailEntries: topicEntries,
    viewMode: "TOPIC",
  });
  assert.deepEqual(
    outlineRows.map((r) => [r.kind, r.key]),
    [
      ["topic", "topic::tpc-1"],
      ["file", "tpc-1::src/a.ts"],
      ["file", "tpc-1::src/b.ts"],
      ["topic", `topic::${groups[1].id}`],
      ["file", `${groups[1].id}::src/c.ts`],
    ],
  );
  // First file under top topic header reveals index 0 so the top header stays visible
  assert.equal(resolveDetailOutlineScrollIndex(outlineRows, "topic::tpc-1"), 0);
  assert.equal(resolveDetailOutlineScrollIndex(outlineRows, "tpc-1::src/a.ts"), 0);
  assert.equal(resolveDetailOutlineScrollIndex(outlineRows, "tpc-1::src/b.ts"), 2);
  assert.equal(resolveDetailOutlineScrollIndex(outlineRows, `topic::${groups[1].id}`), 3);
  assert.equal(resolveDetailOutlineScrollIndex(outlineRows, `${groups[1].id}::src/c.ts`), 4);
  assert.equal(resolveDetailOutlineScrollIndex(outlineRows, "missing"), -1);

  // Collapsing a topic hides its file rows from the outline while keeping its topic header selectable
  const collapsedOutline = buildDetailOutlineRows({
    topicGroups: groups,
    detailEntries: topicEntries,
    viewMode: "TOPIC",
    expandedTopics: new Set([groups[1].id]),
  });
  assert.deepEqual(
    collapsedOutline.map((r) => [r.kind, r.key, r.isExpanded ?? null]),
    [
      ["topic", "topic::tpc-1", false],
      ["topic", `topic::${groups[1].id}`, true],
      ["file", `${groups[1].id}::src/c.ts`, null],
    ],
  );
  assert.equal(resolveDetailOutlineScrollIndex(collapsedOutline, "topic::tpc-1"), 0);
  assert.equal(resolveDetailOutlineScrollIndex(collapsedOutline, `topic::${groups[1].id}`), 1);
  assert.equal(resolveDetailOutlineScrollIndex(collapsedOutline, `${groups[1].id}::src/c.ts`), 2);

  // FILE mode maps 1-to-1 with detailEntries
  const fileEntries = buildDetailFileList({
    topicGroups: groups,
    visibleFiles: files,
    topics,
    threads: [],
    viewMode: "FILE",
  });
  const fileOutlineRows = buildDetailOutlineRows({
    topicGroups: groups,
    detailEntries: fileEntries,
    viewMode: "FILE",
  });
  assert.equal(resolveDetailOutlineScrollIndex(fileOutlineRows, "file::src/a.ts"), 0);
  assert.equal(resolveDetailOutlineScrollIndex(fileOutlineRows, "file::src/b.ts"), 1);
  assert.equal(resolveDetailOutlineScrollIndex(fileOutlineRows, "file::src/c.ts"), 2);
});
