import { StringEnum } from "@earendil-works/pi-ai";
import { type Static, Type } from "typebox";

const TopicFileSchema = Type.Object({
  filePath: Type.String({ description: "Repository-relative or absolute path to a file belonging to this logical topic" }),
  summary: Type.Optional(Type.String({ description: "Optional 1-line note specific to this file's role within the topic" })),
  lineRange: Type.Optional(Type.String({ description: "Optional line range such as 'L18-L32'" })),
  diffHunk: Type.Optional(Type.String({ description: "Optional specific diff hunk; omit to auto-capture live git diff" })),
});
const TopicEntrySchema = Type.Object({
  id: Type.Optional(Type.String({ description: "Optional stable topic ID when updating an existing topic" })),
  title: Type.String({ description: "Concise 1-line headline describing this logical topic of changes" }),
  rationale: Type.Optional(Type.String({ description: "Optional 1-2 sentence explanation of why this topic was made or key trade-offs" })),
  order: Type.Optional(Type.Number({ description: "Optional reading order (1, 2, 3...)" })),
  files: Type.Array(TopicFileSchema, { description: "Files affected by this logical change topic" }),
});
const SuggestedCommitSchema = Type.Object({
  subject: Type.String({ description: "Concise 1-line commit subject summarizing the active changeset" }),
  body: Type.Optional(Type.String({ description: "Optional multi-line commit body (e.g. bullet points for key topics)" })),
});
export const RecordChangeTopicsParams = Type.Object({
  action: Type.Optional(StringEnum(["upsert", "list", "remove", "clear"] as const, { description: "Operation to perform (defaults to 'upsert')" })),
  overview: Type.Optional(Type.String({ description: "High-level 1-3 sentence overall summary of the changeset displayed at the top of Herdr Review" })),
  topics: Type.Optional(Type.Array(TopicEntrySchema, { description: "Logical change topics grouping related file changes by intent" })),
  suggestedCommit: Type.Optional(SuggestedCommitSchema),
  replaceAll: Type.Optional(Type.Boolean({ description: "When true on 'upsert', replaces all previous topics with this fresh set" })),
  id: Type.Optional(Type.String({ description: "Topic ID when action is 'remove'" })),
  pruneClean: Type.Optional(Type.Boolean({ description: "When action is 'clear', remove only topics/resolved-threads for clean committed files" })),
  agentName: Type.Optional(Type.String({ description: "Optional agent identifier override (defaults to 'pi' or active subagent)" })),
});
export type RecordChangeTopicsInput = Static<typeof RecordChangeTopicsParams>;

const ThreadReplyEntrySchema = Type.Object({
  threadId: Type.String({ description: "Target review thread ID (e.g. 't-1234abcd')" }),
  body: Type.String({ description: "Concise response explaining how the review comment was addressed or answered" }),
  status: Type.Optional(StringEnum(["addressed", "open", "resolved"] as const, { description: "Updated thread status (defaults to 'addressed')" })),
});
export const ReviewThreadsParams = Type.Object({
  action: StringEnum(["list", "reply", "resolve"] as const, { description: "'list' open/active threads, 'reply' to reviewer comments, or 'resolve' a thread" }),
  replies: Type.Optional(Type.Array(ThreadReplyEntrySchema, { description: "One or more thread replies (when action is 'reply')" })),
  threadId: Type.Optional(Type.String({ description: "Single thread ID (for single 'reply' or 'resolve')" })),
  body: Type.Optional(Type.String({ description: "Reply text when replying to a single threadId" })),
  status: Type.Optional(StringEnum(["addressed", "open", "resolved"] as const, { description: "Optional status override for single reply" })),
});
