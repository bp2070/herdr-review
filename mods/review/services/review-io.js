// Git read-only runner, atomic/remote herdr-review.json mutator, review.json loader, and folder watch manager.
// Keep free of GPUI element builders.
import {
  agents,
  appHome,
  exec,
  readTextFile,
  watchFolder,
  writeTextFile,
} from "herdr";
import { GIT_READ_ARGS, parseReviewSettings } from "../model.js";

/**
 * Execute a read-only Git command with GIT_READ_ARGS prefixed so watchFolder never loops on .git/index.
 * @param {string[]} args
 * @param {{ cwd?: string | null, on?: string | null }} [opts]
 */
export function gitRead(args, { cwd, on = null } = {}) {
  return exec("git", [...GIT_READ_ARGS, ...args], { cwd, on });
}

/**
 * Return live Herdr agents in the given space, falling back to all agents when none match.
 * @param {string | null | undefined} spaceId
 */
export function spaceAgents(spaceId) {
  const all = agents() ?? [];
  const inSpace = spaceId ? all.filter((a) => a.space === spaceId) : all;
  return inSpace.length > 0 ? inSpace : all;
}

/**
 * Atomically read-modify-write herdr-review.json locally (with CAS retry) or over a remote Herdr machine.
 * @template T
 * @param {string | null | undefined} reviewPath
 * @param {string | null | undefined} on
 * @param {(existingText: string) => T & { text: string }} mutator
 * @returns {Promise<T & { text: string }>}
 */
export async function mutateReviewFile(reviewPath, on, mutator) {
  if (!reviewPath) throw new Error("Git directory is not available.");
  for (let attempt = 0; attempt < 3; attempt++) {
    const existing = await readTextFile(reviewPath, { on }).catch(() => null);
    const result = mutator(existing ?? "");
    if (!on) {
      try {
        await writeTextFile(reviewPath, result.text, existing);
        return result;
      } catch (err) {
        if (attempt === 2) throw err;
      }
    } else {
      const b64 = btoa(unescape(encodeURIComponent(result.text)));
      const remoteWrite = await exec(
        "sh",
        ["-c", `printf %s "$1" | base64 -d > "$2"`, "sh", b64, reviewPath],
        { on },
      ).catch(() => ({ code: 1 }));
      if (remoteWrite.code !== 0) {
        const ps = await exec(
          "powershell.exe",
          [
            "-NoProfile",
            "-Command",
            `[IO.File]::WriteAllBytes($args[1], [Convert]::FromBase64String($args[0]))`,
            b64,
            reviewPath,
          ],
          { on },
        );
        if (ps.code !== 0) throw new Error(ps.stderr || "Could not write remote review file.");
      }
      return result;
    }
  }
  throw new Error("Concurrent update conflict writing herdr-review.json.");
}

/**
 * Load and parse ~/.config/herdr-app/review.json keybinding overrides.
 */
export async function readReviewSettingsFile() {
  const raw = await readTextFile(`${appHome()}/review.json`).catch(() => null);
  return parseReviewSettings(raw ?? "");
}

/**
 * Return true when every changed path reported by watchFolder is herdr-review.json (or its atomic temp file).
 * @param {string[]} changedPaths
 */
export function isReviewDocOnlyWatchBatch(changedPaths = []) {
  if (!Array.isArray(changedPaths) || changedPaths.length === 0) return false;
  return changedPaths.every((p) => {
    const norm = String(p ?? "").replace(/\\/g, "/");
    return /(?:^|\/)herdr-review\.json(?:\.[^/]*\.tmp)?$/i.test(norm);
  });
}

/**
 * Manage watchFolder handles for a repository root and optional separate gitDir (linked worktrees).
 * @param {(cx: any, opts?: { reviewDocOnly?: boolean }) => void} onChange
 */
export function createFolderWatchManager(onChange) {
  let watches = [];
  let watchedKey = "";

  function stop() {
    for (const w of watches) {
      try {
        w.cancel();
      } catch {
        // Ignore settled watch handles
      }
    }
    watches = [];
    watchedKey = "";
  }

  /**
   * @param {string | null} root
   * @param {string | null} gitDir
   * @param {string | null} on
   * @param {any} cx
   */
  function start(root, gitDir, on, cx) {
    if (on || !root) {
      stop();
      return;
    }
    const nextKey = `${root}\0${gitDir || ""}`;
    if (watchedKey === nextKey) return;
    stop();
    watchedKey = nextKey;

    const dirs = [root];
    if (gitDir) {
      const normRoot = root.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
      const normGit = gitDir.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
      if (normGit !== normRoot && !normGit.startsWith(`${normRoot}/`)) {
        dirs.push(gitDir);
      }
    }

    for (const dir of dirs) {
      cx.spawn(async (cx) => {
        try {
          while (watchedKey === nextKey) {
            const w = watchFolder(dir);
            watches.push(w);
            const changed = await w;
            watches = watches.filter((item) => item !== w);
            if (!changed.length || watchedKey !== nextKey) break;
            const reviewDocOnly = isReviewDocOnlyWatchBatch(changed);
            await cx.sleep(110);
            if (watchedKey === nextKey) onChange(cx, { reviewDocOnly });
          }
        } catch {
          if (watchedKey === nextKey) watchedKey = "";
        }
      });
    }
  }

  return { start, stop };
}
