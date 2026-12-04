import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { pruneOrClearReviewState, readReviewState } from "../../src/review-store.js";
import { createRunTracker, registerGuards } from "./guards.ts";
import { registerTools } from "./tools.ts";

export { RecordChangeTopicsParams, type RecordChangeTopicsInput, ReviewThreadsParams } from "./schemas.ts";

export default function herdrGitReviewExtension(pi: ExtensionAPI) {
  const tracker = createRunTracker();
  registerTools(pi, tracker);
  registerGuards(pi, tracker);
  pi.registerCommand("git-review", {
    description: "Inspect, prune, or clear Herdr Review topics and threads in the current repository",
    handler: async (args: string, ctx: any) => {
      const sub = (args || "list").trim().toLowerCase();
      try {
        if (sub === "prune") {
          const state = await pruneOrClearReviewState({ cwd: ctx.cwd, pruneClean: true });
          ctx.ui.notify(`Pruned clean review items (${state.doc.topics.length} topics, ${state.doc.threads.length} threads remaining).`, "info");
          return;
        }
        if (sub === "clear") {
          await pruneOrClearReviewState({ cwd: ctx.cwd });
          ctx.ui.notify("Cleared all topics, threads, overview, and suggested commit.", "info");
          return;
        }
        const { doc } = await readReviewState({ cwd: ctx.cwd });
        const lines = [
          ...(doc.overview?.text ? [`Overview: ${doc.overview.text}`] : []),
          ...(doc.suggestedCommit?.subject ? [`Commit: ${doc.suggestedCommit.subject}`] : []),
          `Topics: ${doc.topics.length} | Threads: ${doc.threads.filter((thread: any) => thread.status !== "resolved").length} active`,
          ...doc.topics.slice(0, 5).map((topic: any) => `• ${topic.title} (${topic.files.length}f)`),
        ];
        ctx.ui.notify(lines.join("\n"), "info");
      } catch (error: any) {
        ctx.ui.notify(`Git review error: ${error?.message ?? error}`, "error");
      }
    },
  });
}
