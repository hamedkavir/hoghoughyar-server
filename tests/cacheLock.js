// قفل نسخهٔ کش کلاینت (نسخهٔ ۱۲۳، بند ۴۶ PLAN.md)
// فایل‌های js/ و css/ با «?v=N» در HTML آدرس‌دهی می‌شوند و staticCache برای هر آدرسِ دارای ?v= کش «یک‌سالهٔ immutable» می‌دهد؛
// پس اگر محتوای فایلی عوض شود و N بالا نرود، مرورگرهایی که نسخهٔ قبلی را دارند تا یک سال کد قدیمی را اجرا می‌کنند
// (مسیر بستهٔ bundle.js با hash محتوا امن است؛ این خطر فقط در حالت جایگزین «اسکریپت‌های جدا» و برای CSS هست).
// این ماژول برای هر فایلِ دارای ?v= یک جفت {v, sha256} در tests/client_cache_lock.json نگه می‌دارد؛
// tests/test_versions.js می‌خواند که قفل دقیقاً با وضعیت فعلی بخواند، و tests/update_cache_lock.js فقط در صورتی قفل را به‌روز می‌کند که ?v واقعاً بالا رفته باشد.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const CLIENT_DIR = path.join(__dirname, "..", "client");
const HTML = path.join(CLIENT_DIR, "payslip-online.html");
const LOCK = path.join(__dirname, "client_cache_lock.json");

// محتوا پس از یکسان‌سازی BOM و پایان خط (CRLF ← LF) هش می‌شود تا checkout ویندوز و لینوکس یک نتیجه بدهند (مثل clientBundle.js)
function hashFile(file) {
  const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);
}

// { "js/core/boot.js": 111, "css/theme.css": 120, ... } از تگ‌های <script src> و <link href> دارای ?v=
function versionedRefs(html = fs.readFileSync(HTML, "utf8")) {
  const out = {};
  const re = /(?:src|href)="\.?\/?((?:js|css)\/[^"?]+)\?v=(\d+)"/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[1] in out) throw new Error(`فایل ${m[1]} بیش از یک بار در HTML آمده است`);
    out[m[1]] = Number(m[2]);
  }
  return out;
}

function current(clientDir = CLIENT_DIR, html) {
  const refs = versionedRefs(html);
  const files = {};
  for (const rel of Object.keys(refs).sort()) files[rel] = { v: refs[rel], sha256: hashFile(path.join(clientDir, rel)) };
  return files;
}

function readLock(file = LOCK) {
  if (!fs.existsSync(file)) return { files: {} };
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

// تفاوت قفل با وضعیت فعلی؛ هر مورد { file, problem, ... }
function diff(lockFiles, cur) {
  const problems = [];
  for (const [f, c] of Object.entries(cur)) {
    const l = lockFiles[f];
    if (!l) { problems.push({ file: f, problem: "missing_in_lock" }); continue; }
    if (l.sha256 !== c.sha256 && c.v <= l.v) problems.push({ file: f, problem: "changed_without_bump", lockV: l.v, v: c.v });
    else if (l.sha256 !== c.sha256 || l.v !== c.v) problems.push({ file: f, problem: "lock_outdated", lockV: l.v, v: c.v });
  }
  for (const f of Object.keys(lockFiles)) if (!(f in cur)) problems.push({ file: f, problem: "not_in_html" });
  return problems;
}

function serialize(files) {
  const note = "این فایل را دستی ویرایش نکنید؛ پس از تغییر فایل کلاینت، ?v= را در payslip-online.html بالا ببرید و «node tests/update_cache_lock.js» را اجرا کنید (راهنما: AGENTS.md).";
  return JSON.stringify({ _note: note, files }, null, 1) + "\n";
}

module.exports = { CLIENT_DIR, HTML, LOCK, hashFile, versionedRefs, current, readLock, diff, serialize };
