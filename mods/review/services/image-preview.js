// Image preview loading service for the Review pane.
// Keep free of GPUI element builders.
import { appHome, checking, exec } from "herdr";
import { isImageFilePath, joinPosixPath } from "../model.js";

/**
 * Load Before (HEAD) and After (working tree) image preview assets into `pane.imagePreviewCache`.
 * @param {any} pane
 * @param {string} filePath
 * @param {string} [expectedCtx]
 */
export async function loadImagePreview(pane, filePath, expectedCtx = pane.contextKey) {
  if (checking() || !isImageFilePath(filePath)) return;
  const file = pane.files.find((f) => f.path === filePath);
  if (!file || !pane.root) return;

  if (pane.on) {
    pane.imagePreviewCache.set(filePath, {
      loading: false,
      before: null,
      after: null,
      error: "Image preview is only available for local repositories.",
    });
    return;
  }

  pane.imagePreviewCache.set(filePath, {
    loading: true,
    before: null,
    after: null,
    error: "",
  });

  try {
    const homeDir = appHome();
    const workerPath = joinPosixPath(homeDir, "mods/review/services/image-preview-worker.mjs");
    const payload = JSON.stringify({
      root: pane.root,
      appHome: homeDir,
      filePath: file.path,
      origPath: file.origPath || null,
      status: file.status,
      fresh: Boolean(file.fresh),
      hasHead: Boolean(pane.hasHead),
    });
    const res = await exec("node", [workerPath, payload], { cwd: pane.root, timeout: 15000 });
    if (pane.contextKey !== expectedCtx) return;

    if (res.code !== 0) {
      pane.imagePreviewCache.set(filePath, {
        loading: false,
        before: null,
        after: null,
        error: (res.stderr || res.stdout || "Could not load image preview.").trim(),
      });
      return;
    }

    const parsed = JSON.parse(res.stdout || "{}");
    pane.imagePreviewCache.set(filePath, {
      loading: false,
      before: parsed.before ?? null,
      after: parsed.after ?? null,
      error: parsed.error || "",
    });
  } catch (err) {
    if (pane.contextKey === expectedCtx) {
      pane.imagePreviewCache.set(filePath, {
        loading: false,
        before: null,
        after: null,
        error: String(err?.message ?? err),
      });
    }
  }
}
