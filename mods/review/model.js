// Pure data, Git status/diff parsing, ChangeTopic & ReviewThread store, overview/commit derivation,
// review dispatch formatting, and Catppuccin Mocha palette helpers.
// Keep free of Herdr, GPUI, and Node-specific imports.

export const MOD_NAME = "review";
export const REVIEW_FILENAME = "herdr-review.json";
export const SHARED_BUMP_KEY = "review.bump";
export const UNATTRIBUTED_TOPIC_ID = "__unattributed__";

// Prevent read-only git calls from touching .git/index or fsmonitor cookies (avoids watch loops).
export const GIT_READ_ARGS = [
  "--no-optional-locks",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "diff.autoRefreshIndex=false",
];

export const CATPPUCCIN_MOCHA_FALLBACK = {
  background: "#1e1e2e",
  surface: "#181825",
  chrome: "#181825",
  canvas: "#11111b",
  popover: "#181825",
  raised: "#313244",
  hover: "#313244",
  selected: "#3b3c4f",
  border: "#313244",
  input: "#585b70",
  foreground: "#cdd6f4",
  muted: "#bac2de",
  dim: "#7f849c",
  accent: "#cba6f7",
  accent_foreground: "#11111b",
  solid: "#cdd6f4",
  solid_foreground: "#11111b",
  ansi1: "#f38ba8", // red
  ansi2: "#a6e3a1", // green
  ansi3: "#f9e2af", // yellow
  ansi4: "#89b4fa", // blue
  ansi5: "#f5c2e7", // pink
  ansi6: "#94e2d5", // teal
};

export function withAlpha(color, alphaHex) {
  const raw = typeof color === "string" ? color.trim() : "";
  const alpha = String(alphaHex || "ff").replace(/^#/, "").slice(0, 2).padStart(2, "0");
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    const r = raw[1], g = raw[2], b = raw[3];
    return `#${r}${r}${g}${g}${b}${b}${alpha}`.toLowerCase();
  }
  if (/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(raw)) {
    return `${raw.slice(0, 7)}${alpha}`.toLowerCase();
  }
  return `#cba6f7${alpha}`;
}

export function resolvePalette(themeColors = {}) {
  const t = { ...CATPPUCCIN_MOCHA_FALLBACK, ...(themeColors || {}) };
  return {
    base: t.background,
    mantle: t.surface || t.chrome,
    crust: t.canvas,
    popover: t.popover || t.surface,
    surface0: t.raised,
    hover: t.hover || t.raised,
    selected: t.selected || t.raised,
    border: t.border,
    input: t.input || t.border,
    text: t.foreground,
    subtext: t.muted,
    dim: t.dim,
    mauve: t.accent,
    mauveFg: t.accent_foreground,
    solid: t.solid,
    solidFg: t.solid_foreground,
    red: t.ansi1,
    green: t.ansi2,
    yellow: t.ansi3,
    blue: t.ansi4,
    teal: t.ansi6,
  };
}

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

// ============================================================================
// GIT STATUS, NUMSTAT, STAGING, & DIFF PARSING
// ============================================================================

export function parsePorcelainStatusZ(stdout, limit = 1000) {
  const rawTokens = String(stdout ?? "").split("\0");
  const entries = [];
  let total = 0;

  for (let i = 0; i < rawTokens.length; i++) {
    const token = rawTokens[i];
    if (!token || token.length < 4) continue;
    const xy = token.slice(0, 2);
    if (xy === "!!") continue;

    const x = xy[0];
    const y = xy[1];
    const path = normalizeRepoPath(token.slice(3));
    let origPath = null;
    if (x === "R" || x === "C" || y === "R" || y === "C") {
      if (i + 1 < rawTokens.length && rawTokens[i + 1]) {
        origPath = normalizeRepoPath(rawTokens[i + 1]);
        i += 1;
      }
    }
    if (!path) continue;
    total += 1;
    if (entries.length >= limit) continue;

    const fresh = xy === "??";
    const conflict = xy.includes("U") || xy === "AA" || xy === "DD";
    const hasStaged = !fresh && x !== " ";
    const hasUnstaged = fresh || y !== " ";
    const staged = hasStaged && !hasUnstaged;
    const partiallyStaged = hasStaged && hasUnstaged;

    let status = "M";
    if (conflict) status = "U";
    else if (x === "R" || y === "R") status = "R";
    else if (xy === "D " || xy === " D" || (y === "D" && !hasStaged)) status = "D";
    else if (fresh || x === "A" || y === "A") status = "A";
    else if (x === "D") status = "D";

    const { dir, name } = splitFilePath(path);
    entries.push({
      path,
      origPath,
      dir,
      name,
      xy,
      status,
      fresh,
      conflict,
      hasStaged,
      hasUnstaged,
      staged,
      partiallyStaged,
    });
  }

  return { entries, limited: total > limit, total };
}

export function parseNumstatZ(stdout) {
  const stats = {};
  const tokens = String(stdout ?? "").split("\0");
  for (const entry of tokens) {
    if (!entry) continue;
    const parts = entry.split("\t");
    if (parts.length < 3) continue;
    const [a, d, ...rest] = parts;
    const path = normalizeRepoPath(rest.join("\t"));
    if (!path) continue;
    const prev = stats[path] ?? { add: 0, del: 0, binary: false };
    const binary = a === "-" || d === "-";
    stats[path] = {
      add: prev.add + (binary ? 0 : Number(a) || 0),
      del: prev.del + (binary ? 0 : Number(d) || 0),
      binary: prev.binary || binary,
    };
  }
  return stats;
}

export function mergeStatusAndStats(entries, stagedStats = {}, unstagedStats = {}, untrackedLineCounts = {}) {
  return entries.map((entry) => {
    const st =
      stagedStats[entry.path] ??
      (entry.origPath ? stagedStats[entry.origPath] : null) ??
      { add: 0, del: 0, binary: false };
    const un = unstagedStats[entry.path] ?? { add: 0, del: 0, binary: false };
    const untrackedLines = entry.fresh ? untrackedLineCounts[entry.path] ?? 0 : 0;
    const stagedAdd = st.add;
    const stagedDel = st.del;
    const unstagedAdd = entry.fresh ? untrackedLines : un.add;
    const unstagedDel = un.del;
    return {
      ...entry,
      stagedAdd,
      stagedDel,
      unstagedAdd,
      unstagedDel,
      additions: stagedAdd + unstagedAdd,
      deletions: stagedDel + unstagedDel,
      binary: Boolean(st.binary || un.binary),
    };
  });
}

export function stageCommandArgs(file, hasHead) {
  if (!file?.path) return null;
  if (file.staged) {
    return hasHead ? ["reset", "HEAD", "--", file.path] : ["rm", "--cached", "-r", "--", file.path];
  }
  const paths = file.origPath && file.origPath !== file.path ? [file.origPath, file.path] : [file.path];
  return ["add", "-A", "--", ...paths];
}

export function stagePathsCommandArgs(gitFiles, shouldStage, hasHead) {
  if (!Array.isArray(gitFiles) || gitFiles.length === 0) return null;
  const paths = [];
  for (const f of gitFiles) {
    if (f.origPath && f.origPath !== f.path) paths.push(f.origPath);
    if (f.path) paths.push(f.path);
  }
  const unique = [...new Set(paths)];
  if (!unique.length) return null;
  if (!shouldStage) {
    return hasHead ? ["reset", "HEAD", "--", ...unique] : ["rm", "--cached", "-r", "--", ...unique];
  }
  return ["add", "-A", "--", ...unique];
}

export function stageAllCommandArgs(files, hasHead) {
  if (!Array.isArray(files) || files.length === 0) return null;
  const allStaged = files.every((f) => f.staged);
  if (allStaged) {
    return hasHead ? ["reset", "HEAD"] : ["rm", "--cached", "-r", "."];
  }
  return ["add", "-A"];
}

export function buildDiscardCommands(files, hasHead = true) {
  if (!Array.isArray(files) || files.length === 0) return [];
  const untrackedPaths = [];
  const addedStagedPaths = [];
  const checkoutHeadPaths = [];
  const removeRenamedPaths = [];

  for (const f of files) {
    if (!f?.path) continue;
    if (f.fresh) {
      untrackedPaths.push(f.path);
    } else if (f.status === "A" || !hasHead) {
      addedStagedPaths.push(f.path);
    } else if (f.status === "R" && f.origPath && f.origPath !== f.path) {
      removeRenamedPaths.push(f.path);
      checkoutHeadPaths.push(f.origPath);
    } else {
      checkoutHeadPaths.push(f.path);
    }
  }

  const cmds = [];
  if (removeRenamedPaths.length > 0) {
    cmds.push(["rm", "-f", "--", ...new Set(removeRenamedPaths)]);
  }
  if (checkoutHeadPaths.length > 0 && hasHead) {
    cmds.push(["checkout", "HEAD", "--", ...new Set(checkoutHeadPaths)]);
  }
  if (addedStagedPaths.length > 0) {
    cmds.push(["rm", "-f", "--", ...new Set(addedStagedPaths)]);
  }
  if (untrackedPaths.length > 0) {
    cmds.push(["clean", "-fd", "--", ...new Set(untrackedPaths)]);
  }
  return cmds;
}

export function countLines(text) {
  if (!text) return 0;
  const normalized = String(text).replace(/\r\n/g, "\n");
  return normalized.split("\n").length - Number(normalized.endsWith("\n"));
}

export function untab(text) {
  return String(text ?? "").replace(/[^\t]*\t/g, (segment) => {
    const prefix = segment.slice(0, -1);
    return prefix.padEnd(prefix.length - (prefix.length % 4) + 4, " ");
  });
}

export function parseDiffLines(lines) {
  let oldLine = null;
  let newLine = null;
  return (lines ?? []).map((rawLine) => {
    const line = String(rawLine ?? "").replace(/\r$/, "");
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      return { kind: "@", lineNumber: null, text: untab(line) };
    }
    if (line.startsWith("── ")) {
      oldLine = null;
      newLine = null;
      return { kind: "section", lineNumber: null, text: line };
    }
    const kind = line[0];
    if (kind === "+") {
      const num = newLine !== null ? newLine++ : null;
      return { kind: "+", lineNumber: num, text: untab(line) };
    }
    if (kind === "-") {
      const num = oldLine !== null ? oldLine++ : null;
      return { kind: "-", lineNumber: num, text: untab(line) };
    }
    if (kind === " ") {
      if (oldLine !== null) oldLine += 1;
      const num = newLine !== null ? newLine++ : null;
      return { kind: " ", lineNumber: num, text: untab(line) };
    }
    return { kind: "meta", lineNumber: null, text: untab(line) };
  });
}

export function sliceUnifiedHunks(diffStdout) {
  const all = String(diffStdout ?? "").replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  const firstHunk = all.findIndex((line) => line.startsWith("@@"));
  if (firstHunk < 0) return [];
  return all.slice(firstHunk);
}

export function buildUntrackedDiffLines(text, maxLines = 400) {
  if (text === null || text === undefined) {
    return ["Cannot preview this file (binary, too large, or unreadable)"];
  }
  if (String(text).includes("\0")) {
    return ["Binary file · no text diff"];
  }
  const normalized = String(text).replace(/\r\n/g, "\n").replace(/\n$/, "");
  const rawLines = normalized ? normalized.split("\n") : [];
  const total = countLines(text);
  const shown = rawLines.slice(0, maxLines).map((l) => `+${l.length > 2000 ? `${l.slice(0, 2000)}…` : l}`);
  const out = [`@@ -0,0 +1,${total} @@`, ...shown];
  if (rawLines.length > maxLines) {
    out.push(`… (${rawLines.length - maxLines} more lines omitted)`);
  }
  return out;
}

export function buildFullFileDiffLines({
  fresh = false,
  hasHead = true,
  status = "M",
  binary = false,
  stagedOut = "",
  unstagedOut = "",
  untrackedText = null,
  maxLines = 500,
} = {}) {
  if (fresh || (!hasHead && status === "A" && !stagedOut && untrackedText !== null)) {
    return buildUntrackedDiffLines(untrackedText, maxLines);
  }
  const stagedHunks = sliceUnifiedHunks(stagedOut);
  const unstagedHunks = sliceUnifiedHunks(unstagedOut);

  let combined = [];
  if (stagedHunks.length && unstagedHunks.length) {
    combined = [
      "── Staged changes ──",
      ...stagedHunks,
      "── Unstaged changes ──",
      ...unstagedHunks,
    ];
  } else if (stagedHunks.length) {
    combined = stagedHunks;
  } else if (unstagedHunks.length) {
    combined = unstagedHunks;
  } else {
    return [binary ? "Binary file changed" : "No text diff available"];
  }

  const trimmed = combined.slice(0, maxLines).map((l) => (l.length > 2000 ? `${l.slice(0, 2000)}…` : l));
  if (combined.length > maxLines) {
    trimmed.push(`… (${combined.length - maxLines} more diff lines omitted)`);
  }
  return trimmed;
}

export function extractDiffHunkInfo(item) {
  const rawHunk = typeof item?.diffHunk === "string" ? item.diffHunk.replace(/\r\n/g, "\n").trim() : "";
  const explicitRange = typeof item?.lineRange === "string" ? item.lineRange.trim() : "";

  if (!rawHunk) {
    return { lineRange: explicitRange, hasDiff: false, lines: [] };
  }

  if (!rawHunk.includes("\n") && /^L?\d+(?:\s*[-–:]\s*L?\d+)?$/i.test(rawHunk)) {
    const formatted = /^L/i.test(rawHunk) ? rawHunk : `L${rawHunk}`;
    return { lineRange: explicitRange || formatted, hasDiff: false, lines: [] };
  }

  let derivedRange = explicitRange;
  if (!derivedRange) {
    const match = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/m.exec(rawHunk);
    if (match) {
      const start = Number(match[1]);
      const count = match[2] !== undefined ? Number(match[2]) : 1;
      const end = count > 1 ? start + count - 1 : start;
      derivedRange = end > start ? `L${start}-L${end}` : `L${start}`;
    }
  }

  const lines = rawHunk.split("\n");
  return {
    lineRange: derivedRange,
    hasDiff: lines.length > 0,
    lines,
  };
}

// ============================================================================
// REVIEW DOCUMENT: OVERVIEW, CHANGE TOPICS, REVIEW THREADS, SUGGESTED COMMIT
// ============================================================================

export function normalizeTopicFile(raw) {
  if (typeof raw === "string") {
    const fp = normalizeRepoPath(raw);
    return fp ? { filePath: fp } : null;
  }
  if (!raw || typeof raw !== "object") return null;
  const filePath = normalizeRepoPath(raw.filePath ?? "");
  if (!filePath) return null;
  const summary = String(raw.summary ?? "").replace(/\s+/g, " ").trim();
  const lineRange = String(raw.lineRange ?? "").trim();
  const diffHunk = typeof raw.diffHunk === "string" ? raw.diffHunk.replace(/\r\n/g, "\n").trimEnd() : "";

  const entry = { filePath };
  if (summary) entry.summary = summary;
  if (lineRange) entry.lineRange = lineRange;
  if (diffHunk) entry.diffHunk = diffHunk;
  return entry;
}

export function normalizeTopic(raw, fallbackId = "tpc-1", indexOrder = 0) {
  if (!raw || typeof raw !== "object") return null;
  const title = String(raw.title ?? "").replace(/\s+/g, " ").trim();
  const rawFiles = Array.isArray(raw.files) ? raw.files : [];

  const seenPaths = new Set();
  const files = [];
  for (const item of rawFiles) {
    const normalized = normalizeTopicFile(item);
    if (!normalized || seenPaths.has(normalized.filePath)) continue;
    seenPaths.add(normalized.filePath);
    files.push(normalized);
  }

  if (!title || files.length === 0) return null;

  const id = String(raw.id ?? "").trim() || fallbackId;
  const rationale = String(raw.rationale ?? "").trim();
  const agentName = String(raw.agentName ?? "").trim();
  const parsedTime = raw.timestamp ? Date.parse(String(raw.timestamp)) : NaN;
  const timestamp = Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : new Date(0).toISOString();
  const order = Number.isFinite(Number(raw.order)) ? Number(raw.order) : indexOrder;

  const topic = {
    id,
    title,
    timestamp,
    order,
    files,
  };
  if (rationale) topic.rationale = rationale;
  if (agentName) topic.agentName = agentName;
  return topic;
}

export function normalizeReviewMessage(raw, fallbackId = "m-1") {
  if (!raw || typeof raw !== "object") return null;
  const body = String(raw.body ?? "").trim();
  if (!body) return null;
  const role = raw.role === "agent" ? "agent" : "user";
  const author = String(raw.author ?? (role === "agent" ? "pi" : "you")).trim() || (role === "agent" ? "pi" : "you");
  const parsedTime = raw.timestamp ? Date.parse(String(raw.timestamp)) : NaN;
  const timestamp = Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : new Date(0).toISOString();
  return {
    id: String(raw.id ?? "").trim() || fallbackId,
    author,
    role,
    body,
    timestamp,
  };
}

const VALID_THREAD_STATUSES = new Set(["draft", "open", "addressed", "resolved"]);

export function normalizeThread(raw, fallbackId = "t-1") {
  if (!raw || typeof raw !== "object") return null;
  const messages = (Array.isArray(raw.messages) ? raw.messages : [])
    .map((m, idx) => normalizeReviewMessage(m, `${fallbackId}-m${idx + 1}`))
    .filter(Boolean);
  if (messages.length === 0) return null;

  const id = String(raw.id ?? "").trim() || fallbackId;
  const status = VALID_THREAD_STATUSES.has(raw.status) ? raw.status : "draft";
  const filePath = raw.filePath ? normalizeRepoPath(raw.filePath) : "";
  const topicId = String(raw.topicId ?? "").trim();
  const lineNumber = Number.isFinite(Number(raw.lineNumber)) && Number(raw.lineNumber) > 0 ? Number(raw.lineNumber) : null;
  const lineRange = String(raw.lineRange ?? (lineNumber ? `L${lineNumber}` : "")).trim();
  const codeExcerpt = typeof raw.codeExcerpt === "string" ? raw.codeExcerpt.replace(/\r\n/g, "\n").trimEnd() : "";

  const createdParsed = raw.createdAt ? Date.parse(String(raw.createdAt)) : NaN;
  const createdAt = Number.isFinite(createdParsed) ? new Date(createdParsed).toISOString() : messages[0].timestamp;
  const updatedParsed = raw.updatedAt ? Date.parse(String(raw.updatedAt)) : NaN;
  const updatedAt = Number.isFinite(updatedParsed)
    ? new Date(updatedParsed).toISOString()
    : messages[messages.length - 1].timestamp;

  const thread = {
    id,
    status,
    createdAt,
    updatedAt,
    messages,
  };
  if (topicId) thread.topicId = topicId;
  if (filePath) thread.filePath = filePath;
  if (lineNumber !== null) thread.lineNumber = lineNumber;
  if (lineRange) thread.lineRange = lineRange;
  if (codeExcerpt) thread.codeExcerpt = codeExcerpt;
  return thread;
}

export function normalizeOverview(raw) {
  if (!raw) return null;
  if (typeof raw === "string") {
    const text = raw.replace(/\r\n/g, "\n").trim();
    if (!text) return null;
    return {
      text,
      updatedAt: new Date(0).toISOString(),
    };
  }
  if (typeof raw !== "object") return null;
  const text = String(raw.text ?? "").replace(/\r\n/g, "\n").trim();
  if (!text) return null;
  const agentName = String(raw.agentName ?? "").trim();
  const parsedTime = raw.updatedAt ? Date.parse(String(raw.updatedAt)) : NaN;
  const updatedAt = Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : new Date(0).toISOString();
  return {
    text,
    ...(agentName ? { agentName } : {}),
    updatedAt,
  };
}

export function normalizeSuggestedCommit(raw) {
  if (!raw) return null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const [first, ...rest] = trimmed.split(/\r?\n/);
    const body = rest.join("\n").trim();
    return {
      subject: first.trim(),
      ...(body ? { body } : {}),
      updatedAt: new Date(0).toISOString(),
    };
  }
  if (typeof raw !== "object") return null;
  const subject = String(raw.subject ?? "").replace(/\s+/g, " ").trim();
  if (!subject) return null;
  const body = typeof raw.body === "string" ? raw.body.replace(/\r\n/g, "\n").trim() : "";
  const agentName = String(raw.agentName ?? "").trim();
  const parsedTime = raw.updatedAt ? Date.parse(String(raw.updatedAt)) : NaN;
  const updatedAt = Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : new Date(0).toISOString();
  return {
    subject,
    ...(body ? { body } : {}),
    ...(agentName ? { agentName } : {}),
    updatedAt,
  };
}

function normalizeHeadSha(raw) {
  const sha = String(raw ?? "").trim();
  return sha || null;
}

function normalizeReviewedFiles(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [key, val] of Object.entries(raw)) {
    const filePath = normalizeRepoPath(key);
    if (!filePath || !val || typeof val !== "object") continue;
    const statSig = String(val.statSig ?? "").trim();
    const diffHash = String(val.diffHash ?? "").trim();
    if (!statSig && !diffHash) continue;
    const parsedTime = val.reviewedAt ? Date.parse(String(val.reviewedAt)) : NaN;
    const reviewedAt = Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : new Date(0).toISOString();
    out[filePath] = {
      ...(statSig ? { statSig } : {}),
      ...(diffHash ? { diffHash } : {}),
      reviewedAt,
    };
  }
  return out;
}

export function computeFileStatSignature(file) {
  if (!file || typeof file !== "object") return "";
  return [
    String(file.xy ?? ""),
    `${Number(file.stagedAdd) || 0}:${Number(file.stagedDel) || 0}`,
    `${Number(file.unstagedAdd) || 0}:${Number(file.unstagedDel) || 0}`,
    file.binary ? "1" : "0",
  ].join("|");
}

export function computeDiffContentHash(rowsOrLines) {
  if (!Array.isArray(rowsOrLines) || rowsOrLines.length === 0) return "";
  const changeOnly = rowsOrLines.filter((item) => {
    if (typeof item === "string") return item.startsWith("+") || item.startsWith("-");
    return item?.kind === "+" || item?.kind === "-";
  });
  const source = changeOnly.length > 0 ? changeOnly : rowsOrLines;
  let hash = 0x811c9dc5;
  for (let i = 0; i < source.length; i++) {
    const item = source[i];
    const str = typeof item === "string" ? item : `${item?.kind ?? ""}|${item?.lineNumber ?? ""}|${item?.text ?? ""}`;
    for (let j = 0; j < str.length; j++) {
      hash ^= str.charCodeAt(j);
      hash = Math.imul(hash, 0x01000193);
    }
    hash ^= 10;
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function isFileReviewed(doc, file, diffRows = null) {
  if (!doc || !file?.path) return false;
  const entry = doc.reviewedFiles?.[file.path];
  if (!entry) return false;
  const statSig = computeFileStatSignature(file);
  if (entry.statSig && statSig && entry.statSig !== statSig) return false;
  if (Array.isArray(diffRows) && diffRows.length > 0 && entry.diffHash) {
    const currentHash = computeDiffContentHash(diffRows);
    if (currentHash && entry.diffHash !== currentHash) return false;
  }
  return true;
}

export function setFileReviewedInDocument(
  docText,
  filePath,
  reviewed,
  { statSig = "", diffHash = "", nowIso = new Date().toISOString() } = {},
) {
  const cleanPath = normalizeRepoPath(filePath);
  if (!cleanPath) throw new Error("filePath is required.");
  const doc = parseReviewDocument(docText);
  const reviewedFiles = { ...(doc.reviewedFiles || {}) };
  if (reviewed) {
    reviewedFiles[cleanPath] = {
      ...(statSig ? { statSig } : {}),
      ...(diffHash ? { diffHash } : {}),
      reviewedAt: nowIso,
    };
  } else {
    delete reviewedFiles[cleanPath];
  }
  const nextDoc = { ...doc, reviewedFiles };
  return {
    reviewed: Boolean(reviewed),
    doc: nextDoc,
    text: serializeReviewDocument(nextDoc),
  };
}

export function countReviewedFiles(doc, gitFiles = [], diffRowsByPath = null) {
  let reviewed = 0;
  for (const file of gitFiles) {
    const rows =
      diffRowsByPath instanceof Map
        ? diffRowsByPath.get(file.path) ?? null
        : diffRowsByPath && typeof diffRowsByPath === "object"
          ? diffRowsByPath[file.path] ?? null
          : null;
    if (isFileReviewed(doc, file, rows)) reviewed += 1;
  }
  return { reviewed, total: gitFiles.length };
}

export function emptyReviewDocument() {
  return {
    version: 2,
    headSha: null,
    overview: null,
    suggestedCommit: null,
    topics: [],
    threads: [],
    reviewedFiles: {},
  };
}

export function parseReviewDocument(jsonText) {
  const source = String(jsonText ?? "").trim();
  if (!source) return emptyReviewDocument();

  try {
    const parsed = JSON.parse(source);
    const topics = [];
    const seenTopics = new Set();
    const rawTopics = Array.isArray(parsed?.topics) ? parsed.topics : [];
    for (let i = 0; i < rawTopics.length; i++) {
      const t = normalizeTopic(rawTopics[i], `tpc-${i + 1}`, i + 1);
      if (!t || seenTopics.has(t.id)) continue;
      seenTopics.add(t.id);
      topics.push(t);
    }
    topics.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || Date.parse(a.timestamp) - Date.parse(b.timestamp));

    const threads = [];
    const seenThreads = new Set();
    const rawThreads = Array.isArray(parsed?.threads) ? parsed.threads : [];
    for (let i = 0; i < rawThreads.length; i++) {
      const th = normalizeThread(rawThreads[i], `t-${i + 1}`);
      if (!th || seenThreads.has(th.id)) continue;
      seenThreads.add(th.id);
      threads.push(th);
    }

    return {
      version: 2,
      headSha: normalizeHeadSha(parsed?.headSha),
      overview: normalizeOverview(parsed?.overview),
      suggestedCommit: normalizeSuggestedCommit(parsed?.suggestedCommit),
      topics,
      threads,
      reviewedFiles: normalizeReviewedFiles(parsed?.reviewedFiles),
    };
  } catch {
    return emptyReviewDocument();
  }
}

export function serializeReviewDocument(doc) {
  const normalized = parseReviewDocument(JSON.stringify(doc ?? emptyReviewDocument()));
  return `${JSON.stringify(normalized, null, 2)}\n`;
}

export function upsertTopicsInDocument(
  docText,
  {
    topics: incomingTopics = [],
    overview = undefined,
    suggestedCommit = undefined,
    headSha = undefined,
    replaceAll = false,
    nowIso = new Date().toISOString(),
    createId = () => `tpc-${Date.now()}`,
  } = {},
) {
  const doc = parseReviewDocument(docText);
  const baseList = replaceAll ? [] : [...doc.topics];
  const upserted = [];

  for (let i = 0; i < incomingTopics.length; i++) {
    const raw = incomingTopics[i];
    const matchIdx = baseList.findIndex(
      (existing) =>
        (raw?.id && existing.id === raw.id) ||
        (!raw?.id && raw?.title && existing.title.toLowerCase() === String(raw.title).trim().toLowerCase()),
    );
    const prev = matchIdx >= 0 ? baseList[matchIdx] : null;
    const normalized = normalizeTopic(
      {
        ...prev,
        ...raw,
        id: raw?.id || prev?.id || createId(),
        timestamp: raw?.timestamp || nowIso,
        order: raw?.order ?? prev?.order ?? baseList.length + i + 1,
      },
      createId(),
      baseList.length + i + 1,
    );
    if (!normalized) continue;
    if (matchIdx >= 0) baseList[matchIdx] = normalized;
    else baseList.push(normalized);
    upserted.push(normalized);
  }

  let nextOverview = doc.overview;
  if (overview === null) {
    nextOverview = null;
  } else if (overview !== undefined) {
    nextOverview = normalizeOverview(
      typeof overview === "string"
        ? { text: overview, updatedAt: nowIso }
        : { ...overview, updatedAt: overview.updatedAt || nowIso },
    );
  }

  let nextCommit = doc.suggestedCommit;
  if (suggestedCommit === null) {
    nextCommit = null;
  } else if (suggestedCommit !== undefined) {
    nextCommit = normalizeSuggestedCommit(
      typeof suggestedCommit === "string"
        ? { subject: suggestedCommit, updatedAt: nowIso }
        : { ...suggestedCommit, updatedAt: suggestedCommit.updatedAt || nowIso },
    );
  }

  const nextHeadSha = headSha !== undefined ? normalizeHeadSha(headSha) : doc.headSha;

  const nextDoc = {
    version: 2,
    headSha: nextHeadSha,
    overview: nextOverview,
    suggestedCommit: nextCommit,
    topics: baseList,
    threads: doc.threads,
    reviewedFiles: doc.reviewedFiles || {},
  };
  return {
    upserted,
    doc: nextDoc,
    text: serializeReviewDocument(nextDoc),
  };
}

export function removeTopicFromDocument(docText, topicId) {
  const doc = parseReviewDocument(docText);
  const nextTopics = doc.topics.filter((t) => t.id !== topicId);
  const nextDoc = { ...doc, topics: nextTopics };
  return {
    removed: doc.topics.length - nextTopics.length,
    doc: nextDoc,
    text: serializeReviewDocument(nextDoc),
  };
}

export function addCommentToDocument(
  docText,
  {
    threadId = "",
    topicId = "",
    filePath = "",
    lineNumber = null,
    lineRange = "",
    codeExcerpt = "",
    author = "you",
    role = "user",
    body = "",
    status = undefined,
  } = {},
  {
    nowIso = new Date().toISOString(),
    createId = () => `t-${Date.now()}`,
  } = {},
) {
  const trimmedBody = String(body ?? "").trim();
  if (!trimmedBody) throw new Error("Comment body cannot be empty.");

  const doc = parseReviewDocument(docText);
  const threads = [...doc.threads];
  const msg = normalizeReviewMessage(
    {
      id: `m-${createId()}`,
      author,
      role,
      body: trimmedBody,
      timestamp: nowIso,
    },
    `m-${Date.now()}`,
  );

  let targetThread = null;
  if (threadId) {
    const idx = threads.findIndex((t) => t.id === threadId);
    if (idx >= 0) {
      const existing = threads[idx];
      const nextStatus =
        status && VALID_THREAD_STATUSES.has(status)
          ? status
          : role === "agent"
            ? "addressed"
            : "draft";
      targetThread = {
        ...existing,
        status: nextStatus,
        updatedAt: nowIso,
        messages: [...existing.messages, msg],
      };
      threads[idx] = targetThread;
    }
  }

  if (!targetThread) {
    const nextStatus = status && VALID_THREAD_STATUSES.has(status) ? status : role === "agent" ? "addressed" : "draft";
    targetThread = normalizeThread(
      {
        id: threadId || createId(),
        topicId,
        filePath,
        lineNumber,
        lineRange,
        codeExcerpt,
        status: nextStatus,
        createdAt: nowIso,
        updatedAt: nowIso,
        messages: [msg],
      },
      createId(),
    );
    threads.push(targetThread);
  }

  const nextDoc = { ...doc, threads };
  return {
    thread: targetThread,
    doc: nextDoc,
    text: serializeReviewDocument(nextDoc),
  };
}

export function setThreadStatusInDocument(docText, threadId, status, nowIso = new Date().toISOString()) {
  if (!VALID_THREAD_STATUSES.has(status)) throw new Error(`Invalid thread status: ${status}`);
  const doc = parseReviewDocument(docText);
  let updated = false;
  const threads = doc.threads.map((t) => {
    if (t.id !== threadId) return t;
    updated = true;
    return { ...t, status, updatedAt: nowIso };
  });
  const nextDoc = { ...doc, threads };
  return {
    updated,
    doc: nextDoc,
    text: serializeReviewDocument(nextDoc),
  };
}

export function deleteThreadFromDocument(docText, threadId) {
  const doc = parseReviewDocument(docText);
  const threads = doc.threads.filter((t) => t.id !== threadId);
  const nextDoc = { ...doc, threads };
  return {
    removed: doc.threads.length - threads.length,
    doc: nextDoc,
    text: serializeReviewDocument(nextDoc),
  };
}

export function promoteDraftThreadsToOpen(docText, nowIso = new Date().toISOString()) {
  const doc = parseReviewDocument(docText);
  let promotedCount = 0;
  const threads = doc.threads.map((t) => {
    if (t.status !== "draft") return t;
    promotedCount += 1;
    return { ...t, status: "open", updatedAt: nowIso };
  });
  const openThreads = threads.filter((t) => t.status === "open");
  const nextDoc = { ...doc, threads };
  return {
    promotedCount,
    openThreads,
    doc: nextDoc,
    text: serializeReviewDocument(nextDoc),
  };
}

export function pruneCleanStateInDocument(
  docText,
  dirtyPathsSet,
  { dropResolvedThreads = true, resetSummary = false, headSha = undefined } = {},
) {
  const doc = parseReviewDocument(docText);
  const keep = dirtyPathsSet instanceof Set ? dirtyPathsSet : new Set(dirtyPathsSet ?? []);

  const topics = [];
  let removedTopics = 0;
  for (const t of doc.topics) {
    const remainingFiles = t.files.filter((f) => keep.has(f.filePath));
    if (remainingFiles.length > 0) {
      topics.push({ ...t, files: remainingFiles });
    } else {
      removedTopics += 1;
    }
  }

  const threads = doc.threads.filter((t) => {
    if (t.status === "resolved" && dropResolvedThreads) return false;
    if (t.filePath && !keep.has(t.filePath) && t.status === "resolved") return false;
    return true;
  });

  const incomingHeadSha = headSha !== undefined ? normalizeHeadSha(headSha) : null;
  const headChanged = Boolean(incomingHeadSha && doc.headSha && incomingHeadSha !== doc.headSha);

  const clearSummary =
    resetSummary ||
    headChanged ||
    keep.size === 0 ||
    removedTopics > 0 ||
    (doc.topics.length > 0 && topics.length === 0);

  const reviewedFiles = {};
  if (!headChanged && keep.size > 0) {
    for (const [fp, entry] of Object.entries(doc.reviewedFiles || {})) {
      if (keep.has(fp)) reviewedFiles[fp] = entry;
    }
  }

  const nextDoc = {
    version: 2,
    headSha: keep.size === 0 ? null : (incomingHeadSha ?? doc.headSha),
    overview: clearSummary ? null : doc.overview,
    suggestedCommit: clearSummary ? null : doc.suggestedCommit,
    topics,
    threads,
    reviewedFiles,
  };
  return {
    headChanged,
    removedTopics,
    removedThreads: doc.threads.length - threads.length,
    doc: nextDoc,
    text: serializeReviewDocument(nextDoc),
  };
}

// ============================================================================
// VIEW BUILDERS: BY-TOPIC GROUPS (WITH UNATTRIBUTED TRUST BUCKET) & BY-FILE
// ============================================================================

export function countActiveReviewThreads(threads = []) {
  let draft = 0, open = 0, addressed = 0, resolved = 0;
  for (const t of threads) {
    if (t.status === "draft") draft += 1;
    else if (t.status === "open") open += 1;
    else if (t.status === "addressed") addressed += 1;
    else if (t.status === "resolved") resolved += 1;
  }
  return {
    draft,
    open,
    addressed,
    resolved,
    actionableForSubmit: draft + open,
    unresolvedTotal: draft + open,
  };
}

function threadMatchesQuery(thread, q) {
  if (!q) return true;
  if (thread.filePath && thread.filePath.toLowerCase().includes(q)) return true;
  return thread.messages.some(
    (m) => m.body.toLowerCase().includes(q) || m.author.toLowerCase().includes(q),
  );
}

/**
 * Builds logical Topic review cards over live `gitFiles`, guaranteeing 100% visibility of all
 * uncommitted changes by placing any unclaimed files into an `Unattributed / Manual Changes` bucket.
 */
export function buildTopicGroups(
  gitFiles = [],
  topics = [],
  threads = [],
  { filter = "ALL", query = "", reviewDoc = null, diffRowsByPath = null } = {},
) {
  const fileMap = new Map(gitFiles.map((f) => [f.path, f]));
  const claimedPaths = new Set();
  const rawGroups = [];

  for (const topic of topics) {
    const items = [];
    for (const tf of topic.files) {
      const liveFile = fileMap.get(tf.filePath);
      if (!liveFile) continue;
      claimedPaths.add(tf.filePath);
      const itemThreads = threads.filter(
        (t) => t.filePath === tf.filePath && (!t.topicId || t.topicId === topic.id),
      );
      items.push({
        filePath: tf.filePath,
        gitFile: liveFile,
        summary: tf.summary || "",
        lineRange: tf.lineRange || "",
        diffHunk: tf.diffHunk || "",
        threads: itemThreads,
      });
    }

    const topicLevelThreads = threads.filter((t) => t.topicId === topic.id && !t.filePath);
    if (items.length === 0 && topicLevelThreads.filter((t) => t.status !== "resolved").length === 0) {
      continue;
    }

    rawGroups.push(createTopicGroupRecord(topic, items, topicLevelThreads, false));
  }

  // Trust invariant: collect every dirty file in `git status` not claimed by any active Topic
  const unattributedFiles = gitFiles.filter((f) => !claimedPaths.has(f.path));
  if (unattributedFiles.length > 0) {
    const items = unattributedFiles.map((liveFile) => ({
      filePath: liveFile.path,
      gitFile: liveFile,
      summary: "",
      lineRange: "",
      diffHunk: "",
      threads: threads.filter((t) => t.filePath === liveFile.path),
    }));
    rawGroups.push(
      createTopicGroupRecord(
        {
          id: UNATTRIBUTED_TOPIC_ID,
          title: "Unattributed / Manual Changes",
          rationale: "Modified files in git status not yet grouped into a change topic.",
          timestamp: new Date(0).toISOString(),
        },
        items,
        threads.filter((t) => t.topicId === UNATTRIBUTED_TOPIC_ID && !t.filePath),
        true,
      ),
    );
  }

  const normFilter = String(filter || "ALL").toUpperCase();
  const q = String(query ?? "").trim().toLowerCase();

  return rawGroups.filter((group) => {
    if (normFilter === "STAGED" && !group.hasStaged) return false;
    if (normFilter === "UNSTAGED" && !group.hasUnstaged) return false;
    if (normFilter === "OPEN" && group.activeThreadCount === 0) return false;
    if (normFilter === "UNREVIEWED") {
      const hasUnreviewed = group.items.some((item) => {
        const rows =
          diffRowsByPath instanceof Map
            ? diffRowsByPath.get(item.filePath) ?? null
            : diffRowsByPath?.[item.filePath] ?? null;
        return !isFileReviewed(reviewDoc, item.gitFile, rows);
      });
      if (!hasUnreviewed) return false;
    }

    if (!q) return true;
    if (group.title.toLowerCase().includes(q)) return true;
    if (group.rationale && group.rationale.toLowerCase().includes(q)) return true;
    if (group.agentName && group.agentName.toLowerCase().includes(q)) return true;
    if (group.topicThreads.some((t) => threadMatchesQuery(t, q))) return true;
    return group.items.some(
      (item) =>
        item.filePath.toLowerCase().includes(q) ||
        (item.summary && item.summary.toLowerCase().includes(q)) ||
        item.threads.some((t) => threadMatchesQuery(t, q)),
    );
  });
}

function createTopicGroupRecord(topic, items, topicThreads, isUnattributed) {
  const gitFiles = items.map((i) => i.gitFile).filter(Boolean);
  const additions = gitFiles.reduce((acc, f) => acc + (f.additions || 0), 0);
  const deletions = gitFiles.reduce((acc, f) => acc + (f.deletions || 0), 0);
  const hasStaged = gitFiles.some((f) => f.hasStaged);
  const hasUnstaged = gitFiles.some((f) => f.hasUnstaged);
  const staged = gitFiles.length > 0 && gitFiles.every((f) => f.staged);
  const partiallyStaged = hasStaged && hasUnstaged;

  const seenThreadIds = new Set();
  const allThreads = [];
  for (const t of [...topicThreads, ...items.flatMap((i) => i.threads)]) {
    if (!seenThreadIds.has(t.id)) {
      seenThreadIds.add(t.id);
      allThreads.push(t);
    }
  }
  const activeThreadCount = allThreads.filter((t) => t.status !== "resolved").length;

  return {
    id: topic.id,
    title: topic.title,
    rationale: topic.rationale || "",
    agentName: topic.agentName || "",
    timestamp: topic.timestamp,
    isUnattributed,
    items,
    gitFiles,
    topicThreads,
    allThreads,
    activeThreadCount,
    additions,
    deletions,
    hasStaged,
    hasUnstaged,
    staged,
    partiallyStaged,
  };
}

export function filterFilesForReview(
  gitFiles = [],
  topics = [],
  threads = [],
  { filter = "ALL", query = "", reviewDoc = null, diffRowsByPath = null } = {},
) {
  const normFilter = String(filter || "ALL").toUpperCase();
  const q = String(query ?? "").trim().toLowerCase();

  return gitFiles.filter((file) => {
    const fileThreads = threads.filter((t) => t.filePath === file.path);
    const activeThreads = fileThreads.filter((t) => t.status !== "resolved");
    if (normFilter === "STAGED" && !file.hasStaged) return false;
    if (normFilter === "UNSTAGED" && !file.hasUnstaged) return false;
    if (normFilter === "OPEN" && activeThreads.length === 0) return false;
    if (normFilter === "UNREVIEWED") {
      const rows =
        diffRowsByPath instanceof Map
          ? diffRowsByPath.get(file.path) ?? null
          : diffRowsByPath?.[file.path] ?? null;
      if (isFileReviewed(reviewDoc, file, rows)) return false;
    }

    if (!q) return true;
    if (file.path.toLowerCase().includes(q)) return true;
    if (fileThreads.some((t) => threadMatchesQuery(t, q))) return true;
    const matchingTopics = topics.filter((tp) => tp.files.some((tf) => tf.filePath === file.path));
    return matchingTopics.some(
      (tp) =>
        tp.title.toLowerCase().includes(q) ||
        (tp.rationale && tp.rationale.toLowerCase().includes(q)) ||
        tp.files.some((tf) => tf.filePath === file.path && tf.summary && tf.summary.toLowerCase().includes(q)),
    );
  });
}

// ============================================================================
// REVIEW DISPATCH PROMPT, OVERVIEW, & COMMIT SUGGESTION HELPERS
// ============================================================================

export function formatReviewDispatchPrompt(threads = [], topics = []) {
  const active = threads.filter((t) => t.status === "open" || t.status === "draft");
  if (active.length === 0) return "";

  const topicTitleById = new Map(topics.map((t) => [t.id, t.title]));
  const lines = [
    `Code review feedback (${active.length} comment${active.length === 1 ? "" : "s"}) from Herdr Review:`,
    "",
  ];

  for (let i = 0; i < active.length; i++) {
    const t = active[i];
    const targetParts = [];
    if (t.filePath) targetParts.push(`\`${t.filePath}\``);
    if (t.lineRange) targetParts.push(`(${t.lineRange})`);
    if (t.topicId && topicTitleById.has(t.topicId)) {
      targetParts.push(`— Topic: "${topicTitleById.get(t.topicId)}"`);
    }
    const headerTarget = targetParts.length ? targetParts.join(" ") : "General";
    lines.push(`${i + 1}. [Thread \`${t.id}\`] ${headerTarget}`);
    if (t.codeExcerpt) {
      lines.push(`   Code: \`${t.codeExcerpt.replace(/\s+/g, " ").trim().slice(0, 140)}\``);
    }
    for (const m of t.messages) {
      lines.push(`   - ${m.role === "agent" ? `Agent (${m.author})` : "Reviewer"}: ${m.body}`);
    }
    lines.push("");
  }

  lines.push(
    "Please address each review thread above, reply to each `threadId` using `review_threads` (`action: \"reply\"`, `status: \"addressed\"`), and keep `record_change_topics` + `suggestedCommit` updated.",
  );
  return lines.join("\n");
}

export function deriveOverviewInfo({ files = [], topics = [], overview = null } = {}) {
  if (!files.length) return null;

  const additions = files.reduce((acc, f) => acc + (f.additions || 0), 0);
  const deletions = files.reduce((acc, f) => acc + (f.deletions || 0), 0);
  const dirtyPaths = new Set(files.map((f) => f.path));
  const activeTopics = topics.filter((t) => t.files.some((tf) => dirtyPaths.has(tf.filePath)));

  if (overview?.text && (topics.length === 0 || activeTopics.length > 0)) {
    return {
      text: overview.text,
      agentName: overview.agentName || "",
      updatedAt: overview.updatedAt || "",
      synthesized: false,
      additions,
      deletions,
    };
  }

  if (activeTopics.length === 1) {
    const t = activeTopics[0];
    return {
      text: t.rationale ? `${t.title} — ${t.rationale}` : t.title,
      agentName: t.agentName || "",
      updatedAt: t.timestamp || "",
      synthesized: true,
      additions,
      deletions,
    };
  }
  if (activeTopics.length > 1) {
    return {
      text: activeTopics.map((t, i) => `${i + 1}. ${t.title}`).join(" · "),
      agentName: activeTopics[0].agentName || "",
      updatedAt: activeTopics[0].timestamp || "",
      synthesized: true,
      additions,
      deletions,
    };
  }

  return {
    text: `${files.length} uncommitted file${files.length === 1 ? "" : "s"} in working tree — no agent summary recorded yet.`,
    agentName: "",
    updatedAt: "",
    synthesized: true,
    additions,
    deletions,
  };
}

export function deriveCommitSuggestion({ files = [], topics = [], suggestedCommit = null } = {}) {
  if (!files.length) return { subject: "", body: "" };

  const stagedFiles = files.filter((f) => f.hasStaged);
  const targetPaths = new Set((stagedFiles.length > 0 ? stagedFiles : files).map((f) => f.path));

  // If user staged a specific subset that cleanly matches a subset of topics, scope the suggestion to those topics
  if (stagedFiles.length > 0 && stagedFiles.length < files.length && topics.length > 1) {
    const matchingTopics = topics.filter((t) => t.files.some((tf) => targetPaths.has(tf.filePath)));
    if (matchingTopics.length === 1) {
      return {
        subject: matchingTopics[0].title,
        body: matchingTopics[0].rationale || "",
      };
    }
    if (matchingTopics.length > 1 && matchingTopics.length < topics.length) {
      return {
        subject: matchingTopics[0].title,
        body: matchingTopics.map((t) => `- ${t.title}`).join("\n"),
      };
    }
  }

  const activeTopics = topics.filter((t) => t.files.some((tf) => targetPaths.has(tf.filePath)));
  if (suggestedCommit?.subject && (topics.length === 0 || activeTopics.length > 0)) {
    return {
      subject: suggestedCommit.subject,
      body: suggestedCommit.body || "",
    };
  }

  if (activeTopics.length === 1) {
    return {
      subject: activeTopics[0].title,
      body: activeTopics[0].rationale || "",
    };
  }
  if (activeTopics.length > 1) {
    return {
      subject: activeTopics[0].title,
      body: activeTopics.map((t) => `- ${t.title}`).join("\n"),
    };
  }

  const names = [...targetPaths].slice(0, 3).map((p) => splitFilePath(p).name);
  const more = targetPaths.size > 3 ? ` (+${targetPaths.size - 3} more)` : "";
  return {
    subject: `Update ${names.join(", ")}${more}`,
    body: "",
  };
}

export function buildCompactNavItems({
  topicGroups = [],
  visibleFiles = [],
  viewMode = "TOPIC",
  expandedTopics = new Set(),
} = {}) {
  const items = [];
  if (viewMode === "TOPIC") {
    for (const group of topicGroups) {
      items.push({
        kind: "topic",
        key: `topic::${group.id}`,
        topicId: group.id,
        group,
      });
      if (expandedTopics instanceof Set && expandedTopics.has(group.id)) {
        for (const item of group.items) {
          items.push({
            kind: "file",
            key: `item::${group.id}::${item.filePath}`,
            topicId: group.id,
            diffKey: `${group.id}::${item.filePath}`,
            item,
            file: item.gitFile,
          });
        }
      }
    }
    return items;
  }

  for (const file of visibleFiles) {
    items.push({
      kind: "file",
      key: `item::file::${file.path}`,
      topicId: "file",
      diffKey: `file::${file.path}`,
      item: null,
      file,
    });
  }
  return items;
}

export function buildGitCommitCommands({ subject, body = "", hasStagedFiles = false } = {}) {
  const cleanSubject = String(subject ?? "").trim();
  if (!cleanSubject) return [];
  const cleanBody = String(body ?? "").trim();
  const commitArgs = ["commit", "-m", cleanSubject];
  if (cleanBody) commitArgs.push("-m", cleanBody);
  return hasStagedFiles ? [commitArgs] : [["add", "-A"], commitArgs];
}

export function computeFooterCounts(files = [], topics = [], threads = []) {
  let staged = 0;
  let unstaged = 0;
  for (const f of files) {
    if (f.hasStaged) staged += 1;
    if (f.hasUnstaged) unstaged += 1;
  }
  const dirtyPaths = new Set(files.map((f) => f.path));
  const activeTopics = topics.filter((t) => t.files.some((tf) => dirtyPaths.has(tf.filePath)));
  const threadStats = countActiveReviewThreads(threads);
  return {
    staged,
    unstaged,
    topics: activeTopics.length,
    ...threadStats,
  };
}

export function formatRelativeTime(isoTimestamp, nowMs = Date.now()) {
  const ts = Date.parse(isoTimestamp);
  if (!Number.isFinite(ts) || ts <= 0) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 45) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(ts).toISOString().slice(0, 10);
}

// ============================================================================
// DETAIL REVIEW MODE: LAYOUT, FILE OUTLINE, & HUNK/LINE NAVIGATION
// ============================================================================

export function resolveDetailMode({ manualOverride = null, isZoomed = false } = {}) {
  if (manualOverride === "DETAIL") return true;
  if (manualOverride === "COMPACT") return false;
  return Boolean(isZoomed);
}

export function buildDetailFileList({
  topicGroups = [],
  visibleFiles = [],
  topics = [],
  threads = [],
  viewMode = "TOPIC",
  filter = "ALL",
  reviewDoc = null,
  diffRowsByPath = null,
} = {}) {
  const normFilter = String(filter || "ALL").toUpperCase();
  const entries = [];

  if (viewMode === "TOPIC") {
    for (let ti = 0; ti < topicGroups.length; ti++) {
      const group = topicGroups[ti];
      for (const item of group.items) {
        if (normFilter === "UNREVIEWED") {
          const rows =
            diffRowsByPath instanceof Map
              ? diffRowsByPath.get(item.filePath) ?? null
              : diffRowsByPath?.[item.filePath] ?? null;
          if (isFileReviewed(reviewDoc, item.gitFile, rows)) continue;
        }
        entries.push({
          key: `${group.id}::${item.filePath}`,
          topicId: group.id,
          topicTitle: group.title,
          topicRationale: group.rationale || "",
          topicIndex: ti,
          isUnattributed: Boolean(group.isUnattributed),
          filePath: item.filePath,
          summary: item.summary || "",
          lineRange: item.lineRange || "",
          diffHunk: item.diffHunk || "",
          gitFile: item.gitFile,
          threads: item.threads || [],
        });
      }
    }
    return entries;
  }

  for (const file of visibleFiles) {
    const matchingTopic = topics.find((tp) => tp.files.some((tf) => tf.filePath === file.path)) ?? null;
    const topicFile = matchingTopic?.files.find((tf) => tf.filePath === file.path) ?? null;
    const fileThreads = threads.filter((t) => t.filePath === file.path);
    entries.push({
      key: `file::${file.path}`,
      topicId: matchingTopic?.id || "",
      topicTitle: matchingTopic?.title || "",
      topicRationale: matchingTopic?.rationale || "",
      topicIndex: matchingTopic ? topics.indexOf(matchingTopic) : -1,
      isUnattributed: !matchingTopic,
      filePath: file.path,
      summary: topicFile?.summary || "",
      lineRange: topicFile?.lineRange || "",
      diffHunk: topicFile?.diffHunk || "",
      gitFile: file,
      threads: fileThreads,
    });
  }
  return entries;
}

export function annotateFullFileHunks(rows = [], mergeGap = 3) {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  // Split into sections (e.g. Staged / Unstaged) and annotate each section independently
  const sections = [];
  let current = { header: null, body: [] };
  for (const row of rows) {
    if (row?.kind === "section") {
      if (current.header || current.body.length > 0) sections.push(current);
      current = { header: row, body: [] };
    } else {
      current.body.push(row);
    }
  }
  if (current.header || current.body.length > 0) sections.push(current);

  const out = [];
  for (const sec of sections) {
    if (sec.header) out.push(sec.header);

    // Strip the single full-file @@ header if present so individual hunks get their own headers
    const body = sec.body.filter((r) => r?.kind !== "@");
    if (body.length === 0) continue;

    // Identify contiguous +/- change blocks (merging blocks within mergeGap context lines)
    const blocks = [];
    let inChange = false;
    let curStart = -1;
    let lastChangeIdx = -1;

    for (let i = 0; i < body.length; i++) {
      const k = body[i]?.kind;
      const isChange = k === "+" || k === "-";
      if (isChange) {
        if (!inChange) {
          if (blocks.length > 0 && i - blocks[blocks.length - 1].end <= mergeGap) {
            curStart = blocks.pop().start;
          } else {
            curStart = i;
          }
          inChange = true;
        }
        lastChangeIdx = i;
      } else if (inChange) {
        blocks.push({ start: curStart, end: lastChangeIdx + 1 });
        inChange = false;
      }
    }
    if (inChange) {
      blocks.push({ start: curStart, end: lastChangeIdx + 1 });
    }

    if (blocks.length === 0) {
      out.push(...body);
      continue;
    }

    const blockByStart = new Map(blocks.map((b) => [b.start, b]));
    for (let i = 0; i < body.length; i++) {
      const block = blockByStart.get(i);
      if (block) {
        let adds = 0;
        let dels = 0;
        let firstLine = null;
        let lastLine = null;
        for (let j = block.start; j < block.end; j++) {
          const r = body[j];
          if (r?.kind === "+") adds += 1;
          else if (r?.kind === "-") dels += 1;
          if (r?.lineNumber && r.lineNumber > 0) {
            if (firstLine === null) firstLine = r.lineNumber;
            lastLine = r.lineNumber;
          }
        }
        const rangeLabel =
          firstLine !== null
            ? lastLine && lastLine > firstLine
              ? `L${firstLine}–L${lastLine}`
              : `L${firstLine}`
            : "";
        const stats = `+${adds} / -${dels}`;
        const text = rangeLabel ? `@@ ${rangeLabel} (${stats}) @@` : `@@ (${stats}) @@`;
        out.push({
          kind: "@",
          lineNumber: firstLine,
          text,
          hunkLength: block.end - block.start,
        });
      }
      out.push(body[i]);
    }
  }

  return out;
}

export function findHunkSpans(rows = [], mergeGap = 3) {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const headerIndices = [];
  for (let i = 0; i < rows.length; i++) {
    if (rows[i]?.kind === "@") headerIndices.push(i);
  }
  if (headerIndices.length > 0 && rows[headerIndices[0]]?.hunkLength > 0) {
    return headerIndices.map((start) => ({
      start,
      end: Math.min(rows.length, start + 1 + rows[start].hunkLength),
    }));
  }
  if (headerIndices.length >= 2) {
    return headerIndices.map((start, idx) => ({
      start,
      end: idx + 1 < headerIndices.length ? headerIndices[idx + 1] : rows.length,
    }));
  }

  // Fallback: group contiguous +/- change blocks
  const spans = [];
  let inChange = false;
  let curStart = -1;
  let lastChangeIdx = -1;

  for (let i = 0; i < rows.length; i++) {
    const kind = rows[i]?.kind;
    const isChange = kind === "+" || kind === "-";
    if (isChange) {
      if (!inChange) {
        if (spans.length > 0 && i - spans[spans.length - 1].end <= mergeGap) {
          curStart = spans.pop().start;
        } else {
          curStart = i;
        }
        inChange = true;
      }
      lastChangeIdx = i;
    } else if (inChange) {
      spans.push({ start: curStart, end: lastChangeIdx + 1 });
      inChange = false;
    }
  }
  if (inChange) {
    spans.push({ start: curStart, end: lastChangeIdx + 1 });
  }

  if (spans.length > 0) return spans;
  if (headerIndices.length === 1) return [{ start: headerIndices[0], end: rows.length }];
  return [{ start: 0, end: rows.length }];
}

export function findHunkIndices(rows = []) {
  return findHunkSpans(rows).map((s) => s.start);
}

export function stepHunkIndex(hunkIndices = [], currentRowIdx = -1, delta = 1) {
  if (!Array.isArray(hunkIndices) || hunkIndices.length === 0) return -1;
  if (delta >= 0) {
    const next = hunkIndices.find((idx) => idx > currentRowIdx);
    return next !== undefined ? next : hunkIndices[0];
  }
  for (let i = hunkIndices.length - 1; i >= 0; i--) {
    if (hunkIndices[i] < currentRowIdx) return hunkIndices[i];
  }
  return hunkIndices[hunkIndices.length - 1];
}

export function resolveTargetLineForRow(rows = [], rowIdx = 0) {
  if (!Array.isArray(rows) || rows.length === 0) return 1;
  const clamped = Math.max(0, Math.min(rowIdx, rows.length - 1));
  const row = rows[clamped];
  if (row?.lineNumber && row.lineNumber > 0) return row.lineNumber;
  // Scan forward from hunk/section header for the first real line number
  for (let i = clamped + 1; i < rows.length; i++) {
    if (rows[i]?.lineNumber && rows[i].lineNumber > 0) return rows[i].lineNumber;
    if (rows[i]?.kind === "@") break;
  }
  // Parse @@ -a,b +c,d @@ fallback
  const m = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(String(row?.text ?? ""));
  if (m) return Math.max(1, Number(m[1]) || 1);
  return 1;
}

export function buildEditorLaunchArgv({ filePath, line = 1, isWindows = false } = {}) {
  const cleanFile = String(filePath ?? "").trim();
  const targetLine = Number(line) > 0 ? Math.floor(Number(line)) : 1;
  if (!cleanFile) return null;

  if (isWindows) {
    const psFile = cleanFile.replace(/'/g, "''");
    const script = [
      `$f = '${psFile}'`,
      `$ln = ${targetLine}`,
      `$raw = if ($env:VISUAL) { $env:VISUAL } elseif ($env:EDITOR) { $env:EDITOR } else { 'nvim' }`,
      `$parts = @($raw.Trim() -split '\\s+' | Where-Object { $_ })`,
      `$cmd = $parts[0]`,
      `$extra = if ($parts.Length -gt 1) { $parts[1..($parts.Length - 1)] } else { @() }`,
      `$base = [IO.Path]::GetFileNameWithoutExtension($cmd).ToLowerInvariant()`,
      `if ($base -in @('hx','helix','micro')) { & $cmd @extra "$($f):$($ln)" } elseif ($base -in @('code','code-insiders','cursor','windsurf')) { & $cmd @extra '-g' "$($f):$($ln)" } else { & $cmd @extra "+$ln" $f }`,
    ].join("; ");
    return ["pwsh", "-NoLogo", "-Command", script];
  }

  const safeShScript = [
    `f="$1"; ln="$2"`,
    `ed="\${VISUAL:-\${EDITOR:-nvim}}"`,
    `cmd="\${ed%% *}"`,
    `base="\${cmd##*/}"`,
    `case "$base" in`,
    `  hx|helix|micro) exec $ed "$f:$ln" ;;`,
    `  code|code-insiders|cursor|windsurf) exec $ed -g "$f:$ln" ;;`,
    `  *) exec $ed "+$ln" "$f" ;;`,
    `esac`,
  ].join("\n");
  return ["sh", "-lc", safeShScript, "_", cleanFile, String(targetLine)];
}

// ============================================================================
// CUSTOMIZABLE PANE KEYBINDINGS (`~/.config/herdr-app/review.json`)
// ============================================================================

export const DEFAULT_REVIEW_KEYS = Object.freeze({
  down: ["j", "down"],
  up: ["k", "up"],
  focusFiles: ["h", "left"],
  focusDiff: ["l", "right"],
  lineDown: "shift-j",
  lineUp: "shift-k",
  nextFile: "n",
  prevFile: "p",
  nextHunk: "]",
  prevHunk: "[",
  toggleExpand: "enter",
  stage: ["space", "s"],
  discard: "d",
  reviewed: "v",
  reviewedNext: "shift-v",
  comment: "c",
  edit: "o",
  commitDetail: "shift-c",
  commitCompact: "c",
  toggleDetail: "shift-d",
});

function normalizeBindingList(val) {
  if (val === null || val === false) return [];
  if (typeof val === "string") {
    const s = val.trim();
    return s ? [s] : [];
  }
  if (Array.isArray(val)) {
    return val.map((v) => String(v ?? "").trim()).filter(Boolean);
  }
  return [];
}

export function parseReviewSettings(jsonText) {
  const keys = {};
  for (const [action, def] of Object.entries(DEFAULT_REVIEW_KEYS)) {
    keys[action] = normalizeBindingList(def);
  }

  const raw = String(jsonText ?? "").trim();
  if (!raw) return { keys, error: null };

  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed.keys && typeof parsed.keys === "object") {
      for (const [action, override] of Object.entries(parsed.keys)) {
        if (!(action in keys)) continue;
        keys[action] = normalizeBindingList(override);
      }
    }
    return { keys, error: null };
  } catch (err) {
    return { keys, error: `Invalid review.json: ${String(err?.message ?? err)}` };
  }
}

export function parseKeyCombo(spec) {
  const raw = String(spec ?? "").trim();
  if (!raw) return null;
  if (raw === " ") {
    return { key: "space", shift: false, control: false, alt: false, platform: false };
  }

  const parts = raw.split("-").filter((p, i, arr) => p !== "" || (i === arr.length - 1 && raw.endsWith("-")));
  let shift = false;
  let control = false;
  let alt = false;
  let platform = false;
  let main = parts[parts.length - 1] ?? "";

  for (let i = 0; i < parts.length - 1; i++) {
    const mod = parts[i].toLowerCase();
    if (mod === "shift") shift = true;
    else if (mod === "ctrl" || mod === "control") control = true;
    else if (mod === "alt" || mod === "opt" || mod === "option") alt = true;
    else if (mod === "cmd" || mod === "meta" || mod === "super" || mod === "platform") platform = true;
  }

  if (main.length === 1 && main >= "A" && main <= "Z") {
    shift = true;
    main = main.toLowerCase();
  } else {
    main = main.toLowerCase();
  }
  if (main === " ") main = "space";
  if (main === "return") main = "enter";
  if (main === "esc") main = "escape";

  return { key: main, shift, control, alt, platform };
}

export function matchesKeyBinding(event, binding) {
  const list = normalizeBindingList(binding);
  if (list.length === 0 || !event) return false;

  const rawKey = String(event.key ?? "");
  let evKey = rawKey === " " ? "space" : rawKey;
  let evShift = Boolean(event.modifiers?.shift);
  const evCtrl = Boolean(event.modifiers?.control);
  const evAlt = Boolean(event.modifiers?.alt);
  const evPlatform = Boolean(event.modifiers?.platform);

  if (evKey.length === 1 && evKey >= "A" && evKey <= "Z") {
    evShift = true;
    evKey = evKey.toLowerCase();
  } else {
    evKey = evKey.toLowerCase();
  }

  for (const spec of list) {
    const combo = parseKeyCombo(spec);
    if (!combo) continue;
    if (
      combo.key === evKey &&
      combo.shift === evShift &&
      combo.control === evCtrl &&
      combo.alt === evAlt &&
      combo.platform === evPlatform
    ) {
      return true;
    }
  }
  return false;
}

export function formatKeyLabel(binding) {
  const list = normalizeBindingList(binding);
  if (list.length === 0) return "";
  const combo = parseKeyCombo(list[0]);
  if (!combo) return "";

  const mods = [];
  if (combo.control) mods.push("Ctrl");
  if (combo.alt) mods.push("Alt");
  if (combo.platform) mods.push("Cmd");

  let keyText = combo.key;
  if (combo.shift && keyText.length === 1 && keyText >= "a" && keyText <= "z") {
    keyText = keyText.toUpperCase();
  } else {
    if (combo.shift) mods.push("Shift");
    if (keyText === "enter") keyText = "Enter";
    else if (keyText === "escape") keyText = "Esc";
    else if (keyText === "up") keyText = "↑";
    else if (keyText === "down") keyText = "↓";
    else if (keyText === "left") keyText = "←";
    else if (keyText === "right") keyText = "→";
  }

  return mods.length ? `${mods.join("+")}+${keyText}` : keyText;
}
