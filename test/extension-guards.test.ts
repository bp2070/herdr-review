import assert from "node:assert/strict";
import test from "node:test";
import { createRunTracker, registerGuards } from "../extensions/herdr-review/guards.ts";

type Handler = (event: any, ctx?: any) => Promise<any> | any;

function createMockPi() {
  const handlers = new Map<string, Handler>();
  return {
    handlers,
    on(name: string, handler: Handler) {
      handlers.set(name, handler);
    },
  };
}

test("review guard registers lifecycle handlers and emits no more than one reminder", async () => {
  const pi = createMockPi();
  const tracker = createRunTracker();
  registerGuards(pi, tracker);

  assert.deepEqual([...pi.handlers.keys()].sort(), ["agent_before_settle", "agent_start", "before_agent_start", "tool_result"]);
  tracker.unattributedEdits.set("c:/repo\0src/example.ts", { repoRoot: "C:/repo", filePath: "src/example.ts" });

  const settle = pi.handlers.get("agent_before_settle");
  const first = await settle?.({ entries: [] });
  assert.equal(first.continue, true);
  assert.match(first.entries[0].content, /src\/example\.ts/);

  const second = await settle?.({ entries: [] });
  assert.equal(second, undefined);
});

test("review guard resets run-scoped state on agent start", async () => {
  const pi = createMockPi();
  const tracker = createRunTracker();
  registerGuards(pi, tracker);
  tracker.unattributedEdits.set("repo\0file", { repoRoot: "repo", filePath: "file" });
  tracker.touchedReposThisRun.add("repo");
  tracker.updatedOverviewThisRun = true;
  tracker.updatedSuggestedCommitThisRun = true;
  tracker.remindedThisRun = true;

  await pi.handlers.get("agent_start")?.({});
  assert.equal(tracker.unattributedEdits.size, 0);
  assert.equal(tracker.touchedReposThisRun.size, 0);
  assert.equal(tracker.updatedOverviewThisRun, false);
  assert.equal(tracker.updatedSuggestedCommitThisRun, false);
  assert.equal(tracker.remindedThisRun, false);
});
