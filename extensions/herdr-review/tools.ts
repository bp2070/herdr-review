import path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { detectAgentName } from "../../src/git-context.js";
import {
  pruneOrClearReviewState,
  readReviewState,
  removeReviewTopic,
  replyToReviewThreads,
  updateReviewThreadStatus,
  upsertReviewTopics,
} from "../../src/review-store.js";
import type { RunTracker } from "./guards.ts";
import { RecordChangeTopicsParams, ReviewThreadsParams } from "./schemas.ts";

interface TopicFileRef {
  filePath: string;
}

interface StoredTopic {
  id: string;
  title: string;
  files: TopicFileRef[];
}

interface StoredThread {
  id: string;
  status: string;
  filePath?: string;
  lineRange?: string;
  messages: Array<{ author: string; role: string; body: string }>;
}

interface ToolThemeLike {
  fg(color: string, text: string): string;
  bold(text: string): string;
}

interface ToolResultLike {
  content?: Array<{ type: string; text?: string }>;
  isError?: boolean;
}

const annotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

function renderResult(result: ToolResultLike, _options: unknown, theme: ToolThemeLike) {
  const textBlock = result.content?.find((block) => block.type === "text");
  const summary = typeof textBlock?.text === "string" ? textBlock.text : "";
  return new Text(theme.fg(result.isError ? "error" : "dim", summary), 0, 0);
}

export function registerTools(pi: ExtensionAPI, tracker: RunTracker) {
  pi.registerTool({
    name: "record_change_topics",
    label: "Record Change Topics",
    description:
      "Record a high-level overall summary, logical multi-file Change Topics, and a suggested commit message in <git-dir>/herdr-review.json for Herdr Review.",
    promptSnippet:
      "Record an overall summary, logical review Topics, and a suggested commit message for Herdr Review",
    promptGuidelines: [
      "After modifying or creating repository files with `edit` or `write`, call `record_change_topics` with a concise high-level `overview`, logical `topics` grouping related file changes by intent, and an up-to-date `suggestedCommit` (`{ subject, body? }`).",
    ],
    parameters: RecordChangeTopicsParams,
    executionMode: "sequential",
    annotations,
    async execute(_id, params, signal, _update, ctx) {
      if (signal?.aborted) {
        return { content: [{ type: "text", text: "Cancelled" }], details: { action: params.action ?? "upsert" } };
      }

      const action = params.action ?? "upsert";
      const cwd = ctx.cwd;

      if (action === "list") {
        const state = await readReviewState({ cwd });
        const lines: string[] = [];
        if (state.doc.overview?.text) lines.push(`Overview: ${state.doc.overview.text}`);
        if (state.doc.suggestedCommit?.subject) lines.push(`Suggested Commit: ${state.doc.suggestedCommit.subject}`);
        if (state.doc.topics.length === 0) {
          lines.push("No change topics recorded.");
        } else {
          for (const topic of state.doc.topics as StoredTopic[]) {
            lines.push(`[${topic.id}] ${topic.title} (${topic.files.map((file) => file.filePath).join(", ")})`);
          }
        }
        return { content: [{ type: "text", text: lines.join("\n") }], details: { action, totalTopics: state.doc.topics.length } };
      }

      if (action === "remove") {
        if (!params.id) throw new Error("`id` is required when action is 'remove'.");
        const state = await removeReviewTopic({ cwd, id: params.id });
        return {
          content: [{ type: "text", text: `Removed ${state.removed} topic(s) (${state.doc.topics.length} remaining).` }],
          details: { action, totalTopics: state.doc.topics.length },
        };
      }

      if (action === "clear") {
        const state = await pruneOrClearReviewState({ cwd, pruneClean: Boolean(params.pruneClean) });
        return {
          content: [
            {
              type: "text",
              text: `Cleaned review state (${state.doc.topics.length} topic(s), ${state.doc.threads.length} thread(s) remaining).`,
            },
          ],
          details: { action, totalTopics: state.doc.topics.length },
        };
      }

      const topics = Array.isArray(params.topics) ? params.topics : [];
      if (topics.length === 0 && !params.overview && !params.suggestedCommit) {
        throw new Error("Provide `topics`, `overview`, and/or `suggestedCommit` when action is 'upsert'.");
      }

      const resolved = topics.map((topic) => ({
        ...topic,
        files: topic.files.map((file) => ({
          ...file,
          filePath: path.isAbsolute(file.filePath) ? file.filePath : path.resolve(cwd, file.filePath),
        })),
      }));
      const effectiveCwd = resolved[0]?.files?.[0]?.filePath ? path.dirname(resolved[0].files[0].filePath) : cwd;

      const saved = await upsertReviewTopics({
        cwd: effectiveCwd,
        topics: resolved,
        overview: params.overview,
        suggestedCommit: params.suggestedCommit,
        replaceAll: Boolean(params.replaceAll),
        agentName: detectAgentName(params.agentName, { fallback: "pi" }),
        autoHunk: true,
      });

      const recorded = (saved.upserted as StoredTopic[]).flatMap((topic) => topic.files.map((file) => file.filePath));
      if (saved.repoRoot) {
        tracker.touchedReposThisRun.add(saved.repoRoot);
        if (saved.headSha) tracker.lastSeenHeadByRepo.set(saved.repoRoot.toLowerCase(), saved.headSha);
        for (const filePath of recorded) {
          tracker.unattributedEdits.delete(`${saved.repoRoot.toLowerCase()}\0${filePath}`);
        }
      }
      tracker.updatedOverviewThisRun ||= Boolean(saved.doc.overview?.text);
      tracker.updatedSuggestedCommitThisRun ||= Boolean(saved.doc.suggestedCommit?.subject);

      const missingMeta: string[] = [];
      if (saved.doc.topics.length > 0) {
        if (!saved.doc.overview?.text) missingMeta.push("`overview`");
        if (!saved.doc.suggestedCommit?.subject) missingMeta.push("`suggestedCommit`");
      }
      const missingNote = missingMeta.length
        ? ` Note: ${missingMeta.join(" and ")} ${missingMeta.length === 1 ? "is" : "are"} currently empty in Herdr Review—include ${missingMeta.length === 1 ? "it" : "them"} in \`record_change_topics\`.`
        : "";

      const ignoredClean = Array.isArray(saved.ignoredCleanFiles) ? saved.ignoredCleanFiles : [];
      const activeDirty = Array.isArray(saved.dirtyFiles) ? saved.dirtyFiles : [];
      const ignoredNote = ignoredClean.length
        ? ` Ignored clean/committed file(s): ${ignoredClean.join(", ")}. Active dirty file(s): ${activeDirty.length ? activeDirty.join(", ") : "(none)"}.`
        : "";

      const commitMsg = saved.doc.suggestedCommit?.subject ? ` | commit: "${saved.doc.suggestedCommit.subject}"` : "";
      return {
        content: [
          {
            type: "text",
            text: `Recorded ${saved.upserted.length} topic(s) across ${recorded.length} file entry/entries (${saved.doc.topics.length} total topics)${commitMsg}.${missingNote}${ignoredNote}`,
          },
        ],
        details: {
          action,
          upsertedTopics: saved.upserted.length,
          totalTopics: saved.doc.topics.length,
          ignoredCleanFiles: ignoredClean,
        },
      };
    },
    renderCall(args, theme) {
      const action = args.action ?? "upsert";
      if (action === "upsert") {
        const count = Array.isArray(args.topics) ? args.topics.length : 0;
        const commitInfo = args.suggestedCommit?.subject ? ` "${args.suggestedCommit.subject}"` : "";
        return new Text(
          `${theme.fg("toolTitle", theme.bold("record_change_topics "))}${theme.fg("accent", `${count} topic(s)`)}${theme.fg("muted", commitInfo)}`,
          0,
          0,
        );
      }
      return new Text(
        `${theme.fg("toolTitle", theme.bold("record_change_topics "))}${theme.fg("muted", action)}`,
        0,
        0,
      );
    },
    renderResult,
  });

  pi.registerTool({
    name: "review_threads",
    label: "Review Threads",
    description:
      "List open code-review threads from Herdr Review or post agent replies marking threads as addressed.",
    promptSnippet: "List or reply to inline code-review threads submitted from the Herdr Review pane",
    promptGuidelines: [
      "When addressing review comments from Herdr Review, reply to each `[Thread id]` via `review_threads` (`action: 'reply'`, `status: 'addressed'`) explaining the fix or answer.",
    ],
    parameters: ReviewThreadsParams,
    executionMode: "sequential",
    annotations,
    async execute(_id, params, signal, _update, ctx) {
      if (signal?.aborted) {
        return { content: [{ type: "text", text: "Cancelled" }], details: { action: params.action } };
      }

      if (params.action === "list") {
        const state = await readReviewState({ cwd: ctx.cwd });
        const active = (state.doc.threads as StoredThread[]).filter((thread) => thread.status !== "resolved");
        if (active.length === 0) {
          return {
            content: [{ type: "text", text: "No open or active review threads." }],
            details: { action: "list", count: 0 },
          };
        }
        const text = active
          .map((thread) => {
            const loc = [thread.filePath, thread.lineRange].filter(Boolean).join(" ") || "General";
            const msgs = thread.messages.map((m) => `  ${m.author} (${m.role}): ${m.body}`).join("\n");
            return `[${thread.id}] (${thread.status}) ${loc}\n${msgs}`;
          })
          .join("\n\n");
        return { content: [{ type: "text", text }], details: { action: "list", count: active.length } };
      }

      if (params.action === "resolve") {
        if (!params.threadId) throw new Error("`threadId` is required when action is 'resolve'.");
        const result = await updateReviewThreadStatus({ cwd: ctx.cwd, threadId: params.threadId, status: "resolved" });
        return {
          content: [
            {
              type: "text",
              text: result.updated ? `Resolved thread ${params.threadId}.` : `Thread ${params.threadId} not found.`,
            },
          ],
          details: { action: "resolve", updated: result.updated },
        };
      }

      const replies = params.replies?.length
        ? params.replies
        : params.threadId && params.body
          ? [{ threadId: params.threadId, body: params.body, status: params.status }]
          : [];
      if (replies.length === 0) {
        throw new Error("Provide `replies` (or `threadId` + `body`) when action is 'reply'.");
      }

      const result = await replyToReviewThreads({
        cwd: ctx.cwd,
        agentName: detectAgentName(undefined, { fallback: "pi" }),
        replies,
      });
      return {
        content: [
          {
            type: "text",
            text: `Replied to ${result.updatedIds.length} review thread(s): ${result.updatedIds.join(", ")}.`,
          },
        ],
        details: { action: "reply", count: result.updatedIds.length },
      };
    },
    renderCall(args, theme) {
      return new Text(
        `${theme.fg("toolTitle", theme.bold("review_threads "))}${theme.fg("accent", args.action)}`,
        0,
        0,
      );
    },
    renderResult,
  });
}
