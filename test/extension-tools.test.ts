import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { addReviewComment } from "../src/review-store.js";

// Mock runtime-only Pi peer dependencies so index.ts & tools.ts execute in node --test without node_modules.
const MOCK_MODULES: Record<string, string> = {
  "@earendil-works/pi-ai": `export const StringEnum = (values, opts = {}) => ({ type: "string", enum: [...values], ...opts });`,
  "@earendil-works/pi-tui": `export class Text { constructor(text) { this.text = text; } }`,
  typebox: `export const Type = { Object: (p, o = {}) => ({ type: "object", properties: p, ...o }), String: (o = {}) => ({ type: "string", ...o }), Number: (o = {}) => ({ type: "number", ...o }), Boolean: (o = {}) => ({ type: "boolean", ...o }), Array: (i, o = {}) => ({ type: "array", items: i, ...o }), Optional: (s) => ({ optional: true, ...s }) };`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier in MOCK_MODULES) {
      return { url: `data:text/javascript,${encodeURIComponent(MOCK_MODULES[specifier])}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { default: herdrGitReviewExtension } = await import("../extensions/herdr-review/index.ts");

function createMockExtensionApi() {
  const tools = new Map<string, any>();
  const commands = new Map<string, any>();
  const handlers = new Map<string, (...args: any[]) => any>();
  return {
    tools,
    commands,
    handlers,
    registerTool(def: any) { tools.set(def.name, def); },
    registerCommand(name: string, def: any) { commands.set(name, def); },
    on(event: string, handler: (...args: any[]) => any) { handlers.set(event, handler); },
  };
}

function initTempGitRepo(dir: string) {
  execFileSync("git", ["init", "-b", "main"], { cwd: dir });
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
  execFileSync("git", ["config", "user.name", "Test"], { cwd: dir });
}

test("Pi extension registers tools, command, and lifecycle hooks and delegates directly to review-store", async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "herdr-ext-behavior-"));
  const repo = path.join(tmpRoot, "repo");
  const nonGit = path.join(tmpRoot, "non-git");
  await fs.mkdir(path.join(repo, "src"), { recursive: true });
  await fs.mkdir(nonGit, { recursive: true });

  try {
    initTempGitRepo(repo);
    await fs.writeFile(path.join(repo, ".gitignore"), "ignored.log\n", "utf8");
    await fs.writeFile(path.join(repo, "src", "a.ts"), "export const a = 1;\n", "utf8");
    await fs.writeFile(path.join(repo, "src", "b.ts"), "export const b = 1;\n", "utf8");
    execFileSync("git", ["add", "."], { cwd: repo });
    execFileSync("git", ["-c", "commit.gpgsign=false", "commit", "-m", "init"], { cwd: repo });

    const pi = createMockExtensionApi();
    herdrGitReviewExtension(pi as any);

    assert.deepEqual([...pi.tools.keys()].sort(), ["record_change_topics", "review_threads"]);
    assert.ok(pi.commands.has("git-review"));
    assert.deepEqual(
      [...pi.handlers.keys()].sort(),
      ["agent_before_settle", "agent_start", "before_agent_start", "tool_result"],
    );

    const recordTool = pi.tools.get("record_change_topics");
    const threadsTool = pi.tools.get("review_threads");
    const cmd = pi.commands.get("git-review");

    // 1. before_agent_start injects static section in git repo and strips it outside git
    const nonGitEvent = { messageType: "user", systemPromptOptions: { sections: { herdr_git_review: "stale" } } };
    await pi.handlers.get("before_agent_start")!(nonGitEvent, { cwd: nonGit });
    assert.equal(nonGitEvent.systemPromptOptions.sections.herdr_git_review, undefined);

    const gitEvent = { messageType: "user", systemPromptOptions: { sections: {} as Record<string, string> } };
    const firstTurn = await pi.handlers.get("before_agent_start")!(gitEvent, { cwd: repo });
    assert.equal(firstTurn, undefined);
    assert.match(gitEvent.systemPromptOptions.sections.herdr_git_review, /record_change_topics/);

    // 2. tool_result tracks modified repo file and ignores .gitignored & errored calls
    await fs.writeFile(path.join(repo, "src", "a.ts"), "export const a = 2;\n", "utf8");
    await fs.writeFile(path.join(repo, "ignored.log"), "noise\n", "utf8");
    await pi.handlers.get("tool_result")!({ toolName: "edit", isError: false, input: { path: "src/a.ts" } }, { cwd: repo });
    await pi.handlers.get("tool_result")!({ toolName: "write", isError: false, input: { path: "ignored.log" } }, { cwd: repo });
    await pi.handlers.get("tool_result")!({ toolName: "edit", isError: true, input: { path: "src/b.ts" } }, { cwd: repo });

    // 3. record_change_topics reports missingMeta and ignoredCleanFiles diagnostics
    const upserted = await recordTool.execute(
      "call-1",
      {
        action: "upsert",
        topics: [{ title: "Update a", files: [{ filePath: "src/a.ts" }, { filePath: "src/b.ts" }] }],
      },
      undefined,
      undefined,
      { cwd: repo },
    );
    assert.match(upserted.content[0].text, /`overview` and `suggestedCommit`/);
    assert.match(upserted.content[0].text, /Ignored clean\/committed file\(s\): src\/b\.ts/);

    // 4. agent_before_settle reminds once for missing overview/commit, then stays silent
    const settle1 = await pi.handlers.get("agent_before_settle")!({ entries: [] });
    assert.equal(settle1.continue, true);
    assert.match(settle1.entries[0].content, /missing a high-level `overview` and an up-to-date `suggestedCommit`/);
    const settle2 = await pi.handlers.get("agent_before_settle")!({ entries: [] });
    assert.equal(settle2, undefined);

    // 5. review_threads list -> reply -> resolve
    const seeded = await addReviewComment({ cwd: repo, filePath: "src/a.ts", body: "Add docs", author: "you", role: "user" });
    const listed = await threadsTool.execute("call-2", { action: "list" }, undefined, undefined, { cwd: repo });
    assert.match(listed.content[0].text, new RegExp(seeded.thread.id));

    const replied = await threadsTool.execute(
      "call-3",
      { action: "reply", threadId: seeded.thread.id, body: "Added JSDoc." },
      undefined,
      undefined,
      { cwd: repo },
    );
    assert.match(replied.content[0].text, /Replied to 1 review thread/);

    const resolved = await threadsTool.execute(
      "call-4",
      { action: "resolve", threadId: seeded.thread.id },
      undefined,
      undefined,
      { cwd: repo },
    );
    assert.match(resolved.content[0].text, /Resolved thread/);

    // 6. /git-review notifies summary in git repo and error outside git
    const notifications: Array<{ msg: string; level: string }> = [];
    const ui = { notify: (msg: string, level: string) => notifications.push({ msg, level }) };
    await cmd.handler("list", { cwd: repo, ui });
    assert.equal(notifications[0].level, "info");
    assert.match(notifications[0].msg, /Topics: 1/);

    await cmd.handler("list", { cwd: nonGit, ui });
    assert.equal(notifications[1].level, "error");
    assert.match(notifications[1].msg, /Git review error:/);

    // 7. Advancing HEAD triggers herdr-git-review-head-moved on next user turn
    execFileSync("git", ["add", "src/a.ts"], { cwd: repo });
    execFileSync("git", ["-c", "commit.gpgsign=false", "commit", "-m", "update a"], { cwd: repo });
    const movedTurn = await pi.handlers.get("before_agent_start")!(gitEvent, { cwd: repo });
    assert.equal(movedTurn?.message?.customType, "herdr-git-review-head-moved");
    assert.match(movedTurn?.message?.content, /Git HEAD moved/);
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});
