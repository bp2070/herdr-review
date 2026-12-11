import assert from "node:assert/strict";
import test from "node:test";
import { handlePaneKeyDown } from "../mods/review/input/keymap-handler.js";
import { parseReviewSettings } from "../mods/review/model.js";

function createMockContext() {
  return {
    stopped: 0,
    notified: 0,
    stop_propagation() { this.stopped += 1; },
    notify() { this.notified += 1; },
  };
}

function createMockPane(overrides = {}) {
  const calls = [];
  let handleFocused = 0;
  return {
    calls,
    get handleFocused() { return handleFocused; },
    keyMap: parseReviewSettings("").keys,
    searchFocused: false,
    composerFocused: false,
    pendingDiscard: null,
    composerTarget: null,
    detailFocusPane: "FILES",
    detailFocusedRowIdx: 0,
    compactSelectedKey: null,
    viewMode: "TOPIC",
    forceFullDiffKeys: new Set(),
    handle: { focus() { handleFocused += 1; } },
    listScroll: { scroll_to_item(idx) { calls.push(["scroll", idx]); } },
    closeComposer() { calls.push(["closeComposer"]); this.composerTarget = null; },
    confirmDiscard() { calls.push(["confirmDiscard"]); this.pendingDiscard = null; },
    toggleDetailMode() { calls.push(["toggleDetailMode"]); },
    stepDetailFile(delta) { calls.push(["stepDetailFile", delta]); },
    stepDetailOutline(delta) { calls.push(["stepDetailOutline", delta]); },
    stepDetailHunk(delta) { calls.push(["stepDetailHunk", delta]); },
    stepDetailLine(delta) { calls.push(["stepDetailLine", delta]); },
    toggleFileReviewed(file, _cx, opts) { calls.push(["toggleFileReviewed", file.path, opts?.advanceToNextUnreviewed ?? false]); },
    toggleStageFile(file) { calls.push(["toggleStageFile", file.path]); },
    toggleStageTopic(group) { calls.push(["toggleStageTopic", group.id]); },
    requestDiscard(label) { calls.push(["requestDiscard", label]); },
    openInFloatingNvim(filePath, line) { calls.push(["openInFloatingNvim", filePath, line]); },
    openComposer(target) { calls.push(["openComposer", target.key, target.lineNumber ?? null]); },
    openCommitModal() { calls.push(["openCommitModal"]); },
    toggleTopicExpand(id) { calls.push(["toggleTopicExpand", id]); },
    toggleItemDiff(diffKey, filePath, needsLive) { calls.push(["toggleItemDiff", diffKey, filePath, needsLive]); },
    ...overrides,
  };
}

function baseState(overrides = {}) {
  const fileA = { path: "src/a.ts", staged: false };
  const activeEntry = {
    key: "tpc-1::src/a.ts",
    topicId: "tpc-1",
    topicTitle: "Core",
    filePath: "src/a.ts",
    summary: "Updated logic",
    lineRange: "L10",
    gitFile: fileA,
  };
  const activeRows = [
    { kind: "@", lineNumber: null, text: "@@ -10,1 +10,2 @@" },
    { kind: "+", lineNumber: 10, text: "+const a = 1;" },
  ];
  const group = { id: "tpc-1", title: "Core", gitFiles: [fileA] };
  return {
    loc: { cwd: "/repo", on: null },
    isDetail: true,
    detailEntries: [activeEntry],
    activeEntry,
    activeRows,
    activeFileCommentKey: "detail-file-cmt::tpc-1::src/a.ts",
    compactNavItems: [
      { kind: "topic", key: "topic::tpc-1", topicId: "tpc-1", group },
      { kind: "file", key: "item::tpc-1::src/a.ts", topicId: "tpc-1", diffKey: "tpc-1::src/a.ts", item: { filePath: "src/a.ts", summary: "Updated logic" }, file: fileA },
    ],
    topicGroups: [group],
    diffRowsByPath: new Map([["src/a.ts", activeRows]]),
    hasDirtyFiles: true,
    ...overrides,
  };
}

test("handlePaneKeyDown enforces Escape precedence and suppresses keys while inputs are focused", () => {
  const pane = createMockPane({
    pendingDiscard: { label: "src/a.ts", files: [] },
    composerTarget: { key: "k1" },
    searchFocused: true,
  });
  const state = baseState();

  // 1. Esc clears pendingDiscard first
  let cx = createMockContext();
  handlePaneKeyDown(pane, { key: "escape" }, cx, state);
  assert.equal(pane.pendingDiscard, null);
  assert.equal(cx.stopped, 1);

  // 2. Esc next closes composer
  cx = createMockContext();
  handlePaneKeyDown(pane, { key: "escape" }, cx, state);
  assert.deepEqual(pane.calls[0], ["closeComposer"]);

  // 3. Esc next blurs search back to pane handle
  cx = createMockContext();
  handlePaneKeyDown(pane, { key: "escape" }, cx, state);
  assert.equal(pane.handleFocused, 1);

  // Non-Esc keys are ignored while searchFocused or composerFocused
  pane.calls.length = 0;
  cx = createMockContext();
  handlePaneKeyDown(pane, { key: "j", modifiers: {} }, cx, state);
  assert.equal(pane.calls.length, 0);
  assert.equal(cx.stopped, 0);
});

test("handlePaneKeyDown handles pending discard confirmation and cancellation", () => {
  const state = baseState();
  const paneY = createMockPane({ pendingDiscard: { label: "src/a.ts", files: [] } });
  const cxY = createMockContext();
  handlePaneKeyDown(paneY, { key: "y", modifiers: {} }, cxY, state);
  assert.deepEqual(paneY.calls, [["confirmDiscard"]]);
  assert.equal(cxY.stopped, 1);

  const paneN = createMockPane({ pendingDiscard: { label: "src/a.ts", files: [] } });
  const cxN = createMockContext();
  handlePaneKeyDown(paneN, { key: "n", modifiers: {} }, cxN, state);
  assert.equal(paneN.pendingDiscard, null);
  assert.equal(paneN.calls.length, 0);
  assert.equal(cxN.stopped, 1);
});

test("handlePaneKeyDown dispatches Detail Mode navigation, review, stage, comment, edit, and commit keys", () => {
  const pane = createMockPane({ detailFocusPane: "FILES", detailFocusedRowIdx: 1 });
  const state = baseState({ isDetail: true });

  const press = (key, modifiers = {}) => {
    const cx = createMockContext();
    handlePaneKeyDown(pane, { key, modifiers }, cx, state);
    return cx;
  };

  press("j"); // FILES pane -> stepDetailFile(1)
  press("l"); // switch focus to DIFF
  assert.equal(pane.detailFocusPane, "DIFF");
  press("j"); // DIFF pane -> stepDetailHunk(1)
  press("J", { shift: true }); // stepDetailLine(1)
  press("v"); // reviewed (no advance)
  press("V", { shift: true }); // reviewed + advance
  press(" "); // stage
  press("d"); // discard
  press("c"); // comment on focused row
  press("o"); // open in floating editor
  press("C", { shift: true }); // commit modal
  press("D", { shift: true }); // toggle detail mode

  assert.deepEqual(pane.calls, [
    ["stepDetailFile", 1],
    ["stepDetailHunk", 1],
    ["stepDetailLine", 1],
    ["toggleFileReviewed", "src/a.ts", false],
    ["toggleFileReviewed", "src/a.ts", true],
    ["toggleStageFile", "src/a.ts"],
    ["requestDiscard", "src/a.ts"],
    ["openComposer", "detail-line::tpc-1::src/a.ts::1", 10],
    ["openInFloatingNvim", "src/a.ts", 10],
    ["openCommitModal"],
    ["toggleDetailMode"],
  ]);
});

test("handlePaneKeyDown dispatches Compact Mode selection wrapping and item actions", () => {
  const pane = createMockPane({ compactSelectedKey: "topic::tpc-1" });
  const state = baseState({ isDetail: false });

  const press = (key, modifiers = {}) => handlePaneKeyDown(pane, { key, modifiers }, createMockContext(), state);

  press("enter"); // expand topic
  press(" "); // stage topic
  press("j"); // move to file row
  assert.equal(pane.compactSelectedKey, "item::tpc-1::src/a.ts");
  assert.equal(pane.forceRevealCompact, true);
  press("enter"); // toggle file diff
  press("v"); // reviewed
  press("o"); // floating editor
  press("d"); // discard file
  press("c"); // commit modal in compact mode

  assert.deepEqual(pane.calls, [
    ["toggleTopicExpand", "tpc-1"],
    ["toggleStageTopic", "tpc-1"],
    ["toggleItemDiff", "tpc-1::src/a.ts", "src/a.ts", true],
    ["toggleFileReviewed", "src/a.ts", false],
    ["openInFloatingNvim", "src/a.ts", 10],
    ["requestDiscard", "src/a.ts"],
    ["openCommitModal"],
  ]);
});

test("handlePaneKeyDown supports selectable and collapsible topics in Detail Mode outline", () => {
  const state = baseState({ isDetail: true });
  const group = state.topicGroups[0];
  state.detailOutlineRows = [
    { kind: "topic", key: "topic::tpc-1", topicId: "tpc-1", group, isExpanded: true },
    { kind: "file", key: "tpc-1::src/a.ts", entry: state.activeEntry },
  ];

  const pane = createMockPane({
    detailFocusPane: "FILES",
    detailOutlineSelectedKey: "topic::tpc-1",
  });
  const press = (key, modifiers = {}) =>
    handlePaneKeyDown(pane, { key, modifiers }, createMockContext(), state);

  press("enter"); // toggle topic expand/collapse
  press(" "); // stage topic
  press("d"); // discard topic
  press("j"); // step outline row

  assert.deepEqual(pane.calls, [
    ["toggleTopicExpand", "tpc-1"],
    ["toggleStageTopic", "tpc-1"],
    ["requestDiscard", 'topic "Core" (1 file)'],
    ["stepDetailOutline", 1],
  ]);
});
