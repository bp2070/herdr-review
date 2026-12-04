import assert from "node:assert/strict";
import test from "node:test";
import {
  annotateFullFileHunks,
  buildDetailFileList,
  buildEditorLaunchArgv,
  buildTopicGroups,
  findHunkIndices,
  findHunkSpans,
  parseDiffLines,
  resolveDetailMode,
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
