# AGENTS.md

## Project

This repository packages **Herdr Review** (`herdr-review` / `mods/review`): a movable native GPUI workspace pane and companion Pi package for pre-commit code review—featuring a collapsible top **Summary**, grouping changes into logical multi-file **Change Topics**, hosting inline back-and-forth **Review Threads** dispatched to live agents via `hc send`, and committing through an on-demand **Commit Changes** dialog.

Installed into Herdr & Pi via:
- Directory junction: `~/.config/herdr-app/mods/review -> <repository>/mods/review`
- Global toggle shortcut in `~/.config/herdr-app/keys.json`: `"alt-shift-g": "mod.open:review"`
- Pi package registration in `~/.pi/agent/settings.json`: `pi install <repository>`

## Repository layout

- `mods/review/main.js` — Thin GPUI `GitReviewView` entrypoint (inline `runner` toggle role + delegation to role controllers).
- `mods/review/roles/` — Role controllers: `pane.js` (workspace review pane + pre-render `reconcilePaneState`), `add-topic-dialog.js`, `commit-dialog.js`, and `nvim-bar.js`.
- `mods/review/services/` — Herdr/Git I/O services free of GPUI builders: `review-io.js` (`gitRead`, `mutateReviewFile`, watch manager), `git-loader.js`, and `actions.js`.
- `mods/review/ui/` — Stateless GPUI renderers: `primitives.js`, `threads.js`, `overview.js`, `compact-diff.js`, `compact-list.js`, `detail-outline.js`, `detail-diff.js`, and `pane-chrome.js`.
- `mods/review/input/keymap-handler.js` — Detail Mode and Compact Mode keyboard dispatch.
- `mods/review/model.js` & `mods/review/model/*.js` — Compatibility barrel + 10 pure ES modules (`constants`, `workspace`, `git`, `document`, `mutations`, `reviewed`, `grouping`, `derive`, `detail`, `keys`) free of GPUI, Herdr, and Node imports.
- `mods/review/mod.json` — Mod registration (`place: "none"`, `focusable: true`, popup toggle runner).
- `mods/review/*.svg` — Self-contained vector icons tinted by GPUI.
- `extensions/herdr-review/` — Pi extension (`index.ts`, `schemas.ts`, `tools.ts`, `guards.ts`) registering `record_change_topics`, `review_threads`, `/git-review`, and lifecycle guards.
- `src/git-context.js` & `src/review-store.js` — Shared read-only Git runner, agent-identity detection, and serialized atomic store for `<git-dir>/herdr-review.json`.
- `bin/herdr-review.mjs` — CLI for recording topics, replying to review threads, listing, and pruning state.
- `test/` — Node `node:test` suite (`test/model/*.test.js`, `test/model-api.test.js`, `test/review-cli.test.js`, `test/keys.test.js`, `test/extension-guards.test.ts`).
- `RECIPE.md` — Standalone Herdr build recipe.

## Commands

```sh
npm test          # Run unit, CLI/worktree integration, and package-contract tests
npm run check     # Run herdr-app check mods/review
npm run validate  # Run npm test && npm run check
```

## Guardrails

- Read `~/.config/herdr-app/AGENTS.md` before editing Herdr integration code.
- Preserve the **Review Trust Invariant** in `buildTopicGroups`: every dirty file in `git status` not claimed by an active `ChangeTopic` must appear in the synthetic `Unattributed / Manual Changes` group so zero modified lines can ever hide.
- Always prepend `GIT_READ_ARGS` (`--no-optional-locks -c core.fsmonitor=false -c diff.autoRefreshIndex=false`) on read-only `git` calls so `watchFolder` never loops on `.git/index`.
- Preserve sibling terminal `cwd` resolution in `resolveWorkspaceLocation` when the `review` mod pane itself holds focus.
- Run `npm run validate` and `herdr-app check ~/.config/herdr-app/mods/review` after every change.
