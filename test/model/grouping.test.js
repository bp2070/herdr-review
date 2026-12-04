import assert from "node:assert/strict";
import test from "node:test";
import {
  UNATTRIBUTED_TOPIC_ID,
  buildCompactNavItems,
  buildGitCommitCommands,
  buildTopicGroups,
  computeFooterCounts,
  deriveCommitSuggestion,
  deriveOverviewInfo,
  filterFilesForReview,
  upsertTopicsInDocument,
} from "../../mods/review/model.js";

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

  // Shared ReviewQueryContext object shape produces identical results
  const ctxGroups = buildTopicGroups({
    files: gitFiles,
    topics: upserted.doc.topics,
    threads: upserted.doc.threads,
    filter: "ALL",
    query: "",
  });
  assert.equal(ctxGroups.length, 2);
  assert.equal(ctxGroups[0].id, "tpc-auth");
  assert.equal(ctxGroups[1].id, UNATTRIBUTED_TOPIC_ID);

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
  assert.equal(
    filterFilesForReview({ files: gitFiles, topics: upserted.doc.topics, threads: [], query: "tenantId" }).length,
    2,
  );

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

  const collapsedNav = buildCompactNavItems({
    topicGroups: groups,
    visibleFiles: gitFiles,
    viewMode: "TOPIC",
    expandedTopics: new Set(),
  });
  assert.deepEqual(
    collapsedNav.map((n) => n.key),
    ["topic::tpc-auth", `topic::${UNATTRIBUTED_TOPIC_ID}`],
  );
  const expandedNav = buildCompactNavItems({
    topicGroups: groups,
    visibleFiles: gitFiles,
    viewMode: "TOPIC",
    expandedTopics: new Set(["tpc-auth"]),
  });
  assert.deepEqual(
    expandedNav.map((n) => n.key),
    ["topic::tpc-auth", "item::tpc-auth::src/auth/session.ts", "item::tpc-auth::src/api/routes.ts", `topic::${UNATTRIBUTED_TOPIC_ID}`],
  );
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

  const footer = computeFooterCounts(
    [
      { path: "a.ts", hasStaged: true, hasUnstaged: false },
      { path: "b.ts", hasStaged: true, hasUnstaged: true },
    ],
    topics,
    [{ status: "draft" }, { status: "open" }, { status: "addressed" }, { status: "resolved" }],
  );
  assert.deepEqual(footer, {
    staged: 2,
    unstaged: 1,
    topics: 2,
    draft: 1,
    open: 1,
    addressed: 1,
    resolved: 1,
    actionableForSubmit: 2,
    unresolvedTotal: 2,
  });
});
