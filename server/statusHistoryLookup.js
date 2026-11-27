// وضعیت قبلی افرادی که الان در جدول personnel نیستند، از سوابق سیستم.
// قبلاً «جدید بودن» فقط با نبودن ردیف در جدول personnel تعیین می‌شد؛ در نتیجه کسی که در دوره‌های حقوقی قبلی بود
// (ولی ردیفش در personnel نبود، مثلاً بعد از پاک‌سازی یا ورود فایل پرسنل) به‌اشتباه «ثبت جدید» لاگ می‌شد.
// ترتیب اولویت: ۱) آخرین لاگ تغییر وضعیت همان کد  ۲) آخرین حضور در فایل حقوق یک دورهٔ دیگر (شاغلین ← شاغل، بازنشستگان ← بازنشسته/وظیفه بگیر)
// اگر هیچ سابقه‌ای نبود، فرد واقعاً جدید است و در نتیجه نمی‌آید.
const { HEIR, isHeirRecord } = require("./eligibility");

const chunk = (arr, n) => { const o = []; for (let i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; };

// q: pool یا connection؛ codes: آرایهٔ کد پرسنلی؛ excludePeriodId: دورهٔ در حال ثبت (سوابق همان دوره حساب نمی‌شود)
// خروجی: Map(code → وضعیت قبلی)
async function previousStatusMap(q, codes, { excludePeriodId = null } = {}) {
  const out = new Map();
  const list = [...new Set((codes || []).map((c) => String(c || "").trim()).filter(Boolean))];
  for (const part of chunk(list, 1000)) {
    const [logs] = await q.query(
      `SELECT l.code, l.new_status FROM personnel_status_log l
       JOIN (SELECT code, MAX(id) AS mid FROM personnel_status_log
             WHERE code IN (?) AND (period_id IS NULL OR period_id <> ? OR reason = 'ثبت از فایل پرسنل') GROUP BY code) m ON m.mid = l.id`,
      [part, excludePeriodId == null ? 0 : excludePeriodId]);
    for (const r of logs) if (r.new_status) out.set(String(r.code), String(r.new_status));
    const rest = part.filter((c) => !out.has(c));
    if (!rest.length) continue;
    const [ppl] = await q.query(
      `SELECT p.code, p.kind, p.data FROM people p JOIN periods pr ON pr.id = p.period_id
       WHERE p.code IN (?) AND p.period_id <> ? ORDER BY pr.year DESC, pr.month DESC, pr.id DESC`,
      [rest, excludePeriodId == null ? 0 : excludePeriodId]);
    for (const r of ppl) {
      const c = String(r.code);
      if (out.has(c)) continue;   // اولین ردیف = جدیدترین دوره
      out.set(c, r.kind === "active" ? "شاغل" : (isHeirRecord(r.data) ? HEIR : "بازنشسته"));
    }
  }
  return out;
}
module.exports = { previousStatusMap };
