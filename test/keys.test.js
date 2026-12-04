import assert from "node:assert/strict";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("mod.json, keys.json, and package.json follow Herdr Review and Pi package contracts", async () => {
  const modJson = JSON.parse(await fs.readFile(path.join(repoDir, "mods", "review", "mod.json"), "utf8"));
  assert.equal(modJson.place, "none");
  assert.equal(modJson.focusable, true);
  assert.equal(modJson.title, "Review");
  assert.equal(modJson.overlay?.kind, "popup");
  assert.deepEqual(modJson.palette, [
    {
      title: "Toggle Review pane",
      command: "mod.open",
      args: { name: "review" },
      group: "Review",
      words: "git diff changes panel open close",
    },
  ]);

  const keysJson = JSON.parse(await fs.readFile(path.join(repoDir, "keys.json"), "utf8"));
  assert.equal(keysJson.global?.["alt-shift-g"], "mod.open:review");

  const pkgJson = JSON.parse(await fs.readFile(path.join(repoDir, "package.json"), "utf8"));
  assert.equal(pkgJson.name, "herdr-review");
  assert.ok(pkgJson.keywords?.includes("pi-package"));
  assert.deepEqual(pkgJson.pi?.extensions, ["./extensions/herdr-review/index.ts"]);
  assert.equal(pkgJson.dependencies, undefined);

  const extensionDir = path.join(repoDir, "extensions", "herdr-review");
  const extSource = await fs.readFile(path.join(extensionDir, "index.ts"), "utf8");
  const toolSource = await fs.readFile(path.join(extensionDir, "tools.ts"), "utf8");
  assert.ok(toolSource.includes('name: "record_change_topics"'));
  assert.ok(toolSource.includes('name: "review_threads"'));
  assert.ok(extSource.includes('registerCommand("git-review"'));
});

test("read-only Git calls in src and extension code go through runGitRead", () => {
  const gitContext = fsSync.readFileSync(path.join(repoDir, "src", "git-context.js"), "utf8");
  const consumers = [
    path.join(repoDir, "src", "review-store.js"),
    path.join(repoDir, "extensions", "herdr-review", "index.ts"),
    path.join(repoDir, "extensions", "herdr-review", "tools.ts"),
    path.join(repoDir, "extensions", "herdr-review", "guards.ts"),
  ].map((file) => fsSync.readFileSync(file, "utf8")).join("\n");
  assert.match(gitContext, /function runGitRead\(args, options = \{\}\)/);
  assert.match(gitContext, /\[\.\.\.GIT_READ_ARGS, \.\.\.args\]/);
  assert.doesNotMatch(consumers, /execFileSync\(\s*["']git["']/);
  assert.doesNotMatch(consumers, /exec\(\s*["']git["']/);

  const reviewIo = fsSync.readFileSync(path.join(repoDir, "mods", "review", "services", "review-io.js"), "utf8");
  assert.match(reviewIo, /export function gitRead\(/);
  assert.match(reviewIo, /exec\("git", \[\.\.\.GIT_READ_ARGS, \.\.\.args\]/);

  const modReadFiles = [
    path.join(repoDir, "mods", "review", "main.js"),
    path.join(repoDir, "mods", "review", "roles", "pane.js"),
    path.join(repoDir, "mods", "review", "roles", "nvim-bar.js"),
    path.join(repoDir, "mods", "review", "roles", "add-topic-dialog.js"),
    path.join(repoDir, "mods", "review", "services", "git-loader.js"),
  ].map((file) => fsSync.readFileSync(file, "utf8")).join("\n");
  assert.doesNotMatch(modReadFiles, /exec\(\s*["']git["']/);
});
