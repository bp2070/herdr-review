import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  fitImageDimensions,
  formatByteSize,
  getImageExtension,
  isImageFilePath,
  isSvgFilePath,
  parseImageDimensions,
} from "../../mods/review/model.js";
import { extractImagePreview } from "../../mods/review/services/image-preview-worker.mjs";

function makePngHeader(width, height) {
  const buf = Buffer.alloc(24);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

test("image path classification, formatting, and aspect-ratio fitting", () => {
  assert.equal(getImageExtension("assets/logo.PNG"), "png");
  assert.equal(getImageExtension("docs/hero.webp"), "webp");
  assert.equal(getImageExtension("README"), "");
  assert.equal(getImageExtension(".gitignore"), "");

  assert.equal(isImageFilePath("assets/logo.png"), true);
  assert.equal(isImageFilePath("assets/photo.JPEG"), true);
  assert.equal(isImageFilePath("icons/check.svg"), true);
  assert.equal(isImageFilePath("src/app.ts"), false);

  assert.equal(isSvgFilePath("icons/check.svg"), true);
  assert.equal(isSvgFilePath("assets/logo.png"), false);

  assert.equal(formatByteSize(512), "512 B");
  assert.equal(formatByteSize(1536), "1.5 KB");
  assert.equal(formatByteSize(2 * 1024 * 1024), "2.00 MB");

  // Scales down wide image preserving aspect ratio
  assert.deepEqual(fitImageDimensions(1600, 800, 400, 300), { width: 400, height: 200 });
  // Scales down tall image preserving aspect ratio
  assert.deepEqual(fitImageDimensions(400, 1200, 400, 300), { width: 100, height: 300 });
  // Does not upscale small images
  assert.deepEqual(fitImageDimensions(64, 48, 400, 300), { width: 64, height: 48 });
  // Fallback when dimensions are missing
  assert.deepEqual(fitImageDimensions(null, null, 300, 200), { width: 240, height: 180 });
});

test("parseImageDimensions decodes PNG, GIF, BMP, JPEG, WebP, ICO, and SVG headers", () => {
  // PNG
  assert.deepEqual(parseImageDimensions(makePngHeader(1280, 720), "png"), { width: 1280, height: 720 });

  // GIF
  const gif = Buffer.alloc(10);
  gif.write("GIF89a", 0, "ascii");
  gif.writeUInt16LE(320, 6);
  gif.writeUInt16LE(240, 8);
  assert.deepEqual(parseImageDimensions(gif, "gif"), { width: 320, height: 240 });

  // BMP (negative height = top-down DIB)
  const bmp = Buffer.alloc(26);
  bmp.write("BM", 0, "ascii");
  bmp.writeInt32LE(640, 18);
  bmp.writeInt32LE(-480, 22);
  assert.deepEqual(parseImageDimensions(bmp, "bmp"), { width: 640, height: 480 });

  // JPEG (SOI + SOF0)
  const jpg = Buffer.from([
    0xff, 0xd8,
    0xff, 0xc0, 0x00, 0x0b, 0x08,
    0x01, 0xe0, // height = 480
    0x02, 0x80, // width = 640
    0x03, 0x01, 0x11, 0x00,
    0xff, 0xd9,
  ]);
  assert.deepEqual(parseImageDimensions(jpg, "jpg"), { width: 640, height: 480 });

  // WebP VP8X
  const webp = Buffer.alloc(30);
  webp.write("RIFF", 0, "ascii");
  webp.write("WEBP", 8, "ascii");
  webp.write("VP8X", 12, "ascii");
  // width - 1 = 799 (0x00031f), height - 1 = 599 (0x000257)
  webp[24] = 0x1f; webp[25] = 0x03; webp[26] = 0x00;
  webp[27] = 0x57; webp[28] = 0x02; webp[29] = 0x00;
  assert.deepEqual(parseImageDimensions(webp, "webp"), { width: 800, height: 600 });

  // ICO (2 entries: 16x16 and 256x256 encoded as 0x00)
  const ico = Buffer.alloc(6 + 32);
  ico.writeUInt16LE(0, 0);
  ico.writeUInt16LE(1, 2);
  ico.writeUInt16LE(2, 4);
  ico[6] = 16; ico[7] = 16;
  ico[22] = 0; ico[23] = 0;
  assert.deepEqual(parseImageDimensions(ico, "ico"), { width: 256, height: 256 });

  // SVG explicit width/height and viewBox fallback
  const svgExplicit = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"></svg>');
  assert.deepEqual(parseImageDimensions(svgExplicit, "svg"), { width: 120, height: 80 });
  const svgViewBox = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"></svg>');
  assert.deepEqual(parseImageDimensions(svgViewBox, "svg"), { width: 24, height: 24 });
});

test("extractImagePreview stages Before (HEAD) and After (working tree) assets into appHome", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-img-test-"));
  const repoDir = path.join(tmp, "repo");
  const fakeAppHome = path.join(tmp, "app-home");
  fs.mkdirSync(repoDir, { recursive: true });
  fs.mkdirSync(fakeAppHome, { recursive: true });

  try {
    const git = (args) => execFileSync("git", args, { cwd: repoDir, stdio: "pipe" });
    git(["init", "-q"]);
    git(["config", "user.email", "test@example.com"]);
    git(["config", "user.name", "Test"]);

    const v1 = makePngHeader(100, 50);
    const v2 = makePngHeader(200, 120);
    fs.writeFileSync(path.join(repoDir, "hero.png"), v1);
    fs.writeFileSync(path.join(repoDir, "removed.png"), v1);
    git(["add", "hero.png", "removed.png"]);
    git(["commit", "-q", "-m", "initial images"]);

    // Modify hero.png, delete removed.png, add untracked badge.svg
    fs.writeFileSync(path.join(repoDir, "hero.png"), v2);
    fs.unlinkSync(path.join(repoDir, "removed.png"));
    fs.writeFileSync(
      path.join(repoDir, "badge.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 32"></svg>',
    );

    const modRes = extractImagePreview({
      root: repoDir,
      appHome: fakeAppHome,
      filePath: "hero.png",
      status: "M",
      fresh: false,
      hasHead: true,
    });
    assert.equal(modRes.error, "");
    assert.equal(modRes.before.width, 100);
    assert.equal(modRes.before.height, 50);
    assert.equal(modRes.after.width, 200);
    assert.equal(modRes.after.height, 120);
    assert.notEqual(modRes.before.relPath, modRes.after.relPath);
    assert.ok(fs.existsSync(path.join(fakeAppHome, modRes.before.relPath)));
    assert.ok(fs.existsSync(path.join(fakeAppHome, modRes.after.relPath)));

    const delRes = extractImagePreview({
      root: repoDir,
      appHome: fakeAppHome,
      filePath: "removed.png",
      status: "D",
      fresh: false,
      hasHead: true,
    });
    assert.equal(delRes.after, null);
    assert.equal(delRes.before.width, 100);
    assert.equal(delRes.before.height, 50);

    const addRes = extractImagePreview({
      root: repoDir,
      appHome: fakeAppHome,
      filePath: "badge.svg",
      status: "?",
      fresh: true,
      hasHead: true,
    });
    assert.equal(addRes.before, null);
    assert.equal(addRes.after.width, 48);
    assert.equal(addRes.after.height, 32);
    assert.match(addRes.after.relPath, /^data\/review-previews\/[a-f0-9]{16}\.svg$/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
