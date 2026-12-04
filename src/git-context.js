import { execFileSync } from "node:child_process";
import fsSync from "node:fs";
import path from "node:path";
import {
  GIT_READ_ARGS,
  REVIEW_FILENAME,
  buildUntrackedDiffLines,
  normalizeRepoPath,
  parsePorcelainStatusZ,
  sliceUnifiedHunks,
} from "../mods/review/model.js";

/** Execute a read-only Git command without updating the index or fsmonitor state. */
export function runGitRead(args, options = {}) {
  return execFileSync("git", [...GIT_READ_ARGS, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
  });
}

export function safeRealpath(targetPath) {
  const resolved = path.resolve(targetPath);
  try {
    return fsSync.realpathSync.native(resolved);
  } catch {
    const parent = path.dirname(resolved);
    return parent === resolved ? resolved : path.join(safeRealpath(parent), path.basename(resolved));
  }
}

export function resolveRepoRelativePath(rawFilePath, cwd, repoRoot) {
  const raw = String(rawFilePath ?? "").trim();
  if (!raw) return "";
  const realRoot = safeRealpath(repoRoot);
  const realCwd = safeRealpath(cwd);
  const candidate = path.isAbsolute(raw) ? safeRealpath(raw) : safeRealpath(path.resolve(realCwd, raw));
  const relative = path.relative(realRoot, candidate);
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative)
    ? normalizeRepoPath(relative)
    : normalizeRepoPath(raw, realRoot);
}

export function resolveGitPaths(cwd = process.cwd()) {
  const realCwd = safeRealpath(cwd);
  const repoRoot = safeRealpath(runGitRead(["rev-parse", "--show-toplevel"], { cwd: realCwd }).trim());
  const gitDirRaw = runGitRead(["rev-parse", "--path-format=absolute", "--git-dir"], { cwd: repoRoot }).trim();
  const gitDir = safeRealpath(path.resolve(repoRoot, gitDirRaw));
  return { repoRoot, gitDir, reviewFile: path.join(gitDir, REVIEW_FILENAME) };
}

export function readHeadSha(repoRoot) {
  try {
    return runGitRead(["rev-parse", "HEAD"], { cwd: repoRoot, stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch {
    return null;
  }
}

export function readDirtyPathsSet(repoRoot) {
  try {
    const output = runGitRead(["status", "--porcelain=v1", "-z", "--untracked-files=all"], { cwd: repoRoot });
    return new Set(parsePorcelainStatusZ(output, 10000).entries.map((entry) => entry.path));
  } catch {
    return null;
  }
}

export function hasDirtyFiles(repoRoot) {
  const paths = readDirtyPathsSet(repoRoot);
  return Boolean(paths?.size);
}

export function captureAutoDiffHunk(repoRoot, repoRelativePath) {
  for (const extra of [[], ["--cached"]]) {
    try {
      const hunks = sliceUnifiedHunks(
        runGitRead(["diff", ...extra, "--no-ext-diff", "--no-textconv", "--no-color", "-U2", "--", repoRelativePath], {
          cwd: repoRoot,
        }),
      );
      if (hunks.length) return hunks.slice(0, 45).join("\n");
    } catch {
      // A missing or binary diff has no snippet to attach.
    }
  }
  try {
    runGitRead(["ls-files", "--error-unmatch", "--", repoRelativePath], { cwd: repoRoot, stdio: "ignore" });
  } catch {
    try {
      const text = fsSync.readFileSync(path.join(repoRoot, repoRelativePath), "utf8");
      if (!text.includes("\0")) return buildUntrackedDiffLines(text, 25).join("\n");
    } catch {
      // Ignore unreadable untracked files.
    }
  }
  return "";
}

/** Resolve a non-ignored file to its containing repository, if any. */
export function resolveTrackedGitTarget(rawPath, baseCwd = process.cwd()) {
  if (!rawPath || typeof rawPath !== "string") return null;
  const absolutePath = path.isAbsolute(rawPath) ? rawPath : path.resolve(baseCwd, rawPath);
  try {
    const repoRoot = safeRealpath(runGitRead(["rev-parse", "--show-toplevel"], { cwd: path.dirname(absolutePath) }).trim());
    const relativePath = path.relative(repoRoot, safeRealpath(absolutePath)).replace(/\\/g, "/");
    if (!relativePath || relativePath.startsWith("..") || relativePath === ".git" || relativePath.startsWith(".git/")) return null;
    try {
      runGitRead(["check-ignore", "-q", "--", relativePath], { cwd: repoRoot, stdio: "ignore" });
      return null;
    } catch {
      return { repoRoot, filePath: relativePath };
    }
  } catch {
    return null;
  }
}

export function detectAgentName(explicit, { fallback = "pi" } = {}) {
  if (typeof explicit === "string" && explicit.trim()) return explicit.trim();
  if (process.env.PI_SUBAGENT_NAME) return process.env.PI_SUBAGENT_NAME;
  if (process.env.PI_AGENT_NAME) return process.env.PI_AGENT_NAME;
  if (process.env.HERDR_AGENT) return process.env.HERDR_AGENT;
  if (Object.keys(process.env).some((key) => key.startsWith("PI_"))) return "pi";
  if (process.env.CLAUDECODE) return "claude";
  return fallback;
}
