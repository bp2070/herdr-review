import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDiscardCommands,
  buildFullFileDiffLines,
  extractDiffHunkInfo,
  formatRelativeTime,
  mergeStatusAndStats,
  parseDiffLines,
  parseNumstatZ,
  parsePorcelainStatusZ,
  stageAllCommandArgs,
  stageCommandArgs,
  stagePathsCommandArgs,
} from "../../mods/review/model.js";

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

test("buildDiscardCommands handles modified, untracked, staged-added, and renamed files", () => {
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

test("extractDiffHunkInfo, buildFullFileDiffLines, parseDiffLines, and formatRelativeTime", () => {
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
});
