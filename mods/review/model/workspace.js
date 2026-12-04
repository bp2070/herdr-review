// Path normalization, workspace location resolution, and pane toggle planning.
import { MOD_NAME } from "./constants.js";

export function normalizeSlashes(value) {
  return String(value ?? "").replace(/\\/g, "/");
}

export function normalizeRepoPath(filePath, repoRoot = "") {
  let clean = normalizeSlashes(filePath).trim();
  if (!clean) return "";
  if (repoRoot) {
    const rootClean = normalizeSlashes(repoRoot).replace(/\/+$/, "");
    if (rootClean) {
      const lowerClean = clean.toLowerCase();
      const lowerRoot = rootClean.toLowerCase();
      if (lowerClean === lowerRoot) return "";
      if (lowerClean.startsWith(`${lowerRoot}/`)) {
        clean = clean.slice(rootClean.length + 1);
      }
    }
  }
  clean = clean.replace(/^(\.\/)+/, "").replace(/^\/+/, "").replace(/\/+$/, "");
  return clean;
}

export function splitFilePath(repoPath) {
  const clean = normalizeRepoPath(repoPath);
  const idx = clean.lastIndexOf("/");
  if (idx < 0) return { dir: "", name: clean };
  return {
    dir: clean.slice(0, idx + 1),
    name: clean.slice(idx + 1),
  };
}

export function joinPosixPath(base, rel) {
  const left = normalizeSlashes(base).replace(/\/+$/, "");
  const right = normalizeSlashes(rel).replace(/^\/+/, "");
  if (!left) return right;
  if (!right) return left;
  return `${left}/${right}`;
}

export function resolveWorkspaceLocation({
  spaces = [],
  panes = [],
  focused = null,
  props = null,
  lastCwdBySpace = null,
} = {}) {
  if (props?.cwd) {
    return {
      spaceId: focused?.space ?? null,
      tabId: focused?.tab ?? null,
      cwd: props.cwd,
      on: props.on ?? null,
      branch: null,
    };
  }

  const activeSpace =
    spaces.find((s) => s.active) ??
    (focused?.space ? spaces.find((s) => s.id === focused.space) : null) ??
    null;

  const tabs = activeSpace?.tabs ?? [];
  const activeTab =
    tabs.find((t) => t.active) ??
    (focused?.tab ? tabs.find((t) => t.id === focused.tab) : null) ??
    tabs[0] ??
    null;

  const focusedPane = focused?.pane ? panes.find((p) => p.pane === focused.pane) : null;
  const tabTerminalPane = activeTab
    ? panes.find((p) => p.tab === activeTab.id && p.terminal && p.cwd)
    : null;
  const spaceTabIds = new Set(tabs.map((t) => t.id));
  const spaceTerminalPane = panes.find((p) => spaceTabIds.has(p.tab) && p.terminal && p.cwd) ?? null;

  const directTerminalCwd = (focusedPane?.terminal ? focusedPane.cwd : null) || focused?.cwd || null;
  if (directTerminalCwd && activeSpace?.id && lastCwdBySpace instanceof Map) {
    lastCwdBySpace.set(activeSpace.id, directTerminalCwd);
  }
  const rememberedCwd =
    activeSpace?.id && lastCwdBySpace instanceof Map ? lastCwdBySpace.get(activeSpace.id) ?? null : null;

  const cwd =
    directTerminalCwd ||
    tabTerminalPane?.cwd ||
    rememberedCwd ||
    spaceTerminalPane?.cwd ||
    activeSpace?.folder ||
    null;

  const on =
    focused?.pane === null && focused?.terminal?.includes("/")
      ? focused.terminal.split("/")[0]
      : activeSpace?.machine ?? null;

  const branch =
    (focusedPane?.terminal ? focusedPane.branch : null) ||
    tabTerminalPane?.branch ||
    spaceTerminalPane?.branch ||
    activeSpace?.branch ||
    null;

  return {
    spaceId: activeSpace?.id ?? null,
    spaceName: activeSpace?.name ?? "",
    tabId: activeTab?.id ?? null,
    cwd,
    on,
    branch,
  };
}

export function locationKey(loc) {
  return JSON.stringify({ cwd: loc?.cwd ?? null, on: loc?.on ?? null });
}

export function planPaneToggle({
  spaces = [],
  panes = [],
  focused = null,
  modName = MOD_NAME,
  direction = "right",
} = {}) {
  const space =
    spaces.find((s) => s.active) ??
    (focused?.space ? spaces.find((s) => s.id === focused.space) : null) ??
    null;
  const tabs = space?.tabs ?? [];
  const activeTab =
    tabs.find((t) => t.active) ??
    (focused?.tab ? tabs.find((t) => t.id === focused.tab) : null) ??
    tabs[0] ??
    null;

  if (!space || !activeTab) {
    return { command: "tab.new", args: { name: "Review", mod: modName } };
  }

  const tabPanes = panes.filter((p) => p.tab === activeTab.id);
  const existing = tabPanes.find((p) => p.mod === modName);
  if (existing) {
    if (tabPanes.length <= 1) {
      return { command: "tab.close", args: { id: activeTab.id, confirmed: true } };
    }
    return { command: "pane.close", args: { pane: existing.pane } };
  }

  const targetPane =
    focused?.pane && tabPanes.some((p) => p.pane === focused.pane)
      ? focused.pane
      : tabPanes[0]?.pane ?? null;

  if (targetPane) {
    return {
      command: "pane.split",
      args: { direction, pane: targetPane, mod: modName },
    };
  }

  return {
    command: "tab.new",
    args: { name: "Review", space: space.id, mod: modName },
  };
}
