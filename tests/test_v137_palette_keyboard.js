// v137 — جست‌وجوی سریع Ctrl+K: گزینهٔ فعال باید هنگام حرکت با کلیدهای جهت‌دار قابل مشاهده بماند.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const nav = fs.readFileSync(path.join(ROOT, "client/js/ui/nav.js"), "utf8");
const html = fs.readFileSync(path.join(ROOT, "client/payslip-online.html"), "utf8");
const lock = JSON.parse(fs.readFileSync(path.join(__dirname, "client_cache_lock.json"), "utf8"));

function extractFunction(source, name) {
  const marker = `function ${name}(`;
  const start = source.indexOf(marker);
  assert.ok(start >= 0, `${name} must exist`);
  const open = source.indexOf("{", start);
  let depth = 0, quote = "", escaped = false, lineComment = false, blockComment = false;
  for (let i = open; i < source.length; i++) {
    const c = source[i], n = source[i + 1];
    if (lineComment) { if (c === "\n") lineComment = false; continue; }
    if (blockComment) { if (c === "*" && n === "/") { blockComment = false; i++; } continue; }
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (c === "\\") { escaped = true; continue; }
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
const palEnsureVisible = vm.runInNewContext(`(${extractFunction(nav, "palEnsureVisible")})`);

exports["v137/گزینه‌ای که پایین‌تر از viewport است، فهرست را به‌اندازهٔ لازم پایین می‌برد"] = () => {
  const box = { scrollTop: 0, getBoundingClientRect: () => ({ top: 100, bottom: 200 }) };
  const item = { getBoundingClientRect: () => ({ top: 220, bottom: 250 }) };
  palEnsureVisible(box, item);
  assert.strictEqual(box.scrollTop, 50);
};

exports["v137/گزینه‌ای که بالاتر از viewport است، فهرست را به‌اندازهٔ لازم بالا می‌برد"] = () => {
  const box = { scrollTop: 80, getBoundingClientRect: () => ({ top: 100, bottom: 200 }) };
  const item = { getBoundingClientRect: () => ({ top: 70, bottom: 120 }) };
  palEnsureVisible(box, item);
  assert.strictEqual(box.scrollTop, 50);
};

exports["v137/گزینهٔ قابل‌مشاهده باعث پرش اسکرول نمی‌شود و ورودی نامعتبر امن است"] = () => {
  const box = { scrollTop: 34, getBoundingClientRect: () => ({ top: 100, bottom: 200 }) };
  const item = { getBoundingClientRect: () => ({ top: 120, bottom: 150 }) };
  palEnsureVisible(box, item);
  assert.strictEqual(box.scrollTop, 34);
  assert.doesNotThrow(() => palEnsureVisible(null, item));
  assert.doesNotThrow(() => palEnsureVisible(box, null));
};

exports["v137/پس از بازسازی فهرست، گزینهٔ فعال دوباره پیدا و قابل‌مشاهده می‌شود"] = () => {
  assert.match(nav, /const pin=\$\("#palIn"\),box=\$\("#palList"\);if\(list\[cur\]\)\{pin\.setAttribute\("aria-activedescendant","palOpt"\+cur\);palEnsureVisible\(box,box\.querySelector\("#palOpt"\+cur\)\)\}/);
  assert.match(nav, /cur=Math\.min\(list\.length-1,cur\+1\);draw\(\);e\.preventDefault\(\)/);
  assert.match(nav, /cur=Math\.max\(0,cur-1\);draw\(\);e\.preventDefault\(\)/);
  assert.match(nav, /aria-selected="\$\{i===cur\}"/);
};

exports["v137/حالت انتخاب‌شده کنتراست و نشانهٔ بصری مشخص دارد و کش nav.js هماهنگ است"] = () => {
  assert.match(html, /\.pal \.li\.on\{outline:2px solid var\(--focus\);outline-offset:-2px;font-weight:700\}/);
  const mv = /\.\/js\/ui\/nav\.js\?v=(\d+)/.exec(html);   // v156: نسخهٔ nav.js با هر تغییر محتوا بالا می‌رود؛ قفل کش همان را نگه می‌دارد
  assert.ok(mv && +mv[1] >= 139);
  assert.strictEqual(lock.files["js/ui/nav.js"].v, +mv[1]);
  const crypto = require("crypto");
  const actual = crypto.createHash("sha256").update(nav).digest("hex").slice(0, 16);
  assert.strictEqual(lock.files["js/ui/nav.js"].sha256, actual);
};
