// Customizable pane keybindings (`~/.config/herdr-app/review.json`).

export const DEFAULT_REVIEW_KEYS = Object.freeze({
  down: ["j", "down"],
  up: ["k", "up"],
  focusFiles: ["h", "left"],
  focusDiff: ["l", "right"],
  lineDown: "shift-j",
  lineUp: "shift-k",
  nextFile: "n",
  prevFile: "p",
  nextHunk: "]",
  prevHunk: "[",
  toggleExpand: "enter",
  stage: ["space", "s"],
  discard: "d",
  reviewed: "v",
  reviewedNext: "shift-v",
  comment: "c",
  edit: "o",
  commitDetail: "shift-c",
  commitCompact: "c",
  toggleDetail: "shift-d",
});

function normalizeBindingList(val) {
  if (val === null || val === false) return [];
  if (typeof val === "string") {
    const s = val.trim();
    return s ? [s] : [];
  }
  if (Array.isArray(val)) {
    return val.map((v) => String(v ?? "").trim()).filter(Boolean);
  }
  return [];
}

export function parseReviewSettings(jsonText) {
  const keys = {};
  for (const [action, def] of Object.entries(DEFAULT_REVIEW_KEYS)) {
    keys[action] = normalizeBindingList(def);
  }

  const raw = String(jsonText ?? "").trim();
  if (!raw) return { keys, error: null };

  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed.keys && typeof parsed.keys === "object") {
      for (const [action, override] of Object.entries(parsed.keys)) {
        if (!(action in keys)) continue;
        keys[action] = normalizeBindingList(override);
      }
    }
    return { keys, error: null };
  } catch (err) {
    return { keys, error: `Invalid review.json: ${String(err?.message ?? err)}` };
  }
}

export function parseKeyCombo(spec) {
  const raw = String(spec ?? "").trim();
  if (!raw) return null;
  if (raw === " ") {
    return { key: "space", shift: false, control: false, alt: false, platform: false };
  }

  const parts = raw.split("-").filter((p, i, arr) => p !== "" || (i === arr.length - 1 && raw.endsWith("-")));
  let shift = false;
  let control = false;
  let alt = false;
  let platform = false;
  let main = parts[parts.length - 1] ?? "";

  for (let i = 0; i < parts.length - 1; i++) {
    const mod = parts[i].toLowerCase();
    if (mod === "shift") shift = true;
    else if (mod === "ctrl" || mod === "control") control = true;
    else if (mod === "alt" || mod === "opt" || mod === "option") alt = true;
    else if (mod === "cmd" || mod === "meta" || mod === "super" || mod === "platform") platform = true;
  }

  if (main.length === 1 && main >= "A" && main <= "Z") {
    shift = true;
    main = main.toLowerCase();
  } else {
    main = main.toLowerCase();
  }
  if (main === " ") main = "space";
  if (main === "return") main = "enter";
  if (main === "esc") main = "escape";

  return { key: main, shift, control, alt, platform };
}

export function matchesKeyBinding(event, binding) {
  const list = normalizeBindingList(binding);
  if (list.length === 0 || !event) return false;

  const rawKey = String(event.key ?? "");
  let evKey = rawKey === " " ? "space" : rawKey;
  let evShift = Boolean(event.modifiers?.shift);
  const evCtrl = Boolean(event.modifiers?.control);
  const evAlt = Boolean(event.modifiers?.alt);
  const evPlatform = Boolean(event.modifiers?.platform);

  if (evKey.length === 1 && evKey >= "A" && evKey <= "Z") {
    evShift = true;
    evKey = evKey.toLowerCase();
  } else {
    evKey = evKey.toLowerCase();
  }

  for (const spec of list) {
    const combo = parseKeyCombo(spec);
    if (!combo) continue;
    if (
      combo.key === evKey &&
      combo.shift === evShift &&
      combo.control === evCtrl &&
      combo.alt === evAlt &&
      combo.platform === evPlatform
    ) {
      return true;
    }
  }
  return false;
}

export function formatKeyLabel(binding) {
  const list = normalizeBindingList(binding);
  if (list.length === 0) return "";
  const combo = parseKeyCombo(list[0]);
  if (!combo) return "";

  const mods = [];
  if (combo.control) mods.push("Ctrl");
  if (combo.alt) mods.push("Alt");
  if (combo.platform) mods.push("Cmd");

  let keyText = combo.key;
  if (combo.shift && keyText.length === 1 && keyText >= "a" && keyText <= "z") {
    keyText = keyText.toUpperCase();
  } else {
    if (combo.shift) mods.push("Shift");
    if (keyText === "enter") keyText = "Enter";
    else if (keyText === "escape") keyText = "Esc";
    else if (keyText === "up") keyText = "↑";
    else if (keyText === "down") keyText = "↓";
    else if (keyText === "left") keyText = "←";
    else if (keyText === "right") keyText = "→";
  }

  return mods.length ? `${mods.join("+")}+${keyText}` : keyText;
}
