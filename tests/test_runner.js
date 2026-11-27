// خود اجراکنندهٔ تست‌ها (tests/run.js) — نسخهٔ ۱۲۳: تستِ ناتمام نباید `npm test` را سبز نشان دهد
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

// run.js را در پوشهٔ موقتی با تست‌های ساختگی اجرا می‌کند (run.js فقط test_*.js کنار خودش را می‌خواند)
function runWith(files) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "runner-"));
  fs.copyFileSync(path.join(__dirname, "run.js"), path.join(d, "run.js"));
  for (const [n, code] of Object.entries(files)) fs.writeFileSync(path.join(d, n), code);
  const r = spawnSync(process.execPath, [path.join(d, "run.js")], { encoding: "utf8", timeout: 30000 });
  fs.rmSync(d, { recursive: true, force: true });
  return r;
}

exports["اجراکننده: تستِ ناتمام (Promise بی‌پایان) با کد ۱ و نام آن تست گزارش می‌شود، نه خروج بی‌صدای ۰"] = async () => {
  const r = runWith({
    "test_a.js": 'exports["اول"] = async () => {};',
    "test_b.js": 'exports["معلق"] = () => new Promise(() => {});',
    "test_c.js": 'exports["سوم"] = async () => {};',
  });
  assert.strictEqual(r.status, 1, "کد خروج: " + r.status + r.stdout + r.stderr);
  assert.ok(/test_b\.js - معلق/.test(r.stderr), "باید تست معلق را نام ببرد: " + r.stderr);
  assert.ok(!/تست موفق/.test(r.stdout), "خلاصهٔ موفقیت نباید چاپ شود");
  assert.ok(/PASS test_a\.js/.test(r.stdout));
};

exports["اجراکننده: همهٔ تست‌ها موفق ← کد ۰ و خلاصه؛ یک تست ناموفق ← کد ۱ و بقیه اجرا می‌شوند"] = async () => {
  let r = runWith({ "test_a.js": 'exports["الف"] = async () => {}; exports["ب"] = async () => {};' });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(/2\/2 تست موفق/.test(r.stdout), r.stdout);
  assert.ok(!/ناتمام/.test(r.stderr));
  r = runWith({ "test_a.js": 'exports["خراب"] = async () => { throw new Error("boom"); }; exports["سالم"] = async () => {};' });
  assert.strictEqual(r.status, 1);
  assert.ok(/FAIL test_a\.js - خراب/.test(r.stdout) && /PASS test_a\.js - سالم/.test(r.stdout) && /1\/2 تست موفق/.test(r.stdout), r.stdout);
  assert.ok(!/ناتمام/.test(r.stderr), "شکست عادی «ناتمام» نیست");
};
