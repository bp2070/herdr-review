import assert from "node:assert/strict";
import test from "node:test";
import {
  addComment,
  addCommentToDocument,
  countActiveReviewThreads,
  deleteThread,
  deriveOverviewInfo,
  emptyReviewDocument,
  formatReviewDispatchPrompt,
  hasStaleReviewState,
  promoteDraftThreads,
  promoteDraftThreadsToOpen,
  pruneCleanState,
  pruneCleanStateInDocument,
  removeTopic,
  setThreadStatus,
  setThreadStatusInDocument,
  upsertTopics,
  upsertTopicsInDocument,
} from "../../mods/review/model.js";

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

test("object-level ReviewDocument mutators chain cleanly without JSON round-trips", () => {
  const s1 = upsertTopics(emptyReviewDocument(), {
    headSha: "1111aaaa",
    overview: "Object-level chaining test.",
    topics: [{ id: "tpc-1", title: "First", files: [{ filePath: "src/a.ts" }] }],
    nowIso: "2026-11-20T16:00:00.000Z",
  });
  const s2 = addComment(
    s1.doc,
    { topicId: "tpc-1", filePath: "src/a.ts", body: "Check edge case." },
    { nowIso: "2026-11-20T16:01:00.000Z", createId: () => "t-obj" },
  );
  const s3 = promoteDraftThreads(s2.doc, "2026-11-20T16:02:00.000Z");
  const s4 = setThreadStatus(s3.doc, "t-obj", "resolved", "2026-11-20T16:03:00.000Z");
  const s5 = pruneCleanState(s4.doc, new Set(["src/a.ts"]), { headSha: "1111aaaa" });

  assert.equal(s5.doc.topics.length, 1);
  assert.equal(s5.doc.threads.length, 0);
  assert.equal(s5.doc.overview?.text, "Object-level chaining test.");

  const removedTopic = removeTopic(s5.doc, "tpc-1");
  assert.equal(removedTopic.removed, 1);
  assert.equal(removedTopic.doc.topics.length, 0);

  const removedThread = deleteThread(s2.doc, "t-obj");
  assert.equal(removedThread.removed, 1);
  assert.equal(removedThread.doc.threads.length, 0);

  assert.throws(() => addComment(emptyReviewDocument(), { body: "   " }), /cannot be empty/i);
  assert.throws(() => setThreadStatus(s2.doc, "t-obj", "invalid-status"), /Invalid thread status/);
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

  assert.equal(deriveOverviewInfo({ files: [], topics: initial.doc.topics, overview: initial.doc.overview }), null);

  const unrelatedOverview = deriveOverviewInfo({
    files: [{ path: "notes.txt", additions: 2, deletions: 0 }],
    topics: initial.doc.topics,
    overview: initial.doc.overview,
  });
  assert.equal(unrelatedOverview.synthesized, true);
  assert.match(unrelatedOverview.text, /1 uncommitted file in working tree/);

  const afterPartial = pruneCleanStateInDocument(initial.text, new Set(["src/outbox.ts"]));
  assert.equal(afterPartial.removedTopics, 1);
  assert.equal(afterPartial.doc.topics.length, 1);
  assert.equal(afterPartial.doc.topics[0].id, "tpc-2");
  assert.equal(afterPartial.doc.overview, null);
  assert.equal(afterPartial.doc.suggestedCommit, null);

  const remainingOverview = deriveOverviewInfo({
    files: [{ path: "src/outbox.ts", additions: 5, deletions: 1 }],
    topics: afterPartial.doc.topics,
    overview: afterPartial.doc.overview,
  });
  assert.equal(remainingOverview.synthesized, true);
  assert.equal(remainingOverview.text, "Add retry jitter in outbox");

  const afterAllTopicsCommitted = pruneCleanStateInDocument(initial.text, new Set(["untracked.txt"]));
  assert.equal(afterAllTopicsCommitted.doc.topics.length, 0);
  assert.equal(afterAllTopicsCommitted.doc.overview, null);
  assert.equal(afterAllTopicsCommitted.doc.suggestedCommit, null);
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

  const afterSingleRevert = pruneCleanStateInDocument(initial.text, new Set(["src/poller.ts"]), {
    headSha: "aaaa1111",
  });
  assert.equal(afterSingleRevert.headChanged, false);
  assert.equal(afterSingleRevert.doc.topics.length, 1);
  assert.equal(afterSingleRevert.doc.topics[0].files.length, 1);
  assert.equal(afterSingleRevert.doc.overview?.text, "Adds retry jitter across poller and types.");
  assert.equal(afterSingleRevert.doc.suggestedCommit?.subject, "feat(outbox): add retry jitter");
  assert.equal(afterSingleRevert.doc.headSha, "aaaa1111");

  const afterHeadMove = pruneCleanStateInDocument(initial.text, new Set(["src/poller.ts"]), {
    headSha: "bbbb2222",
  });
  assert.equal(afterHeadMove.headChanged, true);
  assert.equal(afterHeadMove.doc.topics.length, 1);
  assert.equal(afterHeadMove.doc.overview, null);
  assert.equal(afterHeadMove.doc.suggestedCommit, null);
  assert.equal(afterHeadMove.doc.headSha, "bbbb2222");

  const afterClean = pruneCleanStateInDocument(afterHeadMove.text, new Set(), {
    headSha: "bbbb2222",
  });
  assert.equal(afterClean.doc.headSha, null);
  assert.equal(afterClean.doc.topics.length, 0);
});

test("pruneCleanState drops addressed/open threads on committed files so they do not resurrect on later edits", () => {
  const withComment = addComment(
    emptyReviewDocument(),
    {
      topicId: "tpc-1",
      filePath: "src/a.ts",
      lineNumber: 5,
      author: "you",
      role: "user",
      body: "Fix edge case",
    },
    { nowIso: "2026-11-20T16:00:00.000Z", createId: () => "t-old" },
  );
  const withReply = addComment(
    withComment.doc,
    {
      threadId: "t-old",
      author: "pi",
      role: "agent",
      body: "Fixed edge case.",
      status: "addressed",
    },
    { nowIso: "2026-11-20T16:01:00.000Z" },
  );
  const withDirtyOther = addComment(
    withReply.doc,
    {
      filePath: "src/b.ts",
      lineNumber: 1,
      author: "you",
      role: "user",
      body: "Still in progress",
      status: "open",
    },
    { nowIso: "2026-11-20T16:02:00.000Z", createId: () => "t-live" },
  );

  // Committing src/a.ts while src/b.ts stays dirty drops t-old and keeps t-live
  const partial = pruneCleanState(withDirtyOther.doc, new Set(["src/b.ts"]));
  assert.deepEqual(
    partial.doc.threads.map((t) => t.id),
    ["t-live"],
  );

  // Clean working tree drops all remaining threads
  const clean = pruneCleanState(partial.doc, new Set());
  assert.equal(clean.doc.threads.length, 0);

  // Orphaned-topic threads (e.g. old topic committed/replaced while file is dirty again) are detected & dropped
  const orphanDoc = upsertTopics(withReply.doc, {
    headSha: "sha-1",
    topics: [{ id: "tpc-new", title: "New work", files: [{ filePath: "src/a.ts" }] }],
  }).doc;
  assert.equal(hasStaleReviewState(orphanDoc, new Set(["src/a.ts"]), "sha-1"), true);
  const prunedOrphan = pruneCleanState(orphanDoc, new Set(["src/a.ts"]), { headSha: "sha-1" });
  assert.equal(prunedOrphan.doc.threads.length, 0);

  // HEAD advancing drops addressed threads even if the same file is dirty again
  const addressedAfterHead = addComment(
    upsertTopics(emptyReviewDocument(), {
      headSha: "sha-1",
      topics: [{ id: "tpc-same", title: "Same", files: [{ filePath: "src/a.ts" }] }],
    }).doc,
    { topicId: "tpc-same", filePath: "src/a.ts", author: "pi", role: "agent", body: "Done", status: "addressed" },
    { createId: () => "t-addr" },
  ).doc;
  const afterHeadMove = pruneCleanState(addressedAfterHead, new Set(["src/a.ts"]), { headSha: "sha-2" });
  assert.equal(afterHeadMove.doc.threads.length, 0);
});
