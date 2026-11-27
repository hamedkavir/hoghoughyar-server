// بند ۵۰ (v124): نمادهای تصویری (ایموجی/گلیف) در دکمه‌ها و پیوندهای رابط نباید برگردند؛ آیکون‌ها از sprite و ico() می‌آیند.
// بررسی ایستا روی HTML و فایل‌های js/ (بدون مرورگر): دکمه/پیوندهای HTML، قالب‌های JS و وجود نمادهای sprite.
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const CLIENT = path.join(__dirname, "..", "client");
const read = (rel) => fs.readFileSync(path.join(CLIENT, rel), "utf8");
const walk = (dir) => fs.readdirSync(path.join(CLIENT, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const JS_FILES = walk("js").filter((f) => f.endsWith(".js"));
const HTML = read("payslip-online.html");

// ایموجی و گلیف‌هایی که بند ۵۰ حذف کرد (▲▼ درصد تغییر، ←، ⇧ میان‌برها، ✓ دستهٔ چاپ و ⚠ خطای فرمول متن‌اند و عمداً می‌مانند)
const BANNED = /[⬇➕▭🖼➖↕↶↷⇤⇔⇥⇕⤒⤓▶◀✔✖↻]/u;
// ⚠ ⛔ ℹ داخل پیام .pf-msg
const MSG_GLYPH = /pf-msg[^"\n]*">[⚠⛔ℹ]/u;
// آیکون‌های فقط‌گلیف در کنترل‌های ویرایش ظاهر صفحه (<i title="…">▲</i>)
const BARE_CTL = /title="[^"]*">[▲▼✎✕→←↔]/u;

const symbolsInSprite = () => new Set([...HTML.matchAll(/<symbol id="i-([a-z0-9-]+)"/g)].map((m) => m[1]));

exports["icons/HTML: دکمه‌ها و پیوندهای نمونه بدون ایموجی‌اند و نوار ابزار چیدمان از sprite آیکون می‌گیرد"] = () => {
  const bad = HTML.split("\n").map((l, i) => [i + 1, l]).filter(([, l]) => BANNED.test(l) && /<(button|a)\b/.test(l));
  assert.deepStrictEqual(bad.map(([n]) => n), [], "ایموجی در دکمه/پیوند HTML: " + bad.map(([n]) => n).join(","));
  assert.strictEqual((HTML.match(/data-sample="[a-z]+">\s*<svg class="i ci" aria-hidden="true"><use href="#i-download"\/><\/svg> دانلود فایل نمونه/g) || []).length, 5);
  for (const k of ["addtext", "addbox", "addimg", "addline", "addspace", "undo", "redo"]) {
    assert.ok(new RegExp(`data-ly="${k}">\\s*<svg class="i ci" aria-hidden="true"><use href="#i-[a-z-]+"/></svg> \\S`).test(HTML), "دکمهٔ " + k + " باید آیکون و برچسب متنی داشته باشد");
  }
};

exports["icons/JS: هیچ فایل js/ ایموجی/گلیف حذف‌شده یا گلیف پیام .pf-msg یا کنترل فقط‌گلیف ندارد"] = () => {
  const bad = [];
  for (const f of JS_FILES) {
    read(f).split("\n").forEach((l, i) => {
      if (/^\s*(\/\/|\/\*|\*)/.test(l)) return;   // توضیح کد (مثل نوشتن نام گلیف‌ها در util.js)
      if (BANNED.test(l) || MSG_GLYPH.test(l) || BARE_CTL.test(l)) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.deepStrictEqual(bad, [], "نماد تصویری بازگشته: " + bad.join(", "));
};

exports["icons/sprite: هر آیکونی که در HTML و js/ استفاده می‌شود در sprite تعریف شده است"] = () => {
  const have = symbolsInSprite();
  const used = new Set();
  for (const m of HTML.matchAll(/href="#i-([a-z0-9-]+)"/g)) used.add(m[1]);
  for (const f of JS_FILES) {
    const s = read(f);
    for (const m of s.matchAll(/\bico\(\s*"([a-z0-9-]+)"/g)) used.add(m[1]);
    for (const m of s.matchAll(/href="#i-([a-z0-9-]+)"/g)) used.add(m[1]);
  }
  const missing = [...used].filter((n) => !have.has(n));
  assert.deepStrictEqual(missing, [], "نماد تعریف‌نشده در sprite: " + missing.join(", "));
  for (const n of ["download", "plus", "minus", "image", "frame", "spacing", "undo", "redo", "al-l", "al-r", "al-t", "al-b", "arrows-h", "arrows-v", "arrow-l", "arrow-r", "check", "x", "refresh", "info", "alert"]) {
    assert.ok(have.has(n), "نماد sprite باید وجود داشته باشد: " + n);
  }
};

exports["icons/دسترس‌پذیری: دکمه‌ها و کنترل‌های فقط‌آیکون aria-label دارند"] = () => {
  // دکمه‌های تراز طراح فرم
  const fd = read("js/print/form-designer.js");
  const align = [...fd.matchAll(/<button class="btn" data-ly="((?:m|al)-[lcrtmb])"([^>]*)>/g)];
  assert.strictEqual(align.length, 12);
  for (const [, k, attrs] of align) assert.ok(/title="([^"]+)" aria-label="\1"/.test(attrs), "aria-label برای " + k);
  // کنترل‌های <i data-wkl> در nav.js: همه‌ای که آیکون بدون متن دارند
  const nav = read("js/ui/nav.js");
  const ctl = [...nav.matchAll(/<i data-wkl="(cup|cdn|ctitle|tl|tr|tn|th|fl|fr|fs|fn|fh)"([^>]*)>/g)];
  assert.strictEqual(ctl.length, 12);
  for (const [, k, attrs] of ctl) assert.ok(/title="([^"]+)" aria-label="\1"/.test(attrs), "aria-label برای کنترل " + k);
};

exports["icons/جهت: «جلوتر/عقب‌تر» طراح فرم fwd/back می‌گیرند و ▲▼ درصد تغییر دست‌نخورده می‌مانند"] = () => {
  const fd = read("js/print/form-designer.js");
  assert.ok(fd.includes('${ico("chev-r","fwd")} جلوتر') && fd.includes('${ico("chev-r","back")} عقب‌تر'));
  // متن‌ها (نه آیکون) باید بمانند
  assert.ok(read("js/dashboard/dashboard.js").includes("▲"));
  assert.ok(read("js/reports/reports.js").includes("▲"));
  assert.ok(read("js/print/batch.js").includes("✓"));
  assert.ok(read("js/print/forms.js").includes("⚠ "));
};
