// قفل نام‌دار MySQL (GET_LOCK) برای هماهنگی چند فرایند Node روی یک دیتابیس — نسخهٔ ۱۲۳ (بند ۴۷)؛ fail-closed از v123_1
// بدون جدول/Migration/سرویس تازه: قفل به یک «اتصال» بسته است و با بسته‌شدن آن اتصال (حتی با قطع شدن فرایند) خودکار آزاد می‌شود.
//
// قواعد:
//   - fail-closed: عملیاتِ محافظت‌شده (پشتیبان‌گیری/بازیابی) فقط وقتی ادامه می‌یابد که MySQL صریحاً بگوید قفل گرفته شد (GET_LOCK = 1).
//       مقدار ۰ (مهلت تمام شد/قفل دست فرایند دیگر است) ← «busy» (۴۰۹)؛
//       هر چیز دیگر — خطای پرسش، NULL، پاسخ نامفهوم، قطع اتصال، مهلتِ سمت برنامه — ← «unavailable» (۵۰۳)، نه ادامه بدون قفل.
//   - قفل روی همان اتصالی گرفته می‌شود که عملیات خودش از استخر گرفته است (اتصال اضافه نمی‌خواهد؛ با DB_CONNECTION_LIMIT کوچک هم بن‌بست نمی‌سازد).
//   - finish(conn, name) را همیشه در finally صدا بزنید؛ خودش از روی وضعیت ثبت‌شدهٔ همان اتصال تصمیم می‌گیرد:
//       قفل گرفته‌شده ← RELEASE_LOCK و برگشت اتصال به استخر؛ اگر آزادسازی خطا/مهلت داشت یا نتیجه‌اش دقیقاً ۱ نبود (۰، NULL، ردیف خالی، مقدار نامنتظره) اتصال بسته (destroy) می‌شود؛
//       نتیجهٔ نامطمئن (خطا/مهلت در GET_LOCK؛ شاید MySQL قفل را داده باشد) ← اتصال همان لحظه (در خودِ tryAcquire/acquireOrThrow) destroy می‌شود،
//         پیش از هر ROLLBACK/SET/... بعدی (پشت پرسشِ بی‌پاسخ در صف می‌ماندند)، تا قفل روی اتصال بیکار استخر نماند؛ finish و cleanup بعد از آن چیزی روی اتصال نمی‌فرستند؛
//       پاک‌سازی (ROLLBACK و ...) فقط با cleanup(conn, fn) و با مهلت: مهلت تمام شد ← destroy؛ هیچ مرحلهٔ پاک‌سازی بی‌پایان منتظر نمی‌ماند؛
//       قفل گرفته نشد (busy) یا هرگز تلاشی نشد ← فقط برگشت اتصال به استخر.
const { UserError, logError } = require("./errors");

const PREFIX = "payslip:";
const LOCKS = Object.freeze({ BACKUP: "backup" });   // پشتیبان‌گیری و بازیابی با هم و بین فرایندها هم‌زمان نمی‌شوند
const QUERY_GRACE_MS = 5000;      // مهلت رفت‌وبرگشت پرسش GET_LOCK، بیش از مهلت انتظار سمت MySQL
const RELEASE_TIMEOUT_MS = 5000;  // مهلت RELEASE_LOCK
const CLEANUP_TIMEOUT_MS = 30000; // مهلت پرسش‌های پاک‌سازی (ROLLBACK و ...) روی اتصالِ سالم؛ بعد از آن اتصال destroy می‌شود

const DEFAULT_BUSY_MESSAGE = "یک عملیات هم‌زمان در حال اجراست؛ کمی بعد دوباره تلاش کنید.";
const DEFAULT_UNAVAILABLE_MESSAGE = "قفل هماهنگی در دیتابیس گرفته نشد؛ عملیات انجام نشد. اتصال دیتابیس را بررسی کنید و دوباره تلاش کنید.";

const lockName = (name) => PREFIX + String(name);

// وضعیت هر قفل روی هر اتصال: "held" (MySQL داده) | "uncertain" (شاید داده باشد). نبودنِ ورودی = قفلی نگرفته‌ایم.
const states = new WeakMap();
const getState = (conn, name) => { const m = states.get(conn); return m ? m.get(name) : undefined; };
const setState = (conn, name, st) => { let m = states.get(conn); if (!m) { m = new Map(); states.set(conn, m); } m.set(name, st); };
const clearState = (conn, name) => { const m = states.get(conn); if (m) { m.delete(name); if (!m.size) states.delete(conn); } };

// اتصال‌هایی که destroy شده‌اند (یا به‌جای آن به استخر برگردانده شده‌اند): هرگز پرسش تازه نمی‌گیرند و دوباره destroy/release نمی‌شوند
const gone = new WeakSet();
const isUsable = (conn) => !!conn && !gone.has(conn);

function withTimeout(promise, ms, what) {
  let timer;
  const timeout = new Promise((_, reject) => {
    // عمداً unref نمی‌شود: این تایمر تنها تضمینِ تمام‌شدن انتظار است؛ با unref، پرسشِ بی‌پاسخ می‌توانست Node را بی‌صدا خارج کند
    // (و تست‌ها را معلق/ناتمام بگذارد). همیشه در finally پاک می‌شود، پس چیزی نگه نمی‌دارد.
    timer = setTimeout(() => reject(Object.assign(new Error(`${what}: مهلت ${ms}ms تمام شد`), { code: "LOCK_QUERY_TIMEOUT" })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// { state: "acquired" | "busy" | "unavailable", error? } — هرگز throw نمی‌کند
async function attempt(conn, name, waitSec = 0, timeoutMs) {
  const wait = Math.max(0, Number(waitSec) || 0);
  const limit = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : wait * 1000 + QUERY_GRACE_MS;
  try {
    const [rows] = await withTimeout(conn.query("SELECT GET_LOCK(?, ?) AS ok", [lockName(name), wait]), limit, "GET_LOCK");
    const v = rows && rows[0] && rows[0].ok;
    if (isOne(v)) { setState(conn, name, "held"); return { state: "acquired" }; }
    if (v === 0 || v === 0n || v === "0") return { state: "busy" };
    setState(conn, name, "uncertain");
    discard(conn);   // فوراً: هیچ پرسشی نباید پشت یک GET_LOCK نامطمئن در صف بماند
    return { state: "unavailable", error: new Error(`GET_LOCK پاسخ نامعتبر داد: ${String(v)}`) };
  } catch (error) {
    setState(conn, name, "uncertain");   // شاید قفل سمت MySQL گرفته شده ولی پاسخ نرسیده (خطا/مهلت)
    discard(conn);                       // فوراً destroy: ROLLBACK/SET/... بعدی پشت پرسش بی‌پاسخ در صف می‌ماند و تا ابد معطل می‌کرد
    return { state: "unavailable", error };
  }
}

// "acquired" | "busy" | "unavailable"
async function tryAcquire(conn, name, waitSec = 0, opts = {}) {
  return (await attempt(conn, name, waitSec, opts.timeoutMs)).state;
}

// fail-closed: فقط وقتی قفل گرفته شده باشد برمی‌گردد؛ وگرنه UserError (busy ← ۴۰۹، unavailable ← ۵۰۳). علت فنی فقط در لاگ می‌ماند.
async function acquireOrThrow(conn, name, { waitSec = 0, timeoutMs, busyMessage = DEFAULT_BUSY_MESSAGE, unavailableMessage = DEFAULT_UNAVAILABLE_MESSAGE } = {}) {
  const r = await attempt(conn, name, waitSec, timeoutMs);
  if (r.state === "acquired") return;
  if (r.state === "busy") throw new UserError(busyMessage, 409, "busy");
  logError(r.error || new Error("GET_LOCK ناموفق"));
  throw new UserError(unavailableMessage, 503, "lock_unavailable");
}

// true فقط وقتی MySQL صریحاً ۱ برگرداند (قفل دست همین اتصال بود و آزاد شد). ۰ (قفل دست اتصال دیگری است)، NULL (قفلی با این نام نیست)،
// ردیف خالی یا هر مقدار دیگر ← false؛ finish در این حالت اتصال را destroy می‌کند تا قفلِ احتمالاً باقی‌مانده روی اتصال بیکار استخر نماند.
const isOne = (v) => v === 1 || v === 1n || v === "1";
async function release(conn, name, timeoutMs = RELEASE_TIMEOUT_MS) {
  if (!isUsable(conn)) return false;
  try {
    const [rows] = await withTimeout(conn.query("SELECT RELEASE_LOCK(?)", [lockName(name)]), timeoutMs, "RELEASE_LOCK");
    const row = rows && rows[0];
    return isOne(Array.isArray(row) ? row[0] : (row && typeof row === "object" ? Object.values(row)[0] : undefined));
  }
  catch (e) { return false; }
}

// idempotent: بار دوم هیچ کاری نمی‌کند (نه destroy دوباره، نه release)
function discard(conn) {
  if (!conn || gone.has(conn)) return;
  gone.add(conn);
  if (typeof conn.destroy === "function") { try { conn.destroy(); return; } catch (e) { /* به release برمی‌گردیم */ } }
  try { conn.release(); } catch (e) { /* ignore */ }
}

// یک پرسش/مرحلهٔ پاک‌سازی (ROLLBACK، SET FOREIGN_KEY_CHECKS=1 ...) با مهلت؛ هرگز throw نمی‌کند و روی اتصالِ destroy‌شده اصلاً اجرا نمی‌شود.
// fn یک تابع بدون آرگومان است که Promise برمی‌گرداند. مهلت تمام شود ← اتصال نامعلوم است و فوراً destroy می‌شود (سمت MySQL تراکنش خودکار Rollback و قفل آزاد می‌شود).
async function cleanup(conn, fn, timeoutMs = CLEANUP_TIMEOUT_MS) {
  if (!isUsable(conn)) return false;
  try { await withTimeout(Promise.resolve().then(fn), timeoutMs, "cleanup"); return true; }
  catch (e) { if (e && e.code === "LOCK_QUERY_TIMEOUT") discard(conn); return false; }
}

// پایان کار با اتصال؛ همیشه در finally و بدون خطا. وضعیت قفل را خودش از روی همان اتصال می‌داند.
async function finish(conn, name, opts = {}) {
  if (!conn) return;
  const st = getState(conn, name);
  clearState(conn, name);
  if (gone.has(conn)) return;   // قبلاً destroy شده؛ نه release دوباره نه پرسش تازه
  if (st === "uncertain") return discard(conn);
  if (st === "held" && !(await release(conn, name, opts.timeoutMs))) return discard(conn);
  try { conn.release(); } catch (e) { /* ignore */ }
}

module.exports = { tryAcquire, acquireOrThrow, release, finish, cleanup, isUsable, lockName, LOCKS, PREFIX };
