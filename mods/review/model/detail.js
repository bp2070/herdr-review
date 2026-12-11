// Detail review mode helpers: mode resolution, file outline, hunk annotation/stepping, and editor argv.
import { isFileReviewed } from "./reviewed.js";

export function resolveDetailMode({ manualOverride = null, isZoomed = false } = {}) {
  if (manualOverride === "DETAIL") return true;
  if (manualOverride === "COMPACT") return false;
  return Boolean(isZoomed);
}

export function buildDetailFileList({
  topicGroups = [],
  visibleFiles = undefined,
  files = [],
  topics = [],
  threads = [],
  viewMode = "TOPIC",
  filter = "ALL",
  reviewDoc = null,
  diffRowsByPath = null,
} = {}) {
  const fileList = Array.isArray(visibleFiles) ? visibleFiles : files;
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

  for (const file of fileList) {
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

/**
 * Build the flat list of direct-child row descriptors rendered inside the Detail Mode
 * outline scroll container so `ScrollHandle.scroll_to_item(index)` can target every topic
 * header and expanded file row individually.
 */
export function buildDetailOutlineRows({
  topicGroups = [],
  detailEntries = [],
  viewMode = "TOPIC",
  expandedTopics = null,
} = {}) {
  const rows = [];
  if (viewMode === "TOPIC") {
    const entriesByTopic = new Map();
    for (const entry of detailEntries) {
      const list = entriesByTopic.get(entry.topicId) ?? [];
      list.push(entry);
      entriesByTopic.set(entry.topicId, list);
    }
    for (let ti = 0; ti < topicGroups.length; ti++) {
      const group = topicGroups[ti];
      const groupEntries = entriesByTopic.get(group.id) ?? [];
      if (groupEntries.length === 0) continue;
      const isExpanded =
        expandedTopics instanceof Set ? expandedTopics.has(group.id) : true;
      rows.push({
        kind: "topic",
        key: `topic::${group.id}`,
        topicId: group.id,
        group,
        topicIndex: ti,
        entries: groupEntries,
        isExpanded,
        isFirst: rows.length === 0,
      });
      if (isExpanded) {
        for (const entry of groupEntries) {
          rows.push({
            kind: "file",
            key: entry.key,
            entry,
          });
        }
      }
    }
    return rows;
  }

  for (const entry of detailEntries) {
    rows.push({
      kind: "file",
      key: entry.key,
      entry,
    });
  }
  return rows;
}

export function resolveDetailOutlineScrollIndex(outlineRows = [], selectedKey = null) {
  if (!selectedKey || !Array.isArray(outlineRows) || outlineRows.length === 0) return -1;
  const idx = outlineRows.findIndex((row) => row.key === selectedKey);
  if (idx < 0) return -1;
  // When selecting the very first file under the top topic header, reveal index 0 so the header stays in view too.
  if (idx === 1 && outlineRows[0]?.kind === "topic" && outlineRows[1]?.kind === "file") return 0;
  return idx;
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
