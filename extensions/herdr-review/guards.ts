import { hasDirtyFiles, resolveTrackedGitTarget } from "../../src/git-context.js";
import { readReviewState } from "../../src/review-store.js";

export interface RunTracker {
  unattributedEdits: Map<string, { repoRoot: string; filePath: string }>;
  touchedReposThisRun: Set<string>;
  lastSeenHeadByRepo: Map<string, string>;
  updatedOverviewThisRun: boolean;
  updatedSuggestedCommitThisRun: boolean;
  remindedThisRun: boolean;
}

interface GuardContext {
  cwd: string;
}

interface BeforeAgentStartEvent {
  messageType?: string;
  systemPromptOptions: { sections: Record<string, string> };
}

interface ToolResultEvent {
  isError?: boolean;
  toolName?: string;
  input?: { path?: unknown };
}

interface BeforeSettleEvent {
  entries: Array<Record<string, unknown>>;
}

interface GuardExtensionHost {
  on(event: "agent_start", handler: () => Promise<void> | void): void;
  on(
    event: "before_agent_start",
    handler: (event: BeforeAgentStartEvent, ctx: GuardContext) => Promise<unknown> | unknown,
  ): void;
  on(
    event: "tool_result",
    handler: (event: ToolResultEvent, ctx: GuardContext) => Promise<void> | void,
  ): void;
  on(
    event: "agent_before_settle",
    handler: (event: BeforeSettleEvent) => Promise<unknown> | unknown,
  ): void;
}

export function createRunTracker(): RunTracker {
  return {
    unattributedEdits: new Map<string, { repoRoot: string; filePath: string }>(),
    touchedReposThisRun: new Set<string>(),
    lastSeenHeadByRepo: new Map<string, string>(),
    updatedOverviewThisRun: false,
    updatedSuggestedCommitThisRun: false,
    remindedThisRun: false,
  };
}

export function registerGuards(pi: GuardExtensionHost, tracker: RunTracker) {
  pi.on("agent_start", async () => {
    tracker.unattributedEdits.clear();
    tracker.touchedReposThisRun.clear();
    tracker.updatedOverviewThisRun = false;
    tracker.updatedSuggestedCommitThisRun = false;
    tracker.remindedThisRun = false;
  });

  pi.on("before_agent_start", async (event, ctx) => {
    try {
      const state = await readReviewState({ cwd: ctx.cwd });
      event.systemPromptOptions.sections.herdr_git_review =
        "Keep Herdr Review updated via `record_change_topics` (or `tools.record_change_topics` in `codemode`): provide a concise high-level `overview`, group related edits into logical `topics`, and set `suggestedCommit`. Use `review_threads` to inspect or reply to open review threads.";
      if (event.messageType !== "user" || !state.repoRoot || !state.headSha) return;
      const key = state.repoRoot.toLowerCase();
      const previous = tracker.lastSeenHeadByRepo.get(key);
      tracker.lastSeenHeadByRepo.set(key, state.headSha);
      if (previous && previous !== state.headSha) {
        const dirty = state.dirtyFiles ?? [];
        const dirtySummary = dirty.length
          ? `Active uncommitted file(s) (${dirty.length}): ${dirty.slice(0, 20).join(", ")}${dirty.length > 20 ? ` (+${dirty.length - 20} more)` : ""}.`
          : "The working tree is currently clean.";
        return {
          message: {
            customType: "herdr-git-review-head-moved",
            display: false,
            content: `Note: Git HEAD moved to ${state.headSha.slice(0, 7)} since the last turn (previous changes were committed). ${dirtySummary} Scope any \`record_change_topics\` updates strictly to the current uncommitted diff—do not carry over already-committed topics or files.`,
          },
        };
      }
    } catch {
      delete event.systemPromptOptions.sections.herdr_git_review;
    }
  });

  pi.on("tool_result", async (event, ctx) => {
    if (event.isError || (event.toolName !== "edit" && event.toolName !== "write")) return;
    const target = typeof event.input?.path === "string" ? resolveTrackedGitTarget(event.input.path, ctx.cwd) : null;
    if (target) {
      tracker.touchedReposThisRun.add(target.repoRoot);
      tracker.unattributedEdits.set(`${target.repoRoot.toLowerCase()}\0${target.filePath}`, target);
    }
  });

  pi.on("agent_before_settle", async (event) => {
    if (tracker.remindedThisRun) return;
    const remind = (content: string) => ({
      entries: [
        ...event.entries,
        { type: "custom_message", customType: "herdr-git-review-reminder", content, display: false },
      ],
      continue: true,
    });

    if (tracker.unattributedEdits.size) {
      tracker.remindedThisRun = true;
      const files = [...tracker.unattributedEdits.values()].map((item) => item.filePath);
      tracker.unattributedEdits.clear();
      tracker.touchedReposThisRun.clear();
      const missing = [
        !tracker.updatedOverviewThisRun && "a high-level `overview`",
        !tracker.updatedSuggestedCommitThisRun && "an up-to-date `suggestedCommit` (`{ subject, body? }`)",
      ]
        .filter(Boolean)
        .join(" and ");
      return remind(
        `You modified repository file(s) not yet grouped in Herdr Review: ${files.join(", ")}. Call \`record_change_topics\` to group them by logical intent${missing ? `, along with ${missing}` : ""}, then conclude briefly.`,
      );
    }

    let missingOverview = false;
    let missingCommit = false;
    for (const repoRoot of tracker.touchedReposThisRun) {
      if (!hasDirtyFiles(repoRoot)) continue;
      try {
        const state = await readReviewState({ cwd: repoRoot });
        missingOverview ||= !state.doc.overview?.text;
        missingCommit ||= !state.doc.suggestedCommit?.subject;
      } catch {
        // Ignore transient or non-git errors
      }
    }
    if (!missingOverview && !missingCommit) return;

    tracker.remindedThisRun = true;
    tracker.touchedReposThisRun.clear();
    const missing = [
      missingOverview && "a high-level `overview`",
      missingCommit && "an up-to-date `suggestedCommit` (`{ subject, body? }`)",
    ]
      .filter(Boolean)
      .join(" and ");
    return remind(
      `Herdr Review is missing ${missing} for the active uncommitted changes. Call \`record_change_topics\` to populate ${missingOverview && missingCommit ? "them" : "it"}, then conclude briefly.`,
    );
  });
}
