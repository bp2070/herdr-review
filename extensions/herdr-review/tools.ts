import path from "node:path";
import { Text } from "@earendil-works/pi-tui";
import { detectAgentName } from "../../src/git-context.js";
import { pruneOrClearReviewState, readReviewState, removeReviewTopic, replyToReviewThreads, updateReviewThreadStatus, upsertReviewTopics } from "../../src/review-store.js";
import { RecordChangeTopicsParams, ReviewThreadsParams } from "./schemas.ts";

const annotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const renderResult = (result: any, _options: any, theme: any) => {
  const text = result.content?.find((block: any) => block.type === "text")?.text ?? "";
  return new Text(theme.fg(result.isError ? "error" : "dim", text), 0, 0);
};
const renderCall = (name: string) => (args: any, theme: any) => new Text(`${theme.fg("toolTitle", theme.bold(`${name} `))}${theme.fg("accent", args.action ?? "upsert")}`, 0, 0);

export function registerTools(pi: any, tracker: any) {
  pi.registerTool({
    name: "record_change_topics", label: "Record Change Topics",
    description: "Record a high-level overall summary, logical multi-file Change Topics, and a suggested commit message in <git-dir>/herdr-review.json for Herdr Review.",
    promptSnippet: "Record an overall summary, logical review Topics, and a suggested commit message for Herdr Review",
    promptGuidelines: ["After modifying or creating repository files with `edit` or `write`, call `record_change_topics` with a concise high-level `overview`, logical `topics` grouping related file changes by intent, and an up-to-date `suggestedCommit` (`{ subject, body? }`)."],
    parameters: RecordChangeTopicsParams, executionMode: "sequential", annotations,
    async execute(_id: string, params: any, signal: AbortSignal, _update: any, ctx: any) {
      if (signal?.aborted) return { content: [{ type: "text", text: "Cancelled" }], details: { action: params.action ?? "upsert" } };
      const action = params.action ?? "upsert", cwd = ctx.cwd;
      if (action === "list") {
        const state = await readReviewState({ cwd }), lines: string[] = [];
        if (state.doc.overview?.text) lines.push(`Overview: ${state.doc.overview.text}`);
        if (state.doc.suggestedCommit?.subject) lines.push(`Suggested Commit: ${state.doc.suggestedCommit.subject}`);
        lines.push(...(state.doc.topics.length ? state.doc.topics.map((topic: any) => `[${topic.id}] ${topic.title} (${topic.files.map((file: any) => file.filePath).join(", ")})`) : ["No change topics recorded."]));
        return { content: [{ type: "text", text: lines.join("\n") }], details: { action, totalTopics: state.doc.topics.length } };
      }
      if (action === "remove") {
        if (!params.id) throw new Error("`id` is required when action is 'remove'.");
        const state = await removeReviewTopic({ cwd, id: params.id });
        return { content: [{ type: "text", text: `Removed ${state.removed} topic(s) (${state.doc.topics.length} remaining).` }], details: { action, totalTopics: state.doc.topics.length } };
      }
      if (action === "clear") {
        const state = await pruneOrClearReviewState({ cwd, pruneClean: Boolean(params.pruneClean) });
        return { content: [{ type: "text", text: `Cleaned review state (${state.doc.topics.length} topic(s), ${state.doc.threads.length} thread(s) remaining).` }], details: { action, totalTopics: state.doc.topics.length } };
      }
      const topics = Array.isArray(params.topics) ? params.topics : [];
      if (!topics.length && !params.overview && !params.suggestedCommit) throw new Error("Provide `topics`, `overview`, and/or `suggestedCommit` when action is 'upsert'.");
      const resolved = topics.map((topic: any) => ({ ...topic, files: topic.files.map((file: any) => ({ ...file, filePath: path.isAbsolute(file.filePath) ? file.filePath : path.resolve(cwd, file.filePath) })) }));
      const effectiveCwd = resolved[0]?.files?.[0]?.filePath ? path.dirname(resolved[0].files[0].filePath) : cwd;
      const saved = await upsertReviewTopics({ cwd: effectiveCwd, topics: resolved, overview: params.overview, suggestedCommit: params.suggestedCommit, replaceAll: Boolean(params.replaceAll), agentName: detectAgentName(params.agentName, { fallback: "pi" }), autoHunk: true });
      const recorded = saved.upserted.flatMap((topic: any) => topic.files.map((file: any) => file.filePath));
      tracker.touchedReposThisRun.add(saved.repoRoot); if (saved.headSha) tracker.lastSeenHeadByRepo.set(saved.repoRoot.toLowerCase(), saved.headSha);
      for (const filePath of recorded) tracker.unattributedEdits.delete(`${saved.repoRoot.toLowerCase()}\0${filePath}`);
      tracker.updatedOverviewThisRun ||= Boolean(saved.doc.overview?.text); tracker.updatedSuggestedCommitThisRun ||= Boolean(saved.doc.suggestedCommit?.subject);
      return { content: [{ type: "text", text: `Recorded ${saved.upserted.length} topic(s) across ${recorded.length} file entry/entries (${saved.doc.topics.length} total topics).` }], details: { action, upsertedTopics: saved.upserted.length, totalTopics: saved.doc.topics.length, ignoredCleanFiles: saved.ignoredCleanFiles } };
    }, renderCall: renderCall("record_change_topics"), renderResult,
  });
  pi.registerTool({
    name: "review_threads", label: "Review Threads", description: "List open code-review threads from Herdr Review or post agent replies marking threads as addressed.",
    promptSnippet: "List or reply to inline code-review threads submitted from the Herdr Review pane", promptGuidelines: ["When addressing review comments from Herdr Review, reply to each `[Thread id]` via `review_threads` (`action: 'reply'`, `status: 'addressed'`) explaining the fix or answer."],
    parameters: ReviewThreadsParams, executionMode: "sequential", annotations,
    async execute(_id: string, params: any, signal: AbortSignal, _update: any, ctx: any) {
      if (signal?.aborted) return { content: [{ type: "text", text: "Cancelled" }], details: { action: params.action } };
      if (params.action === "list") {
        const active = (await readReviewState({ cwd: ctx.cwd })).doc.threads.filter((thread: any) => thread.status !== "resolved");
        const text = active.length ? active.map((thread: any) => `[${thread.id}] (${thread.status}) ${[thread.filePath, thread.lineRange].filter(Boolean).join(" ") || "General"}\n${thread.messages.map((message: any) => `  ${message.author} (${message.role}): ${message.body}`).join("\n")}`).join("\n\n") : "No open or active review threads.";
        return { content: [{ type: "text", text }], details: { action: "list", count: active.length } };
      }
      if (params.action === "resolve") {
        if (!params.threadId) throw new Error("`threadId` is required when action is 'resolve'.");
        const result = await updateReviewThreadStatus({ cwd: ctx.cwd, threadId: params.threadId, status: "resolved" });
        return { content: [{ type: "text", text: result.updated ? `Resolved thread ${params.threadId}.` : `Thread ${params.threadId} not found.` }], details: { action: "resolve", updated: result.updated } };
      }
      const replies = params.replies?.length ? params.replies : params.threadId && params.body ? [{ threadId: params.threadId, body: params.body, status: params.status }] : [];
      if (!replies.length) throw new Error("Provide `replies` (or `threadId` + `body`) when action is 'reply'.");
      const result = await replyToReviewThreads({ cwd: ctx.cwd, agentName: detectAgentName(undefined, { fallback: "pi" }), replies });
      return { content: [{ type: "text", text: `Replied to ${result.updatedIds.length} review thread(s): ${result.updatedIds.join(", ")}.` }], details: { action: "reply", count: result.updatedIds.length } };
    }, renderCall: renderCall("review_threads"), renderResult,
  });
}
