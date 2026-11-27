// v138 — Ctrl+K باید در چیدمان فارسی و انگلیسی با کلید فیزیکی یکسان کار کند.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const nav = fs.readFileSync(path.join(ROOT, "client/js/ui/nav.js"), "utf8");
const listener = 'document.addEventListener("keydown",e=>{if(palIsShortcut(e)){e.preventDefault();palOpen()}},true);';
function extractFunction(source, name) {
  const marker = `function ${name}(`;
  const start = source.indexOf(marker);
  assert.ok(start >= 0, `${name} must exist`);
  const open = source.indexOf("{", start);
  let depth = 0, quote = "", escaped = false, lineComment = false, blockComment = false;
  for (let i = open; i < source.length; i++) {
    const c = source[i], n = source[i + 1];
    if (lineComment) { if (c === "\\n") lineComment = false; continue; }
    if (blockComment) { if (c === "*" && n === "/") { blockComment = false; i++; } continue; }
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (c === "\\\\") { escaped = true; continue; }
      if (c === quote) quote = "";
      continue;
    }
    if (c === "'" || c === '"' || c === "`") { quote = c; continue; }
    if (c === "/" && n === "/") { lineComment = true; i++; continue; }
    if (c === "/" && n === "*") { blockComment = true; i++; continue; }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`Could not parse ${name}`);
}
const palIsShortcut = vm.runInNewContext(`(${extractFunction(nav, "palIsShortcut")})`);

exports["v138/Ctrl+K در چیدمان انگلیسی با KeyK شناخته می‌شود"] = () => {
  assert.strictEqual(palIsShortcut({ ctrlKey: true, metaKey: false, code: "KeyK", key: "k" }), true);
  assert.strictEqual(palIsShortcut({ ctrlKey: true, metaKey: false, code: "KeyK", key: "K" }), true);
};

exports["v138/Ctrl+K در چیدمان فارسی با همان کلید فیزیکی شناخته می‌شود"] = () => {
  // در چیدمان فارسی، کلید فیزیکی K ممکن است event.key فارسی (مثلاً «ن») بدهد.
  assert.strictEqual(palIsShortcut({ ctrlKey: true, metaKey: false, code: "KeyK", key: "ن" }), true);
};

exports["v138/میان‌بر با Meta روی macOS نیز حفظ می‌شود"] = () => {
  assert.strictEqual(palIsShortcut({ ctrlKey: false, metaKey: true, code: "KeyK", key: "ن" }), true);
};

exports["v138/fallback چیدمان انگلیسی برای مرورگرهایی که code ندارند حفظ می‌شود"] = () => {
  assert.strictEqual(palIsShortcut({ ctrlKey: true, metaKey: false, key: "k" }), true);
};

exports["v138/بدون Ctrl یا Meta یا با کلید دیگری میان‌بر اجرا نمی‌شود"] = () => {
  assert.strictEqual(palIsShortcut({ ctrlKey: false, metaKey: false, code: "KeyK", key: "k" }), false);
  assert.strictEqual(palIsShortcut({ ctrlKey: true, metaKey: false, code: "KeyJ", key: "j" }), false);
  assert.strictEqual(palIsShortcut(null), false);
};

exports["v138/در مرورگر preventDefault پیش از بازکردن پنجره فراخوانی می‌شود"] = () => {
  assert.ok(nav.includes(listener), "capture-phase keydown listener must prevent browser Ctrl+K before opening the palette");
  assert.match(nav, /function palIsShortcut\(e\)\{[^}]*e\.code==="KeyK"[^}]*String\(e\.key\|\|""\)\.toLowerCase\(\)==="k"/);
};
