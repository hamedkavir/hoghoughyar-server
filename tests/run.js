// اجرا: node tests/run.js   (از پوشهٔ payroll-server)
const fs = require("fs");
const path = require("path");
const files = fs.readdirSync(__dirname).filter((f) => /^test_.*\.js$/.test(f)).sort();
const results = [];
// نسخهٔ ۱۲۳: اگر تستی هرگز تمام نشود (Promise بی‌پایان و بدون تایمر)، Node بی‌صدا با کد ۰ خارج می‌شد و `npm test` سبز دیده می‌شد؛
// اکنون خروج بدون چاپ خلاصه = شکست (کد ۱) و نام تستِ ناتمام گزارش می‌شود.
let current = "", finished = false;
process.on("exit", () => {
  if (finished) return;
  // fs.writeSync(2): اگر تستِ معلق console.error را جایگزین کرده باشد (مثلاً captureErrors)، پیام گزارش گم نشود
  try { fs.writeSync(2, `\nاجرای تست‌ها ناتمام ماند؛ این تست هرگز تمام نشد: ${current}\n`); } catch (e) { /* ignore */ }
  process.exitCode = 1;
});
(async () => {
  for (const f of files) {
    const mod = require(path.join(__dirname, f));
    for (const [name, fn] of Object.entries(mod)) {
      current = `${f} - ${name}`;
      try { await fn(); results.push([f, name, true]); console.log("PASS", f, "-", name); }
      catch (e) { results.push([f, name, false, e]); console.log("FAIL", f, "-", name, "\n   ", e && e.stack ? e.stack.split("\n").slice(0, 3).join("\n    ") : e); }
    }
  }
  const bad = results.filter((r) => !r[2]).length;
  finished = true;
  console.log(`\n${results.length - bad}/${results.length} تست موفق`);
  process.exit(bad ? 1 : 0);
})();
