import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { pruneOrClearReviewState, readReviewState } from "../../src/review-store.js";
import { createRunTracker, registerGuards } from "./guards.ts";
import { registerTools } from "./tools.ts";

export { RecordChangeTopicsParams, type RecordChangeTopicsInput, ReviewThreadsParams } from "./schemas.ts";

interface CommandContextLike {
  cwd: string;
  ui: { notify(message: string, level: "info" | "error" | "warning"): void };
}

interface SummaryTopic {
  title: string;
  files: unknown[];
}

interface SummaryThread {
  status: string;
}

export default function herdrGitReviewExtension(pi: ExtensionAPI) {
  const tracker = createRunTracker();
  registerTools(pi, tracker);
  registerGuards(pi, tracker);
  pi.registerCommand("git-review", {
    description: "Inspect, prune, or clear Herdr Review topics and threads in the current repository",
    handler: async (args: string, ctx: CommandContextLike) => {
      const sub = (args || "list").trim().toLowerCase();
      try {
        if (sub === "prune") {
          const state = await pruneOrClearReviewState({ cwd: ctx.cwd, pruneClean: true });
          ctx.ui.notify(
            `Pruned clean review items (${state.doc.topics.length} topics, ${state.doc.threads.length} threads remaining).`,
            "info",
          );
          return;
        }
        if (sub === "clear") {
          await pruneOrClearReviewState({ cwd: ctx.cwd });
          ctx.ui.notify("Cleared all topics, threads, overview, and suggested commit.", "info");
          return;
        }
        const { doc } = await readReviewState({ cwd: ctx.cwd });
        const activeThreads = (doc.threads as SummaryThread[]).filter((thread) => thread.status !== "resolved").length;
        const lines = [
          ...(doc.overview?.text ? [`Overview: ${doc.overview.text}`] : []),
          ...(doc.suggestedCommit?.subject ? [`Commit: ${doc.suggestedCommit.subject}`] : []),
          `Topics: ${doc.topics.length} | Threads: ${activeThreads} active`,
          ...(doc.topics as SummaryTopic[]).slice(0, 5).map((topic) => `• ${topic.title} (${topic.files.length}f)`),
        ];
        ctx.ui.notify(lines.join("\n"), "info");
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        ctx.ui.notify(`Git review error: ${message}`, "error");
      }
    },
  });
}
