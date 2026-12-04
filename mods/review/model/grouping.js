// Topic grouping (with Unattributed trust bucket), file filtering, and active thread counts.
import { UNATTRIBUTED_TOPIC_ID } from "./constants.js";
import { isFileReviewed } from "./reviewed.js";

export function countActiveReviewThreads(threads = []) {
  let draft = 0, open = 0, addressed = 0, resolved = 0;
  for (const t of threads) {
    if (t.status === "draft") draft += 1;
    else if (t.status === "open") open += 1;
    else if (t.status === "addressed") addressed += 1;
    else if (t.status === "resolved") resolved += 1;
  }
  return {
    draft,
    open,
    addressed,
    resolved,
    actionableForSubmit: draft + open,
    unresolvedTotal: draft + open,
  };
}

function threadMatchesQuery(thread, q) {
  if (!q) return true;
  if (thread.filePath && thread.filePath.toLowerCase().includes(q)) return true;
  return thread.messages.some(
    (m) => m.body.toLowerCase().includes(q) || m.author.toLowerCase().includes(q),
  );
}

/**
 * Normalize either a shared `ReviewQueryContext` object or legacy positional arguments.
 */
function resolveQueryContext(firstArg, topicsArg, threadsArg, optionsArg) {
  if (firstArg && !Array.isArray(firstArg) && typeof firstArg === "object") {
    return {
      files: Array.isArray(firstArg.files) ? firstArg.files : [],
      topics: Array.isArray(firstArg.topics) ? firstArg.topics : [],
      threads: Array.isArray(firstArg.threads) ? firstArg.threads : [],
      filter: firstArg.filter ?? "ALL",
      query: firstArg.query ?? "",
      reviewDoc: firstArg.reviewDoc ?? null,
      diffRowsByPath: firstArg.diffRowsByPath ?? null,
    };
  }
  const opts = optionsArg && typeof optionsArg === "object" ? optionsArg : {};
  return {
    files: Array.isArray(firstArg) ? firstArg : [],
    topics: Array.isArray(topicsArg) ? topicsArg : [],
    threads: Array.isArray(threadsArg) ? threadsArg : [],
    filter: opts.filter ?? "ALL",
    query: opts.query ?? "",
    reviewDoc: opts.reviewDoc ?? null,
    diffRowsByPath: opts.diffRowsByPath ?? null,
  };
}

function createTopicGroupRecord(topic, items, topicThreads, isUnattributed) {
  const gitFiles = items.map((i) => i.gitFile).filter(Boolean);
  const additions = gitFiles.reduce((acc, f) => acc + (f.additions || 0), 0);
  const deletions = gitFiles.reduce((acc, f) => acc + (f.deletions || 0), 0);
  const hasStaged = gitFiles.some((f) => f.hasStaged);
  const hasUnstaged = gitFiles.some((f) => f.hasUnstaged);
  const staged = gitFiles.length > 0 && gitFiles.every((f) => f.staged);
  const partiallyStaged = hasStaged && hasUnstaged;

  const seenThreadIds = new Set();
  const allThreads = [];
  for (const t of [...topicThreads, ...items.flatMap((i) => i.threads)]) {
    if (!seenThreadIds.has(t.id)) {
      seenThreadIds.add(t.id);
      allThreads.push(t);
    }
  }
  const activeThreadCount = allThreads.filter((t) => t.status !== "resolved").length;

  return {
    id: topic.id,
    title: topic.title,
    rationale: topic.rationale || "",
    agentName: topic.agentName || "",
    timestamp: topic.timestamp,
    isUnattributed,
    items,
    gitFiles,
    topicThreads,
    allThreads,
    activeThreadCount,
    additions,
    deletions,
    hasStaged,
    hasUnstaged,
    staged,
    partiallyStaged,
  };
}

/**
 * Builds logical Topic review cards over live `gitFiles`, guaranteeing 100% visibility of all
 * uncommitted changes by placing any unclaimed files into an `Unattributed / Manual Changes` bucket.
 */
export function buildTopicGroups(gitFilesOrCtx = [], topics = [], threads = [], options = {}) {
  const ctx = resolveQueryContext(gitFilesOrCtx, topics, threads, options);
  const fileMap = new Map(ctx.files.map((f) => [f.path, f]));
  const claimedPaths = new Set();
  const rawGroups = [];

  for (const topic of ctx.topics) {
    const items = [];
    for (const tf of topic.files) {
      const liveFile = fileMap.get(tf.filePath);
      if (!liveFile) continue;
      claimedPaths.add(tf.filePath);
      const itemThreads = ctx.threads.filter(
        (t) => t.filePath === tf.filePath && (!t.topicId || t.topicId === topic.id),
      );
      items.push({
        filePath: tf.filePath,
        gitFile: liveFile,
        summary: tf.summary || "",
        lineRange: tf.lineRange || "",
        diffHunk: tf.diffHunk || "",
        threads: itemThreads,
      });
    }

    const topicLevelThreads = ctx.threads.filter((t) => t.topicId === topic.id && !t.filePath);
    if (items.length === 0 && topicLevelThreads.filter((t) => t.status !== "resolved").length === 0) {
      continue;
    }

    rawGroups.push(createTopicGroupRecord(topic, items, topicLevelThreads, false));
  }

  // Trust invariant: collect every dirty file in `git status` not claimed by any active Topic
  const unattributedFiles = ctx.files.filter((f) => !claimedPaths.has(f.path));
  if (unattributedFiles.length > 0) {
    const items = unattributedFiles.map((liveFile) => ({
      filePath: liveFile.path,
      gitFile: liveFile,
      summary: "",
      lineRange: "",
      diffHunk: "",
      threads: ctx.threads.filter((t) => t.filePath === liveFile.path),
    }));
    rawGroups.push(
      createTopicGroupRecord(
        {
          id: UNATTRIBUTED_TOPIC_ID,
          title: "Unattributed / Manual Changes",
          rationale: "Modified files in git status not yet grouped into a change topic.",
          timestamp: new Date(0).toISOString(),
        },
        items,
        ctx.threads.filter((t) => t.topicId === UNATTRIBUTED_TOPIC_ID && !t.filePath),
        true,
      ),
    );
  }

  const normFilter = String(ctx.filter || "ALL").toUpperCase();
  const q = String(ctx.query ?? "").trim().toLowerCase();

  return rawGroups.filter((group) => {
    if (normFilter === "STAGED" && !group.hasStaged) return false;
    if (normFilter === "UNSTAGED" && !group.hasUnstaged) return false;
    if (normFilter === "OPEN" && group.activeThreadCount === 0) return false;
    if (normFilter === "UNREVIEWED") {
      const hasUnreviewed = group.items.some((item) => {
        const rows =
          ctx.diffRowsByPath instanceof Map
            ? ctx.diffRowsByPath.get(item.filePath) ?? null
            : ctx.diffRowsByPath?.[item.filePath] ?? null;
        return !isFileReviewed(ctx.reviewDoc, item.gitFile, rows);
      });
      if (!hasUnreviewed) return false;
    }

    if (!q) return true;
    if (group.title.toLowerCase().includes(q)) return true;
    if (group.rationale && group.rationale.toLowerCase().includes(q)) return true;
    if (group.agentName && group.agentName.toLowerCase().includes(q)) return true;
    if (group.topicThreads.some((t) => threadMatchesQuery(t, q))) return true;
    return group.items.some(
      (item) =>
        item.filePath.toLowerCase().includes(q) ||
        (item.summary && item.summary.toLowerCase().includes(q)) ||
        item.threads.some((t) => threadMatchesQuery(t, q)),
    );
  });
}

export function filterFilesForReview(gitFilesOrCtx = [], topics = [], threads = [], options = {}) {
  const ctx = resolveQueryContext(gitFilesOrCtx, topics, threads, options);
  const normFilter = String(ctx.filter || "ALL").toUpperCase();
  const q = String(ctx.query ?? "").trim().toLowerCase();

  return ctx.files.filter((file) => {
    const fileThreads = ctx.threads.filter((t) => t.filePath === file.path);
    const activeThreads = fileThreads.filter((t) => t.status !== "resolved");
    if (normFilter === "STAGED" && !file.hasStaged) return false;
    if (normFilter === "UNSTAGED" && !file.hasUnstaged) return false;
    if (normFilter === "OPEN" && activeThreads.length === 0) return false;
    if (normFilter === "UNREVIEWED") {
      const rows =
        ctx.diffRowsByPath instanceof Map
          ? ctx.diffRowsByPath.get(file.path) ?? null
          : ctx.diffRowsByPath?.[file.path] ?? null;
      if (isFileReviewed(ctx.reviewDoc, file, rows)) return false;
    }

    if (!q) return true;
    if (file.path.toLowerCase().includes(q)) return true;
    if (fileThreads.some((t) => threadMatchesQuery(t, q))) return true;
    const matchingTopics = ctx.topics.filter((tp) => tp.files.some((tf) => tf.filePath === file.path));
    return matchingTopics.some(
      (tp) =>
        tp.title.toLowerCase().includes(q) ||
        (tp.rationale && tp.rationale.toLowerCase().includes(q)) ||
        tp.files.some((tf) => tf.filePath === file.path && tf.summary && tf.summary.toLowerCase().includes(q)),
    );
  });
}
