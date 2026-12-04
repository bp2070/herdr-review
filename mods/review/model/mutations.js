// Pure ReviewDocument object mutators and JSON-string boundary wrappers.
import { UNATTRIBUTED_TOPIC_ID } from "./constants.js";
import {
  VALID_THREAD_STATUSES,
  normalizeHeadSha,
  normalizeOverview,
  normalizeReviewDocument,
  normalizeReviewMessage,
  normalizeSuggestedCommit,
  normalizeThread,
  normalizeTopic,
  parseReviewDocument,
  serializeReviewDocument,
} from "./document.js";

export function upsertTopics(
  doc,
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
  const current = normalizeReviewDocument(doc);
  const baseList = replaceAll ? [] : [...current.topics];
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

  let nextOverview = current.overview;
  if (overview === null) {
    nextOverview = null;
  } else if (overview !== undefined) {
    nextOverview = normalizeOverview(
      typeof overview === "string"
        ? { text: overview, updatedAt: nowIso }
        : { ...overview, updatedAt: overview.updatedAt || nowIso },
    );
  }

  let nextCommit = current.suggestedCommit;
  if (suggestedCommit === null) {
    nextCommit = null;
  } else if (suggestedCommit !== undefined) {
    nextCommit = normalizeSuggestedCommit(
      typeof suggestedCommit === "string"
        ? { subject: suggestedCommit, updatedAt: nowIso }
        : { ...suggestedCommit, updatedAt: suggestedCommit.updatedAt || nowIso },
    );
  }

  const nextHeadSha = headSha !== undefined ? normalizeHeadSha(headSha) : current.headSha;
  const nextDoc = {
    version: 2,
    headSha: nextHeadSha,
    overview: nextOverview,
    suggestedCommit: nextCommit,
    topics: baseList,
    threads: current.threads,
    reviewedFiles: current.reviewedFiles || {},
  };
  return { upserted, doc: nextDoc };
}

export function upsertTopicsInDocument(docText, options = {}) {
  const res = upsertTopics(parseReviewDocument(docText), options);
  return { ...res, text: serializeReviewDocument(res.doc) };
}

export function removeTopic(doc, topicId) {
  const current = normalizeReviewDocument(doc);
  const nextTopics = current.topics.filter((t) => t.id !== topicId);
  const nextThreads = current.threads.map((t) =>
    t.topicId === topicId && t.filePath ? { ...t, topicId: undefined } : t,
  );
  return {
    removed: current.topics.length - nextTopics.length,
    doc: { ...current, topics: nextTopics, threads: nextThreads },
  };
}

export function removeTopicFromDocument(docText, topicId) {
  const res = removeTopic(parseReviewDocument(docText), topicId);
  return { ...res, text: serializeReviewDocument(res.doc) };
}

export function addComment(
  doc,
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

  const current = normalizeReviewDocument(doc);
  const threads = [...current.threads];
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

  return {
    thread: targetThread,
    doc: { ...current, threads },
  };
}

export function addCommentToDocument(docText, comment = {}, options = {}) {
  const res = addComment(parseReviewDocument(docText), comment, options);
  return { ...res, text: serializeReviewDocument(res.doc) };
}

export function setThreadStatus(doc, threadId, status, nowIso = new Date().toISOString()) {
  if (!VALID_THREAD_STATUSES.has(status)) throw new Error(`Invalid thread status: ${status}`);
  const current = normalizeReviewDocument(doc);
  let updated = false;
  const threads = current.threads.map((t) => {
    if (t.id !== threadId) return t;
    updated = true;
    return { ...t, status, updatedAt: nowIso };
  });
  return {
    updated,
    doc: { ...current, threads },
  };
}

export function setThreadStatusInDocument(docText, threadId, status, nowIso = new Date().toISOString()) {
  const res = setThreadStatus(parseReviewDocument(docText), threadId, status, nowIso);
  return { ...res, text: serializeReviewDocument(res.doc) };
}

export function deleteThread(doc, threadId) {
  const current = normalizeReviewDocument(doc);
  const threads = current.threads.filter((t) => t.id !== threadId);
  return {
    removed: current.threads.length - threads.length,
    doc: { ...current, threads },
  };
}

export function deleteThreadFromDocument(docText, threadId) {
  const res = deleteThread(parseReviewDocument(docText), threadId);
  return { ...res, text: serializeReviewDocument(res.doc) };
}

export function promoteDraftThreads(doc, nowIso = new Date().toISOString()) {
  const current = normalizeReviewDocument(doc);
  let promotedCount = 0;
  const threads = current.threads.map((t) => {
    if (t.status !== "draft") return t;
    promotedCount += 1;
    return { ...t, status: "open", updatedAt: nowIso };
  });
  return {
    promotedCount,
    openThreads: threads.filter((t) => t.status === "open"),
    doc: { ...current, threads },
  };
}

export function promoteDraftThreadsToOpen(docText, nowIso = new Date().toISOString()) {
  const res = promoteDraftThreads(parseReviewDocument(docText), nowIso);
  return { ...res, text: serializeReviewDocument(res.doc) };
}

export function pruneCleanState(
  doc,
  dirtyPathsSet,
  { dropResolvedThreads = true, resetSummary = false, headSha = undefined } = {},
) {
  const current = normalizeReviewDocument(doc);
  const keep = dirtyPathsSet instanceof Set ? dirtyPathsSet : new Set(dirtyPathsSet ?? []);

  const topics = [];
  let removedTopics = 0;
  for (const t of current.topics) {
    const remainingFiles = t.files.filter((f) => keep.has(f.filePath));
    if (remainingFiles.length > 0) {
      topics.push({ ...t, files: remainingFiles });
    } else {
      removedTopics += 1;
    }
  }

  const incomingHeadSha = headSha !== undefined ? normalizeHeadSha(headSha) : null;
  const headChanged = Boolean(incomingHeadSha && current.headSha && incomingHeadSha !== current.headSha);

  const survivingTopicIds = new Set(topics.map((t) => t.id));
  const threads = current.threads.filter((t) => {
    if (keep.size === 0) return false;
    if (t.status === "resolved" && dropResolvedThreads) return false;
    if (headChanged && t.status === "addressed") return false;
    if (t.filePath && !keep.has(t.filePath)) return false;
    if (t.topicId && t.topicId !== UNATTRIBUTED_TOPIC_ID && !survivingTopicIds.has(t.topicId)) return false;
    return true;
  });

  const clearSummary =
    resetSummary ||
    headChanged ||
    keep.size === 0 ||
    removedTopics > 0 ||
    (current.topics.length > 0 && topics.length === 0);

  const reviewedFiles = {};
  if (!headChanged && keep.size > 0) {
    for (const [fp, entry] of Object.entries(current.reviewedFiles || {})) {
      if (keep.has(fp)) reviewedFiles[fp] = entry;
    }
  }

  const nextDoc = {
    version: 2,
    headSha: keep.size === 0 ? null : (incomingHeadSha ?? current.headSha),
    overview: clearSummary ? null : current.overview,
    suggestedCommit: clearSummary ? null : current.suggestedCommit,
    topics,
    threads,
    reviewedFiles,
  };
  return {
    headChanged,
    removedTopics,
    removedThreads: current.threads.length - threads.length,
    doc: nextDoc,
  };
}

export function pruneCleanStateInDocument(docText, dirtyPathsSet, options = {}) {
  const res = pruneCleanState(parseReviewDocument(docText), dirtyPathsSet, options);
  return { ...res, text: serializeReviewDocument(res.doc) };
}

export function hasStaleReviewState(doc, dirtyPathsSet, headSha = undefined) {
  if (!doc || !dirtyPathsSet) return false;
  const keep = dirtyPathsSet instanceof Set ? dirtyPathsSet : new Set(dirtyPathsSet);
  const incomingHeadSha = headSha !== undefined ? normalizeHeadSha(headSha) : null;
  if (incomingHeadSha && doc.headSha && incomingHeadSha !== doc.headSha) return true;
  if (doc.topics.some((t) => t.files.some((f) => !keep.has(f.filePath)))) return true;
  const activeTopicIds = new Set(
    doc.topics.filter((t) => t.files.some((f) => keep.has(f.filePath))).map((t) => t.id),
  );
  if (
    doc.threads.some(
      (t) =>
        (t.filePath && !keep.has(t.filePath)) ||
        (t.topicId && t.topicId !== UNATTRIBUTED_TOPIC_ID && !activeTopicIds.has(t.topicId)),
    )
  ) {
    return true;
  }
  if (
    keep.size === 0 &&
    Boolean(doc.headSha || doc.overview || doc.suggestedCommit || doc.topics.length > 0 || doc.threads.length > 0)
  ) {
    return true;
  }
  return false;
}
