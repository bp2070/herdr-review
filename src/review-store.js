import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  addComment,
  addCommentToDocument,
  emptyReviewDocument,
  deleteThreadFromDocument,
  parseReviewDocument,
  pruneCleanState,
  pruneCleanStateInDocument,
  removeTopicFromDocument,
  serializeReviewDocument,
  setThreadStatusInDocument,
  upsertTopics,
} from "../mods/review/model.js";
import {
  captureAutoDiffHunk,
  readDirtyPathsSet,
  readHeadSha,
  resolveGitPaths,
  resolveRepoRelativePath,
} from "./git-context.js";

export { resolveGitPaths, resolveRepoRelativePath } from "./git-context.js";

const mutationQueues = new Map();

async function readTextIfExists(filePath) {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return "";
    throw error;
  }
}

async function writeAtomic(filePath, content) {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const temporary = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`);
  await fs.writeFile(temporary, content, "utf8");
  try {
    await fs.rename(temporary, filePath);
  } catch (error) {
    if (error?.code === "EPERM" || error?.code === "EACCES") {
      await fs.writeFile(filePath, content, "utf8");
      await fs.unlink(temporary).catch(() => {});
      return;
    }
    await fs.unlink(temporary).catch(() => {});
    throw error;
  }
}

/**
 * Serialize mutations in this process. Before replacing the file, re-read it and
 * retry the transform when another process (for example the Herdr pane) changed
 * it. This optimistic CAS loop avoids clobbering a concurrent pane write.
 */
async function mutateReviewStore(reviewFile, transform) {
  const previous = mutationQueues.get(reviewFile) ?? Promise.resolve();
  const mutation = previous.catch(() => {}).then(async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const raw = await readTextIfExists(reviewFile);
      const result = await transform(raw);
      if (!result.write || result.text === raw) return result;
      if ((await readTextIfExists(reviewFile)) !== raw) continue;
      await writeAtomic(reviewFile, result.text);
      return result;
    }
    throw new Error("Review state changed repeatedly; please retry the mutation.");
  });
  mutationQueues.set(reviewFile, mutation);
  try {
    return await mutation;
  } finally {
    if (mutationQueues.get(reviewFile) === mutation) mutationQueues.delete(reviewFile);
  }
}

function pruneDocument(raw, dirtyPaths, headSha) {
  return pruneCleanStateInDocument(raw, dirtyPaths, { dropResolvedThreads: true, headSha });
}

function isReviewDocStale(doc, dirtyPaths, headSha) {
  if (!dirtyPaths) return false;
  const headChanged = Boolean(headSha && doc.headSha && headSha !== doc.headSha);
  const hasCleanTopicFiles = doc.topics.some((topic) =>
    topic.files.some((file) => !dirtyPaths.has(file.filePath)),
  );
  const hasStaleEmptyState =
    dirtyPaths.size === 0 &&
    Boolean(
      doc.headSha ||
        doc.overview ||
        doc.suggestedCommit ||
        doc.topics.length ||
        doc.threads.some((thread) => thread.status === "resolved"),
    );
  return headChanged || hasCleanTopicFiles || hasStaleEmptyState;
}

export async function readReviewState({ cwd = process.cwd() } = {}) {
  const { repoRoot, gitDir, reviewFile } = resolveGitPaths(cwd);
  const raw = await readTextIfExists(reviewFile);
  const dirtyPaths = readDirtyPathsSet(repoRoot);
  const headSha = readHeadSha(repoRoot);
  const dirtyFiles = dirtyPaths ? [...dirtyPaths] : [];
  if (!raw.trim()) return { repoRoot, gitDir, reviewFile, headSha, dirtyFiles, doc: emptyReviewDocument() };

  const doc = parseReviewDocument(raw);
  if (!isReviewDocStale(doc, dirtyPaths, headSha)) {
    return { repoRoot, gitDir, reviewFile, headSha, dirtyFiles, doc };
  }

  const pruned = await mutateReviewStore(reviewFile, async (current) => {
    // Re-check staleness after waiting for earlier mutations; never call readReviewState in this queue.
    const currentDoc = parseReviewDocument(current);
    if (!isReviewDocStale(currentDoc, dirtyPaths, headSha)) {
      return { write: false, doc: currentDoc, text: current };
    }
    const result = pruneDocument(current, dirtyPaths, headSha);
    return { write: true, ...result };
  });
  return { repoRoot, gitDir, reviewFile, headSha, dirtyFiles, doc: pruned.doc };
}

export async function upsertReviewTopics({
  cwd = process.cwd(), topics = [], overview, suggestedCommit, replaceAll = false, agentName = "pi", autoHunk = true,
} = {}) {
  const { repoRoot, reviewFile } = resolveGitPaths(cwd);
  const headSha = readHeadSha(repoRoot);
  const dirtyPaths = readDirtyPathsSet(repoRoot);
  const ignoredCleanSet = new Set();
  // Diff capture can invoke Git repeatedly, so complete it before acquiring the mutation queue.
  const normalizedTopics = topics.map((topic) => ({
    ...topic,
    agentName: topic.agentName || agentName,
    files: (Array.isArray(topic.files) ? topic.files : []).map((rawFile) => {
      const file = typeof rawFile === "string" ? { filePath: rawFile } : { ...rawFile };
      const filePath = resolveRepoRelativePath(file.filePath, cwd, repoRoot);
      if (!filePath) return null;
      if (dirtyPaths && !dirtyPaths.has(filePath)) {
        ignoredCleanSet.add(filePath);
        return null;
      }
      const diffHunk = file.diffHunk || (autoHunk ? captureAutoDiffHunk(repoRoot, filePath) : "");
      return { ...file, filePath, ...(diffHunk ? { diffHunk } : {}) };
    }).filter(Boolean),
  }));
  const overviewInput = typeof overview === "string" ? { text: overview, agentName } : overview && { ...overview, agentName: overview.agentName || agentName };
  const commitInput = suggestedCommit && typeof suggestedCommit === "object"
    ? { ...suggestedCommit, agentName: suggestedCommit.agentName || agentName }
    : suggestedCommit;
  const result = await mutateReviewStore(reviewFile, async (raw) => {
    const parsed = parseReviewDocument(raw);
    const baseDoc = raw.trim() && !replaceAll && dirtyPaths
      ? pruneCleanState(parsed, dirtyPaths, { dropResolvedThreads: true, headSha }).doc
      : parsed;
    const updated = upsertTopics(baseDoc, {
      topics: normalizedTopics, overview: overviewInput, suggestedCommit: commitInput, headSha, replaceAll,
      nowIso: new Date().toISOString(), createId: () => `tpc-${randomUUID().slice(0, 8)}`,
    });
    return { write: true, ...updated, text: serializeReviewDocument(updated.doc) };
  });
  return { repoRoot, reviewFile, headSha, dirtyFiles: dirtyPaths ? [...dirtyPaths] : [], ignoredCleanFiles: [...ignoredCleanSet], upserted: result.upserted, doc: result.doc };
}

export async function removeReviewTopic({ cwd = process.cwd(), id } = {}) {
  if (!id) throw new Error("Topic id is required.");
  const { repoRoot, reviewFile } = resolveGitPaths(cwd);
  const result = await mutateReviewStore(reviewFile, async (raw) => {
    const updated = removeTopicFromDocument(raw, id);
    return { write: updated.removed > 0, ...updated };
  });
  return { repoRoot, reviewFile, removed: result.removed, doc: result.doc };
}

export async function addReviewComment({ cwd = process.cwd(), filePath = "", ...comment } = {}) {
  const { repoRoot, reviewFile } = resolveGitPaths(cwd);
  const normalizedPath = filePath ? resolveRepoRelativePath(filePath, cwd, repoRoot) : "";
  const result = await mutateReviewStore(reviewFile, async (raw) => {
    const updated = addCommentToDocument(raw, { ...comment, filePath: normalizedPath }, {
      nowIso: new Date().toISOString(), createId: () => `t-${randomUUID().slice(0, 8)}`,
    });
    return { write: true, ...updated };
  });
  return { repoRoot, reviewFile, thread: result.thread, doc: result.doc };
}

export async function updateReviewThreadStatus({ cwd = process.cwd(), threadId, status } = {}) {
  const { repoRoot, reviewFile } = resolveGitPaths(cwd);
  const result = await mutateReviewStore(reviewFile, async (raw) => {
    const updated = setThreadStatusInDocument(raw, threadId, status, new Date().toISOString());
    return { write: updated.updated, ...updated };
  });
  return { repoRoot, reviewFile, updated: result.updated, doc: result.doc };
}

export async function deleteReviewThread({ cwd = process.cwd(), threadId } = {}) {
  const { repoRoot, reviewFile } = resolveGitPaths(cwd);
  const result = await mutateReviewStore(reviewFile, async (raw) => {
    const updated = deleteThreadFromDocument(raw, threadId);
    return { write: updated.removed > 0, ...updated };
  });
  return { repoRoot, reviewFile, removed: result.removed, doc: result.doc };
}

export async function replyToReviewThreads({ cwd = process.cwd(), agentName = "pi", replies = [] } = {}) {
  if (!Array.isArray(replies) || replies.length === 0) return { updatedIds: [] };
  const { reviewFile } = resolveGitPaths(cwd);
  const result = await mutateReviewStore(reviewFile, async (raw) => {
    let doc = parseReviewDocument(raw);
    const updatedIds = [];
    const nowIso = new Date().toISOString();
    for (const reply of replies) {
      const saved = addComment(
        doc,
        {
          threadId: reply.threadId,
          author: agentName,
          role: "agent",
          body: reply.body,
          status: reply.status || "addressed",
        },
        { nowIso, createId: () => `t-${randomUUID().slice(0, 8)}` },
      );
      doc = saved.doc;
      updatedIds.push(saved.thread.id);
    }
    return { write: true, updatedIds, doc, text: serializeReviewDocument(doc) };
  });
  return { updatedIds: result.updatedIds };
}

export async function pruneOrClearReviewState({ cwd = process.cwd(), pruneClean = false } = {}) {
  const { repoRoot, reviewFile } = resolveGitPaths(cwd);
  const dirtyPaths = pruneClean ? readDirtyPathsSet(repoRoot) : null;
  const headSha = pruneClean ? readHeadSha(repoRoot) : null;
  const result = await mutateReviewStore(reviewFile, async (raw) => {
    if (!pruneClean) {
      const doc = emptyReviewDocument();
      return { write: true, text: serializeReviewDocument(doc), doc };
    }
    if (!dirtyPaths) throw new Error("Unable to read Git status.");
    const updated = pruneDocument(raw, dirtyPaths, headSha);
    return { write: true, ...updated };
  });
  return { repoRoot, reviewFile, removedTopics: result.removedTopics, removedThreads: result.removedThreads, doc: result.doc };
}
