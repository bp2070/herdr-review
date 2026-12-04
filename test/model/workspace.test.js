import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeRepoPath,
  planPaneToggle,
  resolveWorkspaceLocation,
  withAlpha,
} from "../../mods/review/model.js";

test("normalizeRepoPath handles Windows separators, repo roots, and leading ./", () => {
  assert.equal(
    normalizeRepoPath("C:\\Users\\dev\\repo\\src\\auth\\session.ts", "C:/Users/dev/repo"),
    "src/auth/session.ts",
  );
  assert.equal(normalizeRepoPath("./src/outbox/poller.ts"), "src/outbox/poller.ts");
  assert.equal(normalizeRepoPath("README.md"), "README.md");
});

test("resolveWorkspaceLocation preserves sibling terminal cwd when review mod pane is focused", () => {
  const lastCwdBySpace = new Map();
  const spaces = [
    {
      id: "sp1",
      active: true,
      folder: "",
      machine: null,
      branch: "main",
      tabs: [{ id: "tb1", active: true }],
    },
  ];
  const panes = [
    { pane: "p-term", tab: "tb1", terminal: "t1", cwd: "C:/repo/service-outbox", branch: "feat/outbox" },
    { pane: "p-mod", tab: "tb1", terminal: null, mod: "review", cwd: null, branch: null },
  ];

  const loc = resolveWorkspaceLocation({
    spaces,
    panes,
    focused: { space: "sp1", tab: "tb1", pane: "p-mod", terminal: null, cwd: null },
    lastCwdBySpace,
  });

  assert.equal(loc.cwd, "C:/repo/service-outbox");
  assert.equal(loc.branch, "feat/outbox");
  assert.equal(loc.on, null);

  // Remote terminal address resolves machine `on` when focused terminal is outside a tab pane
  const remoteLoc = resolveWorkspaceLocation({
    spaces: [{ id: "sp2", active: true, folder: "/srv/app", machine: "devbox", tabs: [] }],
    panes: [],
    focused: { space: "sp2", tab: null, pane: null, terminal: "build-vm/t9", cwd: "/srv/app" },
  });
  assert.equal(remoteLoc.on, "build-vm");
});

test("planPaneToggle splits right when absent and closes pane when present", () => {
  const spaces = [{ id: "sp1", active: true, tabs: [{ id: "tb1", active: true }] }];
  const openAction = planPaneToggle({
    spaces,
    panes: [{ pane: "p1", tab: "tb1", terminal: "t1" }],
    focused: { space: "sp1", tab: "tb1", pane: "p1" },
  });
  assert.deepEqual(openAction, {
    command: "pane.split",
    args: { direction: "right", pane: "p1", mod: "review" },
  });

  const closeAction = planPaneToggle({
    spaces,
    panes: [
      { pane: "p1", tab: "tb1", terminal: "t1" },
      { pane: "p2", tab: "tb1", terminal: null, mod: "review" },
    ],
    focused: { space: "sp1", tab: "tb1", pane: "p2" },
  });
  assert.deepEqual(closeAction, {
    command: "pane.close",
    args: { pane: "p2" },
  });

  // Sole pane in tab closes the tab directly
  const closeTabAction = planPaneToggle({
    spaces,
    panes: [{ pane: "p2", tab: "tb1", terminal: null, mod: "review" }],
    focused: { space: "sp1", tab: "tb1", pane: "p2" },
  });
  assert.deepEqual(closeTabAction, {
    command: "tab.close",
    args: { id: "tb1", confirmed: true },
  });

  // No active space/tab opens a new Review tab
  const newTabAction = planPaneToggle({ spaces: [], panes: [], focused: null });
  assert.deepEqual(newTabAction, {
    command: "tab.new",
    args: { name: "Review", mod: "review" },
  });
});

test("withAlpha normalizes hex colors with alpha", () => {
  assert.equal(withAlpha("#cba6f7ff", "1a"), "#cba6f71a");
  assert.equal(withAlpha("#abc", "80"), "#aabbcc80");
});
