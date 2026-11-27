// نسخهٔ ۱۲۱ (بند ۴۱ PLAN): یکدست‌سازی مدیریت خطای هندلرهای async در Express 4
// ---------------------------------------------------------------------------
// Express 4 رد شدن (reject) Promise یک هندلر async را نمی‌گیرد. در Node.js ≥ 15 چنین «unhandledRejection»ی
// کل فرایند سرور را می‌بندد؛ پیش از این نسخه هر جا `await pool.getConnection()` بیرون از try بود
// (اتصال‌های دیتابیس پر/قطع) یا `await conn.rollback()` داخل catch خودش خطا می‌داد (اتصال از دست رفته)،
// سرور برای همهٔ کاربران از کار می‌افتاد و درخواست جاری هم پاسخی نمی‌گرفت.
//
// asyncRouter(express)  روتر معمولی Express می‌سازد که هندلرهای get/post/put/patch/delete/all آن «محافظت‌شده»اند:
//                       اگر Promise هندلر رد شود و پاسخی فرستاده نشده باشد، همان sendError(res, err) اجرا می‌شود
//                       که catchهای فعلی مسیرها اجرا می‌کنند (۵۰۰ db_error با پیام عمومی و لاگ کامل؛ UserError پیام خودش).
//                       هندلرهایی که خودشان try/catch دارند هیچ تغییری نمی‌بینند (Promise آن‌ها رد نمی‌شود).
// safeRollback(conn)    rollback که هرگز throw نمی‌کند؛ شکست آن فقط لاگ می‌شود تا catch بتواند خطای اصلی را پاسخ دهد
//                       و finally همچنان conn.release() را اجرا کند.
const { sendError, logError } = require("./errors");

const GUARDED = Symbol("asyncRoute.guarded");

// هندلر را طوری می‌پیچد که رد شدن Promise آن به پاسخ خطا (یا فقط لاگ، اگر پاسخ رفته باشد) تبدیل شود.
// هندلرهای خطا (چهار آرگومانی) و غیرتابع‌ها دست‌نخورده برمی‌گردند تا Express آن‌ها را مثل قبل تشخیص دهد.
function guardAsync(fn) {
  if (typeof fn !== "function" || fn.length >= 4 || fn[GUARDED]) return fn;
  const guarded = function guardedHandler(req, res, next) {
    const out = fn.call(this, req, res, next);   // خطای هم‌زمان (sync) مثل قبل به خود Express می‌رسد
    if (!out || typeof out.then !== "function") return out;
    return out.then(undefined, (err) => {
      if (res && res.headersSent) return logError(err, req);
      return sendError(res, err);
    });
  };
  guarded[GUARDED] = true;
  return guarded;
}

const METHODS = ["get", "post", "put", "patch", "delete", "all"];

// متدهای ثبت مسیر روی همان شیء روتر جایگزین می‌شوند (آرایه‌ای از هندلرها هم پشتیبانی می‌شود)
function guardRouter(router) {
  for (const m of METHODS) {
    const orig = router[m];
    if (typeof orig !== "function" || orig[GUARDED]) continue;
    const wrapped = function (path, ...handlers) {
      const flat = handlers.map((h) => (Array.isArray(h) ? h.map(guardAsync) : guardAsync(h)));
      return orig.call(this, path, ...flat);
    };
    wrapped[GUARDED] = true;
    router[m] = wrapped;
  }
  return router;
}

const asyncRouter = (express, opts) => guardRouter(express.Router(opts));

async function safeRollback(conn) {
  if (!conn || typeof conn.rollback !== "function") return false;
  try { await conn.rollback(); return true; }
  catch (e) { console.error("[خطا] rollback ناموفق", e && e.stack ? e.stack : e); return false; }
}

module.exports = { guardAsync, guardRouter, asyncRouter, safeRollback };
