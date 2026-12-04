# Herdr Review Refactoring Plan

Target: Keep source and test files focused, well-encapsulated, and **around ~250 lines** (soft guideline—avoid splitting cohesive declarative GPUI layout trees purely for line count) while eliminating duplicated logic and tightening module interfaces.

## Guardrails & Validation

Every phase must keep all checks green before moving to the next:
- Run `npm run validate` (`node --test` + `herdr-app check mods/review`)
- Run `herdr-app check ~/.config/herdr-app/mods/review`
- Preserve the **Review Trust Invariant** in `buildTopicGroups` (every dirty file not claimed by an active `ChangeTopic` appears in `Unattributed / Manual Changes`)
- Preserve `GIT_READ_ARGS` on all read-only `git` commands so `watchFolder` never loops on `.git/index`
- Preserve sibling terminal `cwd` resolution in `resolveWorkspaceLocation` when the `review` mod pane holds focus
- **Note on `herdr-app check` coverage:** `herdr-app check mods/review` only instantiates `GitReviewView` with empty `props()` (`role === "pane"`, `checking() === true`, empty `files`). It does **not** exercise `runner`, `nvim-bar`, `add-topic`, `commit`, Detail mode, or keyboard handlers—pair each Phase 3 step with the relevant live-app smoke scenarios.

---

## Current File Size Baseline

Files currently exceeding the 250-line target:
- `mods/review/main.js` — ~5,546 lines (5 overlay/pane roles, git/fs I/O, state, keyboard dispatch, compact & detail UI)
- `mods/review/model.js` — ~2,067 lines (7 distinct logical sections)
- `test/model.test.js` — ~705 lines (monolithic test file covering all 7 `model.js` domains)
- `extensions/herdr-review/index.ts` — ~683 lines (TypeBox schemas, git/CLI bridge, 2 tools, 4 lifecycle hooks, `/git-review` command)
- `src/review-store.js` — ~378 lines (git path/diff helpers + atomic store persistence + CRUD wrappers)

Files already under 250 lines:
- `bin/herdr-review.mjs` — 206 lines
- `test/review-cli.test.js` — 222 lines
- `test/keys.test.js` — 41 lines

---

## Duplicated Logic & Interface Issues to Resolve

### Duplicated Logic
- **`safeRealpath`** — Copy-pasted verbatim in `src/review-store.js:24-35` and `extensions/herdr-review/index.ts:22-33`.
- **Agent name detection** — Duplicated with conflicting env precedence and fallbacks in `extensions/herdr-review/index.ts:232-238` (`detectAgentName`) vs `bin/herdr-review.mjs:40-47` (`detectDefaultAgent`).
- **Dirty-file `git status` query** — Duplicated in `src/review-store.js:146-158` (`readDirtyPathsSet`), `src/review-store.js:356-363` (`pruneOrClearReviewState` re-runs `execFileSync` inline), and `extensions/herdr-review/index.ts:67-86` (`hasDirtyFiles`, hardcoding `GIT_READ_ARGS`).
- **Store read-mutate-write boilerplate** — Repeated across `removeReviewTopic`, `addReviewComment`, `updateReviewThreadStatus`, and `deleteReviewThread` in `src/review-store.js`.
- **UI primitives & diff rows in `mods/review/main.js`** — `const stop = (_e, cx) => cx.stop_propagation();`, status badges, reviewed checkboxes, `+N -M` stat pills, icon buttons, and inline thread/composer diff rows are rebuilt across multiple `render*` methods.

### Interface & Architectural Smells
- **Role-multiplexed God Class (`GitReviewView`)** — One class in `mods/review/main.js` holds ~60 fields across 5 unrelated roles (`runner`, `nvim-bar`, `add-topic`, `commit`, `pane`). Delegate to per-role controllers with isolated state.
- **Synchronous subprocess-per-call bridge (`extensions/herdr-review/index.ts`)** — Every tool call and lifecycle hook spawns `node bin/herdr-review.mjs` via `execFileSync`. Import `src/review-store.js` and `src/git-context.js` directly to remove the Node subprocess spawn, stdio JSON marshaling, and duplicate git helpers (underlying `git` calls remain synchronous `execFileSync` inside `src/git-context.js` unless converted later).
- **Parameter soup in `model.js` and `main.js`** — Grouping/filtering helpers repeatedly pass 6–7 parallel values (`files`, `topics`, `threads`, `filter`, `query`, `reviewDoc`, `diffRowsByPath`), and `render*` methods thread `(p, mono, nowMs)` everywhere. Introduce small `ReviewQueryContext` and `UiThemeContext` objects.
- **Side effects interleaved with element building (`renderPane`)** — `mods/review/main.js:4546-4660` interleaves reactive state reconciliation (`refresh`, `schedulePaneFocus`, `loadFullDiff`, selection index clamping) with UI element construction. Extract a dedicated pre-render `reconcilePaneState(loc, cx)` step invoked at the top of `render(cx)` (since `render` is where `gpui-shell` observes reactive Herdr globals like `shared`, `panes`, and `focused`).
- **String-in / string-out document mutators** — `upsertTopicsInDocument`, `addCommentToDocument`, and `pruneCleanStateInDocument` each parse and re-serialize raw JSON, causing double parse/serialize cycles when chained (e.g., in `upsertReviewTopics`). Separate pure `ReviewDocument` transforms from the JSON parse/serialize boundary.

---

## Phased Execution Plan

### Phase 0 — Contract Baseline & Characterization Tests

Establish mechanical baselines before moving any code so extraction regressions surface immediately.

- [x] **Capture the `mods/review/model.js` public API surface**
  - Status: Complete — `test/model-api.test.js` locks the 73-symbol barrel contract.
  - Scope: Add a barrel API-surface test asserting every current named export of `mods/review/model.js` (currently 73 exports) remains present after the Phase 2 split.

- [x] **Inventory every `git` invocation as read or write**
  - Status: Complete — audited `src/`, extension, and pane calls; `test/keys.test.js` enforces the current Node/extension read-runner boundary. Pane read calls remain a Phase 3.1 extraction target.
  - Scope: Audit all `git` calls across `src/review-store.js`, `extensions/herdr-review/index.ts`, and `mods/review/main.js` (including `rev-parse` calls in `resolveGitPaths` and `mods/review/main.js:1412-1413`, dialog calls in `submitTopicDialog` / `submitCommitDialog`, and `check-ignore` in the extension) to ensure every read-only call will go through a `GIT_READ_ARGS`-prefixed runner.

- [x] **Add store & CLI characterization tests**
  - Status: Complete — covers auto-pruning, non-Git failures, `upsert-json` / `reply-json`, and overlapping mutations.
  - Scope: Cover current `src/review-store.js` and `bin/herdr-review.mjs` edge cases (including `readReviewState` auto-pruning, non-Git directory errors, and `upsert-json`/`reply-json` behavior) before refactoring Phase 1. Avoid locking in the legacy `HERDR_AGENT`-first CLI precedence that Phase 1 intentionally standardizes.

---

### Phase 1 — Node Store, CLI & Pi Extension Deduplication

- [x] **Extract Git context helpers & single read-only Git runner from `src/review-store.js`**
  - Status: Complete — shared helpers live in `src/git-context.js`; all Node/extension read calls use `runGitRead`.
  - Target: `src/git-context.js` (~160 lines)
  - Scope: Move `safeRealpath`, `resolveRepoRelativePath`, `resolveGitPaths`, `captureAutoDiffHunk`, `readHeadSha`, `readDirtyPathsSet`, plus a shared `isPathIgnored` / `resolveTrackedGitTarget` helper and unified `detectAgentName(explicit, { fallback })`.
  - Acceptance:
    - Expose a single read-only Git runner (e.g., `runGitRead`) that always prefixes `GIT_READ_ARGS`, and route every read-only Git call (`status`, `diff`, `rev-parse`, `ls-files`, `check-ignore`) through it—including `resolveGitPaths` and the extension tracking path.
    - Add a regression test or code-level assertion verifying `GIT_READ_ARGS` coverage across all read-only Git calls in `src/` (and extend it to `mods/review/` when Phase 3.1 introduces `gitRead`).
    - Have `pruneOrClearReviewState` reuse `readDirtyPathsSet` instead of duplicating `execFileSync`.
    - Standardize `detectAgentName` precedence (`explicit` → `PI_SUBAGENT_NAME` → `PI_AGENT_NAME` → `HERDR_AGENT` → `PI_*` → `CLAUDECODE` → `fallback`, with `"pi"` for the extension and `"agent"` for the CLI) so a Pi subagent running inside a Herdr terminal is not shadowed by an inherited `HERDR_AGENT`.

- [x] **Slim down `src/review-store.js` with a serialized `mutateReviewStore` boundary**
  - Status: Complete — all Node mutations use the queued optimistic-CAS store boundary; concurrency regression coverage is in `test/review-cli.test.js`.
  - Target: `src/review-store.js` (~210 lines)
  - Scope: Route **every** read-modify-write path in `src/review-store.js`—`upsertReviewTopics`, `removeReviewTopic`, `addReviewComment`, `updateReviewThreadStatus`, `deleteReviewThread`, `pruneOrClearReviewState`, and the auto-prune write inside `readReviewState` (`src/review-store.js:189`)—through `mutateReviewStore` so no background read or concurrent mutation can bypass serialization.
  - Acceptance:
    - Serialize mutations per `reviewFile` in-process (per-path promise queue) so concurrent callers cannot lose updates. Ensure mutators never call `readReviewState` while holding the queue (no re-entrancy deadlock), and have `readReviewState` re-check staleness inside the queued callback before writing.
    - Compute slow read-only work (notably `captureAutoDiffHunk` in `upsertReviewTopics`) *before* entering `mutateReviewStore`, and decide/document the cross-process concurrency strategy (e.g., content-equality check/retry before `writeAtomic`) so Node does not clobber concurrent Herdr pane writes (`writeTextFile` CAS).
    - Extract a shared `replyToReviewThreads` batch helper in `src/review-store.js` (returning `{ updatedIds }`) so both `bin/herdr-review.mjs` (`reply-json`) and `extensions/herdr-review/tools.ts` share identical multi-reply behavior.
    - Add a regression test for overlapping topic/comment mutations on the same `reviewFile`.

- [x] **Unify agent detection in `bin/herdr-review.mjs`**
  - Status: Complete — CLI uses `detectAgentName(..., { fallback: "agent" })` while the extension uses the `pi` fallback.
  - Target: `bin/herdr-review.mjs` (~195 lines)
  - Scope: Replace local `detectDefaultAgent` with `detectAgentName(explicit, { fallback: "agent" })` from `src/git-context.js`.
  - Notes: Keep `upsert-json` and `reply-json` subcommands intact for backwards compatibility with external CLI callers (evaluate deprecation separately).

- [x] **Split `extensions/herdr-review/index.ts` and call store directly**
  - Status: Complete — schemas, tools, guards, and thin entrypoint are separated; `pi --no-extensions -e ./extensions/herdr-review/index.ts --help` verifies jiti module resolution.
  - Targets:
    - `extensions/herdr-review/schemas.ts` (~150 lines) — TypeBox parameter schemas
    - `extensions/herdr-review/tools.ts` (~240 lines) — `record_change_topics` & `review_threads` tool registrations and shared `renderResult`
    - `extensions/herdr-review/guards.ts` (~160 lines) — `agent_start`, `before_agent_start`, `tool_result`, `agent_before_settle`, plus a small shared `createRunTracker()` state object (`unattributedEdits`, `touchedReposThisRun`, `lastSeenHeadByRepo`, `updatedOverviewThisRun`, `updatedSuggestedCommitThisRun`, `remindedThisRun`) passed to both `tools.ts` and `guards.ts`
    - `extensions/herdr-review/index.ts` (~80 lines) — entrypoint wiring tools, guards, and `/git-review` command
  - Acceptance:
    - Replace synchronous `execFileSync("node", [cliPath, ...])` with direct `async` imports from `src/review-store.js` and `src/git-context.js` (all Pi tool handlers, lifecycle hooks, and `/git-review` are already `async`), removing duplicate `safeRealpath` and `hasDirtyFiles` while preserving `replyToReviewThreads` `{ updatedIds }` parity.
    - Because the repo has no `node_modules/` (Pi SDK & `typebox` are `peerDependencies` resolved by Pi at runtime), keep core guard/handler logic free of runtime `@earendil-works/*` / `typebox` imports (or mock peer deps via Node's `mock.module` / loader hooks) so `node --test` can run extension behavior tests without installing dependencies.
    - Add mocked-`ExtensionAPI` behavior tests verifying registration of both tools and `/git-review`, non-Git error behavior, direct store delegation with expected `cwd`/agent identity, and that `agent_before_settle` adds at most one continuation/reminder.
    - Verify Pi's loader (`jiti`) resolves both the split sibling `.ts` modules and the relative `../../src/*.js` imports cleanly at runtime.

---

### Phase 2 — Split `mods/review/model.js` & `test/model.test.js`

Keep `mods/review/model.js` as a thin barrel re-exporting all public symbols so existing imports remain backwards-compatible. Leaf modules in `mods/review/model/` must import only sibling leaf modules—never the `model.js` barrel—to avoid circular or partially initialized exports during Herdr module loading; verify every export against the Phase 0 API-surface test.

- [x] **Verify Herdr nested ES module resolution & hot-reload**
  - Status: Complete — `model.js` imports `./model/constants.js`; both repository and installed-junction `herdr-app check` passes. Live hot-reload remains a manual Phase 3 smoke check.
  - Scope: Before splitting into subdirectories, run a 1-file smoke test importing from `./model/constants.js` and confirm both `herdr-app check mods/review` and live hot-reload in `herdr-app` resolve and watch nested `./subdir/*.js` files.
  - Notes: If Herdr's watcher only watches top-level mod files, fall back to a flat naming convention (e.g., `model-git.js`, `ui-threads.js`).

- [x] **Split `mods/review/model.js` into focused ES modules**
  - Status: Complete — split into 10 leaf modules under `mods/review/model/` with a 114-line barrel in `mods/review/model.js`; `test/model-api.test.js` verifies all 73 baseline exports and zero leaf-to-barrel imports.
  - Targets:
    - `mods/review/model/constants.js` (~60 lines) — constants, `GIT_READ_ARGS`, palette fallback, `withAlpha`, `resolvePalette`
    - `mods/review/model/workspace.js` (~180 lines) — path normalization, `resolveWorkspaceLocation`, `locationKey`, `planPaneToggle`
    - `mods/review/model/git.js` (~250 lines) — status/numstat/diff parsers, staging/discard command builders, hunk helpers
    - `mods/review/model/document.js` (~240 lines) — `ReviewDocument` normalizers, `emptyReviewDocument`, `parseReviewDocument`, `serializeReviewDocument`
    - `mods/review/model/mutations.js` (~240 lines) — document mutations (`upsertTopics`, `removeTopic`, `addComment`, `setThreadStatus`, `deleteThread`, `promoteDraftThreads`, `pruneCleanState`)
    - `mods/review/model/reviewed.js` (~110 lines) — stat signatures, diff content hash, `isFileReviewed`, `setFileReviewedInDocument`, `countReviewedFiles`
    - `mods/review/model/grouping.js` (~210 lines) — `countActiveReviewThreads`, `buildTopicGroups`, `filterFilesForReview`
    - `mods/review/model/derive.js` (~220 lines) — dispatch prompt, overview/commit derivation, compact nav, commit commands, footer counts, relative time
    - `mods/review/model/detail.js` (~240 lines) — detail mode resolution, detail file list, hunk annotation/stepping, editor launch argv
    - `mods/review/model/keys.js` (~160 lines) — `DEFAULT_REVIEW_KEYS`, `parseReviewSettings`, `parseKeyCombo`, `matchesKeyBinding`, `formatKeyLabel`
    - `mods/review/model.js` (~80 lines) — barrel re-export

- [x] **Tighten `ReviewDocument` mutation & query interfaces**
  - Status: Complete — added object-level mutators (`upsertTopics`, `removeTopic`, `addComment`, `setThreadStatus`, `deleteThread`, `promoteDraftThreads`, `pruneCleanState`, `setFileReviewed`) alongside JSON wrappers, eliminated the double parse/serialize in `src/review-store.js`, and added `ReviewQueryContext` support across `buildTopicGroups`, `filterFilesForReview`, and `buildDetailFileList`.
  - Scope: Add object-level mutators alongside JSON-string wrappers (avoiding double parse/serialize in chained calls) and support a shared `ReviewQueryContext` options shape across `buildTopicGroups`, `filterFilesForReview`, and `buildDetailFileList`.

- [x] **Split `test/model.test.js` to mirror `mods/review/model/`**
  - Status: Complete — split into 7 focused test files under `test/model/` (each ≤180 lines) and removed `test/model.test.js`.
  - Targets: `test/model/workspace.test.js`, `test/model/git.test.js`, `test/model/document.test.js`, `test/model/grouping.test.js`, `test/model/reviewed.test.js`, `test/model/detail.test.js` (each <200 lines).

---

### Phase 3 — Modularize `mods/review/main.js`

Extract incrementally in order of independence, verifying `herdr-app check mods/review` **and** the relevant live-app smoke scenarios after each step; 3.6 remains the final full-regression and docs pass. Note that ~250-line targets below are soft guidelines—avoid artificially splitting cohesive GPUI render trees (`ui/detail-diff.js`, `ui/compact-list.js`, `services/actions.js` may naturally land around 300–400 lines).

**Architecture boundary:**
- **Controllers (`mods/review/roles/*`)** own mutable view state and lifecycle (`init`, `render`, `close`). `GitReviewView` in `mods/review/main.js` delegates `init`, `render`, and `async close()` to `this.controller` (while keeping the ~20-line `runner` toggle role inline in `main.js`).
- **UI renderers (`mods/review/ui/*`)** are stateless functions taking `(pane, ui, cx)` (where `ui = { p, mono, nowMs, stop }`) and returning GPUI elements. Because `mods/review/jsconfig.json` enables `checkJs: true` and `strict: true` (including `noImplicitAny`), add lightweight JSDoc `@typedef` / `@param` annotations for shared context objects (`PaneController`, `UiThemeContext`) as functions are extracted off `GitReviewView`.
- **Services (`mods/review/services/*`)** own Git/Herdr I/O and mutations, staying free of GPUI element builders so they only depend on `herdr` and `model.js`.

- [x] **3.1 — Extract `review-io.js` and overlay role controllers**
  - Status: Complete — extracted `services/review-io.js` (`gitRead`, `mutateReviewFile`, `readReviewSettingsFile`, `createFolderWatchManager`, `spaceAgents`), `roles/nvim-bar.js`, `roles/add-topic-dialog.js`, and `roles/commit-dialog.js`; `test/keys.test.js` enforces `gitRead` usage across `mods/review/`.
  - Targets:
    - `mods/review/services/review-io.js` (~160 lines) — `gitRead` (always prefixing `GIT_READ_ARGS`), `mutateReviewFile` (preserving both local `writeTextFile` CAS and remote `on` writes via `sh`/`powershell.exe`), `loadReviewSettings`, `watchFolder` management
    - `mods/review/roles/nvim-bar.js` (~120 lines) — floating Neovim top bar (`init`, `render`, `close` focus restoration)
    - `mods/review/roles/add-topic-dialog.js` (~300–350 lines) — Create Change Topic modal (currently ~387 lines before primitive extraction)
    - `mods/review/roles/commit-dialog.js` (~320–380 lines) — Commit Changes modal (currently ~438 lines before primitive extraction)
  - Notes:
    - Extract `services/review-io.js` first (including `gitRead`) so `add-topic-dialog.js` and `commit-dialog.js` can import `mutateReviewFile` and `gitRead` directly without temporary plumbing or raw `exec("git", ...)` read calls.
    - Start with `nvim-bar.js` to validate `init`/`render`/`close` delegation and focus restoration (`pane.focus` + `SHARED_BUMP_KEY`), then use `add-topic-dialog.js` as the real validation gate for controller-owned GPUI handles (`InputState`, `TextareaState`, `cx.spawn`, `cx.notify()`), since `nvim-bar.js` owns only plain scalar fields.
    - Delegate `GitReviewView.close()` to `this.controller?.close?.()` so `nvim-bar` focus restoration and `pane` watch cleanup (`stopWatches()`) stay intact.

- [x] **3.2 — Extract shared UI primitives & thread/overview components**
  - Status: Complete — extracted `ui/primitives.js`, `ui/threads.js`, and `ui/overview.js` and deduplicated dialog/bar helpers.
  - Targets:
    - `mods/review/ui/primitives.js` (~180 lines) — `icon`, `monoFontFamily`, `stopPropagation`, status/thread badges, reviewed checkbox, `+N -M` stat pill, icon button, modal shell
    - `mods/review/ui/threads.js` (~220 lines) — `renderInlineComposer`, `renderThreadCard`
    - `mods/review/ui/overview.js` (~120 lines) — `renderOverviewCard`, `renderReviewDispatchBar`

- [x] **3.3 — Extract keyboard dispatch out of `renderPane`**
  - Status: Complete — extracted `input/keymap-handler.js` (`handlePaneKeyDown`, `handleDetailKey`, `handleCompactKey`).
  - Target: `mods/review/input/keymap-handler.js` (~220 lines)
  - Scope: Pull the inline `on_key_down` block out of `renderPane` into `handleDetailKey` and `handleCompactKey`.

- [x] **3.4 — Split Detail Mode & Compact Mode view renderers**
  - Status: Complete — extracted `ui/compact-diff.js`, `ui/compact-list.js`, `ui/detail-outline.js`, `ui/detail-diff.js`, and `ui/pane-chrome.js`.
  - Targets:
    - `mods/review/ui/detail-outline.js` (~250–320 lines) — left file/topic outline from `renderDetailWorkspace`
    - `mods/review/ui/detail-diff.js` (~350–450 lines) — right-hand header, pinned topic context strip, and virtualized diff rows (split into `detail-diff-rows.js` only if it improves clarity)
    - `mods/review/ui/compact-diff.js` (~180 lines) — `renderInteractiveDiffBlock` (reusing shared diff-row helpers with detail diff where possible)
    - `mods/review/ui/compact-list.js` (~350–450 lines) — `renderFileItemRow`, `renderTopicGroupCard`, `renderByFileRow` (currently ~599 lines combined; split into `compact-topic-card.js` + `compact-file-row.js` if still over ~400 lines after primitive extraction)
    - `mods/review/ui/pane-chrome.js` (~220 lines) — top toolbar, search/filter bar, discard banner, footer

- [x] **3.5 — Extract remaining I/O services, `PaneController`, & pane state reconciliation**
  - Status: Complete — extracted `services/git-loader.js`, `services/actions.js`, and `roles/pane.js` (with pre-render `reconcilePaneState`); `mods/review/main.js` is now a 73-line thin entrypoint.
  - Targets:
    - `mods/review/services/git-loader.js` (~240 lines) — `refresh`, `loadFullDiff`, diff cache helpers (reusing `gitRead` from `services/review-io.js`, including the two `rev-parse` calls currently at `main.js:1412-1413`)
    - `mods/review/services/actions.js` (~250–350 lines) — staging, discard, topic/thread mutations, `openInFloatingNvim`, `submitReviewToAgent` / `copyReviewPrompt`
    - `mods/review/roles/pane.js` (~240 lines) — `PaneController` owning pane state, pre-render `reconcilePaneState(loc, cx)` (invoked at the top of `render(cx)` to react to `shared`, `panes`, and `focused`), and `close()`
    - `mods/review/main.js` (~100 lines) — thin `GitReviewView` entrypoint (inline ~20-line `runner` role + delegation of `init`, `render`, and `close` to role controllers)

- [ ] **3.6 — Final live-app regression & docs sync**
  - Status: In Progress — `AGENTS.md` updated and `README.md`/`RECIPE.md` checked; `npm run validate` and installed-junction `herdr-app check` pass. Interactive live-app smoke scenarios in Herdr remain to be exercised manually.
  - Scope:
    - Full end-to-end verification in Herdr: toggle pane (`alt-shift-g`), open/submit Add Topic & Commit dialogs, open & close floating Neovim bar (confirm focus returns), zoom into Detail mode, test keyboard navigation, stage/unstage, and inline comment composer/dispatch.
    - Update `AGENTS.md` (Repository layout section) and check `README.md` / `RECIPE.md` for any stale internal file paths.
