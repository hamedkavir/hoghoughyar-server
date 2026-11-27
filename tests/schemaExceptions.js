"use strict";
// بند ۵۴ (v126) — فهرست صریح و مستند استثناهای آزمون هماهنگی اسکیما (tests/test_schema_consistency.js).
//
// سه دستهٔ جدا:
//   ۱) عمدی و مستند  (runtimeTables، schemaOnlyTables، persianDefaults): اختلاف طراحی‌شده؛ مدرک آن در مخزن هست.
//   ۲) اختلاف واقعی شناخته‌شده (knownDrift): ناهماهنگی واقعی که فقط گزارش شده و «بدون تأیید مالک» اصلاح نمی‌شود (فعلاً خالی).
//      آزمون سبز می‌ماند ولی هر اختلاف «جدید» آن را قرمز می‌کند، و هر ورودی که دیگر صادق نیست (اصلاح شده) نیز قرمز می‌شود
//      تا فهرست کهنه نماند. با اصلاح اختلاف، ورودی‌اش را از اینجا حذف کنید.
//   ۳) ساختار پشتیبانی‌نشده (knownUnsupported): الگویی که تحلیل ایستا نمی‌تواند بخواند؛ هم‌ارز فرض نمی‌شود، صریح فهرست می‌شود.
module.exports = {
  // فایل‌های SQL تاریخی/دستی: هرگز اجرا نمی‌شوند (server/migrate.js فقط NNN_name.js را می‌خواند). Migration خودکار فعلی: ۰۰۶.
  historicalSql: [
    "002_loan_queue_new_formula.sql",
    "003_personnel_notes.sql",
    "004_loans_advances_inventory.sql",
    "005_payroll_closings.sql",
  ],

  // ── ۱) عمدی و مستند ───────────────────────────────────────────────────────
  // جدول‌هایی که فقط هنگام اجرا ساخته می‌شوند و عمداً در schema.sql نیستند.
  runtimeTables: [
    {
      name: "app_flags",
      reason: "جدول داخلیِ پرچم‌های «یک‌بار اجرا» (nid_pad_v1، arabic_fix_v1، dedsum_remaining_v1). هنگام اجرا با CREATE TABLE IF NOT EXISTS در "
        + "server/ensureTables.js (padNidOnce، fixArabicOnce) و server/deductionSummary.js ساخته می‌شود؛ بخشی از اسکیمای کسب‌وکار نیست. "
        + "آزمون یکسان‌بودن هر سه تعریف را می‌سنجد.",
    },
  ],

  // جدول‌هایی که فقط schema.sql می‌سازد (ensureTables.js آن‌ها را نمی‌سازد و فقط ستون/ایندکس‌های جدیدشان را وصله می‌کند).
  // مدرک: آرایهٔ DDL در ensureTables.js این جدول‌ها را ندارد، و جدول‌های DDL (مثل deduction_summary) با کلید خارجی به periods/people وابسته‌اند؛
  // پس schema.sql (یا npm run setup-db) باید پیش از اولین اجرای سرور اجرا شود.
  schemaOnlyTables: [
    { name: "settings", reason: "جدول هسته؛ فقط schema.sql (ردیف id=1 همان‌جا با INSERT IGNORE ساخته می‌شود)." },
    { name: "periods", reason: "جدول هسته؛ فقط schema.sql. ایندکس idx_periods_updated را Migration ۰۰۶ برای نصب‌های قدیمی می‌افزاید." },
    { name: "people", reason: "جدول هسته؛ فقط schema.sql. ستون‌های بانکی و idx_people_code/idx_people_updated برای نصب‌های قدیمی وصله می‌شوند." },
    { name: "personnel", reason: "جدول هسته؛ فقط schema.sql. ستون‌های بعدی را ensureTables.js/app.js برای نصب‌های قدیمی می‌افزایند." },
    { name: "personnel_status_log", reason: "جدول هسته؛ فقط schema.sql. ستون‌های reason/note وصلهٔ سازگاری دارند." },
    { name: "loan_queue", reason: "جدول هسته؛ فقط schema.sql. ensureTables.js ستون‌ها/ایندکس‌های آن را برای نصب‌های قدیمی سازگار می‌کند." },
    { name: "schema_migrations", reason: "در schema.sql هست و migrate.js هم هنگام اجرا (TABLE_SQL) می‌سازد؛ آزمون یکسان‌بودن این دو تعریف را می‌سنجد." },
  ],

  // schema.sql عمداً هیچ متن غیر ASCII (فارسی) داخل دستورهای SQL ندارد (کدپیج کلاینت mysql ویندوز آن را به «؟» تبدیل می‌کرد)؛
  // مقدار پیش‌فرض را برنامه می‌گذارد. در مقابل DDL ensureTables.js از UTF-8 امن استفاده می‌کند.
  // مدرک: توضیح سرِ schema.sql + تابع repairBrokenDefaults در ensureTables.js. آزمون جداگانه «بدون غیر ASCII در schema.sql» را می‌سنجد.
  persianDefaults: [
    { table: "products", column: "unit", startup: "'عدد'", schema: "''", reason: "پیش‌فرض فارسی فقط در DDL راه‌اندازی؛ schema.sql عمداً '' (برنامه «عدد» را می‌گذارد)." },
    { table: "goods_order_items", column: "unit", startup: "'عدد'", schema: "''", reason: "همان دلیل products.unit." },
  ],

  // ── ۲) اختلاف واقعی شناخته‌شده (گزارش شد؛ بدون تأیید مالک اصلاح نمی‌شود) ─────────────────
  // v127: بندهای ۵۵ و ۵۶ همهٔ اختلاف‌های واقعی گزارش‌شده در بند ۵۴ را برطرف کردند؛ فعلاً اختلاف شناخته‌شدهٔ بازی نمانده است.
  // اختلاف تازه‌ای که پیدا شد اگر منتظر تأیید است اینجا با {key, severity, summary} ثبت می‌شود (کلید: «کد|جدول|ستون-یا-ایندکس»).
  knownDrift: [],

  // ── ۳) ساختار پشتیبانی‌نشده ───────────────────────────────────────────────
  knownUnsupported: [
    {
      key: "server/ensureTables.js|PARAM_DDL|ALTER TABLE ?? ALTER COLUMN ?? SET DEFAULT ''",
      reason: "repairBrokenDefaults نام جدول/ستون را پارامتری می‌دهد (settings.unit، products.unit، goods_order_items.unit) و فقط پیش‌فرضِ خراب‌شده را به '' برمی‌گرداند؛ "
        + "آزمون جداگانه می‌سنجد که پیش‌فرض این سه ستون در schema.sql همان '' است.",
    },
  ],

  // آنچه این آزمون عمداً مقایسه نمی‌کند.
  notCompared: [
    "ترتیب ستون‌ها (FIRST/AFTER): نصب تازه و ALTER ترتیب متفاوتی می‌دهند و برنامه به آن وابسته نیست",
    "charset/collation جدول، AUTO_INCREMENT اولیه، توضیح ستون (COMMENT)",
    "دادهٔ INSERT/UPDATE (مثل ردیف id=1 در settings و ترمیم‌های یک‌بارهٔ داده)",
    "گام‌های فقط-قدیمی ensureTables (تبدیل کلید اصلی deduction_codes، DROP/ADD کلید خارجی loan_queue): فقط حالت نهایی آن‌ها با schema.sql سنجیده می‌شود، نه اجرای شرطی‌شان",
    "محتوای فایل‌های SQL تاریخی ۰۰۲–۰۰۵ به‌عنوان اسنپ‌شات کامل: فقط «اثر تجمعی آن‌ها هنوز در schema.sql هست» سنجیده می‌شود (زیرمجموعه، نه برابری)",
  ],
};
