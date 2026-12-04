import assert from "node:assert/strict";
import test from "node:test";
import {
  formatKeyLabel,
  matchesKeyBinding,
  parseReviewSettings,
} from "../../mods/review/model.js";

test("parseReviewSettings, matchesKeyBinding, and formatKeyLabel support custom review.json bindings", () => {
  const defaults = parseReviewSettings("");
  assert.equal(defaults.error, null);
  assert.deepEqual(defaults.keys.stage, ["space", "s"]);
  assert.equal(formatKeyLabel(defaults.keys.stage), "space");
  assert.equal(formatKeyLabel(defaults.keys.toggleDetail), "D");

  const custom = parseReviewSettings(
    JSON.stringify({
      keys: {
        stage: "a",
        discard: "ctrl-x",
        toggleDetail: "tab",
        edit: null,
      },
    }),
  );
  assert.equal(custom.error, null);
  assert.deepEqual(custom.keys.stage, ["a"]);
  assert.deepEqual(custom.keys.discard, ["ctrl-x"]);
  assert.deepEqual(custom.keys.edit, []);
  assert.equal(formatKeyLabel(custom.keys.stage), "a");
  assert.equal(formatKeyLabel(custom.keys.discard), "Ctrl+x");
  assert.equal(formatKeyLabel(custom.keys.edit), "");

  assert.equal(matchesKeyBinding({ key: "a", modifiers: {} }, custom.keys.stage), true);
  assert.equal(matchesKeyBinding({ key: " ", modifiers: {} }, custom.keys.stage), false);
  assert.equal(matchesKeyBinding({ key: "x", modifiers: { control: true } }, custom.keys.discard), true);
  assert.equal(matchesKeyBinding({ key: "x", modifiers: {} }, custom.keys.discard), false);
  assert.equal(matchesKeyBinding({ key: "D", modifiers: { shift: true } }, defaults.keys.toggleDetail), true);
  assert.equal(matchesKeyBinding({ key: "d", modifiers: {} }, defaults.keys.toggleDetail), false);

  const invalid = parseReviewSettings("{bad json");
  assert.ok(invalid.error);
  assert.deepEqual(invalid.keys.discard, ["d"]);
});
