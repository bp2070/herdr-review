// Review dispatch prompts, overview/commit derivation, compact navigation, footer counts, and time formatting.
import { countActiveReviewThreads } from "./grouping.js";
import { splitFilePath } from "./workspace.js";

export function formatReviewDispatchPrompt(threads = [], topics = []) {
  const active = threads.filter((t) => t.status === "open" || t.status === "draft");
  if (active.length === 0) return "";

  const topicTitleById = new Map(topics.map((t) => [t.id, t.title]));
  const lines = [
    `Code review feedback (${active.length} comment${active.length === 1 ? "" : "s"}) from Herdr Review:`,
    "",
  ];

  for (let i = 0; i < active.length; i++) {
    const t = active[i];
    const targetParts = [];
    if (t.filePath) targetParts.push(`\`${t.filePath}\``);
    if (t.lineRange) targetParts.push(`(${t.lineRange})`);
    if (t.topicId && topicTitleById.has(t.topicId)) {
      targetParts.push(`— Topic: "${topicTitleById.get(t.topicId)}"`);
    }
    const headerTarget = targetParts.length ? targetParts.join(" ") : "General";
    lines.push(`${i + 1}. [Thread \`${t.id}\`] ${headerTarget}`);
    if (t.codeExcerpt) {
      lines.push(`   Code: \`${t.codeExcerpt.replace(/\s+/g, " ").trim().slice(0, 140)}\``);
    }
    for (const m of t.messages) {
      lines.push(`   - ${m.role === "agent" ? `Agent (${m.author})` : "Reviewer"}: ${m.body}`);
    }
    lines.push("");
  }

  lines.push(
    "Please address each review thread above, reply to each `threadId` using `review_threads` (`action: \"reply\"`, `status: \"addressed\"`), and keep `record_change_topics` + `suggestedCommit` updated.",
  );
  return lines.join("\n");
}

export function deriveOverviewInfo({ files = [], topics = [], overview = null } = {}) {
  if (!files.length) return null;

  const additions = files.reduce((acc, f) => acc + (f.additions || 0), 0);
  const deletions = files.reduce((acc, f) => acc + (f.deletions || 0), 0);
  const dirtyPaths = new Set(files.map((f) => f.path));
  const activeTopics = topics.filter((t) => t.files.some((tf) => dirtyPaths.has(tf.filePath)));

  if (overview?.text && (topics.length === 0 || activeTopics.length > 0)) {
    return {
      text: overview.text,
      agentName: overview.agentName || "",
      updatedAt: overview.updatedAt || "",
      synthesized: false,
      additions,
      deletions,
    };
  }

  if (activeTopics.length === 1) {
    const t = activeTopics[0];
    return {
      text: t.rationale ? `${t.title} — ${t.rationale}` : t.title,
      agentName: t.agentName || "",
      updatedAt: t.timestamp || "",
      synthesized: true,
      additions,
      deletions,
    };
  }
  if (activeTopics.length > 1) {
    return {
      text: activeTopics.map((t, i) => `${i + 1}. ${t.title}`).join(" · "),
      agentName: activeTopics[0].agentName || "",
      updatedAt: activeTopics[0].timestamp || "",
      synthesized: true,
      additions,
      deletions,
    };
  }

  return {
    text: `${files.length} uncommitted file${files.length === 1 ? "" : "s"} in working tree — no agent summary recorded yet.`,
    agentName: "",
    updatedAt: "",
    synthesized: true,
    additions,
    deletions,
  };
}

export function deriveCommitSuggestion({ files = [], topics = [], suggestedCommit = null } = {}) {
  if (!files.length) return { subject: "", body: "" };

  const stagedFiles = files.filter((f) => f.hasStaged);
  const targetPaths = new Set((stagedFiles.length > 0 ? stagedFiles : files).map((f) => f.path));

  // If user staged a specific subset that cleanly matches a subset of topics, scope the suggestion to those topics
  if (stagedFiles.length > 0 && stagedFiles.length < files.length && topics.length > 1) {
    const matchingTopics = topics.filter((t) => t.files.some((tf) => targetPaths.has(tf.filePath)));
    if (matchingTopics.length === 1) {
      return {
        subject: matchingTopics[0].title,
        body: matchingTopics[0].rationale || "",
      };
    }
    if (matchingTopics.length > 1 && matchingTopics.length < topics.length) {
      return {
        subject: matchingTopics[0].title,
        body: matchingTopics.map((t) => `- ${t.title}`).join("\n"),
      };
    }
  }

  const activeTopics = topics.filter((t) => t.files.some((tf) => targetPaths.has(tf.filePath)));
  if (suggestedCommit?.subject && (topics.length === 0 || activeTopics.length > 0)) {
    return {
      subject: suggestedCommit.subject,
      body: suggestedCommit.body || "",
    };
  }

  if (activeTopics.length === 1) {
    return {
      subject: activeTopics[0].title,
      body: activeTopics[0].rationale || "",
    };
  }
  if (activeTopics.length > 1) {
    return {
      subject: activeTopics[0].title,
      body: activeTopics.map((t) => `- ${t.title}`).join("\n"),
    };
  }

  const names = [...targetPaths].slice(0, 3).map((p) => splitFilePath(p).name);
  const more = targetPaths.size > 3 ? ` (+${targetPaths.size - 3} more)` : "";
  return {
    subject: `Update ${names.join(", ")}${more}`,
    body: "",
  };
}

export function buildCompactNavItems({
  topicGroups = [],
  visibleFiles = [],
  viewMode = "TOPIC",
  expandedTopics = new Set(),
} = {}) {
  const items = [];
  if (viewMode === "TOPIC") {
    for (const group of topicGroups) {
      items.push({
        kind: "topic",
        key: `topic::${group.id}`,
        topicId: group.id,
        group,
      });
      if (expandedTopics instanceof Set && expandedTopics.has(group.id)) {
        for (const item of group.items) {
          items.push({
            kind: "file",
            key: `item::${group.id}::${item.filePath}`,
            topicId: group.id,
            diffKey: `${group.id}::${item.filePath}`,
            item,
            file: item.gitFile,
          });
        }
      }
    }
    return items;
  }

  for (const file of visibleFiles) {
    items.push({
      kind: "file",
      key: `item::file::${file.path}`,
      topicId: "file",
      diffKey: `file::${file.path}`,
      item: null,
      file,
    });
  }
  return items;
}

export function buildGitCommitCommands({ subject, body = "", hasStagedFiles = false } = {}) {
  const cleanSubject = String(subject ?? "").trim();
  if (!cleanSubject) return [];
  const cleanBody = String(body ?? "").trim();
  const commitArgs = ["commit", "-m", cleanSubject];
  if (cleanBody) commitArgs.push("-m", cleanBody);
  return hasStagedFiles ? [commitArgs] : [["add", "-A"], commitArgs];
}

export function computeFooterCounts(files = [], topics = [], threads = []) {
  let staged = 0;
  let unstaged = 0;
  for (const f of files) {
    if (f.hasStaged) staged += 1;
    if (f.hasUnstaged) unstaged += 1;
  }
  const dirtyPaths = new Set(files.map((f) => f.path));
  const activeTopics = topics.filter((t) => t.files.some((tf) => dirtyPaths.has(tf.filePath)));
  const threadStats = countActiveReviewThreads(threads);
  return {
    staged,
    unstaged,
    topics: activeTopics.length,
    ...threadStats,
  };
}

export function formatRelativeTime(isoTimestamp, nowMs = Date.now()) {
  const ts = Date.parse(isoTimestamp);
  if (!Number.isFinite(ts) || ts <= 0) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 45) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(ts).toISOString().slice(0, 10);
}
