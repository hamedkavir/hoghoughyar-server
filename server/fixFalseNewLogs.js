// ترمیم یک‌باره: ردیف‌های تاریخچهٔ تغییر وضعیت که اشتباهی «ثبت جدید» (old_status خالی) خورده‌اند
// در حالی که آن فرد در فایل حقوق دوره‌های قبلی بوده است.
//
// برای هر ردیف با old_status خالی:
//   - ماه مبنا = ماه دورهٔ همان ردیف؛ اگر دوره ندارد (مثل «ثبت از فایل پرسنل») ماه شمسی تاریخ ثبت
//   - اگر فرد در فایل حقوق یک دورهٔ «قبل از ماه مبنا» بوده، وضعیت آن دوره = وضعیت قبلی واقعی
//       · وضعیت قبلی == وضعیت جدید  ← ردیف حذف می‌شود (تغییری رخ نداده بوده)
//       · وضعیت قبلی != وضعیت جدید  ← old_status با وضعیت قبلی پر می‌شود
//   - اگر سابقه‌ای نبود ← فرد واقعاً جدید است و دست‌نخورده می‌ماند
//
// پیش‌فرض فقط گزارش می‌دهد (dry-run) و چیزی را تغییر نمی‌دهد.
// اجرا (از پوشهٔ server):
//   node fixFalseNewLogs.js            ← فقط گزارش
//   node fixFalseNewLogs.js --apply    ← اعمال (پیش از آن از دیتابیس پشتیبان بگیرید)
require("dotenv").config();
const pool = require("./db");
const J = require("./jalali");
const { HEIR, isHeirRecord } = require("./eligibility");

const APPLY = process.argv.includes("--apply");
const chunk = (arr, n) => { const o = []; for (let i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; };
const stOf = (r) => (r.kind === "active" ? "شاغل" : (isHeirRecord(r.data) ? HEIR : "بازنشسته"));

(async () => {
  try {
    const [logs] = await pool.query(
      `SELECT l.id, l.code, l.new_status, l.changed_at, l.period_id, pr.year AS py, pr.month AS pm
       FROM personnel_status_log l LEFT JOIN periods pr ON pr.id = l.period_id
       WHERE l.old_status = '' ORDER BY l.id`);
    if (!logs.length) { console.log("ردیفی با «ثبت جدید» پیدا نشد."); return; }
    const refOf = (l) => {
      if (l.py && l.pm) return l.py * 100 + l.pm;
      const d = new Date(l.changed_at), j = J.toJalali(d.getFullYear(), d.getMonth() + 1, d.getDate());
      return j.y * 100 + j.m;
    };
    // جدیدترین حضور هر کد در هر دوره (به ترتیب ماه) — برای هر کد همهٔ دوره‌ها، تا مبنای هر ردیف جدا حساب شود
    const byCode = new Map();
    for (const part of chunk([...new Set(logs.map((l) => String(l.code)))], 1000)) {
      const [ppl] = await pool.query(
        `SELECT p.code, p.kind, p.data, pr.year, pr.month FROM people p JOIN periods pr ON pr.id = p.period_id
         WHERE p.code IN (?) ORDER BY pr.year DESC, pr.month DESC, pr.id DESC`, [part]);
      for (const r of ppl) {
        const k = String(r.code);
        if (!byCode.has(k)) byCode.set(k, []);
        byCode.get(k).push({ ym: r.year * 100 + r.month, st: stOf(r) });
      }
    }
    const toDelete = [], toFill = [];
    let genuinelyNew = 0;
    for (const l of logs) {
      const ref = refOf(l);
      const prev = (byCode.get(String(l.code)) || []).find((x) => x.ym < ref);   // لیست نزولی ← اولین = نزدیک‌ترین دورهٔ قبلی
      if (!prev) { genuinelyNew++; continue; }
      if (prev.st === l.new_status) toDelete.push(l.id); else toFill.push([l.id, prev.st]);
    }
    console.log(`ردیف «ثبت جدید»: ${logs.length}`);
    console.log(`  واقعاً جدید (بدون سابقه، دست‌نخورده): ${genuinelyNew}`);
    console.log(`  اشتباهی و بدون تغییر وضعیت واقعی (حذف می‌شود): ${toDelete.length}`);
    console.log(`  اشتباهی ولی وضعیت واقعاً عوض شده (old_status پر می‌شود): ${toFill.length}`);
    if (!APPLY) { console.log("\ndry-run بود؛ چیزی تغییر نکرد. برای اعمال: node fixFalseNewLogs.js --apply"); return; }
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (const part of chunk(toDelete, 1000)) await conn.query("DELETE FROM personnel_status_log WHERE id IN (?)", [part]);
      for (const [id, st] of toFill) await conn.query("UPDATE personnel_status_log SET old_status = ? WHERE id = ?", [st, id]);
      await conn.commit();
      console.log("\nاعمال شد.");
    } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
  } catch (e) {
    console.error("خطا:", e.message);
    process.exitCode = 1;
  } finally {
    try { await pool.end(); } catch (e) { /* ignore */ }
  }
})();
