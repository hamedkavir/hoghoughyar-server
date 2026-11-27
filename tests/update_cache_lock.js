// به‌روزرسانی tests/client_cache_lock.json پس از تغییر فایل‌های کلاینت (نسخهٔ ۱۲۳، بند ۴۶)
//   1) فایل js/ یا css/ را تغییر دهید  2) ?v= همان فایل را در client/payslip-online.html بالا ببرید  3) node tests/update_cache_lock.js
// اگر محتوای فایلی عوض شده ولی ?v= بالا نرفته باشد، به‌روزرسانی رد می‌شود (کد خروج ۱) و قفل دست‌نخورده می‌ماند.
const fs = require("fs");
const L = require("./cacheLock");

const cur = L.current();
const lock = L.readLock();
const bad = L.diff(lock.files, cur).filter((p) => p.problem === "changed_without_bump");
if (bad.length) {
  console.error("به‌روزرسانی رد شد: محتوای این فایل‌ها عوض شده ولی ?v= بالا نرفته است (مرورگرها تا یک سال نسخهٔ قبلی را نگه می‌دارند):");
  for (const b of bad) console.error(`  ${b.file}  (?v=${b.v}، قفل: ${b.lockV}) ← ?v= را در client/payslip-online.html بالا ببرید`);
  process.exit(1);
}
const changed = L.diff(lock.files, cur);
fs.writeFileSync(L.LOCK, L.serialize(cur));
console.log(changed.length ? `قفل به‌روز شد (${changed.length} مورد):` : "قفل از قبل به‌روز است.");
for (const c of changed) console.log(`  ${c.file}: ${c.problem === "missing_in_lock" ? "افزوده شد" : c.problem === "not_in_html" ? "حذف شد" : `?v=${c.lockV} ← ${c.v}`}`);
