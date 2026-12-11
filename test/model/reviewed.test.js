import assert from "node:assert/strict";
import test from "node:test";
import {
  computeDiffContentHash,
  computeFileStatSignature,
  countReviewedFiles,
  filterFilesForReview,
  isFileReviewed,
  parseDiffLines,
  parseReviewDocument,
  pruneCleanStateInDocument,
  setFileReviewedInDocument,
  upsertTopicsInDocument,
} from "../../mods/review/model.js";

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
  // Round-tripping through serialized JSON must preserve leading spaces in xy (" M|...")
  const reparsed = parseReviewDocument(marked.text);
  assert.equal(reparsed.reviewedFiles["src/a.ts"].statSig, " M|0:0|2:1|0");
  assert.equal(isFileReviewed(reparsed, fileA, rowsA), true);

  // Legacy herdr-review.json files written with trimmed statSig ("M|...") still match
  const legacyTrimmed = parseReviewDocument(
    JSON.stringify({
      version: 2,
      reviewedFiles: {
        "src/a.ts": { statSig: "M|0:0|2:1|0", reviewedAt: "2026-11-20T18:00:00.000Z" },
      },
    }),
  );
  assert.equal(isFileReviewed(legacyTrimmed, fileA, null), true);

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
