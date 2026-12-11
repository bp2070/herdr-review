// Pure image format detection, header dimension parsing, aspect-ratio fitting, and byte formatting.
// Keep free of Herdr, GPUI, and Node-specific imports.

export const IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "bmp",
  "ico",
  "svg",
]);

/**
 * Return the lowercase file extension without a leading dot, or "" when absent.
 * @param {string | null | undefined} filePath
 * @returns {string}
 */
export function getImageExtension(filePath) {
  const raw = String(filePath ?? "").trim();
  const slash = Math.max(raw.lastIndexOf("/"), raw.lastIndexOf("\\"));
  const name = slash >= 0 ? raw.slice(slash + 1) : raw;
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return "";
  return name.slice(dot + 1).toLowerCase();
}

/**
 * Return true if the file path has a GPUI-previewable image extension.
 * @param {string | null | undefined} filePath
 * @returns {boolean}
 */
export function isImageFilePath(filePath) {
  return IMAGE_EXTENSIONS.has(getImageExtension(filePath));
}

/**
 * Return true if the file path is an SVG (which supports both image preview and text diff).
 * @param {string | null | undefined} filePath
 * @returns {boolean}
 */
export function isSvgFilePath(filePath) {
  return getImageExtension(filePath) === "svg";
}

function readU16BE(b, off) {
  return (b[off] << 8) | b[off + 1];
}

function readU16LE(b, off) {
  return b[off] | (b[off + 1] << 8);
}

function readU32BE(b, off) {
  return ((b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3]) >>> 0;
}

function readI32LE(b, off) {
  return b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24);
}

function parseSvgNumericAttr(tag, attr) {
  const re = new RegExp(`\\b${attr}\\s*=\\s*["']\\s*([0-9]+(?:\\.[0-9]+)?)\\s*(?:px)?\\s*["']`, "i");
  const m = tag.match(re);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

function parseSvgDimensions(bytes) {
  const sampleLen = Math.min(bytes.length, 4096);
  let text = "";
  for (let i = 0; i < sampleLen; i++) {
    text += String.fromCharCode(bytes[i]);
  }
  const tagMatch = text.match(/<svg\b[^>]*>/i);
  if (!tagMatch) return null;
  const tag = tagMatch[0];
  const w = parseSvgNumericAttr(tag, "width");
  const h = parseSvgNumericAttr(tag, "height");
  if (w && h) return { width: w, height: h };

  const vb = tag.match(/\bviewBox\s*=\s*["']\s*[+-]?[0-9.]+\s+[+-]?[0-9.]+\s+([0-9.]+)\s+([0-9.]+)\s*["']/i);
  if (vb) {
    const vw = Number(vb[1]);
    const vh = Number(vb[2]);
    if (Number.isFinite(vw) && Number.isFinite(vh) && vw > 0 && vh > 0) {
      return { width: Math.round(vw), height: Math.round(vh) };
    }
  }
  return null;
}

/**
 * Parse natural pixel dimensions from common image file headers.
 * @param {Uint8Array | null | undefined} bytes
 * @param {string} [ext]
 * @returns {{ width: number, height: number } | null}
 */
export function parseImageDimensions(bytes, ext = "") {
  if (!bytes || bytes.length < 4) return null;
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const normExt = String(ext || "").toLowerCase();

  if (normExt === "svg") {
    return parseSvgDimensions(b);
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width/height at offsets 16 and 20
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const width = readU32BE(b, 16);
    const height = readU32BE(b, 20);
    return width > 0 && height > 0 ? { width, height } : null;
  }

  // GIF: "GIF87a" or "GIF89a"
  if (b.length >= 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
    const width = readU16LE(b, 6);
    const height = readU16LE(b, 8);
    return width > 0 && height > 0 ? { width, height } : null;
  }

  // BMP: "BM"
  if (b.length >= 26 && b[0] === 0x42 && b[1] === 0x4d) {
    const width = Math.abs(readI32LE(b, 18));
    const height = Math.abs(readI32LE(b, 22));
    return width > 0 && height > 0 ? { width, height } : null;
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    b.length >= 30 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) {
    const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (chunk === "VP8X" && b.length >= 30) {
      const width = 1 + (b[24] | (b[25] << 8) | (b[26] << 16));
      const height = 1 + (b[27] | (b[28] << 8) | (b[29] << 16));
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (chunk === "VP8 " && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
      const width = readU16LE(b, 26) & 0x3fff;
      const height = readU16LE(b, 28) & 0x3fff;
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (chunk === "VP8L" && b.length >= 25 && b[20] === 0x2f) {
      const bits = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      return width > 0 && height > 0 ? { width, height } : null;
    }
  }

  // JPEG: FF D8
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 < b.length) {
      if (b[offset] !== 0xff) break;
      while (offset < b.length && b[offset] === 0xff) offset += 1;
      if (offset >= b.length) break;
      const marker = b[offset];
      offset += 1;
      if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > b.length) break;
      const segLen = readU16BE(b, offset);
      if (segLen < 2 || offset + segLen > b.length) break;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && segLen >= 7) {
        const height = readU16BE(b, offset + 3);
        const width = readU16BE(b, offset + 5);
        return width > 0 && height > 0 ? { width, height } : null;
      }
      offset += segLen;
    }
  }

  // ICO: 00 00 01 00
  if (b.length >= 22 && b[0] === 0x00 && b[1] === 0x00 && b[2] === 0x01 && b[3] === 0x00) {
    const count = readU16LE(b, 4);
    let best = null;
    for (let i = 0; i < count && 6 + (i + 1) * 16 <= b.length; i++) {
      const entryOff = 6 + i * 16;
      const w = b[entryOff] === 0 ? 256 : b[entryOff];
      const h = b[entryOff + 1] === 0 ? 256 : b[entryOff + 1];
      if (!best || w * h > best.width * best.height) {
        best = { width: w, height: h };
      }
    }
    return best;
  }

  // Fallback SVG sniff if extension was omitted
  if (b[0] === 0x3c) {
    return parseSvgDimensions(b);
  }

  return null;
}

/**
 * Fit an image's natural dimensions inside maxW x maxH while preserving aspect ratio
 * and avoiding upscaling small images (unless upscaling tiny vector icons is unnecessary).
 * @param {number | null | undefined} width
 * @param {number | null | undefined} height
 * @param {number} maxW
 * @param {number} maxH
 * @returns {{ width: number, height: number }}
 */
export function fitImageDimensions(width, height, maxW = 360, maxH = 260) {
  const safeMaxW = Math.max(32, Math.round(maxW));
  const safeMaxH = Math.max(32, Math.round(maxH));
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return {
      width: Math.min(safeMaxW, 240),
      height: Math.min(safeMaxH, 180),
    };
  }
  const scale = Math.min(1, safeMaxW / width, safeMaxH / height);
  return {
    width: Math.max(16, Math.round(width * scale)),
    height: Math.max(16, Math.round(height * scale)),
  };
}

/**
 * Format a byte count into a human-readable label (e.g. "820 B", "14.2 KB", "2.1 MB").
 * @param {number | null | undefined} bytes
 * @returns {string}
 */
export function formatByteSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
