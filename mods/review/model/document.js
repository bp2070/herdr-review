// ReviewDocument schema normalizers, empty document factory, and JSON parse/serialize boundary.
import { normalizeRepoPath } from "./workspace.js";

export const VALID_THREAD_STATUSES = new Set(["draft", "open", "addressed", "resolved"]);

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

export function normalizeHeadSha(raw) {
  const sha = String(raw ?? "").trim();
  return sha || null;
}

function normalizeReviewedFiles(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [key, val] of Object.entries(raw)) {
    const filePath = normalizeRepoPath(key);
    if (!filePath || !val || typeof val !== "object") continue;
    const rawStatSig = typeof val.statSig === "string" ? val.statSig : "";
    const statSig = rawStatSig.trim() ? rawStatSig : "";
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

export function normalizeReviewDocument(raw) {
  if (!raw || typeof raw !== "object") return emptyReviewDocument();
  const topics = [];
  const seenTopics = new Set();
  const rawTopics = Array.isArray(raw.topics) ? raw.topics : [];
  for (let i = 0; i < rawTopics.length; i++) {
    const t = normalizeTopic(rawTopics[i], `tpc-${i + 1}`, i + 1);
    if (!t || seenTopics.has(t.id)) continue;
    seenTopics.add(t.id);
    topics.push(t);
  }
  topics.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || Date.parse(a.timestamp) - Date.parse(b.timestamp));

  const threads = [];
  const seenThreads = new Set();
  const rawThreads = Array.isArray(raw.threads) ? raw.threads : [];
  for (let i = 0; i < rawThreads.length; i++) {
    const th = normalizeThread(rawThreads[i], `t-${i + 1}`);
    if (!th || seenThreads.has(th.id)) continue;
    seenThreads.add(th.id);
    threads.push(th);
  }

  return {
    version: 2,
    headSha: normalizeHeadSha(raw.headSha),
    overview: normalizeOverview(raw.overview),
    suggestedCommit: normalizeSuggestedCommit(raw.suggestedCommit),
    topics,
    threads,
    reviewedFiles: normalizeReviewedFiles(raw.reviewedFiles),
  };
}

export function parseReviewDocument(jsonText) {
  const source = String(jsonText ?? "").trim();
  if (!source) return emptyReviewDocument();
  try {
    return normalizeReviewDocument(JSON.parse(source));
  } catch {
    return emptyReviewDocument();
  }
}

export function serializeReviewDocument(doc) {
  const normalized = normalizeReviewDocument(doc ?? emptyReviewDocument());
  return `${JSON.stringify(normalized, null, 2)}\n`;
}
