// v136 — compact, width-scoped table rules for 1366×768 desktop screens.
// Static regression checks; real-data visual verification remains a manual browser step.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const css = fs.readFileSync(path.join(ROOT, "client/css/theme.css"), "utf8");
const html = fs.readFileSync(path.join(ROOT, "client/payslip-online.html"), "utf8");
const lock = JSON.parse(fs.readFileSync(path.join(__dirname, "client_cache_lock.json"), "utf8"));
const start = css.indexOf("[22] compactTablesV136");
assert.ok(start >= 0, "v136 compact-table block must exist");
const block = css.slice(start);

exports["v136/دامنهٔ فشرده‌سازی فقط دسکتاپ کم‌ارتفاع ۱۱۰۱–۱۴۴۰ است"] = () => {
  assert.ok(/@media\s+screen\s+and\s+\(min-width:\s*1101px\)\s+and\s+\(max-width:\s*1440px\)\s+and\s+\(max-height:\s*820px\)/.test(block));
  assert.ok(!/max-width:\s*(900|1100|640|480)px/.test(block), "compact block must not target mobile/tablet widths");
};

exports["v136/فونت و padding جدول‌ها در حالت فشرده کاهش یافته و سربرگ می‌شکند"] = () => {
  assert.ok(/table\.tbl\s*\{\s*font-size:\s*12px\s*\}/.test(block));
  assert.ok(/table\.tbl\s+th,\s*table\.tbl\s+td\s*\{\s*padding:\s*4px\s+6px\s*\}/.test(block));
  assert.ok(/table\.tbl\s+th\s*\{[^}]*white-space:\s*normal/.test(block));
  assert.ok(/table\.tbl\s+td\s*\{\s*white-space:\s*normal/.test(block));
};

exports["v136/مبالغ، نشان‌ها و کنترل‌های عملیات یکپارچه می‌مانند"] = () => {
  assert.ok(/table\.tbl\s+td\.money[^}]*white-space:\s*nowrap/.test(block));
  assert.ok(/table\.tbl\s+td\s+\.badge[^}]*white-space:\s*nowrap/.test(block));
  assert.ok(/table\.tbl\s+td\s+\.btn[^}]*white-space:\s*nowrap/.test(block));
  assert.ok(/table\.tbl\s+td\s+button[^}]*white-space:\s*nowrap/.test(block));
};

exports["v136/اسکرول wrapper جدول‌ها، موبایل و نسخهٔ CSS با Cache هماهنگ‌اند"] = () => {
  assert.ok(/\.tbl-wrap\{overflow-x:auto\}/.test(html), "default table wrapper horizontal scrolling must remain available");
  assert.ok(!/\.tbl-wrap\s*\{[^}]*overflow:\s*visible/.test(block), "no global overflow-visible rule in compact block");
  assert.ok(!/table\.tbl\s*\{[^}]*table-layout:\s*fixed/.test(block), "do not force fixed layout across every table");
  const cv = /\.\/css\/theme\.css\?v=(\d+)/.exec(html);   // v156: نسخهٔ theme.css با هر تغییر محتوا بالا می‌رود؛ قفل کش همان را نگه می‌دارد
  assert.ok(cv && +cv[1] >= 139, "HTML must reference theme.css?v=N");
  assert.strictEqual(lock.files["css/theme.css"].v, +cv[1]);
};
