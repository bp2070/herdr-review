#!/usr/bin/env node
// Local Node helper invoked by mods/review/services/image-preview.js to stage Before (HEAD)
// and After (working tree) image previews inside <appHome>/data/review-previews/ so GPUI's
// image() loader can display them with content-addressed cache busting and natural dimensions.
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GIT_READ_ARGS } from "../model/constants.js";
import { getImageExtension, parseImageDimensions } from "../model/image.js";

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_CACHED_FILES = 80;
const PREVIEW_REL_DIR = "data/review-previews";

function prunePreviewDir(dirPath) {
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => {
        const full = path.join(dirPath, d.name);
        const st = fs.statSync(full);
        return { full, mtimeMs: st.mtimeMs };
      });
    if (entries.length <= MAX_CACHED_FILES) return;
    entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const old of entries.slice(MAX_CACHED_FILES)) {
      try { fs.unlinkSync(old.full); } catch { /* ignore */ }
    }
  } catch {
    // Ignore cache pruning errors
  }
}

function stageBuffer(buf, ext, previewDir) {
  if (!buf || buf.length === 0) return null;
  if (buf.length > MAX_IMAGE_BYTES) {
    return { error: "Image exceeds 20 MB preview limit", bytes: buf.length };
  }
  const safeExt = ext || "bin";
  const hash = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 16);
  const fileName = `${hash}.${safeExt}`;
  const fullPath = path.join(previewDir, fileName);
  if (!fs.existsSync(fullPath)) {
    const tmpPath = `${fullPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, buf);
    try {
      fs.renameSync(tmpPath, fullPath);
    } catch {
      try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    }
  } else {
    try {
      const now = new Date();
      fs.utimesSync(fullPath, now, now);
    } catch {
      // Ignore utimes errors
    }
  }
  const dims = parseImageDimensions(buf, safeExt);
  return {
    relPath: `${PREVIEW_REL_DIR}/${fileName}`,
    bytes: buf.length,
    width: dims?.width ?? null,
    height: dims?.height ?? null,
    ext: safeExt,
  };
}

export function extractImagePreview({
  root,
  appHome,
  filePath,
  origPath = null,
  status = "M",
  fresh = false,
  hasHead = true,
}) {
  if (!root || !appHome || !filePath) {
    return { before: null, after: null, error: "Missing repository or image path." };
  }

  const previewDir = path.join(appHome, "data", "review-previews");
  fs.mkdirSync(previewDir, { recursive: true });

  const afterExt = getImageExtension(filePath);
  const beforePath = origPath || filePath;
  const beforeExt = getImageExtension(beforePath) || afterExt;

  let after = null;
  if (status !== "D") {
    const absAfter = path.join(root, filePath);
    try {
      const stat = fs.statSync(absAfter);
      if (stat.isFile()) {
        if (stat.size > MAX_IMAGE_BYTES) {
          after = { error: "Image exceeds 20 MB preview limit", bytes: stat.size };
        } else {
          const buf = fs.readFileSync(absAfter);
          after = stageBuffer(buf, afterExt, previewDir);
        }
      }
    } catch {
      after = null;
    }
  }

  let before = null;
  if (!fresh && hasHead && status !== "A") {
    try {
      const gitRef = `HEAD:${beforePath.replace(/\\/g, "/")}`;
      const buf = execFileSync("git", [...GIT_READ_ARGS, "show", gitRef], {
        cwd: root,
        maxBuffer: MAX_IMAGE_BYTES + 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      });
      before = stageBuffer(buf, beforeExt, previewDir);
    } catch {
      before = null;
    }
  }

  prunePreviewDir(previewDir);
  return { before, after, error: "" };
}

// CLI entrypoint when executed directly by mods/review/services/image-preview.js
const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  try {
    return (
      fs.realpathSync(process.argv[1]).toLowerCase() ===
      fs.realpathSync(fileURLToPath(import.meta.url)).toLowerCase()
    );
  } catch {
    return (
      path.resolve(process.argv[1]).toLowerCase() ===
      path.resolve(fileURLToPath(import.meta.url)).toLowerCase()
    );
  }
})();

if (isDirectRun) {
  try {
    const payload = JSON.parse(process.argv[2] || "{}");
    const result = extractImagePreview(payload);
    process.stdout.write(JSON.stringify(result));
  } catch (err) {
    process.stdout.write(
      JSON.stringify({ before: null, after: null, error: String(err?.message ?? err) }),
    );
  }
}
