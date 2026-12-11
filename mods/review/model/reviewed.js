// Reviewed-file stat signatures, diff content hashing, and reviewed-state helpers.
import { normalizeReviewDocument, parseReviewDocument, serializeReviewDocument } from "./document.js";
import { normalizeRepoPath } from "./workspace.js";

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
  if (entry.statSig && statSig && entry.statSig !== statSig && entry.statSig !== statSig.trim()) {
    return false;
  }
  if (Array.isArray(diffRows) && diffRows.length > 0 && entry.diffHash) {
    const currentHash = computeDiffContentHash(diffRows);
    if (currentHash && entry.diffHash !== currentHash) return false;
  }
  return true;
}

export function setFileReviewed(
  doc,
  filePath,
  reviewed,
  { statSig = "", diffHash = "", nowIso = new Date().toISOString() } = {},
) {
  const cleanPath = normalizeRepoPath(filePath);
  if (!cleanPath) throw new Error("filePath is required.");
  const current = normalizeReviewDocument(doc);
  const reviewedFiles = { ...(current.reviewedFiles || {}) };
  if (reviewed) {
    reviewedFiles[cleanPath] = {
      ...(statSig ? { statSig } : {}),
      ...(diffHash ? { diffHash } : {}),
      reviewedAt: nowIso,
    };
  } else {
    delete reviewedFiles[cleanPath];
  }
  return {
    reviewed: Boolean(reviewed),
    doc: { ...current, reviewedFiles },
  };
}

export function setFileReviewedInDocument(docText, filePath, reviewed, options = {}) {
  const res = setFileReviewed(parseReviewDocument(docText), filePath, reviewed, options);
  return {
    ...res,
    text: serializeReviewDocument(res.doc),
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
