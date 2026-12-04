// Git status/numstat parsing, staging/discard command builders, and unified diff parsing.
import { normalizeRepoPath, splitFilePath } from "./workspace.js";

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
